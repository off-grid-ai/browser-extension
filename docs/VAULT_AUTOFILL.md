# Vault autofill — design and protocol

Status: **transport superseded by [SYNC_BRIDGE.md](SYNC_BRIDGE.md).** Vault data reaches the
extension over OGAD's sync, not native messaging, so §3-4 below are historical. The safety
rules (§5) and origin matching (§6) stand and are implemented in `src/shared/autofill/`; the
request/response shapes in `src/shared/vault/protocol.ts` map onto sync's `rpc/vault.*`.

Goal: when a user visits a site they have a login for in the Off Grid Pro vault, the
extension offers to fill it.

---

## 1. What already exists

The vault is in the private `desktop-pro` repo, at `pro/main/vault/`:

| Fact                                                                           | Where                   | Why it matters here                                                |
| ------------------------------------------------------------------------------ | ----------------------- | ------------------------------------------------------------------ |
| KeePass `.kdbx` file, Argon2id KDF                                             | `vault-service.ts`      | Real crypto, already audited by format                             |
| Credential = master password **+ device key**                                  | `makeCredentials()`     | The vault is undecryptable on any other machine                    |
| Device key = SHA-256 of `machineIdSync(true)`, never stored                    | `device-fingerprint.ts` | Re-derived at runtime from hardware                                |
| Unlocked DB held in main-process memory (`db`)                                 | `vault-service.ts`      | The desktop already has what the extension needs                   |
| Entries carry `title`, `username`, `url`, `password`                           | `VaultEntry`            | `url` is the matching key                                          |
| `password` is excluded from `listEntries()`, returned only by `getEntry(uuid)` | `vault-service.ts`      | The right shape already: list without secrets, fetch one on demand |
| Exposed over Electron IPC only (`vault:*`)                                     | `ipc.ts`                | No HTTP surface. Nothing to reuse.                                 |

Two consequences fall straight out of that table, and they decide the whole design.

---

## 2. Decision: the extension never sees the master password

**The user does not type the master password into the extension.** The desktop app unlocks
the vault; the extension asks the desktop to act on its behalf.

Reasons, in order of weight:

1. **It would not help.** The vault key is the master password **plus the device key**. The
   extension cannot derive the device key (it has no access to `machineIdSync`) and cannot
   read the `.kdbx` file. A master password in the extension unlocks nothing on its own, so
   the extension would have to forward it to the desktop anyway — all risk, no benefit.
2. **It multiplies the attack surface for zero gain.** A master password in extension
   storage or memory is reachable by anything that compromises the browser process, and the
   browser is the most-attacked process on the machine. The desktop app is not.
