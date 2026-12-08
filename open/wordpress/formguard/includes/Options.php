<?php
/**
 * Settings storage, defaults and sanitising.
 *
 * @package FormGuard
 */

namespace FormGuard\WP;

defined( 'ABSPATH' ) || exit;

/**
 * One option array (`formguard_settings`) plus a few small standalone options.
 */
class Options {

	const KEY            = 'formguard_settings';
	const ALLOW_HASHES   = 'formguard_allow_hashes';
	const ACTIVATED_AT   = 'formguard_activated_at';
	const NOTICE_PENDING = 'formguard_monitor_notice';
	const ACTIVE_NOTICE  = 'formguard_active_notice';
	const ENABLED        = 'formguard_enabled';
	const CONNECTED_AT   = 'formguard_connected_at';
	const WELCOME        = 'formguard_welcome_redirect';
	const CONNECT_SNOOZE = 'formguard_connect_snooze';
	const MONITOR_DAYS   = 7;
	const DEFAULT_API    = 'https://api.formguard.org';

	/**
	 * Visitor-message languages of the browser script (open/spec/messages.json `languages`).
	 *
	 * @var string[]
	 */
	/**
	 * Site rules (spec §5 table) => default. The names are the PHP SDK Policy's.
	 */
	const RULES = array(
		'block_typos'        => 1,
		'block_premium_rate' => 1,
		'block_parked'       => 0,
		'block_voip'         => 0,
		'block_unreachable'  => 0,
		'block_risky'        => 0,
	);

	/**
	 * Settings of earlier versions that no longer exist; dropped whenever the settings are saved.
	 * Role accounts and "random typing" (the API does not inspect the part before the @), the
	 * site key (keyless since v2), and the site's own block-list of email domains (the plugin
	 * does no checks of its own: without a verdict from the API nothing is blocked).
	 *
	 * @var string[]
	 */
	const OBSOLETE = array( 'site_key', 'block_disposable', 'block_free', 'block_role', 'block_gibberish', 'block_domains' );

	const LANGUAGES = array( 'en', 'nl', 'de', 'fr', 'es', 'it', 'pt', 'pl', 'sv', 'da', 'nb', 'fi', 'cs' );

	/**
	 * Field types a selector can be mapped to.
	 *
	 * @var string[]
	 */
	const FIELD_TYPES = array( 'email', 'phone', 'url', 'off' );

	/**
	 * Integration ids => labels (labels are translated at render time).
	 *
	 * @var string[]
	 */
	const INTEGRATIONS = array( 'cf7', 'wpforms', 'elementor', 'gravityforms', 'fluentforms', 'forminator', 'ninjaforms', 'formidable', 'woocommerce', 'comments', 'registration' );

	/**
	 * Custom visitor message keys (generated from open/spec/messages.json).
	 *
	 * @var string[]
	 */
	const MESSAGE_KEYS = Messages::KEYS;

	/**
	 * Cached settings for this request.
	 *
	 * @var array|null
	 */
	private static $cache = null;

	/**
	 * True while update() saves already-clean values (skips the form sanitizer).
	 *
	 * @var bool
	 */
	private static $internal = false;

	/**
	 * Defaults for every setting.
	 *
	 * @return array
	 */
	public static function defaults() {
		// Site rules (self::RULES: the spec §5 blocking table, same names and defaults as the
		// PHP SDK Policy and the browser script; API status "invalid" always blocks), then the rest.
		return self::RULES + array(
			'mode'              => 'auto', // auto = monitor for MONITOR_DAYS after activation, then active.
			'signals'           => 1,
			'allowed_countries' => '',
			'integrations'      => array_fill_keys( self::INTEGRATIONS, 1 ),
			'load_everywhere'   => 0,
			'retention_days'    => 30,
			'log_valid'         => 0,
			'messages'          => array_fill_keys( self::MESSAGE_KEYS, '' ),
			'excluded_forms'    => '',
			'allow_domains'     => '', // Only lets submissions through; there is no block-list.
			'field_map'         => '', // Lines of "css selector = email|phone|url|off".
			'form_skip'         => '', // Lines of css selectors of forms not to check.
			'language'          => 'auto', // auto = site language, then the visitor's browser.
		);
	}

	/**
	 * All settings merged with defaults.
	 *
	 * @return array
	 */
	public static function all() {
		if ( null === self::$cache ) {
			$stored = get_option( self::KEY, array() );
			$stored = is_array( $stored ) ? $stored : array();
			$merged = array_merge( self::defaults(), $stored );
			foreach ( array( 'integrations', 'messages' ) as $nested ) {
				$merged[ $nested ] = array_merge(
					self::defaults()[ $nested ],
					is_array( $stored[ $nested ] ?? null ) ? $stored[ $nested ] : array()
				);
			}
			self::$cache = $merged;
		}
		return self::$cache;
	}

