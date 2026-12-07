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
	 * Admin-facing labels for message keys (settings screen), one per Messages::KEYS entry.
	 *
	 * @return array
	 */
	public static function key_labels() {
		return array(
			/* translators: {suggestion} is a literal placeholder; keep it untranslated. */
			'email_typo'       => __( 'Email: probable typo (write {suggestion} for the suggested address)', 'formguard' ),
			'email_syntax'     => __( 'Email: not a valid address', 'formguard' ),
			'email_disposable' => __( 'Email: disposable address', 'formguard' ),
			'email_role'       => __( 'Email: role account (info@, sales@ …)', 'formguard' ),
			'email_free'       => __( 'Email: free provider', 'formguard' ),
			'email_gibberish'  => __( 'Email: looks like random input, or a typo without a suggestion', 'formguard' ),
			'email_domain'     => __( 'Email: domain cannot receive mail', 'formguard' ),
			'email_blocked'    => __( 'Email: domain on your block-list', 'formguard' ),
			'phone_invalid'    => __( 'Phone: not a valid number', 'formguard' ),
			'phone_country'    => __( 'Phone: country not allowed', 'formguard' ),
			'phone_type'       => __( 'Phone: VoIP or premium-rate number', 'formguard' ),
			'url_invalid'      => __( 'URL: not a valid address', 'formguard' ),
			'url_unreachable'  => __( 'URL: not reachable', 'formguard' ),
			'url_parked'       => __( 'URL: parked domain', 'formguard' ),
			'url_private'      => __( 'URL: private or local address', 'formguard' ),
			'name_invalid'     => __( 'Name: too short, random or profane', 'formguard' ),
			'name_url'         => __( 'Name: contains a link', 'formguard' ),
			'retry'            => __( 'Field could not be verified (fail mode "closed")', 'formguard' ),
			'generic'          => __( 'Anything else', 'formguard' ),
		);
	}

	/**
	 * Human explanation of a reason code for the log screen.
	 *
	 * @param string $reason Reason code.
	 * @param string $type   Field type (email|phone|url|name), when known.
	 * @return string
	 */
	public static function explain( $reason, $type = '' ) {
		if ( 'name' === $type ) {
			$names = array(
				'contains_url' => __( 'The name contains a link or web address. Real names do not; links in name fields are a common way to post adverts.', 'formguard' ),
				'too_short'    => __( 'The name has fewer than two letters.', 'formguard' ),
				'gibberish'    => __( 'The name looks like random keyboard input, or contains three or more digits.', 'formguard' ),
				'profanity'    => __( 'The name contains a swear word.', 'formguard' ),
			);
			if ( isset( $names[ $reason ] ) ) {
				return $names[ $reason ];
			}
		}
		$map = array(
			'syntax'              => __( 'Not a well-formed value (typing error or junk).', 'formguard' ),
			'typo_suspected'      => __( 'The domain looks like a misspelling of a common provider; the visitor was offered the correction.', 'formguard' ),
			'disposable'          => __( 'Disposable (throw-away) email provider. These inboxes expire, so replies never arrive.', 'formguard' ),
			'role_account'        => __( 'Role address such as info@ or sales@, usually read by a team rather than a person.', 'formguard' ),
			'free_provider'       => __( 'Free email provider (e.g. Gmail). Blocked only if you require work addresses.', 'formguard' ),
			'domain_not_found'    => __( 'The domain does not exist in DNS.', 'formguard' ),
			'no_mx'               => __( 'The domain has no mail server, so it cannot receive email.', 'formguard' ),
			'null_mx'             => __( 'The domain explicitly declares that it accepts no email (null MX).', 'formguard' ),
			'parked_domain'       => __( 'The domain is parked (for sale / placeholder page).', 'formguard' ),
			'gibberish'           => __( 'The value looks like random keyboard input.', 'formguard' ),
			'blocklisted'         => __( 'The email domain is on your site block-list.', 'formguard' ),
			'unparseable'         => __( 'The phone number contains characters that do not belong in a phone number.', 'formguard' ),
			'invalid_for_region'  => __( 'The number is not valid for its country.', 'formguard' ),
			'too_short'           => __( 'The phone number has too few digits.', 'formguard' ),
			'too_long'            => __( 'The phone number has too many digits.', 'formguard' ),
			'country_not_allowed' => __( 'The phone number belongs to a country you did not allow.', 'formguard' ),
			'voip'                => __( 'The number is a VoIP (internet) number.', 'formguard' ),
			'premium_rate'        => __( 'The number is a premium-rate number.', 'formguard' ),
			'unsupported_scheme'  => __( 'The address is not a web address (e.g. javascript: or ftp:).', 'formguard' ),
			'unreachable'         => __( 'The website did not respond.', 'formguard' ),
			'private_address'     => __( 'The address points to a private or local network.', 'formguard' ),
			'unverified'          => __( 'The field could not be verified by the API and your fail mode is "closed".', 'formguard' ),
			'invalid'             => __( 'The API rated the value invalid.', 'formguard' ),
		);
		return $map[ $reason ] ?? __( 'Reason reported by the FormGuard API.', 'formguard' );
	}
}
