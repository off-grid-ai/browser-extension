// Single source of truth for both browser manifests.
//
// Chrome and Firefox MV3 differ in exactly three documented places (background form,
// the gecko settings block, and the chat surface key). Everything
// else — permissions above all — is shared, so a permission can never be added to one
// target and quietly missed on the other.
//
// DO NOT hand-edit dist/*/manifest.json. Change it here and rebuild.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const pkg = JSON.parse(readFileSync(resolve(here, '../package.json'), 'utf8'))

// The gateway the desktop app serves. Loopback only — see CLAUDE.md "Security".
// Both spellings are listed because a user may have either in their settings, and
// Chrome does not treat them as equivalent for host_permissions.
export const GATEWAY_ORIGINS = ['http://127.0.0.1:7878/*', 'http://localhost:7878/*']

// Least privilege. Every addition here needs a one-line justification in the PR body.
//
//   activeTab    — page text, ONLY for the tab the user just acted on, ONLY at that moment
//   scripting    — inject the content script programmatically (see below)
//   storage      — settings (gateway URL, default model), stored locally
//   contextMenus — the right-click selection actions
//   alarms       — wake once a minute to reconnect to the desktop for web tasks (no data)
//
// Deliberately NOT requested: `tabs` (would expose every tab's URL), `<all_urls>` host
// access, history, cookies, downloads.
export const PERMISSIONS = ['activeTab', 'scripting', 'storage', 'contextMenus', 'alarms']

// Permissions that exist on ONE target only, because the API itself does. Keeping this
// list explicit (rather than letting each target build its own permission array) means
// the guard can still assert "no undocumented delta between targets" — a permission added
// to Chrome and forgotten on Firefox remains a hard failure. Anything here needs the same
// justification as PERMISSIONS.
//
//   sidePanel — Chrome's chrome.sidePanel API. Firefox has no equivalent permission; it
//               uses the sidebar_action manifest key instead, which is not permission-gated.
//   tabGroups — put the tab a desktop web task works in into a group labeled "Off Grid AI",
//               so the user sees which tab it is driving. Grants no access to any page and
//               shows no install warning.
//   debugger  — the desktop drives the tab a web task owns with Playwright over Chrome's
//               debugger: trusted clicks and keys, screenshots of a tab in the background,
//               cross-origin frames and file uploads. Only task tabs are attached, and Chrome
//               shows its "started debugging this browser" bar while one is. Chrome refuses it
//               as optional, so it is required. Firefox has no debugger API.
export const CHROME_ONLY_PERMISSIONS = ['sidePanel', 'tabGroups', 'debugger']

// Site access the user can grant at runtime, never at install. Requested from a click in the
// panel ("Allow on this site" or "Allow on all sites") and revocable in Settings. Nothing is
// granted by installing the extension: host_permissions stays loopback-only.
//
//   <all_urls> (optional) — read the page and act on it without clicking the toolbar icon
//               on every tab, show the vault's in-field icons and save prompts, and check
//               writing in every text box (Scribe). Scribe asks for it from its badge, on the
//               person's first click there.
//               permissions.request() can ask for a single origin out of it, which is what
//               "Allow on this site" does.
export const OPTIONAL_HOST_PERMISSIONS = ['<all_urls>']

// No optional API permissions. Chrome refuses some, `debugger` among them, as optional
// ("cannot be listed as optional") and drops them, so `debugger` is required on Chrome above.

// The pages a web page may frame: the save-password card (src/shared/inline/offer-card.ts) and
// the saved-logins picker with its search box (src/shared/inline/picker.ts). They are extension
// pages so that the page they sit in can neither read the logins they show nor hear what the
// person types into them. Only http(s) pages, where the content script runs, may load them.
// Their scripts load from the pages themselves, so they need not be listed. Scribe's access
// button (src/scribe-access) is framed the same way: the all-sites grant must be asked from an
// extension page in a click, never from the content script.
export const WEB_ACCESSIBLE_RESOURCES = [
  {
    resources: ['src/offer/index.html', 'src/picker/index.html', 'src/scribe-access/index.html'],
    matches: ['http://*/*', 'https://*/*']
  }
]

