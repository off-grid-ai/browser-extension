import js from '@eslint/js'
import tsParser from '@typescript-eslint/parser'
import tsPlugin from '@typescript-eslint/eslint-plugin'
import eslintPluginReactHooks from 'eslint-plugin-react-hooks'
import eslintPluginPrettier from 'eslint-plugin-prettier'
import eslintConfigPrettier from 'eslint-config-prettier'

// The wednesday-solutions gold-standard rules.
//
// These are `error` here, NOT `warn`. The desktop repo runs the same list at `warn`
// because it inherited god-files (MemoryChat ~2.6k lines, ipc.ts ~1.7k) that blow past the
// structural caps, so a hard gate there would be unpushable. This repo is greenfield and
// has no such debt — the gate starts strict and stays strict.
//
// Tighten toward the gold `complexity: 5` as the code settles. Never loosen to pass: if a
// function trips max-lines-per-function or complexity, split it. That is the rule working.
const goldStandard = {
  name: 'wednesday gold-standard',
  files: ['src/**/*.{ts,tsx}'],
  ignores: ['**/*.test.{ts,tsx}', '**/__tests__/**', '**/*.d.ts'],
  plugins: { '@typescript-eslint': tsPlugin },
  rules: {
    curly: ['error', 'all'],
    'no-else-return': 'error',
    'no-empty': 'error',
    'prefer-template': 'error',
    // Page content must never reach a log. See CLAUDE.md "Security".
    'no-console': ['error', { allow: ['error', 'warn'] }],
    'max-params': ['error', 3],
    complexity: ['error', 15],
    'max-lines-per-function': ['error', 250],
    'max-lines': ['error', 350],
    '@typescript-eslint/no-shadow': 'error'
  }
}

// Security boundary, enforced at the lint layer as well as the import-graph layer
// (.dependency-cruiser.cjs). A content script runs in a context the host page can
// influence; giving it a direct handle to the gateway would hand page-adjacent code a
// network capability. Everything goes through the background worker.
const contextBoundaries = {
  name: 'MV3 context boundaries',
  files: ['src/content/**/*.{ts,tsx}', 'src/popup/**/*.{ts,tsx}', 'src/options/**/*.{ts,tsx}'],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: ['**/shared/gateway/**', '@shared/gateway/**'],
            message:
              'Only the background worker may talk to the gateway. Send a runtime message instead (src/shared/messaging).'
          }
        ]
      }
    ],
    'no-restricted-globals': [
      'error',
      { name: 'fetch', message: 'Network access belongs in the background worker only.' }
    ]
  }
}

const intentionalUnusedParameters = {
  name: 'intentional unused parameters',
  files: ['**/*.{ts,tsx}'],
  plugins: { '@typescript-eslint': tsPlugin },
  rules: {
    '@typescript-eslint/no-unused-vars': [
      'error',
      {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
        destructuredArrayIgnorePattern: '^_'
      }
    ]
  }
}

// Tests fake only what is outside the extension: the browser (webextension-polyfill), the
// network, the clock. Our own modules run for real, so a test cannot mock one of them.
// The allow-list is the debt that predates this rule; it only shrinks.
// A relative path, '@/…' or '@shared/…'. esquery regexes cannot hold '/', so \W stands for it.
const OWN_MODULE = String.raw`^(\.|@\W|@shared\W)`
const MOCKS_OWN_MODULE_ALLOWED = [
  'integration-tests/browser-chat-gate.test.ts',
  'src/background/agent.test.ts',
  'src/background/browser-tasks.test.ts',
  'src/background/chats.test.ts',
  'src/sidepanel/ComposerAuthority.test.tsx',
  'src/sidepanel/DesktopOffline.test.tsx',
  'src/sidepanel/ModelAuthority.test.tsx',
  'src/sidepanel/SettingsAuthority.test.tsx',
  'src/sidepanel/useChat-library.test.tsx',
  'src/sidepanel/useSubmit.test.tsx',
  'src/sidepanel/vault/VaultTransfer.test.tsx'
]
const noMocksOfOurCode = {
  name: 'no mocks of our own modules',
  files: ['**/*.test.{ts,tsx}', 'integration-tests/**/*.{ts,tsx}'],
  ignores: MOCKS_OWN_MODULE_ALLOWED,
  rules: {
    'no-restricted-syntax': [
      'error',
      {
        selector: `CallExpression[callee.object.name='vi'][callee.property.name=/^(mock|doMock)$/] > Literal.arguments:first-child[value=/${OWN_MODULE}/]`,
        message:
          'Do not mock our own modules. Fake the boundary instead (webextension-polyfill, the network, the clock) and let our code run.'
      }
    ]
  }
}

export default [
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**', 'playwright-report/**'] },
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsParser,
      parserOptions: { ecmaVersion: 'latest', sourceType: 'module', ecmaFeatures: { jsx: true } }
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
      'react-hooks': eslintPluginReactHooks,
      prettier: eslintPluginPrettier
    },
    rules: {
      ...tsPlugin.configs.recommended.rules,
      ...eslintPluginReactHooks.configs.recommended.rules,
      'prettier/prettier': 'error',
      // TypeScript already resolves every identifier against lib.dom/lib.es and the
      // @types packages, and it does it correctly. eslint's no-undef has no type
      // information, so on a .ts file it only ever produces false positives on real
      // globals (AbortSignal, document, __dirname). Off for TS, ON for plain JS below.
      'no-undef': 'off'
    }
  },
  eslintConfigPrettier,
  goldStandard,
  contextBoundaries,
  // Build scripts are plain node ESM — no TS, so no-undef stays ON here (it is the only
  // thing checking identifiers in these files) and needs the node globals declared.
  {
    name: 'node build scripts',
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        URL: 'readonly',
        URLSearchParams: 'readonly',
        fetch: 'readonly',
        setTimeout: 'readonly'
      }
    }
  },
  intentionalUnusedParameters,
  // Tests may be long and may log; the structural caps are about production code.
  {
    name: 'test relaxations',
    files: ['**/*.test.{ts,tsx}', 'e2e/**/*.{ts,tsx}'],
    rules: {
      'max-lines': 'off',
      'max-lines-per-function': 'off',
      'no-console': 'off'
    }
  },
  noMocksOfOurCode
]
