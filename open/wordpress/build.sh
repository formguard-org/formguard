#!/usr/bin/env bash
# Assemble the FormGuard WordPress plugin from the rest of the open/ tree:
#   open/server-sdk/php/src/            -> formguard/lib/sdk/
#   open/lists/*.txt, domain_typos.json -> formguard/lists/
#   open/widget/dist/formguard*.min.js  -> formguard/assets/js/   (placeholder if not built yet)
# and optionally zip it:  ./build.sh --zip   -> dist/formguard-<version>.zip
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

# 2. Lists (a missing file just means an empty list at runtime)
mkdir -p "$PLUGIN/lists"
rm -f "$PLUGIN/lists/"*.txt "$PLUGIN/lists/"*.json
for f in disposable_domains.txt free_providers.txt role_prefixes.txt top_domains.txt domain_typos.json; do
  if [ -f "$OPEN/lists/$f" ]; then
    cp "$OPEN/lists/$f" "$PLUGIN/lists/$f"
  else
    echo "warning: open/lists/$f missing - plugin ships without it" >&2
  fi
done

# 3. Browser script: core bundle plus its lazy chunks (formguard.<chunk>.min.js)
mkdir -p "$PLUGIN/assets/js"
rm -f "$PLUGIN/assets/js/"formguard*.js
if [ -f "$OPEN/widget/dist/formguard.min.js" ]; then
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
  VERSION="$(sed -n 's/^ \* Version: *//p' "$PLUGIN/formguard.php" | head -1)"
  mkdir -p "$HERE/dist"
  (cd "$HERE" && rm -f "dist/formguard-$VERSION.zip" && zip -qr "dist/formguard-$VERSION.zip" formguard -x '*.DS_Store')
  echo "built dist/formguard-$VERSION.zip"
fi
echo "plugin assembled in $PLUGIN"
