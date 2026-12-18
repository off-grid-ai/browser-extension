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
The manifest takes its version and description from `package.json`. CI raises it on each
release merge. For a local store upload, raise it first: the store rejects an upload that
does not raise the version.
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

### Betas and stores from CI

`.github/workflows/release.yml` makes every merge to `main` that changes the extension a
**beta**. Nothing reaches a store until it is promoted by hand.

1. `plan`: a merge that touches only `docs/`, `.github/`, `*.md`, `e2e/` or
   `integration-tests/` does not release.
2. `bump`: raises the patch version. Put a `release:minor` or `release:major` label on
   the PR for a bigger bump. CI commits `chore(release): vX.Y.Z` to `main` and tags it.
3. `package`: tests, `npm run package`, the manifest privacy guard.
4. `github-release`: a GitHub **pre-release** with both ZIPs, `SHA256SUMS.txt` and the
   install steps: the Chrome ZIP in Chrome, Brave and Edge (Load unpacked), the Firefox ZIP
   in Firefox (Load Temporary Add-on).

**Promote a beta to stable:** Actions → Release → Run workflow, with `promote_tag` set to
the beta (for example `v1.4.2`), `chrome_store: publish` and `firefox_store: publish`. It
packages that tag, submits it to both stores, then marks its GitHub Release as the latest.
The Chrome Web Store takes one submission at a time: when one is already in review or
staged, that step skips.

Run it with `promote_tag` empty to package `main` without a bump and pick a store action:
`none`, `upload` (draft), `publish` or `staged`.

Add the five `CWS_*` values as repository secrets. From a filled `.env.local`:

```sh
gh secret set -f .env.local --repo off-grid-ai/browser-extension
```

The store job runs in the `chrome-web-store` environment, and it reads repository secrets
there too. On a paid GitHub plan, add a required reviewer to that environment to approve
each submission by hand.

### Firefox Add-ons from CI

A promotion with `firefox_store: publish` runs `firefox-add-ons`. It signs the Firefox ZIP on the listed
channel (`addons.mozilla.org/firefox/addon/off-grid-ai`, id `extension@getoffgridai.co`)
and submits it for Mozilla's review. Unlike Chrome, Mozilla queues each version, so nothing
is skipped.

The build is minified, so each upload carries `firefox-source.zip`
(`scripts/firefox-source.sh`): this repo, shared's writing engine and the UI library, with a
`BUILD.md` the reviewers follow.

One-time setup:

1. Sign in to addons.mozilla.org with the account that owns the add-on. Open
   **Tools → Manage API Keys** (`addons.mozilla.org/developers/addon/api/key/`) and
   generate credentials.
2. Store them in the `firefox-add-ons` environment:

```sh
gh secret set AMO_JWT_ISSUER --env firefox-add-ons --repo off-grid-ai/browser-extension
gh secret set AMO_JWT_SECRET --env firefox-add-ons --repo off-grid-ai/browser-extension
```

Run it by hand from the Actions tab with `firefox_store: publish` (and `promote_tag` for a
beta) to submit it.

### Edge Add-ons from CI

Edge runs the Chrome build as it is. A promotion with `edge_store: upload` replaces the draft
in Partner Center; `edge_store: publish` also submits it for certification, and it goes live once
Microsoft approves it. While another version is being certified the draft is updated and the
submit is skipped, as on Chrome.

One-time setup:

1. In Partner Center (`partner.microsoft.com/dashboard/microsoftedge`), create the product and
   make its first submission by hand with the Chrome ZIP. The API only updates a product that exists.