	/**
	 * One setting.
	 *
	 * @param string $key Setting name.
	 * @return mixed
	 */
	public static function get( $key ) {
		$all = self::all();
		return $all[ $key ] ?? null;
	}

	/**
	 * Merge and save settings.
	 *
	 * @param array $changes Partial settings.
	 */
	public static function update( array $changes ) {
		$all = array_merge( self::all(), $changes );
		foreach ( self::OBSOLETE as $key ) {
			unset( $all[ $key ] );
		}
		self::$internal = true;
		update_option( self::KEY, $all );
		self::$internal = false;
		self::$cache    = null;
	}

	/**
	 * Drop the request cache (after update_option elsewhere, and in tests).
	 */
	public static function flush() {
		self::$cache = null;
	}

	/**
	 * Has an administrator switched FormGuard on ("Switch on free protection")? That click is
	 * the consent to using the FormGuard API. Until then the plugin performs no form checks at
	 * all: no script, no server-side blocking, nothing sent. There is no site key: the API
	 * knows the site by its domain.
	 *
	 * @return bool
	 */
	public static function connected() {
		return (bool) get_option( self::ENABLED, false );
	}

	/**
	 * This site's domain as the API identifies it: the spec §4.1 site domain of home_url()'s host
	 * (lowercase, IDNA A-label, ONE leading "www." removed only when a dot remains), computed by
	 * the bundled SDK (FormGuard\Sdk\Site, docs/v2-keyless.md §6: the same normalisation
	 * everywhere). Verdict tokens carry it as `sd`.
	 *
	 * @return string
	 */
	public static function site_domain() {
		$raw  = (string) wp_parse_url( home_url(), PHP_URL_HOST );
		$host = \FormGuard\Sdk\Site::domain( $raw );
		if ( null === $host ) {
			$host = strtolower( $raw );
		}
		/**
		 * Filters the site domain the plugin expects in verdict tokens (`sd`, spec §4.1).
		 *
		 * @param string $host Domain.
		 */
		return (string) apply_filters( 'formguard_site_domain', $host );
	}

	/**
	 * Field mapping for the browser script: css selector => email|phone|url|off.
	 *
	 * @param string|null $text Lines (default: the setting).
	 * @return array
	 */
	public static function field_map( $text = null ) {
		$out = array();
		foreach ( preg_split( '/\R/', null === $text ? (string) self::get( 'field_map' ) : (string) $text ) as $line ) {
			$line = trim( $line );
			$eq   = strrpos( $line, '=' );
			if ( self::comment( $line ) || false === $eq ) {
				continue;
			}
			$selector = trim( substr( $line, 0, $eq ) );
			$type     = strtolower( trim( substr( $line, $eq + 1 ) ) );
			if ( '' !== $selector && strlen( $selector ) <= 200 && in_array( $type, self::FIELD_TYPES, true ) ) {
				$out[ $selector ] = $type;
			}
		}
		return $out;
	}

	/**
	 * Forms the browser script skips: css selector => 'off'.
	 *
	 * @param string|null $text Lines (default: the setting).
	 * @return array
	 */
	public static function form_skip( $text = null ) {
		$out = array();
		foreach ( preg_split( '/\R/', null === $text ? (string) self::get( 'form_skip' ) : (string) $text ) as $line ) {
			$line = trim( $line );
			if ( ! self::comment( $line ) && strlen( $line ) <= 200 ) {
				$out[ $line ] = 'off';
			}
		}
		return $out;
	}

	/**
	 * Empty line or a comment ("# …"); "#id" is a css selector, not a comment.
	 *
	 * @param string $line Trimmed line.
	 * @return bool
	 */
	private static function comment( $line ) {
		return '' === $line || (bool) preg_match( '/^#(\s|$)/', $line );
	}

	/**
	 * Visitor language setting: 'auto' or a code from LANGUAGES.
	 *
	 * @return string
	 */
	public static function language() {
		$l = (string) self::get( 'language' );
		return in_array( $l, self::LANGUAGES, true ) ? $l : 'auto';
	}

	/**
	 * API base URL: constant FORMGUARD_API_BASE, then filter `formguard_api_base`.
	 *
	 * @return string
	 */
	public static function api_base() {
		$base = defined( 'FORMGUARD_API_BASE' ) ? (string) FORMGUARD_API_BASE : self::DEFAULT_API;
		return untrailingslashit( (string) apply_filters( 'formguard_api_base', $base ) );
	}

