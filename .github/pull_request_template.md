## What changed

<!-- One or two sentences. Link the issue if there is one. -->

## Evidence (required — see CLAUDE.md "Pull requests")

A PR without evidence is not ready to merge.

### Screenshots

<!--
One before/after per changed surface. Capture via page.screenshot() into e2e/screenshots/.
BOTH browsers when the change touches the manifest, CSP, or worker lifetime.

READ each image before embedding it and confirm it shows what the caption claims.
A screenshot that quietly disproves the fix is worse than no screenshot.
-->

| Before | After |
| ------ | ----- |
|        |       |

### Video

<!-- Required when the change involves interaction or animation. 15-30s of the golden path. -->

### Test output

```
<!-- relevant lines from `npm test` and `npm run test:e2e` -->
```

## Checklist

- [ ] Added a test that captures this specific behavior (fails before, passes after)
- [ ] `npm run typecheck` clean
- [ ] `npm run test:coverage` — every metric at or above 85 (floor not lowered)
- [ ] Loaded and verified in **Chrome** and **Firefox**
- [ ] Reused an existing component/service rather than forking a parallel copy
- [ ] Answered the three abstraction questions in the description, if this added logic

## Permissions

- [ ] This PR adds no manifest permission

<!-- If it does, justify each one in a line here. activeTab over tabs, always.
     The manifest privacy guard (scripts/verify-manifest-permissions.mjs) must stay green. -->