2. Open **Publish API**, create API credentials, and note the Client ID, the API key and the
   product id (in the product's URL).
3. Store them in the `edge-add-ons` environment:

```sh
gh secret set EDGE_PRODUCT_ID --env edge-add-ons --repo off-grid-ai/browser-extension
gh secret set EDGE_CLIENT_ID --env edge-add-ons --repo off-grid-ai/browser-extension
gh secret set EDGE_API_KEY --env edge-add-ons --repo off-grid-ai/browser-extension
```

The API key expires after 72 days; create a new one in the same place and set `EDGE_API_KEY` again.

## Beta releases

A beta builds any branch, tag or commit for testers, so a release PR can be tried before it
merges. It starts by hand only and never touches the public Chrome or Firefox listing.

```sh
gh workflow run beta.yml --repo off-grid-ai/browser-extension -f ref=release/my-branch
```

Or open Actions, choose **Beta**, then **Run workflow**, and type the branch in `ref`.

| Step             | Result                                                                          |
| ---------------- | ------------------------------------------------------------------------------- |
| `package`        | Tests the branch, builds it, gives the build the beta name, version and ID      |
| `github-release` | A GitHub prerelease with both ZIPs and `SHA256SUMS.txt`, then the Slack message |
| `chrome-beta`    | Uploads to the separate beta item. Skips until that item is set up              |
| `firefox-beta`   | Signs with Mozilla and attaches the `.xpi`. Skips until its keys are set        |

The beta is a separate extension in both browsers:

- **Chrome:** the Web Store has no beta channel for an item. Google's route is
  [a second item](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution) with
  BETA in its name and a beta notice in its description.
- **Firefox:** Mozilla
  [has no pre-release channel](https://extensionworkshop.com/documentation/publish/distribute-pre-release-versions/).
  The beta is signed on the unlisted channel under its own ID,
  `extension-beta@getoffgridai.co`. The listed add-on keeps its ID and version numbers.

Versions: the tag and Chrome show `0.0.18-beta.7`. The manifest must be numeric, so it carries
`0.0.18.7`. The last number is the run number. For a new beta start a new run, because the
stores refuse a version they already have.

The branch is only built. The scripts that hold store keys come from `main`, in
`.github/beta/`. They refuse the public Chrome item ID and any package that is not the beta.
They live there, not in `scripts/`, so that a change to them does not ship a public release.

### Beta setup

The GitHub prerelease needs no setup. For the stores, once:

1. Run a beta. Download `offgrid-ai-beta-<version>-chrome.zip` from its prerelease.
2. In the Chrome Web Store developer dashboard, with the same publisher account, choose **New
   item** and upload that ZIP. The API cannot create an item.
3. Fill in the Store listing and Privacy tabs. On Distribution choose **Unlisted** (anyone with
   the link) or **Private** (trusted testers). Submit it once by hand. Google reviews it.
4. Save the new item's ID as a repository variable:

   ```sh
   gh variable set CWS_BETA_EXTENSION_ID --repo off-grid-ai/browser-extension --body <beta item ID>
   ```

   The other `CWS_*` secrets are shared with the stable release.

5. For Firefox, add the AMO keys (the same account works) to the beta's own environment. The
   first signed run creates the unlisted add-on:

   ```sh
   gh api -X PUT repos/off-grid-ai/browser-extension/environments/firefox-add-ons-beta
   gh secret set AMO_JWT_ISSUER --env firefox-add-ons-beta --repo off-grid-ai/browser-extension
   gh secret set AMO_JWT_SECRET --env firefox-add-ons-beta --repo off-grid-ai/browser-extension
   ```

When a Chrome beta is still in review, the next one skips the store. When Mozilla takes longer
than 15 minutes to sign, `firefox-beta` fails and the prerelease stays: start a new run.

### Install a beta

- **Chrome, from the store:** open the beta item's link. Chrome updates it.
- **Chrome, from GitHub:** unzip the Chrome ZIP, open `chrome://extensions`, turn on Developer
  mode, choose **Load unpacked**. It does not update itself.
- **Firefox:** download the `.xpi` from the prerelease and open it in Firefox. It updates from
  the feed in the `beta-updates` release. The Firefox ZIP is unsigned and loads only as a
  temporary add-on.

Turn off the public extension while the beta is on. Both would answer the same shortcuts and
draw in the same fields. The beta has its own settings and pairs with Off Grid AI Desktop as a
new browser: the desktop accepts any extension ID and asks for the six words again. To go back,
remove the beta and turn the public extension on.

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