	/**
	 * Effective mode right now: 'monitor' or 'active'.
	 *
	 * @param int|null $now Unix time (tests).
	 * @return string
	 */
	public static function effective_mode( $now = null ) {
		$mode = self::get( 'mode' );
		if ( 'monitor' === $mode || 'active' === $mode ) {
			return $mode;
		}
		return ( $now ?? time() ) < self::monitor_until() ? 'monitor' : 'active';
	}

	/**
	 * End of the initial monitor period (unix time). The period starts when the site is first
	 * connected (protection starts then); sites connected before that was recorded count from
	 * activation. Not connected yet: it would start now.
	 *
	 * @return int
	 */
	public static function monitor_until() {
		$at = (int) get_option( self::CONNECTED_AT, 0 );
		if ( $at <= 0 && self::connected() ) {
			$at = (int) get_option( self::ACTIVATED_AT, 0 );
		}
		if ( $at <= 0 ) {
			$at = time();
		}
		return $at + self::MONITOR_DAYS * DAY_IN_SECONDS;
	}

	/**
	 * Is an integration switched on?
	 *
	 * @param string $id Integration id.
	 * @return bool
	 */
	public static function integration_enabled( $id ) {
		$list = self::get( 'integrations' );
		// Integrations added through the `formguard_integrations` filter have no setting: on.
		return ! array_key_exists( $id, $list ) || ! empty( $list[ $id ] );
	}

	/**
	 * Is a form opted out? Lines of "integration:form_id" in the settings, plus the
	 * `formguard_skip_form` filter.
	 *
	 * @param string $integration Integration id.
	 * @param string $form_id     Form id.
	 * @return bool
	 */
	public static function form_excluded( $integration, $form_id ) {
		$needle = strtolower( $integration . ':' . $form_id );
		$lines  = self::lines( (string) self::get( 'excluded_forms' ) );
		$skip   = in_array( $needle, $lines, true ) || in_array( strtolower( $integration . ':*' ), $lines, true );
		return (bool) apply_filters( 'formguard_skip_form', $skip, $integration, (string) $form_id );
	}

	/**
	 * The site rules as the PHP SDK Policy takes them (snake_case => bool).
	 *
	 * @return array<string,bool>
	 */
	public static function rules() {
		$out = array();
		foreach ( array_keys( self::RULES ) as $rule ) {
			$out[ $rule ] = (bool) self::get( $rule );
		}
		return $out;
	}

	/**
	 * Rules the admin changed from the spec default (for the browser script, which has the
	 * same defaults built in).
	 *
	 * @return array<string,bool>
	 */
	public static function changed_rules() {
		$out = array();
		foreach ( self::rules() as $rule => $on ) {
			if ( (bool) self::RULES[ $rule ] !== $on ) {
				$out[ $rule ] = $on;
			}
		}
		return $out;
	}

	/**
	 * Allowed phone countries as ISO alpha-2 codes.
	 *
	 * @return string[]
	 */
	public static function allowed_countries() {
		$out = array();
		foreach ( preg_split( '/[\s,;]+/', strtoupper( (string) self::get( 'allowed_countries' ) ) ) as $c ) {
			if ( preg_match( '/^[A-Z]{2}$/', $c ) ) {
				$out[] = $c;
			}
		}
		return array_values( array_unique( $out ) );
	}

	/**
	 * Allow-listed email domains.
	 *
	 * @return string[]
	 */
	public static function allow_domains() {
		return self::lines( (string) self::get( 'allow_domains' ) );
	}

	/**
	 * Allow-listed value hashes (hash => array meta).
	 *
	 * @return array
	 */
	public static function allow_hashes() {
		$h = get_option( self::ALLOW_HASHES, array() );
		return is_array( $h ) ? $h : array();
	}

	/**
	 * Add a value hash to the allow-list.
	 *
	 * @param string $hash  sha256 hex.
	 * @param string $type  Field type.
	 * @param string $label Masked value for display.
	 */
	public static function add_allow_hash( $hash, $type, $label ) {
		if ( ! preg_match( '/^[a-f0-9]{64}$/', $hash ) ) {
			return;
		}
		$all          = self::allow_hashes();
		$all[ $hash ] = array(
			't' => sanitize_key( $type ),
			'l' => sanitize_text_field( $label ),
			'd' => time(),
		);
		update_option( self::ALLOW_HASHES, $all, false );
	}

	/**
	 * Add a domain to the allow-list setting.
	 *
	 * @param string $domain Domain.
	 */
	public static function add_allow_domain( $domain ) {
		$domain = self::clean_domain( $domain );
		if ( '' === $domain ) {
			return;
		}
		$list = self::allow_domains();
		if ( ! in_array( $domain, $list, true ) ) {
			$list[] = $domain;
			self::update( array( 'allow_domains' => implode( "\n", $list ) ) );
		}
	}

