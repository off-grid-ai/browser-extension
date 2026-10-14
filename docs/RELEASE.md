# Release preparation

The current release candidate is version 0.0.2. Version 0.0.1 is published on the Chrome Web Store. Chrome is the release target stated in
PR #9. Firefox can be built, but its manual release verification is pending.

## Build and package Chrome

Use Node 20.19 or later within Node 20, Node 22.13 or later within Node 22, or Node 24
or later. Install the locked dependencies with `npm ci`.
Build from a clean output directory so old development files cannot enter the package:

```sh
rm -rf dist/chrome
npm run build:chrome
mkdir -p dist/packages
(cd dist/chrome && zip -X -r ../packages/offgrid-ai-0.0.1-chrome.zip .)
shasum -a 256 dist/packages/offgrid-ai-0.0.1-chrome.zip
```

The ZIP must contain `manifest.json` at its root. Do not include dependencies, source maps,
test files or browser profile data. The manifest takes its version and description from
`package.json`. Set a new version there and in the lockfile before any subsequent release.
See [Chrome package preparation](https://developer.chrome.com/docs/webstore/prepare).

## Desktop requirements

Basic chat needs the desktop gateway and a usable chat model. Pairing, chat sync, desktop
settings and desktop tools need a desktop build with extension bridge protocol v1.
Browser tasks also need the matching live link and debugger relay in the desktop build.
Vault and native tools require Pro. Vault fills require an unlocked desktop vault.
A LAN or Tailscale desktop needs the update that accepts private network peers.

Confirm the exact supported desktop release before publication. The PR lists companion
work in OGAD and desktop-pro; branch verification alone does not establish released support.

## Manual check on the release candidate

Load `dist/chrome` in Chrome from `chrome://extensions`. Use synthetic page and vault data.
Reload the extension after worker changes and refresh the page after content-script changes.

- Open the panel from the toolbar and confirm the selected model can answer.
- Ask about a permitted page. Refuse site access and confirm the panel explains the failure.
- Start a reply, switch tabs, return, and confirm each tab keeps its own chat. Check Stop,
  queued messages, and reopening the panel.
- Pair with the intended desktop release. Compare the six words in its native dialog.
  Confirm chat sync and the settings that this desktop supports.
- Run a browser task from the chat's tab. Confirm that it works in a task copy and leaves
  the original tab with the user. Check the working indicator, Chrome debugging bar, Stop
  and Cancel. Confirm the task does not act in an unrelated tab.
- With Pro and synthetic logins, check locked-vault refusal, panel fill, in-field fill,
  password generation and the save offer.
- Stop the desktop and confirm the offline state. Start it and confirm reconnection.
- Check both light and dark themes and keyboard access to settings.

Record the browser and desktop versions, result and date. Record a 15 to 30 second video
with synthetic data for the PR. Firefox requires a separate manual check before release.

Run focused automated checks for the changed behavior. Use synthetic profiles for browser
checks. Existing CI evidence applies only to its recorded commit.

## Publication items still required

- Manual check of this candidate and the exact desktop release.
- Interaction video required by `CLAUDE.md`.
- Review of the cancelled SonarCloud analysis and the skipped CodeRabbit review.
- Store listing, screenshots, privacy policy URL and accurate permission declarations if
  the release goes to the Chrome Web Store. The required Chrome permissions include
  `debugger` and `tabGroups`; all-sites host access is optional.

A local ZIP is a candidate package. It does not establish store approval or release readiness.
