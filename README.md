<p align="center">
  <img src="public/icons/mark-128.png" width="112" alt="Off Grid AI" />
</p>

<h1 align="center">Off Grid AI — Browser Extension</h1>

<p align="center">
  <strong>Your on-device models, in every tab. No cloud, no accounts, no API keys.</strong>
</p>

<p align="center">
  Summarize, rewrite, translate, and ask questions about the page you're on — answered by a
  model running on your own machine, through the Off Grid AI Desktop gateway. The page never
  leaves your device.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="https://github.com/off-grid-ai/desktop">Desktop</a> ·
  <a href="https://getoffgridai.co">getoffgridai.co</a>
</p>

<p align="center">
  <img alt="browser" src="https://img.shields.io/badge/Chrome-MV3-black" />
  <img alt="browser" src="https://img.shields.io/badge/Firefox-MV3-black" />
  <img alt="license" src="https://img.shields.io/badge/license-AGPL--3.0-blue" />
  <img alt="local" src="https://img.shields.io/badge/100%25-on--device-34D399" />
</p>

<p align="center">
  <img alt="coverage statements 98%" src="https://img.shields.io/badge/coverage%3A%20statements-98%25-34D399" />
  <img alt="coverage branches 94%" src="https://img.shields.io/badge/branches-94%25-34D399" />
  <img alt="coverage functions 100%" src="https://img.shields.io/badge/functions-100%25-34D399" />
  <img alt="coverage lines 98%" src="https://img.shields.io/badge/lines-98%25-34D399" />
</p>

<!-- Coverage measured by `npm run test:coverage` over the testable surface (242 tests).
     The floor (85/85/85/85) is enforced on pre-push AND in CI (.github/workflows/ci.yml).
     Refresh these when the number moves — coverage only ever climbs. -->

<p align="center">
  <strong><a href="https://github.com/off-grid-ai/desktop">Off Grid AI Desktop</a></strong> — the runtime this extension talks to &nbsp;·&nbsp;
  <strong><a href="https://github.com/off-grid-ai/mobile">Off Grid AI Mobile</a></strong> — the same on-device AI, on your phone
</p>

---

## What it is

