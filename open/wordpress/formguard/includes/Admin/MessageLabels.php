<?php
/**
 * Admin-facing texts about visitor messages: settings labels per message key and log
 * explanations per reason code. (The visitor messages themselves are generated from
 * open/spec/messages.json into includes/Messages.php.)
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Admin;

defined( 'ABSPATH' ) || exit;

/**
 * Labels and explanations for the settings and log screens.
 */
class MessageLabels {

	/**
	 * Admin-facing labels for message keys (settings screen): every Messages::KEYS entry a
	 * visitor can actually see. email_free is shown only with the optional "Only accept business
	 * email addresses" setting. A custom text an earlier version stored for the removed
	 * email_role is never shown and is cleared on the next save.
	 *
	 * @return array
	 */
	public static function key_labels() {
		return array(
			/* translators: {suggestion} is a literal placeholder; keep it untranslated. */
			'email_typo'       => __( 'Email: probable typo (write {suggestion} for the suggested address)', 'formguard' ),
			// Link text next to a typo suggestion: the visitor keeps the typed address.
			'email_keep'       => __( 'Email: link to keep the typed address after a typo suggestion', 'formguard' ),
			'email_syntax'     => __( 'Email: not a valid address', 'formguard' ),
			'email_disposable' => __( 'Email: disposable address', 'formguard' ),
			'email_free'       => __( 'Email: free provider, when only business addresses are accepted', 'formguard' ),
			// The message for a probable typo when no suggestion can be shown (key name kept
			// for stored custom texts).
			'email_gibberish'  => __( 'Email: probable typo, no suggestion available', 'formguard' ),
			'email_domain'     => __( 'Email: domain cannot receive mail', 'formguard' ),
			'phone_invalid'    => __( 'Phone: not a valid number', 'formguard' ),
			'phone_country'    => __( 'Phone: country not allowed', 'formguard' ),
			'phone_type'       => __( 'Phone: VoIP or premium-rate number', 'formguard' ),
			'url_invalid'      => __( 'URL: not a valid address', 'formguard' ),
			'url_unreachable'  => __( 'URL: not reachable', 'formguard' ),
			'url_parked'       => __( 'URL: parked domain', 'formguard' ),
			'url_private'      => __( 'URL: private or local address', 'formguard' ),
			'retry'            => __( 'Field could not be checked yet', 'formguard' ),
			'generic'          => __( 'Anything else', 'formguard' ),
		);
	}

	/**
	 * Human explanation of a reason code for the log screen.
	 *
	 * @param string $reason Reason code.
	 * @return string
	 */
	public static function explain( $reason ) {
		$map = array(
			'syntax'              => __( 'Not a well-formed value (typing error or junk).', 'formguard' ),
			'typo_suspected'      => __( 'The domain looks like a misspelling of a common provider; the visitor was offered the correction.', 'formguard' ),
			'typo_confirmed'      => __( 'The visitor was offered a correction for a probable typo and chose to keep the address. For information only; never blocked.', 'formguard' ),
			'disposable'          => __( 'Disposable (throw-away) email provider. These inboxes expire, so replies never arrive.', 'formguard' ),
			'free_provider'       => __( 'Free email provider (e.g. Gmail). Blocked only when you accept business addresses only.', 'formguard' ),
			'token_missing'       => __( 'The submission carried no FormGuard result (JavaScript off, the script blocked, or a direct post).', 'formguard' ),
			'token_invalid'       => __( 'The submission carried a FormGuard result that is forged, broken or made for another site. Accepted unless the strict setting is on.', 'formguard' ),
			'token_expired'       => __( 'The submission carried an expired FormGuard result (the page was open for a long time). Accepted unless the strict setting is on.', 'formguard' ),
			'token_mismatch'      => __( 'The submission carried a FormGuard result for another value than the one sent. Accepted unless the strict setting is on.', 'formguard' ),
			'domain_not_found'    => __( 'The domain does not exist in DNS.', 'formguard' ),
			'no_mx'               => __( 'The domain has no mail server, so it cannot receive email.', 'formguard' ),
			'null_mx'             => __( 'The domain explicitly declares that it accepts no email (null MX).', 'formguard' ),
			'parked_domain'       => __( 'The domain is parked (for sale / placeholder page).', 'formguard' ),
			'unparseable'         => __( 'The phone number contains characters that do not belong in a phone number.', 'formguard' ),
			'invalid_for_region'  => __( 'The number is not valid for its country.', 'formguard' ),
			'too_short'           => __( 'The phone number has too few digits.', 'formguard' ),
			'too_long'            => __( 'The phone number has too many digits.', 'formguard' ),
			'country_not_allowed' => __( 'The phone number belongs to a country you did not allow.', 'formguard' ),
			'country_unknown'     => __( 'The number has no country code and its country could not be inferred, so it was not checked. Never blocked.', 'formguard' ),
			'voip'                => __( 'The number is a VoIP (internet) number.', 'formguard' ),
			'premium_rate'        => __( 'The number is a premium-rate number.', 'formguard' ),
			'unsupported_scheme'  => __( 'The address is not a web address (e.g. javascript: or ftp:).', 'formguard' ),
			'unreachable'         => __( 'The website did not respond.', 'formguard' ),
			'private_address'     => __( 'The address points to a private or local network.', 'formguard' ),
			'unverified'          => __( 'The field could not be checked by the API.', 'formguard' ),
			'invalid'             => __( 'The API rated the value invalid.', 'formguard' ),
		);
		return $map[ $reason ] ?? __( 'Reason reported by the FormGuard API.', 'formguard' );
	}
}
