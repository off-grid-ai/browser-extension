import { resolve } from 'path'
import { SIBLING_ALIASES, SIBLING_DEDUPE } from './vite.siblings'
import { defineConfig } from 'vitest/config'

// Unit + integration tests (fast, deterministic). The Playwright e2e loads the BUILT
// extension in a real browser and lives in e2e/ — it runs via `npm run test:e2e`, NOT here.
//
// Coverage (npm run test:coverage) gates the TESTABLE surface: the pure, extension-API-free
// logic this codebase deliberately extracts so it can be exercised in-process (see CLAUDE.md
// "Keep logic pure and extension-free"). The `browser.*` shells are excluded because they
// can't be unit-tested directly — cover the logic you pulled out of them.
//
// The 85% floor is enforced here and on pre-push. Unlike desktop (which ratchets UP to 85
// from a legacy baseline), this repo is greenfield and starts AT the standard. `include`
// means a new pure module with no test drags the number down, so untested logic cannot
// sneak in. The floor only ever rises — never lower it to make a push pass.
export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
      '@shared': resolve(__dirname, 'src/shared'),
      ...SIBLING_ALIASES
    },
    dedupe: SIBLING_DEDUPE
  },
  test: {
    // .ts = pure logic + integration tests (node env, the default). .tsx = React component
    // render tests, which opt into jsdom per-file via `// @vitest-environment jsdom` so the
    // default suite stays node-fast.
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'integration-tests/**/*.test.ts'],
    exclude: ['e2e/**', 'node_modules/**', 'dist/**'],
    // Integration tests stand up a real local http server to speak actual SSE; 15s is
    // generous headroom under CI load without masking a genuine hang.
    testTimeout: 15000,
    clearMocks: true,
    // CSS is stubbed to '' in tests by default, `?raw` included. The in-page UI reads its
    // colour tokens from tokens.css as text (shared/inline/tokens.ts), so that file is real.
    css: { include: [/ui\/tokens\.css/] },
    coverage: {
      provider: 'v8',
      // An explicit `include` of the LOGIC surface => every logic file is in the
      // denominator whether or not a test imports it, so untested modules show as 0% and
      // are VISIBLE. Without this, an unimported module simply vanishes from the report
      // and flatters the percentage.
      // .ts only. UI (.tsx) is deliberately NOT in the denominator — this repo covers
      // rendered surfaces via the Playwright e2e tour on the BUILT extension, the same
      // split the desktop repo uses. A popup component asserted in jsdom proves far less
      // than one driven in a real browser with a real manifest and a real worker behind
      // it. Render tests are still welcome (`// @vitest-environment jsdom`); they just
      // aren't what the gate measures.
      include: ['src/**/*.ts'],
      // text-summary is the console line, json-summary powers the README badges.
      reporter: ['text', 'text-summary', 'json-summary', 'json'],
      // Excludes: extension-API / DOM-mount shells that CANNOT be covered in-process.
      // Each is deliberately kept dumb (wire only, no branching logic) and is covered by
      // the Playwright e2e instead. If one of these grows a decision, that decision moves
      // to src/shared/** and gets a unit test — do NOT widen this list to hide logic.
      exclude: [
        '**/*.test.ts',
        '**/*.test.tsx',
        // UI (.tsx) is out of the denominator, as `include` above says. Without this, the report
        // still counted every .tsx a render test mounted, so a new render test lowered the score.
        'src/**/*.tsx',
        '**/__tests__/**',
        '**/*.d.ts',
        // MV3 context entry points: register listeners. No logic.
        'src/background/index.ts',
        'src/content/index.ts',
        'src/content/inline.ts',
        'src/content/inline-view.ts',
        'src/content/inline-suggest.ts',
        'src/content/inline-suggest-view.ts',
        'src/content/agent-pointer.ts',
        // The save offer card's frame page: renders offerBody and asks the worker.
        'src/offer/main.ts',
        'src/frames/channel.ts',
        // browser.* shells. Their decisions live in shared/ and ARE measured:
        // transport satisfies the Transport seam (a second impl is in the tests),
        // tab-access defers to shared/extract + shared/screenshot,
        // useChat wires a port to the reducer in chat-state.ts.
        'src/background/transport.ts',
        'src/background/requests.ts',
        'src/background/agent.ts',
        'src/background/tool-support.ts',
        'src/background/desktop.ts',
        'src/background/vault.ts',
        'src/background/chats.ts',
        'src/background/shortcuts.ts',
        'src/background/action.ts',
        'src/background/panel.ts',
        'src/background/inline.ts',
        'src/background/inline-register.ts',
        'src/background/browser-tasks.ts',
        'src/background/tab-access.ts',
        'src/sidepanel/useChat.ts',
        'src/sidepanel/useActiveTab.ts',
        'src/sidepanel/library-store.ts',
        'src/sidepanel/rpc.ts',
        'src/sidepanel/usePrefs.ts',
        'src/sidepanel/useSpeech.ts',
        'src/sidepanel/useRecorder.ts',
        'src/sidepanel/useGateway.ts',
        'src/sidepanel/useSubmit.ts',
        'src/sidepanel/useSiteAccess.ts',
        'src/sidepanel/useNotice.ts',
        'src/sidepanel/usePendingPrompt.ts',
        'src/sidepanel/usePanelRoute.ts',
        'src/sidepanel/closePanel.ts',
        'src/ui/applyTheme.ts',
        'src/permissions/**',
        // Scribe's shells: they wire browser.*, the page's events and React to the decisions in
        // src/shared/writing/**, which ARE measured (state, badge, mirror, fields, offsets,
        // geometry, contracts, desktop calls). src/content/scribe-fields.ts is tested directly.
        'src/background/scribe.ts',
        'src/background/scribe-check.ts',
        'src/content/scribe.ts',
        'src/content/scribe-actions.ts',
        'src/content/scribe-badge.ts',
        'src/content/scribe-rewrite.ts',
        'src/content/scribe-context.ts',
        'src/content/scribe-loader.ts',
        'src/content/scribe-dom.ts',
        'src/content/scribe-chip.ts',
        'src/content/scribe-selection.ts',
        'src/content/scribe-entry.ts',
        'src/content/press-guard.ts',
        'src/scribe-access/**',
        'src/sidepanel/writing/useWriting.ts',
        'src/sidepanel/writing/useWritingReview.ts',
        'src/sidepanel/writing/useRewrites.ts',
        // Thin `browser.*` wrappers — storage/runtime/tabs adapters. The policy they
        // enforce lives in shared/ and IS measured.
        'src/shared/platform/**'
      ],
      thresholds: {
        // 85% uniform — the org standard stated in CLAUDE.md, matching desktop's floor.
        // Greenfield repo, mostly pure logic: there is no legacy excuse for starting lower.
        statements: 85,
        branches: 85,
        functions: 85,
        lines: 85
      }
    }
  }
})
