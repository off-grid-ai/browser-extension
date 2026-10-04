# The private extension - desktop link

Status: **built on both sides.** Extension half is in this repo. Desktop half is additive
(new folder plus a 4-line route mount) and kept as a patch in
[`desktop-patches/extension-bridge.patch`](desktop-patches/extension-bridge.patch) until it
lands in `off-grid-ai/desktop`.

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

| Concern                    | Extension                              | Desktop (patch)                            |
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

- **Loopback only.** The route refuses any non-loopback peer, though the gateway listens on
  every interface for phones.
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

## When the desktop is not there

`select.ts` probes `/v1/extension/info` (cached 5 s) on each call. Desktop up and speaking
protocol v1: the bridge. Otherwise the panel says the desktop is not running. Settings >
Desktop offers an opt-in **Demo desktop** with sample data for trying the vault, synced
chats and tools before the desktop half ships. It is off by default and labelled.

## Applying the desktop half

```
cd off-grid-ai/desktop
git apply ../browser-extension/docs/desktop-patches/extension-bridge.patch
```

Then wire `vault.extensionRequest` in the Pro vault (the hook name is defined in
`bridge-electron.ts`). Until then a Pro desktop reports `vault: false` and the extension
says the vault is not set up.

Open item: confirm Firefox sends `Origin: moz-extension://...` on the worker's POST to the
pair route. If it does not, pairing from Firefox is refused (safe, but it needs the origin
rule widened to "no Origin header", which the native dialog still gates).
