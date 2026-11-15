#!/usr/bin/env bash
# The source Firefox Add-ons reviewers rebuild the extension from: this repo at HEAD, the
# shared writing engine (../shared/packages/writing) and the UI library npm installed from a
# private repo (node_modules/@offgrid/operator-ui). Run after `npm ci` and the shared build.
#
# Usage: bash scripts/firefox-source.sh <out.zip>
set -euo pipefail

mkdir -p "$(dirname "$1")"; out="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
root="$(cd "$(dirname "$0")/.." && pwd)"
shared="$root/../shared"
ui="$root/node_modules/@offgrid/operator-ui"
for need in "$shared/packages/writing/package.json" "$ui/package.json"; do
  [ -f "$need" ] || { echo "firefox-source: missing $need" >&2; exit 1; }
done

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

mkdir -p "$work/browser-extension" "$work/shared/packages"
git -C "$root" archive HEAD | tar -x -C "$work/browser-extension"
# The workspace root holds the lockfile and build tools the writing package builds with.
git -C "$shared" archive HEAD package.json package-lock.json tsconfig.base.json packages/writing \
  | tar -x -C "$work/shared"
mkdir -p "$work/browser-extension/vendor/operator-ui"
(cd "$ui" && tar -c --exclude=node_modules .) | tar -x -C "$work/browser-extension/vendor/operator-ui"
# It ships built (dist/); its dev dependencies and build scripts point at files the package omits.
node -e '
  const f = process.argv[1], p = JSON.parse(require("fs").readFileSync(f, "utf8"))
  delete p.devDependencies; delete p.scripts
  require("fs").writeFileSync(f, JSON.stringify(p, null, 2) + "\n")
' "$work/browser-extension/vendor/operator-ui/package.json"

cat > "$work/BUILD.md" <<'MD'
# Building Off Grid AI for Firefox

Node 22 and npm 10, on Linux or macOS.

```sh
# 1. The writing engine the extension imports as @offgrid/writing
# The zip holds only this one workspace of the shared monorepo, so `npm install`, not `npm ci`.
cd shared
npm install
npm --prefix packages/writing run build
cd ..

# 2. The extension. @offgrid/operator-ui normally installs from a private git repo;
#    its exact source is in vendor/operator-ui.
cd browser-extension
npm pkg set dependencies.@offgrid/operator-ui=file:vendor/operator-ui
npm install
npm run build:firefox
```

The built extension is `browser-extension/dist/firefox`, the same files as the submitted package.
MD

rm -f "$out"
mkdir -p "$(dirname "$out")"
(cd "$work" && zip -qr "$out" .)
echo "firefox-source: $out ($(du -h "$out" | cut -f1))"
