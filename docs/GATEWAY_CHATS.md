# Chats from the browser — what exists, and what the gateway needs

Status: **multi-chat library shipped locally. Sync to the desktop chat list goes through OGAD's
sync, not new gateway endpoints: see [SYNC_BRIDGE.md](SYNC_BRIDGE.md).** §3 below is superseded.

The reported issue was "there is no ability to create chats from the browser. I am sure the
gateway must extend endpoints for it." The second half turned out not to be true, which
changes what can be fixed where.

---

## 1. The gateway has no conversation endpoints

Full route list from `desktop/src/main/model-server.ts`:

```
/health  /docs  /openapi.json  /mcp
/v1/chat/completions          /v1/embeddings
/v1/images  /v1/images/edits  /v1/images/generations
/v1/audio/speech  /v1/audio/transcriptions  /v1/audio/voices
/v1/models  /v1/models/catalog  /v1/models/installed  /v1/models/active
/v1/models/pull  /v1/models/pull/status  /v1/models/activate  /v1/models/delete
/v1/models/cancel  /v1/requests  /v1/settings
```

There is no `/v1/conversations`, no `/v1/chats`, nothing that reads or writes a stored
conversation. `/v1/chat/completions` is **stateless** — it takes a message array and streams
a reply. It never persists anything.

Desktop chats live in its **local SQLite database**, reachable only over Electron IPC
(`chat:*` handlers). The gateway does not expose that surface at all. So a chat started in
the browser cannot appear in the desktop app's chat list today, by any route.

## 2. What shipped in the extension

Two things, both entirely within this repo:

- **Local persistence.** The conversation is stored in `browser.storage.local`
  (`src/shared/chat/library.ts` for the rules, `src/sidepanel/library-store.ts` for the
  storage call). Closing and reopening the panel resumes where you were; it survives a
  browser restart. Capped at 40 turns and 20k characters per turn so it cannot grow without
  limit or blow the storage quota.
- **A "New chat" control.** `clear()` existed on the hook from the first commit but was never
  wired to anything, so there was genuinely no way to start a fresh conversation. It now
  clears state _and_ storage — an e2e asserts the transcript does not come back on reopen.

**What this does not do:** it is extension-local. The desktop app knows nothing about these
conversations, and they do not appear in its chat list or its search.

## 3. What the gateway would need for real sync

Minimum surface, mirroring the existing model-management style (plain JSON, no auth, same
loopback binding):

```
GET    /v1/conversations                 -> { conversations: [{ id, title, updatedAt, messageCount }] }
POST   /v1/conversations                 { title? }        -> { id }
GET    /v1/conversations/:id             -> { id, title, messages: [{ role, content, createdAt }] }
POST   /v1/conversations/:id/messages    { role, content } -> { id }
PATCH  /v1/conversations/:id             { title }         -> { ok: true }
DELETE /v1/conversations/:id             -> { ok: true }
```

Design notes for whoever implements it:

- **Reuse the existing chat store.** These endpoints should be a thin HTTP projection of the
  same SQLite tables and the same functions the `chat:*` IPC handlers already call. A second
  storage path would drift from the app's own chat list, which is the whole point of doing
  this.
- **Keep `/v1/chat/completions` stateless.** Do not add an optional `conversation_id` that
  makes it persist as a side effect. Callers append explicitly. Anything else breaks the
  OpenAI-compatibility promise the gateway is built on.
- **Titles.** The desktop app already derives a title from the first turn; expose that rather
  than making every client invent its own.
- **This is a privacy escalation, and it is the important part.** The gateway currently sets
  `Access-Control-Allow-Origin: *` with no authentication (`model-server.ts:948`), so **any
  website you visit can already call it from page JavaScript.** Adding conversation
  endpoints under that policy would make every chat you have ever had in the desktop app
  readable by every page you load. That is a materially worse exposure than inference, which
  only wastes compute.

  So this cannot land as-is. Either:
  - restrict `ACAO` for the conversation routes to extension origins and require a token the
    desktop app issues, or
  - carry conversations over the **native-messaging channel** proposed for the vault in
    [VAULT_AUTOFILL.md](VAULT_AUTOFILL.md), which is already origin-bound to our extension ID.

  The second is less new surface, since that transport has to exist for the vault anyway.

## 4. Sequencing

1. Desktop: decide the auth story for the gateway. Nothing else should start before this.
2. Desktop: conversation endpoints (or native-messaging equivalents) over the existing store.
3. Extension: replace local storage with the remote store, keeping local as the offline
   fallback. The `PersistedConversation` shape already separates the transcript from its
   storage mechanism, so this is a swap behind `persistence.ts`, not a rewrite.
4. Extension: a chat list in the panel, once there is more than one conversation to list.
