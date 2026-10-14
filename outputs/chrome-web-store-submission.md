# Off Grid AI — Chrome Web Store submission (0.0.1)

Package: `outputs/off-grid-ai-chrome-0.0.1.zip` (built from `main` at b828d6c, Manifest V3).

## Single purpose

Use Off Grid AI Desktop — a private AI app running on the user's own computer — from the browser: chat with its local models, let it do tasks in a browser tab the user chooses, and fill saved logins from its vault.

## Permission justifications

- **activeTab** — read or act on the tab the user is looking at, only when they invoke the extension.
- **scripting** — fill a saved login into the page the user chose, and read that page's text when they ask about it.
- **storage** — remember the pairing with the user's own Desktop and the extension's settings.
- **contextMenus** — right-click shortcuts that send the current page or selection to the extension.
- **alarms** — re-check browser tasks with the paired Desktop once a minute, because Chrome may suspend the extension's background worker.
- **sidePanel** — the extension's chat and settings live in Chrome's side panel.
- **tabGroups** — group the tabs a browser task opens, so the user can see and stop them.
- **debugger** — drive a tab for a browser task the user started (click, type, read the page) with the Chrome DevTools protocol; only on a tab the user hands over for a task; Chrome shows its standard debugging banner, and the user can stop the task at any time.
- **Host permission http://127.0.0.1:7878/\_, http://localhost:7878/\_** — talk to Off Grid AI Desktop on the same computer.
- **Optional host permission <all_urls>** — requested at run time, per site, only when the user asks for help on that site or starts a task there.

## Remote code

No. All code ships in the package.

## Data use (privacy practices)

- Data goes only to the user's own Off Grid AI Desktop (on the same computer or their private network), over an encrypted, paired connection. Nothing is sent to Off Grid AI or any third party.
- Handled locally: website content the user asks about, and vault credentials the user saves (encrypted in their own Desktop).
- Not sold, not used for advertising, not used for creditworthiness, not transferred except to the user's own Desktop.

## Category / language

Productivity; English.

---

# Paste-ready store listing (field by field)

## Store listing tab

**Description** (paste as is):

Ask about any page, hand off a browser task, and sign in to your sites, with AI that runs on your own computer.

Off Grid AI connects Chrome to Off Grid AI Desktop, the private AI app on your Mac or PC. Your questions, the pages you share and your saved logins go only to your own Desktop, on the same computer or your private network. Nothing goes to us or to any cloud AI.

What you can do:

- Ask about the page you are on. Summarize it, pull out the key points, explain it simply or translate it, in the side panel.
- Hand off a task. Tell it what to do on a site and watch it click, type and read in a tab it groups for you. Stop it at any time.
- Sign in faster. Fill saved logins and authenticator codes from your Off Grid AI vault, and save new ones as you create accounts.
- Pick your model. Use any model running on your Desktop, from small and quick to large and careful.

How it works: install Off Grid AI Desktop from getoffgridai.co, open the extension's side panel and pair it with the code your Desktop shows. Pairing is encrypted end to end, and the extension asks for access to a site only when you use it there.

**Category:** Productivity **Language:** English

**Store icon (128x128):** browser-extension/public/icons/icon-128.png

**Official URL:** none (skip). **Homepage URL:** https://getoffgridai.co **Support URL:** https://getoffgridai.co

## Privacy tab

- Single purpose: see "Single purpose" above.
- Permission justifications: paste each from "Permission justifications" above.
- Remote code: No.
- Data usage, tick: Website content; Authentication information (saved logins the user chooses to fill or save).
- Certify all three: not sold to third parties; not used for unrelated purposes; not used for creditworthiness or lending.
- Privacy policy URL: https://getoffgridai.co/privacy/

## Distribution tab

Public, all regions, free.