// AMO's data-collection declaration (Firefox only; Chrome has no such key). Mozilla counts data
// "handled outside of the add-on or the local browser" as transmitted, and that includes a
// local app. The extension sends nothing to us or to any third party, but it does send these
// to the user's own Off Grid AI Desktop, on this computer or a LAN/Tailscale one, for its
// core features:
//
//   websiteContent     — page text and screenshots for chat and browser tasks
//   browsingActivity   — the page's URL and title with that text, and the site the vault
//                        matches logins for
//   authenticationInfo — a submitted username and password, to check and save it in the vault
//
// Not declared: technicalAndInteraction. The extension sends no usage, settings or crash data.
// Desktop's own opt-in analytics counts model runs the extension asked for, with model and
// timing only; that is Desktop's data under Desktop's consent, which this extension cannot
// switch on or off.
export const DATA_COLLECTION = {
  required: ['websiteContent', 'browsingActivity', 'authenticationInfo']
}

export const COMMANDS = {
  'open-panel': {
    suggested_key: { default: 'Ctrl+Shift+Y', mac: 'Command+Shift+Y' },
    description: 'Open Off Grid AI'
  },
  'fill-login': {
    suggested_key: { default: 'Ctrl+Shift+L', mac: 'Command+Shift+L' },
    description: 'Fill the saved login for this site'
  },
  'generate-password': {
    suggested_key: { default: 'Ctrl+Shift+9', mac: 'Command+Shift+9' },
    description: 'Generate a password and fill it into this sign-up form'
  }
}

export function buildManifest(target) {
  if (target !== 'chrome' && target !== 'firefox') {
    throw new Error(`unknown target: ${target} (expected "chrome" or "firefox")`)
  }

  const base = {
    manifest_version: 3,
    name: 'Off Grid AI',
    version: pkg.version,
    description: pkg.description,
    homepage_url: pkg.homepage,
    permissions: PERMISSIONS,
    host_permissions: GATEWAY_ORIGINS,
    optional_host_permissions: OPTIONAL_HOST_PERMISSIONS,
    // No popup: clicking the icon opens the chat panel (src/background/action.ts).
    action: {
      default_title: 'Off Grid AI'
    },
    // NO declarative `content_scripts` block, deliberately. A declared content script
    // needs a `matches` pattern, and the only pattern that makes a "works on any page"
    // extension work is `<all_urls>` — which grants standing read access to every site
    // you visit, whether or not you ever use the extension there.
    //
    // Instead the worker injects src/content on demand via chrome.scripting.executeScript
    // under `activeTab`, which grants access to exactly one tab, at the moment the user
    // clicks, or under the optional all-sites access. A declared script would run on every
    // page whether or not the extension is used there.
    // Keyboard shortcuts, the LastPass/Bitwarden set. Rebindable at chrome://extensions/shortcuts.
    // Chrome allows four suggested keys; these are three. A shortcut press is a user gesture,
    // which is what lets the worker open the panel and treat a fill as user-initiated.
    commands: COMMANDS,
    web_accessible_resources: WEB_ACCESSIBLE_RESOURCES,
    icons: {
      16: 'icons/icon-16.png',
      48: 'icons/icon-48.png',
      128: 'icons/icon-128.png'
    },
    // MV3 forbids remote code; state it explicitly so a future CSP relaxation is a
    // visible diff rather than an inherited default.
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self'"
    }
  }

  // Difference 1 + 2: background form and the gecko block.
  // Chrome MV3 requires a service_worker. Firefox MV3 accepts an event page via
  // background.scripts and rejects service_worker, so the two cannot be merged.
  //
  // Difference 3: the persistent chat surface. Chrome uses chrome.sidePanel (a permission
  // plus a `side_panel` key); Firefox uses `sidebar_action`, which is not permission-gated
  // and takes its own title/icon. Same HTML page on both.
  if (target === 'chrome') {
    return {
      ...base,
      permissions: [...PERMISSIONS, ...CHROME_ONLY_PERMISSIONS],
      background: { service_worker: 'background.js', type: 'module' },
      side_panel: { default_path: 'src/sidepanel/index.html' }
    }
  }

  return {
    ...base,
    background: { scripts: ['background.js'], type: 'module' },
    sidebar_action: {
      default_title: 'Off Grid AI',
      default_panel: 'src/sidepanel/index.html',
      default_icon: {
        16: 'icons/icon-16.png',
        48: 'icons/icon-48.png'
      }
    },
    browser_specific_settings: {
      gecko: {
        id: 'extension@getoffgridai.co',
        strict_min_version: '128.0',
        data_collection_permissions: DATA_COLLECTION
      }
    }
  }
}
