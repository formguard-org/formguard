#!/usr/bin/env bash
# Forms and pages for formbuilders.e2e.js on the throw-away WordPress of setup-wp.sh:
# activates Fluent Forms, Forminator, Ninja Forms and Formidable (free versions, downloaded
# by setup-wp.sh) and puts each plugin's demo/contact form on its own page. Idempotent.
# Prints the env vars the e2e needs: FF_PAGE FMN_PAGE NF_PAGE FRM_PAGE FMN_FORM.
#   DIR=… tests/e2e/setup-formbuilders.sh       (activate, create forms + pages)
#   DIR=… tests/e2e/setup-formbuilders.sh off   (deactivate them again)
# Run `off` before cf7.e2e.js: Forminator loads its fonts from fonts.bunny.net, which that
# test's "no request ever left this site" check rightly flags (it is not FormGuard traffic).
set -euo pipefail
DIR="${DIR:?set DIR to the scratch directory of setup-wp.sh}"
WP="$DIR/bin/wp --path=$DIR/wp"
wp() { $WP "$@"; }
if [ "${1:-}" = "off" ]; then
  wp plugin deactivate fluentform forminator ninja-forms formidable --quiet
  exit 0
fi
wp plugin activate fluentform forminator ninja-forms formidable --quiet

page() { # page <title> <shortcode>: id of the page, created once
  local id
  id="$(wp post list --post_type=page --title="$1" --field=ID --posts_per_page=1 | head -1)"
  [ -n "$id" ] || id="$(wp post create --post_type=page --post_status=publish --post_title="$1" --post_content="$2" --porcelain)"
  echo "$id"
}

# Fluent Forms creates "Contact Form Demo" (id 1: names, email, subject, message) on activation.
FF_PAGE="$(page 'FG Fluent' '[fluentform id="1"]')"
# Ninja Forms creates "Contact Me" (id 1: name, email, message) on activation.
NF_PAGE="$(page 'FG Ninja' '[ninja_form id=1]')"
# Formidable creates "Contact Us" (id 1: name, last, email, subject, message) on activation.
FRM_PAGE="$(page 'FG Formidable' '[formidable id=1]')"
# Forminator: build its own "Contact Form" template (name, email, phone, message) via its API.
# Forminator stores the title as the slug "fg-forminator", so look it up by name; reuse the form
# already on the page when there is one (re-runs must not create a second form).
FMN_FORM="$(wp post list --post_type=forminator_forms --name=fg-forminator --field=ID --posts_per_page=1 --orderby=ID --order=ASC | head -1)"
if [ -z "$FMN_FORM" ]; then
  FMN_FORM="$(wp eval '
    $t = new Forminator_Template_Contact_Form();
    $s = $t->settings();
    $s["formName"] = "FG Forminator";
    $id = Forminator_API::add_form( "FG Forminator", $t->fields(), $s );
    echo is_wp_error( $id ) ? "" : (int) $id;')"
fi
FMN_PAGE="$(page 'FG Forminator' "[forminator_form id=\"$FMN_FORM\"]")"
# The page embeds the form it was created with: report that one.
FMN_FORM="$(wp post get "$FMN_PAGE" --field=post_content | sed -n 's/.*forminator_form id="\([0-9]*\)".*/\1/p')"
echo "FF_PAGE=$FF_PAGE FMN_PAGE=$FMN_PAGE NF_PAGE=$NF_PAGE FRM_PAGE=$FRM_PAGE FMN_FORM=$FMN_FORM"
