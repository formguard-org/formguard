#!/usr/bin/env bash
# Throw-away WordPress for the e2e tests, entirely under $DIR (never inside the repo):
# private mysqld on a unix socket (no TCP), WordPress + CF7 + WPForms Lite + WooCommerce +
# FormGuard (symlinked from this repo), outgoing mail disabled, API base pointed at a dead
# port so nothing can leave the machine. Prints the BASE URL. Stop with: setup-wp.sh stop
# (Works where PHP lacks pdo_sqlite and ZipArchive, hence MySQL and tarballs.)
set -euo pipefail
DIR="${DIR:?set DIR to a scratch directory}"
REPO_PLUGIN="$(cd "$(dirname "$0")/../../formguard" && pwd)"
WP="$DIR/bin/wp --path=$DIR/wp"
if [ "${1:-}" = "stop" ]; then
  [ -f "$DIR/php.pid" ] && kill "$(cat "$DIR/php.pid")" 2>/dev/null || true
  mysqladmin -uroot --socket="$DIR/mysql/sock" shutdown 2>/dev/null || true
  exit 0
fi
mkdir -p "$DIR/bin" "$DIR/dl" "$DIR/mysql"
[ -x "$DIR/bin/wp" ] || { curl -sSLo "$DIR/bin/wp" https://raw.githubusercontent.com/wp-cli/builds/gh-pages/phar/wp-cli.phar; chmod +x "$DIR/bin/wp"; }
[ -d "$DIR/mysql/data" ] || /usr/sbin/mysqld --no-defaults --initialize-insecure --datadir="$DIR/mysql/data" --user="$(whoami)"
/usr/sbin/mysqld --no-defaults --datadir="$DIR/mysql/data" --socket="$DIR/mysql/sock" --skip-networking --mysqlx=OFF \
  --pid-file="$DIR/mysql/pid" --log-error="$DIR/mysql/err.log" --innodb-buffer-pool-size=32M --performance-schema=OFF &
for _ in $(seq 1 30); do [ -S "$DIR/mysql/sock" ] && break; sleep 1; done
mysql -uroot --socket="$DIR/mysql/sock" -e "CREATE DATABASE IF NOT EXISTS wp"
if [ ! -d "$DIR/wp" ]; then
  (cd "$DIR" && curl -sSL https://wordpress.org/latest.tar.gz | tar xz && mv wordpress wp)
  for p in contact-form-7 wpforms-lite woocommerce plugin-check fluentform forminator ninja-forms formidable; do
    curl -sSLo "$DIR/dl/$p.zip" "https://downloads.wordpress.org/plugin/$p.latest-stable.zip"
    (cd "$DIR/wp/wp-content/plugins" && unzip -qo "$DIR/dl/$p.zip")
  done
  ln -sfn "$REPO_PLUGIN" "$DIR/wp/wp-content/plugins/formguard"
  mkdir -p "$DIR/wp/wp-content/mu-plugins"
  echo "<?php add_filter( 'pre_wp_mail', '__return_true' );" > "$DIR/wp/wp-content/mu-plugins/test-env.php"
fi
PORT="${PORT:-$(( 20000 + RANDOM % 20000 ))}"
if [ ! -f "$DIR/wp/wp-config.php" ]; then
  $WP config create --dbname=wp --dbuser=root --dbpass= --dbhost="localhost:$DIR/mysql/sock" --skip-check --quiet
  $WP config set FORMGUARD_API_BASE "http://127.0.0.1:9" --quiet
  $WP core install --url="http://127.0.0.1:$PORT" --title=FG --admin_user=admin --admin_password=admin-pass-123 --admin_email=admin@example.com --skip-email
  $WP plugin activate contact-form-7 formguard
  $WP post meta update 4 _form '<label> Your name [text* your-name] </label>
<label> Your email [email* your-email] </label>
<label> Phone [tel your-tel] </label>
<label> Website [url your-url] </label>
<label> Your message [textarea your-message] </label>
[submit "Submit"]'
  $WP post create --post_type=page --post_status=publish --post_title=Contact --post_content='[contact-form-7 id="4" title="Contact"]' --porcelain   # page 5
  $WP post create --post_type=page --post_status=publish --post_title=Plain --post_content='No form here.' --porcelain                            # page 6
fi
# exec: the recorded PID must be php itself (killing it also ends its workers), not a subshell.
(cd "$DIR/wp" && PHP_CLI_SERVER_WORKERS=3 exec php -S "127.0.0.1:$PORT" >"$DIR/php.log" 2>&1 </dev/null) &
echo $! >"$DIR/php.pid"
echo "BASE=http://127.0.0.1:$PORT"