3. **It is what the industry converged on.** [1Password's app-to-extension
   integration](https://support.1password.com/connect-1password-browser-app/) transfers
   account state and lock state from the desktop app to the extension; unlocking the app
   unlocks the extension. Bitwarden's [browser biometric
   unlock](https://contributing.bitwarden.com/getting-started/clients/browser/biometric/)
   works the same way, through a `desktop_proxy` native host. Neither asks the extension to
   own the master secret.

**If the vault is locked**, the desktop app raises its own unlock prompt, in its own window.
This is a feature, not a fallback: a native window cannot be overlaid or spoofed by a web
page, which is precisely the property the clickjacking research (§5) shows in-page UI lacks.

---

## 3. Decision: native messaging, not the gateway

The extension already talks to the gateway on `127.0.0.1:7878`. **Credentials must not go
over it.**

`src/main/model-server.ts:948` sets:

```ts
res.setHeader('Access-Control-Allow-Origin', '*')
res.setHeader('Access-Control-Allow-Headers', '*')
```

There is no authentication on the gateway. With `ACAO: *`, **any website you visit can call
it from page JavaScript.** That is an acceptable (if generous) posture for inference — the
worst case is a site using your local model. It is catastrophic for a vault: `GET
/v1/vault/entries` would be readable by every page you load.

> Chrome's Private Network Access restrictions mitigate this somewhat today, but they are a
> moving target with a long rollout and documented gaps. A credential store must not depend
> on them.

So: **native messaging.**

|                                    | Loopback HTTP (`:7878`)      | Native messaging                             |
| ---------------------------------- | ---------------------------- | -------------------------------------------- |
| Reachable from a web page          | **Yes** (`ACAO: *`, no auth) | **No** — not exposed to page JS at all       |
| Caller identity                    | None                         | Extension ID, pinned in the host manifest    |
| Reachable by other local processes | Yes, any                     | Only a browser the user installed            |
| Transport                          | TCP socket                   | stdin/stdout of a process the browser spawns |

Native messaging is the only one of the two where "who is asking" is answerable.

### Two channels, chosen by threat model

This is deliberate asymmetry, not inconsistency:

- **Inference** (page text, screenshots, chat) → gateway HTTP. Data flows _toward_ the
  model; the worst case of a rogue caller is wasted compute.
- **Credentials** → native messaging. Data flows _out_ of the vault; the worst case of a
  rogue caller is total account compromise.

---

## 4. The protocol

### Host registration

The desktop app ships a small `offgrid_proxy` binary and, on first run with the browser
integration enabled, writes a native-messaging host manifest to the per-browser location:

```
macOS   ~/Library/Application Support/Google/Chrome/NativeMessagingHosts/co.getoffgridai.proxy.json
        ~/Library/Application Support/Mozilla/NativeMessagingHosts/co.getoffgridai.proxy.json
Windows HKCU\Software\Google\Chrome\NativeMessagingHosts\co.getoffgridai.proxy
Linux   ~/.config/google-chrome/NativeMessagingHosts/co.getoffgridai.proxy.json
```

```json
{
  "name": "co.getoffgridai.proxy",
  "description": "Off Grid AI vault bridge",
  "path": "/Applications/Off Grid AI.app/Contents/Resources/offgrid_proxy",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://<OUR_EXTENSION_ID>/"],
  "allowed_extensions": ["extension@getoffgridai.co"]
}
```

`allowed_origins` is the authentication boundary. Only the listed extension ID can spawn the
host. **This is why the extension must ship with a stable, pinned ID** — a
`key` in the Chrome manifest and the existing `browser_specific_settings.gecko.id` for
Firefox.

### Pairing

First connection is explicitly approved **in the desktop app**, once per browser:

1. Extension connects, sends `hello` with its extension ID.
2. Desktop generates a 6-word pairing code and shows it in its own window.
3. Extension displays the same code.
4. User confirms in the desktop app.
5. Desktop stores the approved extension ID and a per-browser session key.

This is the [1Password code-verification pattern](https://support.1password.com/connect-1password-browser-app/).
It defends against a malicious extension that guessed the host name: it can spawn the proxy,
but it cannot get past a confirmation the user reads in a native window.

### Messages

Length-prefixed JSON over stdio, per the native messaging standard.

```ts
// Extension → desktop
type VaultRequest =
  | { id: string; type: 'hello'; version: 1 }
  | { id: string; type: 'status' } // locked | unlocked | not_initialized
  | { id: string; type: 'match'; origin: string } // NO secrets in the response
  | { id: string; type: 'reveal'; uuid: string; origin: string }
  | { id: string; type: 'requestUnlock' } // ask desktop to raise its prompt

// Desktop → extension
type VaultResponse =
  | { id: string; type: 'status'; state: 'locked' | 'unlocked' | 'not_initialized' }
  | {
      id: string
      type: 'matches'
      entries: Array<{ uuid: string; title: string; username: string }>
    }
  | { id: string; type: 'credential'; username: string; password: string }
  | { id: string; type: 'denied'; reason: string }
```

Two properties of that shape matter:

- **`match` returns no passwords.** The extension can render a chooser knowing only titles
  and usernames. A password crosses the boundary only in response to a `reveal` for one
  specific entry.
- **`reveal` carries the origin, and the desktop re-checks it.** The desktop does not trust
  the extension's matching. If the origin does not match the entry's stored URL, the desktop
  returns `denied` — so a compromised extension cannot ask for `bank.com` while the user is
  on `evil.com`.

### Cards

A saved card is offered in a payment form's own boxes, as a login is in a sign-in form.

- **The list carries no number.** It shows the card's name and last digits. The number, expiry and
  security code cross only in response to a `reveal` after a real click, and are dropped after one
  fill.
- **`cardStatus`** sends a card the person typed and paid with. The desktop answers `new`,
  `changed` or `saved`; it returns nothing about the saved card except its name.
- **`saveCard`** runs only after a click on Save or Update in the offer, which is our own page in a
  frame. Nothing is saved silently. The desktop validates the number and expiry again.
- **A card processor's frame** (the hosts in `safety.ts`) is the one exception to §5 rule 4, for
  cards only. Its list is drawn by the page around it, as the same closed picker. The card typed
  there is read by the worker from that frame, never passed through the shop's page.

`status` lists the item `kinds` the desktop can hold, so an extension newer than the desktop offers
only what it can save. The vault stays unlocked on the desktop for as long as the person chose there
(7 days unless changed). The extension never holds a key or a password for that.

### Approval

`reveal` requires user approval. Where that approval happens is the single most important
choice in this document, and §5 explains why it belongs in the desktop app.

---

## 5. Threat model: DOM-based extension clickjacking

At DEF CON 33 (August 2025), Marek Tóth disclosed
[DOM-based extension clickjacking](https://marektoth.com/blog/dom-based-extension-clickjacking/).
**All 11 password managers tested were vulnerable to at least one variant.** Dashlane,
Keeper, NordPass, ProtonPass, RoboForm and Bitwarden shipped fixes; LastPass and 1Password's
positions were unclear at disclosure.

The attack:

1. Malicious page embeds hidden login fields (`display: none`, zero-size, `opacity: 0`).
2. Page JavaScript makes it look like a login form, triggering the extension's autofill UI.
3. The page overlays that UI with a decoy — typically a fake CAPTCHA — using `z-index` and
   `pointer-events: none`.
4. One user click confirms autofill into the hidden fields.
5. Credentials, TOTP codes, and card details are exfiltrated.

**Root cause: any confirmation UI drawn in the page's DOM can be covered by the page.**

### Mitigations, in the order they matter

1. **Approve in the desktop app, not in the page.** A native window cannot be overlaid,
   restyled, or made transparent by a web page. This eliminates the entire attack class
   rather than hardening against variants of it, and it is available to us precisely because
   we have a desktop app — most password managers do not.
2. **Never fill an invisible field.** Before filling, verify the target: non-zero
   `getBoundingClientRect()`, `opacity > 0.5`, not `display: none`/`visibility: hidden`, not
   covered at its own centre point (`document.elementFromPoint`), inside the viewport. A
   field that fails is skipped and never written; the visible fields of the same form are
   still filled, and the fill is refused when none is left. Two-step sign ins need this:
   Google's email step carries a clipped helper password box that must get nothing.
3. **Require a trusted event.** Gate filling on `event.isTrusted`. A synthetic click must
   never fill.
4. **Never fill cross-origin iframes.** Only same-origin, or same eTLD+1 at most.
5. **Never fill into a form whose action is cross-origin.** A form on `bank.com` posting to
   `evil.com` is exfiltration wearing a login form.
6. **HTTPS only.** Do not fill on `http://`, except `localhost`.
7. **Never autofill on page load.** Filling is always a response to an explicit user action.
   No "fill the first match automatically" mode, ever.
8. **Fill one field set, once.** After a fill, drop the credential from memory.

Rules 2-8 belong in `src/shared/autofill/` as pure, unit-tested predicates — the same
discipline as the rest of this repo. They are decisions, not DOM plumbing, and each one
above should read as a named test.

---

## 6. Origin matching

Match on **eTLD+1 via the Public Suffix List**, which is what
[1Password does](https://support.1password.com/autofill-behavior/) and what Bitwarden calls
[base-domain matching](https://bitwarden.com/help/uri-match-detection/).

Why not simpler rules:

- **Exact origin only** breaks the common real case: a login saved on `example.com` will not
  offer on `accounts.example.com`. Users then save duplicates, or turn the feature off.
- **Naive suffix matching is a vulnerability.** `endsWith('example.com')` matches
  `notexample.com`. Comparing the last two labels breaks on `co.uk` — and worse, treats
  `a.github.io` and `b.github.io` as the same site when they are different owners. The PSL
  exists because these are not solvable with string arithmetic.

Rules:

| Case                             | Behaviour                         |
| -------------------------------- | --------------------------------- |
| Exact origin match               | Offer, ranked first               |
| Same eTLD+1, different subdomain | Offer, ranked below exact matches |
| Different eTLD+1                 | **Never offer**, no override      |
| IP address origin                | Exact match only                  |
| `http://` (non-localhost)        | Never offer                       |

The PSL must be **bundled**, not fetched — MV3 forbids remote code, and a network fetch on a
security decision is a dependency we do not want. It needs a refresh path tied to releases.

---

## 7. Work items

### `desktop-pro`

- [ ] `pro/main/vault/bridge.ts` — request handler over the protocol in §4, reusing
      `listEntries` / `getEntry`. Must re-verify origin on `reveal`.
- [ ] Origin → entry matching using the PSL, as the **authority** (the extension's copy is a
      UI convenience; the desktop's is the gate).
- [ ] Approval UI in the desktop window: which site, which entry, allow once / always.
- [ ] Audit log of every reveal, reusing the existing Pro approval-log seam.
- [ ] `requestUnlock` raises the existing unlock prompt.

### `desktop`

- [ ] `offgrid_proxy` native host binary, bundled in the app.
- [ ] Host manifest installation per browser and platform, with an uninstall path.
- [ ] Pairing flow + per-browser session key storage.
- [ ] Settings toggle: browser integration off by default.
- [ ] **Consider adding auth to the gateway.** Out of scope for autofill, but `ACAO: *` with
      no auth on `:7878` is worth a separate look on its own merits.

### `browser-extension` (this repo)

- [ ] `nativeMessaging` permission. **Note:** it is currently in the guard's
      `FORBIDDEN_PERMISSIONS` list in `scripts/verify-manifest-permissions.mjs`. That entry
      was correct when nothing needed it; adding autofill means deliberately moving it to the
      documented list with a justification, not quietly deleting the check.
- [ ] A pinned extension ID (`key` for Chrome) so `allowed_origins` can name us.
- [ ] `src/shared/autofill/` — pure predicates for §5 rules 2-8 and §6 matching, unit tested.
- [ ] `src/shared/vault/protocol.ts` — validators for every frame in §4, same discipline as
      `messaging/port.ts`.
- [ ] Field detection: username/password inputs, including `autocomplete` hints.
- [ ] Fill UI in the **extension popup** (browser chrome), never injected into the page.
- [ ] e2e against a stub native host, covering the clickjacking scenarios as
      **negative** tests: hidden field, overlaid confirm, cross-origin iframe, `http://`
      origin, cross-origin form action. Each must assert that filling did **not** happen.

## 8. Sequencing

The extension half cannot be verified end to end until the desktop half exists, so:

1. Desktop: `offgrid_proxy` + host manifest + a `status` response. Nothing else.
2. Extension: connect, pair, render lock state. Proves the transport.
3. Desktop: `match`. Extension: chooser UI, no filling yet.
4. Extension: `src/shared/autofill/` predicates with their full negative-test suite —
   **before** any code can put a password into a page.
5. Desktop: `reveal` + approval UI + audit log.
6. Extension: fill, gated on step 4's predicates.

Step 4 lands before step 6. The predicates are the safety property; writing the fill path
first and hardening it later is how the 11 vulnerable password managers got there.
