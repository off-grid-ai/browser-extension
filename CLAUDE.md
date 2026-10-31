# Off Grid AI Browser Extension — agent guide

This repo follows the same working standard as
[`off-grid-ai/desktop`](https://github.com/off-grid-ai/desktop) and
[`off-grid-ai/mobile`](https://github.com/off-grid-ai/mobile). Where a rule is identical it is
restated here rather than linked, so this file is self-sufficient. Where the extension differs
(MV3 contexts, no bundled runtime, two browser targets) the difference is called out explicitly.

## What this is

A **thin client** for the desktop app's OpenAI-compatible gateway (`http://127.0.0.1:7878/v1`).
It runs no inference. It has no cloud service of its own. The default desktop address is
loopback; a user can save a LAN or Tailscale desktop address and grant optional host access.

Three contexts plus the toolbar icon, one rule each:

- **background service worker** — the ONLY component that touches the network. All gateway calls
  route through here.
- **content script** — extracts page text, fills forms, and draws the in-field vault icon.
  Injected on demand, never declared; registered for every page only after the user grants
  all-sites access. Never calls the gateway directly. It may ask the worker only the seven
  `inline.*` requests (`shared/inline/contracts.ts`), and the worker takes the site from the
  browser's record of the frame, never from the page. Anything the user reads or types in our
  in-page UI that the page must not have (the save-password card, the saved-logins picker and
  its search box) is drawn by an extension page framed in the shadow root (`src/offer`,
  `src/picker`, each with its own contract in `shared/inline/`), never by the content script,
  so the page can neither read it nor hear the keys typed into it.
- **side panel** — the chat surface. Talks to the worker over a long-lived port, because
  `sendMessage` cannot stream and a port tells the worker when the panel closed.
- **toolbar icon** — opens the panel directly, no popup in between. Chrome does it natively
  (`sidePanel.setPanelBehavior`); Firefox toggles the sidebar inside the click handler, because
  opening it needs a user-gesture context that a message round-trip loses
  (`src/background/action.ts`).

Breaking that split is a security regression, not a style preference: a content script runs in a
context the page can influence, so it must never hold a direct handle to the gateway.

## Stack

TypeScript, React 19, Tailwind v4, Vite, MV3 (Chrome + Firefox) via `webextension-polyfill`.
Vitest for unit/integration, Playwright for e2e against the built extension. Manifests are
generated per target from one source of truth in `scripts/build-manifest.mjs` — never hand-edit a
`dist/*/manifest.json`.

## Design — Off Grid brand, EXTENSION-first

The panel is not a desktop window. It is a ~400px surface someone opens for fifteen seconds.
It should feel calm, precise and alive in that time.

- **Density serves speed.** One primary action visible without scrolling. No boxes inside boxes.
- **Thin rows, not tall cards.** Lists (models, history, vault, servers) are compact rows: name + meta
  inline, badges inline, a trailing icon action. Never one fact per line with a button under each item.
- **Never block on the gateway.** Render the shell immediately; reachability and the model list
  stream in. A panel that shows only a spinner is a broken panel.
- **The new direction, from `@offgrid/operator-ui`** (wired in `src/sidepanel/index.css` and the
  panel root):
  - `extension/skin.css` re-renders the theme tokens: hairline layered borders, top-lit raised
    surfaces, a faint emerald light at the top of the panel, glowing primary actions, focus glow,
    softer radii, Geist for text and Geist Mono for labels, numbers and code.
  - `alive-semantic.css` (layer `base`, under `[data-og-alive]` on the panel root) gives every
    button, field, menu, dialog, tab panel, log and progress bar its motion. Extension classes
    and `ui/motion.css` still win.
  - `AliveProvider` drives settle pulses on `role="status"` lines and the busy signal from
    `aria-busy`.
  - Shared controls (`ui.tsx`, `PillTabs`, `Menu`, `IconButton`, `Banner`, `LiveDisclosure`)
    re-export `@offgrid/operator-ui/extension/*` with identical APIs.
- **Icons over labels:** any action with a clear glyph (stop, pause, continue, retry, copy, delete,
  edit, close, send, refresh, settings, add, more) is an `IconButton` with its label as
  `aria-label` and a tooltip. Words only when an icon would be ambiguous or for the one primary
  call to action.
- **Brand:** emerald is the only accent and the light source. Icons are
  `@phosphor-icons/react` only. No emojis in the UI.
- **Motion:** nothing pops. Screens push in opaque from the right; the active tab highlight
  glides; toggles spring and glow; menus open from their anchor with items in sequence; results
  settle. Always honour `prefers-reduced-motion`.
- **Content-script UI must not fight the host page.** Shadow DOM with adopted stylesheets, a
  `z-index` ceiling, no global CSS. The skin, alive layers and `AliveProvider` are for the side
  panel only and must never load in a content script.

## Conventions

- Verify with `npm run typecheck` before declaring done.
- **Reloading**: background worker changes need an extension reload (`chrome://extensions` →
  reload); content-script changes need a reload **and** a tab refresh; panel changes hot-reload.
  Forgetting the tab refresh is the single most common "my change did nothing" cause here.
- **Both targets, every time.** A change verified only in Chrome is unverified. Firefox MV3
  differs on service-worker lifetime, `browser.*` promises, and CSP. Run `npm run build` (both)
  and load both before calling a change done.
- Never commit `dist/`.

## Commit incrementally — never batch a session's work into one commit

A long agent session WILL hit a context/session limit; anything uncommitted is lost. Protect
progress by committing continuously, not at the end:

- **One logical change = one commit, landed as soon as it's green** (typecheck + its tests pass).
  Do NOT accumulate five unrelated edits and commit them together "later".
- **Commit the moment a unit is verified**, before starting the next one — so a cut-off at any
  point leaves every finished unit already saved.
- **Push regularly.** The pre-push gate (typecheck + tests + coverage ratchet) runs each time.
  Never `--no-verify`; if a hook is blocked by a genuine environment problem, fix the
  environment or use the documented workaround.
- **Small commits are the record** (merge, never squash), so each step stays reviewable and
  revertible. A giant end-of-session commit is a defect.

## Code hygiene (adopted)

The wednesday-solutions gold-standard hygiene applies, same as desktop:

1. **Prettier — repo-wide.** `.prettierrc.yaml` (`singleQuote`, `semi: false`, `printWidth: 100`,
   `trailingComma: none`). `eslintConfigPrettier` runs `prettier/prettier` as a lint rule so drift
   is caught. Re-run with `npm run format`.
2. **ESLint — gold-standard rules.** `eslint.config.mjs`, `goldStandardRatchet`: `curly: all`,
   `no-console: [allow error,warn]`, `no-else-return`, `no-empty`, `prefer-template`,
   `max-params: 3`, `complexity: 15`, `max-lines-per-function: 250`, `max-lines: 350`,
   `@typescript-eslint/no-shadow`.

   **Unlike desktop, these are `error` here, not `warn`.** Desktop ratchets at `warn` because it
   inherited god-files that exceed the caps. This repo is greenfield and has none, so the gate
   starts strict and stays strict. Tighten toward the gold `complexity: 5` as the code settles —
   never loosen to pass.

## Testing — test every approved behavior change in the same pass

When iterating (a request, a fix, a tweak the user just confirmed), add a test that captures that
specific behavior **as part of the same change** — a regression test that would fail before and
pass after. Bug fixes get the exact broken case; new branches get one case each; contract changes
get a guard. Do not defer tests to "later" or a separate commit. Err toward MORE tests, not fewer.

- **Coverage bar — 85% on every metric** (statements, branches, functions, lines), enforced by
  `npm run test:coverage` on pre-push and in CI. Unlike desktop, this repo starts AT the standard
  rather than ratcheting up to it: it is greenfield and mostly pure logic, so there is no legacy
  excuse. The floor only rises. **Never lower a threshold to make a push pass.**
- **Keep logic pure and extension-free so it's testable.** Anything importing `browser`/`chrome`
  cannot be unit-tested in-process — `webextension-polyfill` throws `This script should only be
loaded in a browser extension` on load, so vitest cannot even import the module. This bites in
  a non-obvious place: a pure reducer sitting in the same file as a hook that imports the
  polyfill is untestable. Split it (`sidepanel/chat-state.ts` vs `sidepanel/useChat.ts`). Pull the decision out: SSE frame parsing, page-text
  extraction, request shaping, error classification, retry/backoff policy, and model-list
  normalization are all plain functions in `src/shared/**` with no extension imports. The shells
  that call `browser.*` stay dumb — wire only, no branching logic — and are excluded from
  coverage in `vitest.config.ts`.
- **Integration tests over mocks.** Run the real implementation against real collaborators where
  feasible: a real `fetch` against a local `http.createServer` stub that speaks actual SSE beats a
  mocked `fetch` returning a fake chunk sequence. Mock only at true boundaries you cannot run
  in-process. A mock that stands in for your own logic hides the thing under test and lets it rot
  green.
- **Gateway contract guards.** The gateway is a separate repo that can change under us. Assert the
  request/response shapes we depend on (`/v1/models`, `/v1/chat/completions` SSE framing,
  `[DONE]` sentinel, error envelopes) in dedicated tests so a desktop-side change surfaces here as
  a red test rather than a silent runtime break.
- **Tests guard the architecture too.** Prove the seam: exercise the gateway client through a
  second/fake transport so a test fails the moment a caller branches on a concrete type. Guard
  DRY: import the single source of truth into the test rather than re-hardcoding the value the
  code defines.
- **Manifest tests.** `scripts/build-manifest.mjs` output is asserted for both targets — that
  `host_permissions` stays loopback-only, that no `<all_urls>` creeps in, and that the Chrome and
  Firefox manifests stay in sync on everything except their documented differences. This is the
  privacy claim in the README, enforced.
- **E2E** — Playwright loads the BUILT extension in a real browser (`npm run test:e2e`) against a
  stub gateway. Assert new surfaces render. Screenshot key states into `e2e/screenshots/` and
  embed them in the PR.
- Before declaring a change done: `npm run typecheck && npm test`. When you touched logic, run
  `npm run test:coverage` and keep every metric at or above 85.

## E2E — synthetic data only

E2E runs against a **stub gateway** (`e2e/fixtures/gateway.ts`), never your real desktop app, and
on synthetic pages served from `e2e/fixtures/pages/`. Never point a capture run at a real profile,
a real browsing session, or a real site with your own data on screen. Screenshots land in PRs and
the public showcase — anything in them must be demo data.

The stub also makes the failure paths testable: gateway down, no model activated, mid-stream
disconnect, malformed SSE. Cover those, not just the happy path.

## Pull requests — required evidence

Every PR body must include:

- **Screenshots** — at minimum one before/after per changed surface, captured via
  `page.screenshot()` into `e2e/screenshots/`. **Both browsers** when the change touches anything
  manifest-, CSP-, or worker-lifetime-related.
- **Video** when the change involves interaction or animation — 15-30 seconds of the golden path.
- **Test output** — the relevant lines from `npm test` and `npm run test:e2e`.

**Screenshot validation is mandatory.** Before embedding a screenshot, read the image and confirm
it shows what the caption claims. A screenshot that quietly disproves the fix is worse than none.

Without evidence the PR is not ready to merge.

## Reuse before building — check the inventory FIRST

A hard rule, not a preference. Before writing ANY new component, hook, or service, `grep -rn` the
existing inventory (`src/sidepanel/`, `src/ui/`, `src/shared/`) for something that already does it,
and reuse it. If something close exists, **extend it with a prop** — never fork a parallel copy.
Two surfaces showing the same kind of thing MUST use the same component. Only build new when
nothing fits, and say why.

This extends across repos: check whether `@offgrid/design` or the desktop repo already solves it
before writing a third implementation of a model picker or a streaming-text renderer.

## Architecture & abstractions (SOLID)

Design to abstractions, not concrete types. **Before every code edit, stop and ask three
questions — out loud, in the response:**

1. **Is there enough here to abstract?** Two or more concrete cases handled by the same caller
   means there's a seam. One case used once is not — don't abstract speculatively (YAGNI).
2. **Can we apply SOLID here?** Does one thing own one responsibility, and do callers depend on an
   interface rather than the concretes? A `kind === 'x'` / `instanceof` / per-type `switch` in a
   caller is the tell that the decision belongs behind a service.
3. **Are we actually using it?** A mapping or rule is defined ONCE. If the same check appears in
   both the worker and the panel, that's duplication — collapse it to a single source of truth in
   `shared/` and have both call it.

If the answer to 1 is "no", say so and write the simple version.

Extension-specific: the **transport** behind the gateway client is an abstraction. Today there is
one implementation (`fetch` to loopback). Tests supply a second. That is the seam that keeps a
future in-browser WebGPU fallback from requiring a rewrite — but do not build that fallback until
it is asked for.

## Security — the rules that are not negotiable

- **Local by default.** Required `host_permissions` stay loopback-only. Custom desktop addresses
  use optional host access granted when the user saves the address. The desktop bridge admits only
  loopback, LAN and Tailscale peers and keeps native pairing confirmation and sealed messages.
- **No remote code.** No CDN scripts, no `eval`, no `new Function`, no remotely-fetched config.
  MV3 forbids it and so do we.
- **Content scripts never hold credentials or a network handle.** Everything goes through the
  worker.
- **Never log page content.** `console.log` of extracted text leaks a user's page into the
  devtools of any support session. `no-console` (allowing `error`/`warn`) is on for this reason.
- **Least privilege.** Every permission added to the manifest needs a one-line justification in
  the PR body. `activeTab` over `tabs`, always.

## Copy & content standards

UI strings, docs, and marketing copy follow the brand voice (`mobile/docs/brand_tone_voice.md`).
Easy-to-miss rules: proof-first ("under a megabyte", not "lightweight"); privacy as mechanism
("host_permissions is loopback-only", not "we respect your privacy"); no em dashes (use " - "),
no curly quotes, no exclamation marks; banned words (revolutionary, seamless, empower, leverage,
robust, comprehensive, crucial, delve, tapestry, testament, foster, showcase, enhance) and
AI-slop phrases ("serves as", "stands as", "it's not X, it's Y"). No emojis in UI.