A browser extension that puts your **local** models one keystroke away from whatever you're
reading. It runs no inference itself — it is a thin, privacy-preserving client for the
OpenAI-compatible gateway that [Off Grid AI Desktop](https://github.com/off-grid-ai/desktop)
already serves at `http://127.0.0.1:7878/v1`.

That split is the point. The desktop app owns the models, the weights, and the hardware
acceleration; the extension owns the page. Nothing routes through a server we own, there is no
account. The default desktop address is loopback. You can select a desktop on your LAN or
Tailscale network in Settings > General > Connection.

- **No model weights in the extension.** The desktop supplies the models.
- **Every modality the desktop has** — text, vision, and speech arrive for free as the gateway
  gains them.
- **Local access by default.** Required gateway permissions cover loopback. Saving another
  desktop address requests optional browser access to that host.

For a remote desktop, enter its IP address or machine name, with an optional port, and select
Save address. For example, `100.100.12.42:7878`. Connect both computers to the same private
network, then open Settings > Desktop and pair. Confirm the matching words on that desktop.
The remote desktop needs the bridge update that accepts private peers. Changing the route to
the same desktop keeps its existing pairing keys. Another desktop requires its own pairing.
Text settings can be read remotely, but must be changed in the desktop app.

## How it works

```
┌──────────────┐    page text     ┌──────────────┐   POST /v1/chat/completions
│  content     │ ───────────────► │  background  │ ─────────────────────────────►
│  script      │  (injected on    │  service     │      127.0.0.1:7878
│  (per tab)   │   demand only)   │  worker      │ ◄─────────────────────────────
└──────────────┘                  └──────────────┘         SSE stream
                                    ▲        ▲
                     runtime port    │        │  captureVisibleTab
                    (streamed) ──────┘        └────── (activeTab only)
                          │
                 ┌──────────────┐
                 │ side panel   │  <- opened by the toolbar icon
                 │   (chat)     │
                 └──────────────┘
```

The **background service worker** is the only component that touches the network. The panel
and content scripts reach it over runtime messaging, so page context never gets a
direct handle on the gateway.

Chat uses a **long-lived port** rather than request/response, for two reasons: `sendMessage`
cannot deliver tokens as they arrive, and a port tells the worker when the panel closes — so
closing the panel aborts the generation instead of streaming into nothing.

**The desktop app must be running.** If the gateway isn't reachable the extension says so and
links to the download — it does not silently fall back to a hosted model, because there isn't
one.

## Features

- **Chat in a side panel** — persists across navigation, streams token by token, with Stop to
  cancel mid-generation. The release target is Chrome. Firefox builds are available for development; release verification is pending.
- **Ask about this page** - readable text from the current tab goes with your question when
  site access permits it. Navigation, headers, footers and forms are stripped first.
- **Ask about a screenshot** — attach a capture of the visible tab and ask a vision model about
  it. Downscaled and re-encoded to fit the request.
- **Model picker** — lists whatever you have installed via `GET /v1/models` and lets you switch
  per-request without leaving the browser.
- **Conversations persist** — the transcript survives closing the panel and restarting the
  browser, and **New chat** starts a fresh one. Stored locally; see the note below.
- **Honest failure states** — desktop not running, no model activated, something else on the
  port, stream cut mid-reply. Each says what happened and what to do, and a cut stream keeps
  the text that already arrived.

Screenshot attachment appears **only when the active model can read images** — the gateway
advertises this via the `kind` field on `/v1/models`, so a text-only model never offers a
control that would fail.

Chats are stored locally in the extension. Pair with a compatible desktop to sync chats in
both directions over the encrypted link. Each browser tab has its own chat. See
[docs/SYNC_BRIDGE.md](docs/SYNC_BRIDGE.md) for pairing and the desktop requirements.

**Agent mode** can use the paired desktop's tools and run browser tasks in the chat's tab.
Without a paired Pro desktop, the extension uses its own page tools.

**Vault support** uses the paired Pro desktop's vault. You can search saved logins, fill them
from the panel or the key icon in a sign-in field, and generate passwords for sign-up forms.
The desktop must be unlocked before it releases a login. See
[docs/AUTOFILL_CORNER_CASES.md](docs/AUTOFILL_CORNER_CASES.md) for supported cases and limits.

## Install

The extension is not yet on the Chrome Web Store or AMO. Load it unpacked:

**Chrome / Edge / Brave / Arc**

```bash
npm run build:chrome        # → dist/chrome
```

Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select
`dist/chrome`.

**Firefox (development only; not release verified)**

```bash
npm run build:firefox       # → dist/firefox
```

Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select
`dist/firefox/manifest.json`.

You also need [Off Grid AI Desktop](https://github.com/off-grid-ai/desktop/releases/latest)
running with at least one model activated. Confirm the gateway is up:

```bash
curl http://127.0.0.1:7878/v1/models
```

For package preparation and manual release checks, see [docs/RELEASE.md](docs/RELEASE.md).

## Build from source

```bash
git clone https://github.com/off-grid-ai/browser-extension.git
cd browser-extension
npm install

npm run dev              # watch build against dist/chrome
npm run build            # both targets
npm run typecheck        # tsc --noEmit
npm test                 # vitest
npm run test:coverage    # vitest + the 85% floor
npm run test:e2e         # Playwright, loads the built extension in a real browser
npm run depcruise        # import-graph boundaries
```

The e2e needs a browser: `npx playwright install chromium`. It uses the full Chromium build,
not `chrome-headless-shell`, which does not support MV3 extensions.

Requires Node 20+. `npm install` wires the repo's git hooks (`scripts/hooks`), so pushes run
typecheck + the coverage gate locally — see [CLAUDE.md](CLAUDE.md).

Stack: TypeScript + React 19 + Tailwind v4 on Vite, MV3 for both targets via
`webextension-polyfill`. Manifests are generated per target by
`scripts/build-manifest.mjs` from one source of truth.

## Architecture

```
src/
  background/     service worker — the ONLY network caller
    transport.ts    the one real Transport: fetch to the selected desktop, streamed
    tab-access.ts   page text + screenshot capture under activeTab
  content/        per-tab script, injected on demand — page text extraction
  sidepanel/      the chat surface
    chat-state.ts   pure transcript reducer (unit tested)
    useChat.ts      port wiring (a shell)
  ui/             shared components, plus the design tokens
  shared/
    gateway/      OpenAI-compatible client: transport seam, SSE parsing, error classification
    messaging/    validated contracts — one-shot requests and the streaming port protocol
    chat/         prompt shaping, history bounding, untrusted-content delimiting, persistence
    extract/      page → text, pure over a Document
    screenshot/   image validation and downscale policy
```

Design tokens are **vendored** from `@offgrid/design` into `src/ui/tokens.css`, because this
repo cannot resolve the desktop workspace package. That file is a copy, not the source of
truth — re-copy it when the tokens change rather than editing values here. The Tailwind v4
`@theme` mapping in `src/ui/theme.css` reads the same `--og-rgb-*` channels the desktop v3
preset does, so the two stay visually identical.

The rule that keeps this testable: **pure logic never imports `browser`/`chrome`.**
`webextension-polyfill` throws on load outside an extension, so a module that imports it
cannot be unit tested at all. SSE parsing, page extraction, prompt shaping, image policy,
error classification, and the chat reducer are therefore plain functions with no extension
APIs. The thin shells that do touch `browser.*` are excluded from coverage and covered by the
Playwright e2e instead. See [CLAUDE.md](CLAUDE.md#testing).

Two boundaries are enforced mechanically rather than by review: nothing outside the worker may
import the gateway client (eslint `no-restricted-imports` plus a dependency-cruiser rule), and
the generated manifests are asserted loopback-only on every push
(`scripts/verify-manifest-permissions.mjs`).

## Privacy

Page content goes to the desktop address selected in Settings. That desktop's selected model
determines whether inference runs there or on a remote model server. There is no telemetry,
analytics, or account. Required `host_permissions` remain loopback-only; optional access to a
custom desktop is requested when you save its address.

The extension requests `activeTab` (page text from the tab you act on) and `storage` (your
settings, locally). All-sites access is optional for browser tasks and automatic vault fills. In
Chrome it also requests `debugger`: when Off Grid AI Desktop runs a web task in your browser, it
drives that task's tab through Chrome's debugger, for real clicks and typing, screenshots of a tab
in the background, cross-origin frames and file uploads. Chrome shows "started debugging this
browser" while a task tab is attached, and Cancel on that bar stops it. Firefox has no debugger
API, so tasks there use the page itself. History, cookies, and downloads access are not requested.

## Contributing

Read [CLAUDE.md](CLAUDE.md) first — it is the working standard for this repo (commit
granularity, the coverage floor, the reuse rule, the abstraction questions). PRs need
screenshots and test output in the body; the checklist is in
[.github/pull_request_template.md](.github/pull_request_template.md).

## License

[AGPL-3.0-only](LICENSE). © Off Grid AI / Wednesday Solutions, Inc.
