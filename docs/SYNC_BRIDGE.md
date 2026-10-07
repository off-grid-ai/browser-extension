# The private extension - desktop link

Status: **built on both sides.** Extension half is in this repo. Desktop half is on
`feat/win-pro-reflect` in both desktop repos:

- `off-grid-ai/OGAD`: `src/main/extension-bridge/` plus a 4-line route mount in
  `model-server.ts`, and the `HOOKS.extensionVaultRequest` hook name.
- `off-grid-ai/desktop-pro`: `main/vault/extension-vault.ts` answers that hook from the KDBX
  vault (Pro only), pinned by OGAD's `pro` submodule.

## Why not the phone's sync transport

Phone - desktop sync is mDNS + raw TCP + NaCl frames. An MV3 extension cannot open a raw
socket or browse mDNS; the only socket it has is HTTP to loopback. So the extension gets the
same guarantees over that socket, using WebCrypto on both ends (no new dependency on either
side):

| Guarantee            | Phone sync         | Extension link                                                |
| -------------------- | ------------------ | ------------------------------------------------------------- |
| Pairing confirmation | Code shown on both | Six words from both public keys, confirmed in a native dialog |
| Key agreement        | NaCl               | ECDH P-256, HKDF-SHA256 bound to the device id                |
| Every message sealed | secretbox          | AES-256-GCM, AAD binds device, direction, request id          |
| Replay               | op-log             | timestamp within 2 min + request id seen once                 |
| Device limit         | 5 seats (Pro)      | **Not a seat.** Browsers live in their own store, max 10      |

## Shape

```
extension worker                      desktop gateway (127.0.0.1:7878)
  GET  /v1/extension/info   ------->  desktop public key, protocol version
  POST /v1/extension/pair   ------->  native dialog: "Pair Chromium extension?  dice best lime..."
                            <-------  device id (after the user clicks Pair)
  POST /v1/extension/rpc    ------->  { v, d, n, c }   only the device id is readable
                            <-------  { n, c }         sealed answer
```

RPC methods: `state`, `conversations.list|put|delete`, `tools.list|run`, `vault`, `unpair`.

Single source of truth: `src/shared/bridge/protocol.ts` and `src/shared/bridge/service.ts` are
copied verbatim into the desktop (`src/main/extension-bridge/bridge-protocol.ts`,
`bridge-service.ts`). The e2e stub gateway runs the same service, so the suite pairs with
real keys.

## Free and Pro, decided by the desktop

The desktop reports what it offers from its real entitlement (`isProEntitled()`), and the
service refuses anything off before it runs:

| Feature                         | Free | Pro | Desktop source                                  |
| ------------------------------- | ---- | --- | ----------------------------------------------- |
| Chats in OGAD's chat list       | yes  | yes | rag conversations, origin `browser:<id>`        |
| Connectors (MCP)                | yes  | yes | tool extensions registered by `mcp-ipc.ts`      |
| Native tools (mail, calendar..) | no   | yes | registered by `loadProFeaturesMain` only on Pro |
| Vault                           | no   | yes | hook `vault.extensionRequest` (Pro vault)       |

The extension shows the same table in Settings > Desktop and explains a Pro-only vault in
the vault screen. It never decides entitlement itself.

## Where things live

| Concern                    | Extension                              | Desktop (OGAD)                             |
| -------------------------- | -------------------------------------- | ------------------------------------------ |
| Protocol                   | `src/shared/bridge/protocol.ts`        | `extension-bridge/bridge-protocol.ts`      |
| Service (pair, sealed RPC) | `src/shared/bridge/service.ts` (tests) | `extension-bridge/bridge-service.ts`       |
| Client                     | `src/shared/desktop/bridge-link.ts`    | -                                          |
| Which link answers         | `src/shared/desktop/select.ts`         | -                                          |
| Key storage                | IndexedDB, private key non-extractable | `safeStorage`-encrypted JWK, file 0600     |
| HTTP                       | -                                      | `extension-bridge/bridge-http.ts`          |
| Data, dialog, Pro checks   | -                                      | `extension-bridge/bridge-electron.ts`      |
| Chat mapping               | `src/shared/desktop/merge.ts`          | `extension-bridge/bridge-conversations.ts` |

## Defence in layers

- **Private peers only.** The route accepts loopback, LAN and Tailscale peers using Shared Sync's
  route validation. Public peer IPs are refused. The extension defaults to loopback; Settings >
  General > Connection can save a private desktop address after a browser permission grant.
- **Web pages cannot reach it.** Any request with an `http(s)` Origin is refused; pairing
  additionally requires a `chrome-extension://` or `moz-extension://` origin. CORS answers
  only the extension origin, never `*`.
- **A local process cannot pair silently.** Pairing always ends in the desktop's own dialog
  with the six words; the default is deny after 2 minutes. A process that swapped keys shows
  different words.
- **Nothing readable on the wire.** Method, chat text, tool names and arguments, vault
  requests and answers are sealed. E2E asserts the RPC bodies carry only `{v, d, n, c}`.
