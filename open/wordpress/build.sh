#!/usr/bin/env bash
# Assemble the FormGuard WordPress plugin from the rest of the open/ tree:
#   open/server-sdk/php/src/            -> formguard/lib/sdk/
#   open/widget/dist/formguard*.min.js  -> formguard/assets/js/   (placeholder if not built yet)
# and optionally zip it:  ./build.sh --zip   -> dist/formguard-<version>.zip (+ .sha256)
# A plain build may fall back to a placeholder script (with a warning); --zip never ships one.
# The copied files are build output (see .gitignore); edit the sources, then rebuild.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OPEN="$(cd "$HERE/.." && pwd)"
PLUGIN="$HERE/formguard"

# 0. Visitor messages and languages/*.po/.mo are generated from open/spec/messages.json
if command -v node >/dev/null; then node "$OPEN/spec/gen_messages.mjs" --check; fi

# 1. PHP SDK (MIT, compatible with the plugin's GPL-2.0-or-later)
rm -rf "$PLUGIN/lib/sdk"
mkdir -p "$PLUGIN/lib/sdk"
cp -R "$OPEN/server-sdk/php/src/." "$PLUGIN/lib/sdk/"
cp "$OPEN/server-sdk/php/LICENSE" "$PLUGIN/lib/sdk/LICENSE-MIT.txt"
# Not shipped: the plugin fetches keys.json with wp_remote_get() and caches it in a transient
# (includes/Keys.php), and calls the Verifier itself (includes/Engine.php). KeyStore (cURL +
# file cache) and the FormGuard facade ($_SERVER) are for non-WordPress sites and would only
# trip the wordpress.org Plugin Check.
rm -f "$PLUGIN/lib/sdk/Token/KeyStore.php" "$PLUGIN/lib/sdk/FormGuard.php"

# 2. No lists: the plugin does no checking of its own (v2 contract §5); every verdict comes
#    from the API. Remove a lists/ directory left by an older build.
rm -rf "$PLUGIN/lists"

# 3. Browser script: core bundle plus its lazy chunks (formguard.<chunk>.min.js)
#    A bundle older than any widget source (or its build script / generated messages) is stale,
#    and a zip never ships the placeholder: rebuild the widget when its dependencies are
#    installed, else stop -- an old or missing script can never be packaged.
BUNDLE="$OPEN/widget/dist/formguard.min.js"
stale() {
  [ -f "$BUNDLE" ] || return 1
  [ -n "$(find "$OPEN/widget/src" "$OPEN/widget/build.mjs" "$OPEN/widget/package.json" -type f -newer "$BUNDLE" 2>/dev/null | head -1)" ]
}
if stale || { [ ! -f "$BUNDLE" ] && [ "${1:-}" = "--zip" ]; }; then
  if [ -d "$OPEN/widget/node_modules" ] && command -v npm >/dev/null; then
    echo "widget: dist missing or older than the sources - rebuilding (npm run build)" >&2
    (cd "$OPEN/widget" && npm run build >&2)
  fi
  if stale || [ ! -f "$BUNDLE" ]; then
    echo "error: open/widget/dist is missing or older than the widget sources; run: cd open/widget && npm ci && npm run build" >&2
    exit 1
  fi
fi
mkdir -p "$PLUGIN/assets/js"
rm -f "$PLUGIN/assets/js/"formguard*.js
if [ -f "$BUNDLE" ]; then
  cp "$OPEN/widget/dist/"formguard*.min.js "$PLUGIN/assets/js/"
  echo "widget: copied $(ls "$OPEN/widget/dist/"formguard*.min.js | wc -l) file(s)"
else
  echo "warning: open/widget/dist/formguard.min.js not built - shipping a PLACEHOLDER script" >&2
  cat > "$PLUGIN/assets/js/formguard.min.js" <<'JS'
/* FormGuard PLACEHOLDER - the real browser script is built from open/widget (npm run build)
   and copied here by open/wordpress/build.sh. Server-side checks work without it. */
(function(){if(window.console){console.info("[FormGuard] placeholder script: browser checks are not active in this build");}})();
JS
fi

# 4. Optional zip (excludes nothing else: the plugin directory is exactly what ships)
if [ "${1:-}" = "--zip" ]; then
  if grep -q PLACEHOLDER "$PLUGIN/assets/js/formguard.min.js" 2>/dev/null || [ ! -f "$PLUGIN/assets/js/formguard.min.js" ]; then
    echo "error: refusing to zip: assets/js/formguard.min.js is missing or the placeholder; build the widget first (cd open/widget && npm ci && npm run build)" >&2
    exit 1
  fi
  if [ ! -f "$PLUGIN/license.txt" ]; then
    echo "error: refusing to zip: formguard/license.txt (GPL text) is missing" >&2
    exit 1
  fi
  VERSION="$(sed -n 's/^ \* Version: *//p' "$PLUGIN/formguard.php" | head -1)"
  mkdir -p "$HERE/dist"
  (cd "$HERE" && rm -f "dist/formguard-$VERSION.zip" && zip -qr "dist/formguard-$VERSION.zip" formguard -x '*.DS_Store')
  (cd "$HERE/dist" && sha256sum "formguard-$VERSION.zip" > "formguard-$VERSION.zip.sha256")
  echo "built dist/formguard-$VERSION.zip ($(cut -d' ' -f1 "$HERE/dist/formguard-$VERSION.zip.sha256"))"
fi
echo "plugin assembled in $PLUGIN"
