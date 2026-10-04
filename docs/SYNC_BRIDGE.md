# The extension as a sync peer

Status: **direction agreed, desktop half not built.** The extension half that does not
depend on the sync engine is built (chat library, vault UI core, tools in agent mode). This
document is the contract for the rest.

## Decision

Off Grid AI Desktop and the browser extension talk through **the same sync the mobile app
uses**. No separate vault protocol, no pasted tool tokens, no conversation endpoints on the
gateway. One mechanism carries:

| Data                 | Today in the extension                    | Over sync                                       |
| -------------------- | ----------------------------------------- | ----------------------------------------------- |
| Chats                | Local library in `storage.local`          | Appear in OGAD's chat list, and OGAD's in ours  |
| Vault                | Core built against a native-host protocol | Entries arrive over sync, fill stays local      |
| Tools and connectors | Agent has browser tools only              | OGAD's tools and connectors run as remote tasks |
| Model settings       | Read and written over `/v1/settings`      | `model_setting` entities, same as mobile        |

This supersedes the native-messaging plan in [VAULT_AUTOFILL.md](VAULT_AUTOFILL.md) §3-4 and the
conversation endpoints in [GATEWAY_CHATS.md](GATEWAY_CHATS.md) §3. The autofill safety rules in
VAULT_AUTOFILL.md §5-6 are unchanged and already implemented in `src/shared/autofill/`.

## What sync is today, and the one gap

From the desktop repo (`docs/SYNC_PLAN.md`, `docs/SYNC_INTEGRATION_PLAN.md`, `src/main/sync-*.ts`):

- **Transport:** mDNS discovery (`_offgrid._tcp`), raw TCP, NaCl secretbox frames. Two app
  channels: `state` (op-log replication, `have/want/ops/ack`, Lamport + deviceId LWW,
  tombstones) and `rpc`.
- **Entities:** `conversation`, `message`, `project`, knowledge documents, shared files,
  `model_setting`, action approvals, task launch/run/control/visual-step.
- **Pairing:** device credential per paired device, Pro-gated, 5-seat cap; un-pair revokes.

**An MV3 extension cannot open a raw TCP socket or browse mDNS.** It can open a WebSocket to
loopback. That is the whole gap.

## The desktop change: a loopback WebSocket transport

Not a new protocol. A second **transport adapter** for the existing engine, next to
`NodeTcpTransport`:

- Listens on `ws://127.0.0.1:<port>/sync`, **loopback only** (never `0.0.0.0`; the TCP
  transport already covers the LAN).
- Carries the **identical encrypted frames** the TCP transport carries. The engine does not
  know which transport a peer arrived on.
- Advertised through `GET /health` (e.g. `sync: "ws://127.0.0.1:7879/sync"`), so the extension
  discovers it the way it already discovers the gateway. No mDNS needed on loopback.
- Checks `Origin` against the paired extension origin list and refuses anything else, so a
  web page cannot reach it even though it is on loopback.

Pairing stays the engine's: the extension shows the pairing code, OGAD's Devices screen
approves it, the credential lands in `sync_paired_devices`. The extension is a device like a
phone, with a device name like "Chrome on this Mac".

## Additions to the synced data model

Two entities sync does not carry yet:

1. **Vault entries.** Today vault is KDBX4 and "will sync via EasyShare". For the extension,
   the useful unit is entry metadata (title, URLs, username, kind, folder, favorite) synced
   as an entity, with **secrets fetched per entry over the `rpc` channel** (`rpc/vault.reveal`,
   with origin, approved in OGAD's window). That keeps the safety property from
   VAULT_AUTOFILL.md: a list never carries passwords, and a reveal is checked against the
   page origin on the desktop. `src/shared/vault/protocol.ts` already defines these shapes
   (`match`, `reveal`, `list`, `get`, `create`, `update`, `delete`, `saveLogin`,
   `generateTotp`, `audit`) and maps onto `rpc/vault.*` one to one.
2. **Tool and connector catalog.** Mobile runs desktop tools over `/mcp` with a device
   token. Over sync the extension instead receives the catalog (native tools plus the
   user's connectors, names, descriptions, JSON schemas) as an entity, and runs a tool by
   writing a `task_launch` with `execution_device` = the desktop, exactly as mobile tasks
   flow. Results and progress come back as `task_run` and visual-step entities. Connectors
   then work from the extension without their secrets ever leaving the desktop.

## Extension work, once the transport exists

- `src/background/sync/` — the engine client over WebSocket (the engine is TypeScript;
  NaCl via tweetnacl runs in a service worker). MV3 workers sleep on idle, so the worker
  reconnects and resumes from its `have` vector on wake; no long-lived state in memory.
- Chat library: replace `src/sidepanel/library-store.ts` with a sync-backed store behind the
  same functions (`loadLibrary`, `saveChat`, `removeChat`). Local storage stays as the
  offline cache. Chat IDs are already UUIDs, so they map to `conversation` entity ids.
- Vault: a `VaultTransport` over `rpc/vault.*`, validated by `src/shared/vault/protocol.ts`.
- Agent: add the synced tool catalog to `AGENT_TOOLS` at run time; a desktop tool call becomes
  a `task_launch`, its `task_run` result becomes the tool result.

## What is needed from desktop-pro to start

1. The sync engine package (`@offgrid/sync`) made importable by this repo.
2. The WebSocket transport adapter and the `/health` advertisement.
3. Entity names and field sets for the vault metadata and tool catalog entities above.

Until then the extension keeps working stand-alone: local chat library, browser-side agent
tools, models and settings over the gateway.