	/**
	 * Non-empty, lower-cased, trimmed lines.
	 *
	 * @param string $text Text.
	 * @return string[]
	 */
	public static function lines( $text ) {
		$out = array();
		foreach ( preg_split( '/\R/', $text ) as $line ) {
			$line = strtolower( trim( $line ) );
			if ( '' !== $line && '#' !== $line[0] ) {
				$out[] = $line;
			}
		}
		return $out;
	}

	/**
	 * Normalise a domain typed by the admin ("@Example.com " → "example.com").
	 *
	 * @param string $domain Domain.
	 * @return string
	 */
	public static function clean_domain( $domain ) {
		$domain = strtolower( trim( (string) $domain ) );
		$domain = ltrim( $domain, '@.' );
		$domain = rtrim( $domain, '.' );
		if ( function_exists( 'idn_to_ascii' ) && preg_match( '/[^\x00-\x7F]/', $domain ) ) {
			$ascii  = idn_to_ascii( $domain, IDNA_NONTRANSITIONAL_TO_ASCII, INTL_IDNA_VARIANT_UTS46 );
			$domain = false === $ascii ? '' : $ascii;
		}
		return preg_match( '/^[a-z0-9.-]+\.[a-z0-9-]{2,}$/', $domain ) ? $domain : '';
	}

	/**
	 * Settings API sanitize callback.
	 *
	 * @param mixed $input Raw POSTed settings.
	 * @return array
	 */
	public static function sanitize( $input ) {
		if ( self::$internal && is_array( $input ) ) {
			return $input;
		}
		$old = self::all();
		// options.php has already unslashed the input (a second wp_unslash() would eat the
		// backslashes of CSS selectors such as #a\:b).
		$in  = is_array( $input ) ? $input : array();
		$out = $old;

		$out['mode'] = in_array( $in['mode'] ?? '', array( 'auto', 'monitor', 'active' ), true ) ? $in['mode'] : $old['mode'];

		foreach ( array_merge( array_keys( self::RULES ), array( 'signals', 'load_everywhere', 'log_valid' ) ) as $flag ) {
			$out[ $flag ] = empty( $in[ $flag ] ) ? 0 : 1;
		}

		$integrations = array();
		foreach ( self::INTEGRATIONS as $id ) {
			$integrations[ $id ] = empty( $in['integrations'][ $id ] ) ? 0 : 1;
		}
		$out['integrations'] = $integrations;

		$countries                = preg_split( '/[\s,;]+/', strtoupper( sanitize_text_field( $in['allowed_countries'] ?? '' ) ) );
		$countries                = array_filter(
			$countries,
			static function ( $c ) {
				return (bool) preg_match( '/^[A-Z]{2}$/', $c );
			}
		);
		$out['allowed_countries'] = implode( ', ', array_unique( $countries ) );

		$days                  = absint( $in['retention_days'] ?? 30 );
		$out['retention_days'] = max( 1, min( 365, $days ? $days : 30 ) );

		$messages = array();
		foreach ( self::MESSAGE_KEYS as $key ) {
			$messages[ $key ] = sanitize_text_field( $in['messages'][ $key ] ?? '' );
		}
		$out['messages'] = $messages;

		$excluded = array();
		foreach ( self::lines( sanitize_textarea_field( $in['excluded_forms'] ?? '' ) ) as $line ) {
			if ( preg_match( '/^[a-z0-9_-]+:[a-z0-9_*-]+$/', $line ) ) {
				$excluded[] = $line;
			}
		}
		$out['excluded_forms'] = implode( "\n", $excluded );

		$domains = array();
		foreach ( self::lines( sanitize_textarea_field( $in['allow_domains'] ?? '' ) ) as $d ) {
			$d = self::clean_domain( $d );
			if ( '' !== $d ) {
				$domains[] = $d;
			}
		}
		$out['allow_domains'] = implode( "\n", array_unique( $domains ) );

		$field_map = array();
		foreach ( self::field_map( sanitize_textarea_field( $in['field_map'] ?? '' ) ) as $sel => $type ) {
			$field_map[] = $sel . ' = ' . $type;
		}
		$out['field_map'] = implode( "\n", $field_map );
		$out['form_skip'] = implode( "\n", array_keys( self::form_skip( sanitize_textarea_field( $in['form_skip'] ?? '' ) ) ) );
		$lang             = sanitize_key( $in['language'] ?? 'auto' );
		$out['language']  = in_array( $lang, self::LANGUAGES, true ) ? $lang : 'auto';

		// Whether FormGuard is on is never set from this form, only by the switch-on action.
		// Settings of earlier versions that no longer exist are dropped when saving.
		foreach ( self::OBSOLETE as $key ) {
			unset( $out[ $key ] );
		}
		self::$cache = null;
		return $out;
	}
}