- **Generic errors.** Any auth failure is `401 unauthorized`; internals are never echoed.
- **The private key cannot be read**, not even by the extension: it is a non-extractable
  `CryptoKey` in IndexedDB.

## Web tasks in this browser (the live link)

OGAD's web_use normally runs in OGAD's own browser. With **Tasks > Web Use > Browser: Default
browser** in OGAD, and **Let Off Grid AI tasks use this browser** on in the extension
(Settings > Desktop), a task runs in a tab of its own in the user's browser, signed in as them.

```
extension worker                         desktop gateway
  WS /v1/extension/socket?d=<deviceId>  ->  private peer + extension Origin only
  sealed hello {nonce, ts}              ->  stale / replayed / unknown device: closed
                                        <-  sealed answer {nonce}, bound to the browser nonce
  sealed frames, numbered per direction <-> commands down, replies + CDP events up
```

- **Same keys, same guarantees** as the RPC: AES-GCM under the pairing's session key. Every
  frame's AAD names the device, this link (both nonces), the direction and the sequence
  number, so a repeated, reordered, reflected or foreign frame drops the link. Shared code:
  `src/shared/bridge/socket.ts` = OGAD `extension-bridge/bridge-socket-protocol.ts`.
- **Same desktop, another route.** A saved private address changes the HTTP and WebSocket
  destination, not the pairing identity or wire protocol. The old live socket closes when the
  address changes. A different desktop cannot answer sealed requests under the existing key;
  pairing there needs its native confirmation. Text settings writes remain localhost-only.
- **Same Playwright loop.** OGAD presents the browser tab to its existing CDP relay as a page
  (`browser/extension-tab-pages.ts`), so the semantic loop, guard, task history, progress
  and Stop are the in-app ones (`browser/extension-browser-host.ts`). A page that needs the
  visual fallback ends the task with that reason.
- **The tab fence** (`shared/bridge/socket-client.ts`): the desktop may drive only tabs it
  opened on this link, only http(s) pages, and those tabs are released when the link ends.
  The user's other tabs are never reachable (asserted in e2e).
- **Driven from the page.** OGAD sends its Playwright MCP tools down as `page.call` and the
  extension answers them in the task tab (`shared/agent/aria.ts`): Playwright's snapshot
  format with `[ref=eN]` refs, the same tool names and arguments, so OGAD's semantic loop,
  guard and evidence checks are the ones it runs in its own browser. Password values are
  never read and never typed. The protocol still carries `cdp.*` ops and OGAD still has its
  Playwright-over-CDP session, but this extension reports `browser.caps` `{ cdp: false }`:
  Chrome refuses `debugger` as an optional permission ("cannot be listed as optional") and
  drops it, and as a required one it would warn every user at install.
- **Permission.** All-sites access, the same optional grant page reading and the in-field
  vault use, asked for from the one switch and revocable there. The manifest asks for no
  optional API permission at all, and the guard keeps it that way. `alarms` wakes the
  worker once a minute to reconnect.
- **When it connects:** paired, the desktop reports `browserTasks`, and the permission is
  granted. Otherwise no socket is open. A sealed ping every 20 s keeps an idle link (and the
  MV3 worker) alive.
- **Not available:** dragging, and the visual fallback; a page that needs either ends the
  task with that reason.

## When the desktop is not there

`select.ts` probes `/v1/extension/info` (cached 5 s) on each call. Desktop up and speaking
protocol v1: the bridge. Otherwise the panel says the desktop is not running. Settings >
Desktop offers an opt-in **Demo desktop** with sample data for trying the vault, synced
chats and tools before the desktop half ships. It is off by default and labelled.

## The Pro vault over the link

`desktop-pro` maps the extension's vault protocol onto the KDBX vault:

| Extension      | KDBX vault     | Notes                                             |
| -------------- | -------------- | ------------------------------------------------- |
| login          | `login`, `app` | An app stays an app when edited                   |
| note           | `secure-note`  |                                                   |
| card, identity | none           | Refused with `unsupported_kind`, worded in the UI |
| (not exposed)  | `key`, `file`  | Never listed or returned                          |

The desktop is the authority on fills. It answers only while unlocked. It reveals a password
only to an https page (http only on loopback) on the entry's registrable domain, so a
`google.com` login fills on `accounts.google.com`. The Public Suffix List (`tldts`, private
suffixes on) keeps `a.github.io` and `b.github.io` apart; IPs and loopback match exactly.
This is the same rule as the extension's own offer. Unlock requests bring the desktop forward on its vault screen. The vault stores no
TOTP secrets or folders yet, so the editor does not offer them and `generateTotp` is refused.

Open item: confirm Firefox sends `Origin: moz-extension://...` on the worker's POST to the
pair route. If it does not, pairing from Firefox is refused (safe, but it needs the origin
rule widened to "no Origin header", which the native dialog still gates).
