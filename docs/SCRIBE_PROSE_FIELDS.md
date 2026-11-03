# Where Scribe appears on the web

Scribe helps where people write sentences. It stays out of form data, secrets, search, names of
things, grids and code. The rule is one function in the shared writing package,
`isProseField` (`shared/packages/writing/src/fields.ts`). The desktop and the phone use the same
rule. The extension only reads the page into `FieldFacts` (`src/shared/writing/fields.ts`).

The rule follows the writing tools people already know:

- Chrome "Help me write" does not appear in single-line inputs.
- Grammarly checks textareas and rich editors that are at least 38px tall, skips grids and
  pickers, and honours `data-gramm="false"`.
- Apple Writing Tools always works when you ask for it, except in a secret field. A field is a secret by its type, its autocomplete or its label (card, CVV, PIN, one-time code, token).

## What the extension reads from a field

| Fact           | From the page                                                                                                                                                          |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| kind           | `textarea`, `input` (with its `type`), or `rich` (the topmost contenteditable)                                                                                         |
| labels         | `name`, `id`, `aria-label`, `aria-labelledby` text, `placeholder`, `aria-placeholder`, the `<label>` text                                                              |
| autocomplete   | the `autocomplete` attribute                                                                                                                                           |
| role           | the `role` attribute                                                                                                                                                   |
| inPicker       | `aria-autocomplete`. The shared rule refuses it on one line only: on a multi-line composer it is an @-mention list, still prose                                        |
| inHeading      | inside `h1`-`h6` or `role=heading`: a title                                                                                                                            |
| inSearch       | inside `role=search` or a `<search>` element                                                                                                                           |
| inCodeOrGrid   | inside Monaco, CodeMirror, Ace, an xterm terminal, or `role=grid`, `treegrid`, `gridcell`                                                                              |
| optedOut       | the nearest `data-scribe`, `data-gramm`, `data-gramm_editor`, `data-enable-grammarly` or `data-lt-active` attribute says off: refused even when asked                  |
| suggestionsOff | the nearest `writingsuggestions` attribute says `false`: no automatic help, but an explicit ask still works                                                            |
| readOnly       | `readonly`, `disabled` or `aria-readonly="true"`                                                                                                                       |
| size           | the field's box on screen, when it is drawn. The shared rule skips it for a textarea and a `role=textbox` editor: a chat composer is one line tall until someone types |

## Field audit

Before: the extension's own rule (any text input, textarea or contenteditable, minus passwords,
card and code fields, `type=search`, `role=searchbox|combobox` and `role=search`).
After: the shared rule.

| Field                                                                                    | What it was                                           | What it is now                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Checkout: first and last name, full name                                                 | Checked (text input)                                  | Out: `given-name`/`family-name` autocomplete, or a name label                                                                                                                  |
| Checkout: street address, city, ZIP, country                                             | Checked                                               | Out: address autocomplete or label                                                                                                                                             |
| Checkout: phone                                                                          | Out if `type=tel`; checked as a text input            | Out: `tel` autocomplete, `type=tel` or a phone label                                                                                                                           |
| Checkout: email                                                                          | Out (`type=email`)                                    | Out                                                                                                                                                                            |
| Checkout: company                                                                        | Checked                                               | Out: `organization` autocomplete or a company label                                                                                                                            |
| Checkout: card number, expiry, CVC                                                       | Out (cc- autocomplete, card names, numeric inputmode) | Out: cc- autocomplete or a card label                                                                                                                                          |
| Checkout: delivery note (textarea)                                                       | Checked                                               | Checked: a textarea someone writes in                                                                                                                                          |
| Login: username or email                                                                 | Checked (text input)                                  | Out: `username` autocomplete or a login label                                                                                                                                  |
| Login: password, one-time code                                                           | Out                                                   | Out, even when asked (a secret)                                                                                                                                                |
| Search bar (`type=search`, `role=searchbox`, inside `role=search`)                       | Out                                                   | Out                                                                                                                                                                            |
| Site search as a plain text input ("Search products")                                    | Checked                                               | Out: a search label, and an unnamed single line is a datum                                                                                                                     |
| URL box (`type=url`)                                                                     | Out                                                   | Out                                                                                                                                                                            |
| Filter box ("Filter issues", a plain text input)                                         | Checked                                               | Out: a filter label                                                                                                                                                            |
| Inline rename: Notion page title (contenteditable inside an `h1`)                        | Checked                                               | Out: a box in a heading is a title                                                                                                                                             |
| Inline rename: Trello card title (textarea inside an `h2`), small contenteditable labels | Checked                                               | Out: in a heading, or under 38px tall                                                                                                                                          |
| Rename dialog input (Google Drive rename)                                                | Checked                                               | Out: a single line that does not say it is prose                                                                                                                               |
| Gmail compose: To                                                                        | Out (combobox)                                        | Out                                                                                                                                                                            |
| Gmail compose: Subject                                                                   | Checked                                               | Checked: "Subject" marks a line someone composes                                                                                                                               |
| Gmail compose: body                                                                      | Checked                                               | Checked                                                                                                                                                                        |
| Chat composers (Slack, Discord, WhatsApp Web: contenteditable `role=textbox`)            | Checked                                               | Checked, unless the app sets a writing-tool opt-out such as `data-gramm="false"`. `spellcheck="false"` does not switch Scribe off: apps set it to hide the browser's red lines |
| Chat composer with @-mention autocomplete (`aria-autocomplete` on a multi-line box)      | Checked                                               | Checked                                                                                                                                                                        |
| ChatGPT prompt box (ProseMirror `#prompt-textarea`, one line tall)                       | Checked                                               | Checked: "prompt" names a place to write, whatever its height                                                                                                                  |
| One-row reply textarea                                                                   | Checked                                               | Checked: a textarea skips the size check                                                                                                                                       |
| GitHub issue and PR comments, code review comments (textarea)                            | Checked                                               | Checked                                                                                                                                                                        |
| GitHub issue title, branch name, file name inputs                                        | Checked                                               | Out: title, branch and file-name labels, or an unnamed single line                                                                                                             |
| Notion text blocks (contenteditable `role=textbox` per block)                            | Checked                                               | Checked                                                                                                                                                                        |
| Google Sheets cell editor, Airtable grid cells (inside `role=grid`)                      | Checked when contenteditable                          | Out (a grid)                                                                                                                                                                   |
| Formula and cell inputs with `aria-autocomplete`                                         | Checked                                               | Out (a picker)                                                                                                                                                                 |
| Code editors: Monaco, CodeMirror, Ace                                                    | Out                                                   | Out                                                                                                                                                                            |
| Web terminals (xterm.js)                                                                 | Checked (its hidden textarea)                         | Out                                                                                                                                                                            |
| Google Docs and Slides (canvas)                                                          | Rewrite from the menu and the panel only              | Same                                                                                                                                                                           |
| Iframes (TinyMCE, CKEditor 4, mail clients)                                              | Each frame on its own; the editor's body is checked   | Same rule per frame: the body is a large rich box, so checked                                                                                                                  |
| Any field with `data-scribe="off"` or another writing tool's opt-out                     | Checked                                               | Out, even when asked                                                                                                                                                           |

## When the person asks

"Rewrite with Off Grid AI" in the right-click menu, the keyboard shortcut and the side panel's
Writing screen read the selection with `{ invoked: true }`. They work in any field except a
secret, an opted-out field or a read-only one: a rename box, a search box or a name field all
rewrite when the person selects text and asks. Replace writes back into that same field.
