# Release preparation

The current release candidate is version 0.0.2. Version 0.0.1 is published on the Chrome Web Store. Chrome is the release target stated in
PR #9. Firefox can be built, but its manual release verification is pending.

## Build and package

Use Node 20.19 or later within Node 20, Node 22.13 or later within Node 22, or Node 24
or later. Install the locked dependencies with `npm ci`. Then:

```sh
npm run package          # clean dist/, build both targets, zip both
npm run package:chrome   # Chrome only
```

The packages land in `dist/packages/offgrid-ai-<version>-<target>.zip`, with the SHA-256
printed next to each. `scripts/package.mjs` puts `manifest.json` at the ZIP root, leaves out
source maps, and refuses a build whose manifest version differs from `package.json`.
The manifest takes its version and description from `package.json`. Set a new version
there and in the lockfile (`npm version <x.y.z> --no-git-tag-version`) before each release:
the store rejects an upload that does not raise the version.
See [Chrome package preparation](https://developer.chrome.com/docs/webstore/prepare).

## Send to the Chrome Web Store

`scripts/publish-chrome.mjs` uses the
[Chrome Web Store API v2](https://developer.chrome.com/docs/webstore/using-api): it trades a
refresh token for an access token, uploads the ZIP, waits for processing, then submits it.

| Mode      | Effect                                                              |
| --------- | ------------------------------------------------------------------- |
| `upload`  | Upload as a draft. Submit from the developer dashboard.             |
| `publish` | Upload and submit for review. Goes live when approved. (default)    |
| `staged`  | Upload and submit. The approved version waits for a manual publish. |

Locally, put the five settings below in `.env.local` (git-ignored), then:

```sh
npm run release:chrome -- --mode upload
```

### One-time store setup

1. `CWS_PUBLISHER_ID` and `CWS_EXTENSION_ID`: from the Chrome Web Store developer dashboard.
2. In the Google Cloud project used for the store, enable the Chrome Web Store API and
   create an OAuth client of type Web application: `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`.
3. In that client, add `http://127.0.0.1:53219/callback` as an authorized redirect URI.
4. Put the client ID and secret in `.env.local`, then run `npm run release:chrome-token`.
   Open the link it prints as the store account owner and click Allow. The script trades
   the code for `CWS_REFRESH_TOKEN` on loopback and writes it into `.env.local`, so the
   secret never goes into a web page. Use an Internal consent screen, or publish an
   External one to production, or the token expires in seven days.

### Chrome Web Store from CI

`.github/workflows/release.yml` runs on a `vX.Y.Z` tag and by hand from the Actions tab.

- `package`: tests, `npm run package`, the manifest privacy guard, then uploads the ZIPs
  as the `extension-packages` workflow artifact. On a tag, the tag must equal the
  `package.json` version.
- `github-release`: tag only. Creates the GitHub Release with both ZIPs and `SHA256SUMS.txt`.
- `chrome-web-store`: on a tag, uploads and submits for review. By hand, it runs the mode
  you pick, or nothing for `none`.

The store job runs in the `chrome-web-store` GitHub environment. Create that environment,
add the five `CWS_*` values as its secrets, and add a required reviewer, so a person
approves each store upload. To release:

```sh
npm version 0.0.3 --no-git-tag-version
git commit -am "chore: release 0.0.3"
git tag v0.0.3
git push origin main v0.0.3
```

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
