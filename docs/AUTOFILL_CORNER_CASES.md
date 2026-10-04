# Autofill corner cases, learned from Bitwarden

A checklist of real-world autofill behaviours, studied from Bitwarden's open-source browser
extension (`bitwarden/clients`, `apps/browser/src/autofill`) so they are handled here up front
rather than found one site at a time. Behaviours only: no Bitwarden code is copied. Each item
names where Bitwarden handles it (`A/` = `apps/browser/src/autofill/`, `C/` = `libs/common/src/`,
lines approximate) and the synthetic page that would prove it here.

Status: **done** here, **todo**, or **decide** (a product call).

## Field discovery

| #   | Behaviour                                                                                                                                            | Bitwarden                                            | Test page                                          | Status                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------- | ------------------------------------------ |
| 1   | Skip input types hidden, submit, reset, button, image, file, search, url, date/time, color, range                                                    | `A/services/collect-autofill-content.service.ts:108` | one input of each type                             | done                                       |
| 2   | Site opt-out attribute (`data-ogignore`)                                                                                                             | `collect…:160`                                       | `<input type=password data-ogignore>`              | decide                                     |
| 4   | Fields in open and closed shadow roots, depth up to 4                                                                                                | `A/services/dom-query.service.ts:40,406,532`         | login form in an open, a closed, and a 5-deep root | partly: open roots done, closed roots todo |
| 5   | Custom elements that attach their shadow root late are re-scanned                                                                                    | `A/services/shadow-host-hydration-tracker.ts`        | element defined 2 s after load                     | todo                                       |
| 6   | Whole-document MutationObserver, debounced                                                                                                           | `collect…:84,220,1512`                               | form injected 1 s after load                       | done (rescan)                              |
| 7   | SPA navigation resets and re-collects                                                                                                                | `collect…:1583`                                      | `pushState` from a search page to /login           | todo                                       |
| 9   | Not viewable: under 10x10, off-page, display none, visibility hidden, any ancestor opacity under 0.1, clip-path that hides it, covered at its centre | `A/services/dom-element-visibility.service.ts:16`    | each decoy                                         | done (clip-path via the centre hit test)   |
| 10  | A field hidden now and shown later (multi-step) is re-checked on focus or when it scrolls into view                                                  | `collect…:883,1963`                                  | password revealed after "Next"                     | todo                                       |
| 11  | Labels from `labels`, `label[for]` in the field's own root, wrapping label, `<dt>`/`<dd>`, aria-label, placeholder, title, nearby text               | `collect…:1011`                                      | label only via `<dt>`; only as preceding text      | partly                                     |

## Field classification

| #   | Behaviour                                                                                                                | Bitwarden                                           | Test page                                          | Status |
| --- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- | -------------------------------------------------- | ------ |
| 14  | Keywords: lowercase, strip hyphens, split on non-letters, also a no-spaces form ("user id" -> "userid"), substring match | `A/utils/qualification.ts:18`                       | `name=loginEmailAddress`, `id=user-id`             | done   |
| 16  | `type=email` alone counts as a username field                                                                            | `autofill.service.ts:3005`                          | bare `<input type=email>`                          | done   |
| 17  | `type=text` named like password (not hint, captcha, forgot, TOTP) is a password field                                    | `autofill.service.ts:2788,2905`                     | `name=user_password`; `name=passwordHint` is not   | done   |
| 18  | Ignore captcha, findanything, forgot fields everywhere                                                                   | `autofill-constants.ts:205`                         | `name=captcha_code` next to a login                | done   |
| 19  | Search fields excluded (tokens search, query, find, go)                                                                  | `autofill.service.ts:2642`                          | `id=siteSearchQuery` before a login                | done   |
| 20  | TOTP: strong and ambiguous keywords, `one-time-code` decisive, recovery codes never, never `type=password`               | `autofill-constants.ts:95`                          | `autocomplete=one-time-code`; `name=recovery_code` | done   |
| 21  | TOTP keywords stop a field being treated as a password                                                                   | `autofill.service.ts:2898`                          | `type=text name=totp_password`                     | done   |
| 22  | Six single-character code boxes get one digit each                                                                       | `autofill.service.ts:1446`                          | 6x `maxlength=1 autocomplete=one-time-code`        | todo   |
| 23  | Autocomplete is a token list (`section-a current-password`)                                                              | `autofill.service.ts:3243`                          | that attribute                                     | done   |
| 24  | With a `current-password` field, other password boxes are not login targets; `new-password` only for generated passwords | `autofill.service.ts:2822`                          | change-password form                               | done   |
| 25  | Sign-up and change-password keywords (register, confirm password, new password, ...)                                     | `autofill-constants.ts:127`                         | "Confirm password" label                           | partly |
| 26  | `autocomplete=username webauthn` is a login, unless a visible new-password field makes it sign-up                        | `inline-menu-field-qualification.service.ts:30,489` | both pages                                         | partly |
| 27  | Newsletter forms are not logins; a nearby "Sign in" heading wins                                                         | `A/utils/qualification.ts:257`                      | footer newsletter form                             | done   |
| 28  | Card forms need one number and one CVV field                                                                             | `inline-menu-field-qualification.service.ts:202`    | checkout "name" field gets no login                | todo   |

