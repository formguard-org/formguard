<?php
/**
 * Visitor-facing messages for reason codes.
 *
 * GENERATED — edit open/spec/messages.json, then run `node open/spec/gen_messages.mjs`.
 * Admin labels and log explanations live in Admin/MessageLabels.php.
 *
 * @package FormGuard
 */

namespace FormGuard\WP;

defined( 'ABSPATH' ) || exit;

/**
 * Visitor messages (translatable). Each can be overridden in the settings.
 */
class Messages {

	/**
	 * Message keys, in settings order.
	 */
	const KEYS = array(
		'email_typo',
		'email_syntax',
		'email_disposable',
		'email_role',
		'email_free',
		'email_gibberish',
		'email_domain',
		'email_blocked',
		'phone_invalid',
		'phone_country',
		'phone_type',
		'url_invalid',
		'url_unreachable',
		'url_parked',
		'url_private',
		'name_invalid',
		'name_url',
		'retry',
		'generic',
	);

	/**
	 * Reason code => message key, per field type ('any': every type).
	 */
	const REASONS = array(
		'email' => array(
			'syntax'           => 'email_syntax',
			'typo_suspected'   => 'email_typo',
			'domain_not_found' => 'email_domain',
			'no_mx'            => 'email_domain',
			'null_mx'          => 'email_domain',
			'parked_domain'    => 'email_domain',
			'disposable'       => 'email_disposable',
			'role_account'     => 'email_role',
			'free_provider'    => 'email_free',
			'gibberish'        => 'email_gibberish',
			'blocklisted'      => 'email_blocked',
		),
		'phone' => array(
			'unparseable'         => 'phone_invalid',
			'invalid_for_region'  => 'phone_invalid',
			'too_short'           => 'phone_invalid',
			'too_long'            => 'phone_invalid',
			'country_not_allowed' => 'phone_country',
			'voip'                => 'phone_type',
			'premium_rate'        => 'phone_type',
		),
		'url'   => array(
			'syntax'             => 'url_invalid',
			'unsupported_scheme' => 'url_invalid',
			'domain_not_found'   => 'url_unreachable',
			'unreachable'        => 'url_unreachable',
			'parked_domain'      => 'url_parked',
			'private_address'    => 'url_private',
		),
		'name'  => array(
			'gibberish'    => 'name_invalid',
			'profanity'    => 'name_invalid',
			'too_short'    => 'name_invalid',
			'contains_url' => 'name_url',
		),
		'any'   => array(
			'unverified' => 'retry',
		),
	);

	/**
	 * Key for a reason without its own message.
	 */
	const FALLBACK = 'generic';

	/**
	 * Key used instead when the message's placeholder value (the suggestion) is missing.
	 */
	const WITHOUT_SUGGESTION = array(
		'email_typo' => 'email_gibberish',
	);

	/**
	 * Old custom-message keys still honoured: old => current.
	 */
	const ALIASES = array(
		'phone_voip' => 'phone_type',
	);

	/**
	 * Order in which a blocking reason is chosen for the visitor message.
	 */
	const PRIORITY = array(
		'typo_suspected',
		'blocklisted',
		'syntax',
		'unsupported_scheme',
		'unparseable',
		'too_short',
		'too_long',
		'invalid_for_region',
		'domain_not_found',
		'no_mx',
		'null_mx',
		'parked_domain',
		'disposable',
		'country_not_allowed',
		'private_address',
		'unreachable',
		'voip',
		'premium_rate',
		'contains_url',
		'role_account',
		'free_provider',
		'gibberish',
		'profanity',
		'unverified',
	);

