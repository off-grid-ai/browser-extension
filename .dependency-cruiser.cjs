// Architecture-boundary gate. Walks the import graph and fails on a forbidden edge.
// Runs in CI (`npm run depcruise`) — graph-only, so it is fast enough to BLOCK.
//
// The edges here are security boundaries, not style preferences. See CLAUDE.md
// "Security — the rules that are not negotiable".

module.exports = {
  forbidden: [
    {
      name: 'no-production-test-fixtures',
      severity: 'error',
      comment:
        'The browser delegates vault operations to Desktop. Synthetic Desktop implementations ' +
        'belong only to tests and must not enter a production dependency graph.',
      from: { path: '^src/', pathNot: ['\\.test\\.tsx?$'] },
      to: { path: '^integration-tests/fixtures/' }
    },
    {
      name: 'no-gateway-outside-background',
      severity: 'error',
      comment:
        'Only the background service worker may reach the gateway. A content script runs in a ' +
        'context the host page can influence, and the popup/options should not hold a network ' +
        'handle either. Send a runtime message (src/shared/messaging) and let the worker call out.',
      from: { path: '^src/(content|popup|options)/' },
      to: { path: '^src/shared/gateway/' }
    },
    {
      name: 'no-extension-api-in-pure-logic',
      severity: 'error',
      comment:
        'src/shared/** (except platform/) must stay free of extension APIs so it can be unit ' +
        'tested in-process. If you need browser.*, put the call in src/shared/platform/ and keep ' +
        'the decision here. See CLAUDE.md "Keep logic pure and extension-free".',
      from: { path: '^src/shared/(?!platform/)' },
      to: { path: 'webextension-polyfill|^src/shared/platform/' }
    },
    {
      name: 'no-content-importing-ui',
      severity: 'error',
      comment:
        'The content script is injected into arbitrary pages; pulling in the popup React tree ' +
        'would bloat the injected bundle and leak our UI into the host document.',
      from: { path: '^src/content/' },
      to: { path: '^src/(popup|options)/' }
    },
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular imports break tree-shaking and make the worker bundle non-deterministic.',
      from: {},
      to: { circular: true }
    },
    {
      name: 'no-orphans',
      severity: 'warn',
      comment: 'An unreachable module is either dead code or a missing wire-up.',
      from: {
        orphan: true,
        pathNot: [
          '^src/(background/index|content/index|sidepanel/main|permissions/main)\\.tsx?$',
          '\\.d\\.ts$',
          '(^|/)\\.[^/]+\\.(js|cjs|mjs|ts)$'
        ]
      },
      to: {}
    }
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(\\.test\\.tsx?$)|(^e2e/)|(^dist/)' },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      extensions: ['.ts', '.tsx', '.js', '.jsx']
    },
    reporterOptions: {
      text: { highlightFocused: true }
    }
  }
}
