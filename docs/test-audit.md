# Test audit: browser extension

Ali: "i want proper non mockist tests", "Every test, all repos".

**Result:** no test mocks our own modules. The guard allow-list is empty.

## The rule

A test runs our code for real. It fakes only what is outside the extension:

- the browser: `webextension-polyfill`, Chrome's debugger, IndexedDB, the DOM
- the desktop: the real bridge service on a local HTTP server, with its sealed live socket
- the network and the clock

A test may not `vi.mock` or `vi.doMock` our own modules, or spy on them to force a result. Our
modules are a relative path, `@/…` or `@shared/…`.

## The guard

`eslint.config.mjs`, rule "no mocks of our own modules". It fails any `vi.mock` or `vi.doMock`
of a relative, `@/` or `@shared/` path in a test file. `MOCKS_OWN_MODULE_ALLOWED` held the 11
files from before the rule. It is now empty, and it may only shrink.

## Shared fakes

All are in `integration-tests/fixtures/browser/`:

- **`panel-browser.ts`**: the browser in memory, with one instance per test file. It covers
  storage with `onChanged`, `runtime.sendMessage` (which plays the worker), chat ports, tabs,
  `tabs.sendMessage` (which plays a page's content script), permissions, scripting, alarms and
  windows.
- **`worker-desktop.ts`**:
  - `startDesktop`: the real bridge service on 127.0.0.1. The test gives it the desktop's data.
  - `startLiveDesktop`: the stub desktop with its live socket.
  - `memoryIndexedDB`: the bridge identity store.
- **`chrome-debugger.ts`**: `chrome.debugger`. It can refuse an attach, keeps every command sent,
  and fires events.

The worker tests pair the way a person pairs: the real desktop link pairs, and the desktop approves.

## What changed, per file

| File                                          | Removed                                                   | Runs for real now                                                                                                                                                         |
| --------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/sidepanel/HistoryDrawer.test.tsx`        | `./rpc` and a test-only `requestPage` prop                | rpc and the page shaper; a malformed reply reads as offline                                                                                                               |
| `src/shared/desktop/bridge-link.test.ts`      | 2 spies on the fake desktop's data                        | the desktop's state changes as a desktop update would                                                                                                                     |
| `src/sidepanel/DesktopOffline.test.tsx`       | `./closePanel`                                            | `closePanel` closes the side panel                                                                                                                                        |
| `src/sidepanel/ComposerAuthority.test.tsx`    | `./rpc`, `./useRecorder`                                  | rpc and the recorder                                                                                                                                                      |
| `src/sidepanel/useSubmit.test.tsx`            | `./rpc`                                                   | the chat hook, rpc and the library store                                                                                                                                  |
| `src/sidepanel/ModelAuthority.test.tsx`       | `./rpc`                                                   | rpc                                                                                                                                                                       |
| `src/sidepanel/SettingsAuthority.test.tsx`    | `./rpc`, `./BrowserTasksRow`                              | rpc and the browser-tasks row                                                                                                                                             |
| `src/sidepanel/useChat-library.test.tsx`      | `./useActiveTab`, `./library-store`                       | the worker's request handler, chat cache and desktop link, against a paired desktop                                                                                       |
| `src/sidepanel/vault/VaultTransfer.test.tsx`  | `../rpc`, `../closePanel`                                 | the vault call and rpc                                                                                                                                                    |
| `src/background/chats.test.ts`                | `./desktop`                                               | the worker's chat cache, on its real desktop link                                                                                                                         |
| `integration-tests/browser-chat-gate.test.ts` | `./desktop`, `./browser-tasks`, `./task-tab`              | a Free desktop blocks a browser chat. A desktop that can chat changes the result, so the test proves the gate.                                                            |
| `src/background/browser-tasks.test.ts`        | `./desktop`, `./transport`, a spy on `createDebuggerTabs` | a desktop drives a tab over the live socket; the worker clears other extensions' frames with its own id, and passes on only its own frames                                |
| `src/background/agent.test.ts`                | `./desktop`, `./browser-tasks`, `./task-tab`, 7 spies     | browser chats against a desktop that scripts its chat answers. Tab offers, frame watching, page release and run addresses are read from the real modules and the browser. |

## Spies that stay (all on fakes or the DOM)

- **`src/shared/bridge/socket-client.test.ts`**: spies on the recording tab driver, which is the
  test's own fake browser.
- **`src/shared/autofill/fields.test.ts`**: `getBoundingClientRect` on a DOM input.
- **`integration-tests/desktop-stub-shapes.test.ts`**: fails the stub desktop's chat store once,
  as a disk failure would.
- **`integration-tests/fixtures/desktop/stub-chats.test.ts`**: counts writes to the in-memory store
  that the stub desktop's own test uses.

## Findings

None of these needed a source fix. One harness finding: a `requestPage` prop on `HistoryDrawer`
existed only for the test. It is gone.