	/**
	 * Default visitor messages by message key.
	 *
	 * @return array
	 */
	public static function defaults() {
		return array(
			/* translators: {suggestion} is replaced by the corrected email address, e.g. john@gmail.com. Keep {suggestion} untranslated. */
			'email_typo'       => __( 'Did you mean {suggestion}?', 'formguard' ),
			'email_syntax'     => __( 'Please enter an email address like name@example.com.', 'formguard' ),
			'email_disposable' => __( 'This looks like a temporary inbox. Please use an address you’ll keep, so our reply reaches you.', 'formguard' ),
			'email_role'       => __( 'Please use your own email address, not a shared one like info@.', 'formguard' ),
			'email_free'       => __( 'This form needs a work email address. Please use the one from your company.', 'formguard' ),
			'email_gibberish'  => __( 'Please double-check this email address.', 'formguard' ),
			'email_domain'     => __( 'This address can’t receive email. Please check the part after the @.', 'formguard' ),
			'email_blocked'    => __( 'Sorry, this form doesn’t accept addresses from this email provider. Please use another address.', 'formguard' ),
			'phone_invalid'    => __( 'Please check this phone number. From abroad? Start with your country code, e.g. +44.', 'formguard' ),
			'phone_country'    => __( 'Sorry, this form doesn’t accept phone numbers from this country.', 'formguard' ),
			'phone_type'       => __( 'Please enter a mobile or landline number.', 'formguard' ),
			'url_invalid'      => __( 'Please enter a web address like example.com.', 'formguard' ),
			'url_unreachable'  => __( 'This website could not be reached. Please check the address.', 'formguard' ),
			'url_parked'       => __( 'This website doesn’t seem to be in use. Please check the address.', 'formguard' ),
			'url_private'      => __( 'Please enter a public web address.', 'formguard' ),
			'name_invalid'     => __( 'Please enter your full name.', 'formguard' ),
			'name_url'         => __( 'Please leave links out of the name field.', 'formguard' ),
			'retry'            => __( 'We couldn’t check this field yet. Please wait a moment and submit again.', 'formguard' ),
			'generic'          => __( 'Please check this field.', 'formguard' ),
		);
	}

	/**
	 * Message key for a field type + reason code.
	 *
	 * @param string $type           email|phone|url|name.
	 * @param string $reason         Reason code.
	 * @param bool   $has_suggestion Whether a suggested value exists (typo).
	 * @return string
	 */
	public static function key_for( $type, $reason, $has_suggestion = true ) {
		$key = self::REASONS[ $type ][ $reason ] ?? self::REASONS['any'][ $reason ] ?? self::FALLBACK;
		if ( ! $has_suggestion && isset( self::WITHOUT_SUGGESTION[ $key ] ) ) {
			return self::WITHOUT_SUGGESTION[ $key ];
		}
		return $key;
	}

	/**
	 * Blocking reasons in message order (stable): typo_suspected first when there is a
	 * suggestion, last when there is none; unknown codes after the listed ones.
	 *
	 * @param string[] $reasons        Reason codes.
	 * @param bool     $has_suggestion Whether a suggested value exists.
	 * @return string[]
	 */
	public static function order( array $reasons, $has_suggestion ) {
		$ranked = array();
		foreach ( array_values( $reasons ) as $i => $reason ) {
			$rank = array_search( $reason, self::PRIORITY, true );
			if ( 'typo_suspected' === $reason && ! $has_suggestion ) {
				$rank = count( self::PRIORITY ) + 1;
			} elseif ( false === $rank ) {
				$rank = count( self::PRIORITY );
			}
			$ranked[] = array( $rank, $i, $reason );
		}
		sort( $ranked );
		return array_column( $ranked, 2 );
	}

	/**
	 * The admin's custom texts by message key (old keys mapped to current ones).
	 *
	 * @return array
	 */
	public static function custom() {
		$out = array();
		foreach ( (array) Options::get( 'messages' ) as $key => $text ) {
			if ( ! is_string( $text ) || '' === $text ) {
				continue;
			}
			if ( isset( self::ALIASES[ $key ] ) ) {
				$out += array( self::ALIASES[ $key ] => $text );
			} else {
				$out[ $key ] = $text;
			}
		}
		return $out;
	}

	/**
	 * Visitor message for a blocking reason, custom text first.
	 *
	 * @param string      $type       Field type.
	 * @param string      $reason     Reason code.
	 * @param string|null $suggestion Suggested full value (typo), or null.
	 * @return string
	 */
	public static function visitor( $type, $reason, $suggestion = null ) {
		$has      = null !== $suggestion && '' !== $suggestion;
		$key      = self::key_for( $type, $reason, $has );
		$custom   = self::custom();
		$defaults = self::defaults();
		$text     = $custom[ $key ] ?? $defaults[ $key ] ?? $defaults[ self::FALLBACK ];
		if ( $has ) {
			$text = str_replace( '{suggestion}', $suggestion, $text );
		}
		/**
		 * Filters the message shown to the visitor for a blocked field.
		 *
		 * @param string      $text       Message.
		 * @param string      $type       email|phone|url.
		 * @param string      $reason     Reason code.
		 * @param string|null $suggestion Suggested value.
		 */
		return (string) apply_filters( 'formguard_visitor_message', $text, $type, $reason, $suggestion );
	}

	/**
	 * All visitor messages (effective), for the browser script config.
	 *
	 * @return array
	 */
	public static function all_visitor() {
		return array_merge( self::defaults(), array_intersect_key( self::custom(), array_flip( self::KEYS ) ) );
	}
}