## Form choice and multi-step sign in

| #   | Behaviour                                                                                | Bitwarden                       | Test page              | Status         |
| --- | ---------------------------------------------------------------------------------------- | ------------------------------- | ---------------------- | -------------- |
| 29  | Username is the nearest username-like field before the password; a username keyword wins | `autofill.service.ts:2980`      | phone, email, password | partly         |
| 30  | Sign-in fields win over sign-up fields on the same page                                  | `autofill.service.ts:1181,2944` | both forms on one page | done           |
| 31  | From the in-field list, fill only the focused field's form                               | `autofill.service.ts:503,1194`  | two login forms        | done           |
| 32  | Username-only step                                                                       | `autofill.service.ts:1355`      | email and Next only    | done           |
| 33  | Password-only step                                                                       | `autofill.service.ts:1290`      | just a password field  | done           |
| 35  | Three password fields with two outside the form: treat as one change-password form       | `autofill.service.ts:368`       | broken markup          | todo           |
| 36  | Pages with no `<form>` at all                                                            | `autofill.service.ts:1233`      | div-only login         | done           |
| 37  | Focus the last filled password field afterwards                                          | `autofill.service.ts:3277`      |                        | todo           |
| 38  | Never fill on page load                                                                  | `autofill.service.ts:606`       |                        | done (by rule) |

## Value insertion

| #   | Behaviour                                                                                 | Bitwarden                                               | Test page                                | Status                 |
| --- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------- | ---------------------- |
| 40  | click, focus, key events, set value, input and change events, so React and Angular see it | `A/services/insert-autofill-content.service.ts:132,254` | a real React controlled input            | partly (native setter) |
| 41  | Skip a field that already holds the value, or is disabled, readonly or `aria-readonly`    | `insert…:205`                                           | `aria-readonly=true`                     | partly                 |
| 44  | Drop the fill if the page navigated since it was read                                     | `A/content/autofill-init.ts:190`                        | navigate in between                      | todo                   |
| 46  | Never silently cut a password to `maxlength`                                              | `autofill.service.ts:3313`                              | `maxlength=8` with a 20-character secret | decide                 |

## In-field UI

| #   | Behaviour                                                                                                           | Bitwarden                                      | Test page                     | Status                                      |
| --- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ----------------------------- | ------------------------------------------- |
| 47  | No icon in sandboxed frames, readonly, disabled, hidden, textarea, checkbox, radio or select fields                 | `autofill-overlay-content.service.ts:257`      | each                          | done                                        |
| 48  | Closed shadow root, style reset, max z-index                                                                        | `…inline-menu-content.service.ts:68`           |                               | done                                        |
| 49  | Top layer (`popover`), and inside a focused modal `<dialog>`                                                        | `…content.service.ts:243,578`                  | login in an open `<dialog>`   | todo                                        |
| 50  | Hostile pages: back off when the page keeps covering the menu; no icon when `html` or `body` opacity is 0.6 or less | `…content.service.ts:544-845`                  | `body{opacity:.5}`            | partly: faded root done, menu back-off todo |
| 51  | Reposition on scroll and resize; Escape closes; arrow keys into the list; close on blur or hidden tab               | `autofill-overlay-content.service.ts:796,1751` |                               | partly                                      |
| 52  | Every click and key in the menu must be `isTrusted`                                                                 | `A/utils/event-security.ts`                    | synthetic click does not fill | done                                        |
| 53  | Icons inside iframes (depth up to 8)                                                                                | `background/overlay.background.ts:1275`        |                               | todo                                        |

## URL matching

| #   | Behaviour                                                                      | Bitwarden                                   | Test page                            | Status                       |
| --- | ------------------------------------------------------------------------------ | ------------------------------------------- | ------------------------------------ | ---------------------------- |
| 54  | Registrable domain by default (private suffixes on); IPs and localhost by host | `C/vault/models/view/login-uri.view.ts:143` | `login.example.com` vs `example.com` | done (desktop and extension) |
| 55  | Punycode and Unicode forms compare equal                                       | `login-uri.view.ts:198`                     |                                      | todo                         |
| 56  | `google.com` does not match `script.google.com` (user content)                 | `C/platform/misc/utils.ts:74`               |                                      | todo                         |
| 57  | User-defined equivalent domains (apple.com and icloud.com)                     | `login-uri.view.ts:163`                     |                                      | decide                       |

## Security rules

| #   | Behaviour                                                                           | Bitwarden                     | Test page                               | Status              |
| --- | ----------------------------------------------------------------------------------- | ----------------------------- | --------------------------------------- | ------------------- |
| 59  | A form in a cross-site iframe is not filled without the person confirming           | `autofill.service.ts:1683`    | login form in a frame from another site | done (refused)      |
| 60  | Nothing in sandboxed iframes                                                        | `A/utils/index.ts:480`        | `<iframe sandbox=allow-forms>`          | done                |
| 61  | An https login on an http page is not filled                                        | `insert…:68`                  |                                         | done (refused)      |
| 63  | A fill goes only to the frame it was read from, and stops if the tab or URL changed | `autofill.service.ts:500,556` |                                         | partly (frame done) |
| 64  | Per-site off switch                                                                 | `collect…:268`                |                                         | decide              |
