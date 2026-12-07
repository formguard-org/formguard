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
	const MONITOR_DAYS   = 7;
	const DEFAULT_API    = 'https://api.formguard.org';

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
		return array(
			'site_key'          => '',
			'mode'              => 'auto', // auto = monitor for MONITOR_DAYS after activation, then active.
			'fail_mode'         => 'open',
			'block_disposable'  => 1,
			'block_role'        => 0,
			'block_free'        => 0,
			'block_typos'       => 1,
			'block_voip'        => 0,
			'block_risky'       => 0,
			'block_name_url'    => 1,
			'block_name_risky'  => 0,
			'signals'           => 1,
			'allowed_countries' => '',
			'integrations'      => array_fill_keys( self::INTEGRATIONS, 1 ),
			'load_everywhere'   => 0,
			'retention_days'    => 30,
			'log_valid'         => 0,
			'messages'          => array_fill_keys( self::MESSAGE_KEYS, '' ),
			'excluded_forms'    => '',
			'allow_domains'     => '',
			'block_domains'     => '',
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
		$all            = array_merge( self::all(), $changes );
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
	 * End of the initial monitor period (unix time).
	 *
	 * @return int
	 */
	public static function monitor_until() {
		$at = (int) get_option( self::ACTIVATED_AT, 0 );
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
	 * Block-listed email domains.
	 *
	 * @return string[]
	 */
	public static function block_domains() {
		return self::lines( (string) self::get( 'block_domains' ) );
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
		$in  = is_array( $input ) ? $input : array();
		$out = $old;

		$out['mode']      = in_array( $in['mode'] ?? '', array( 'auto', 'monitor', 'active' ), true ) ? $in['mode'] : $old['mode'];
		$out['fail_mode'] = in_array( $in['fail_mode'] ?? '', array( 'open', 'closed' ), true ) ? $in['fail_mode'] : $old['fail_mode'];

		foreach ( array( 'block_disposable', 'block_role', 'block_free', 'block_typos', 'block_voip', 'block_risky', 'block_name_url', 'block_name_risky', 'signals', 'load_everywhere', 'log_valid' ) as $flag ) {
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
			$messages[ $key ] = sanitize_text_field( wp_unslash( $in['messages'][ $key ] ?? '' ) );
		}
		$out['messages'] = $messages;

		$excluded = array();
		foreach ( self::lines( sanitize_textarea_field( wp_unslash( $in['excluded_forms'] ?? '' ) ) ) as $line ) {
			if ( preg_match( '/^[a-z0-9_-]+:[a-z0-9_*-]+$/', $line ) ) {
				$excluded[] = $line;
			}
		}
		$out['excluded_forms'] = implode( "\n", $excluded );

		foreach ( array( 'allow_domains', 'block_domains' ) as $list ) {
			$domains = array();
			foreach ( self::lines( sanitize_textarea_field( wp_unslash( $in[ $list ] ?? '' ) ) ) as $d ) {
				$d = self::clean_domain( $d );
				if ( '' !== $d ) {
					$domains[] = $d;
				}
			}
			$out[ $list ] = implode( "\n", array_unique( $domains ) );
		}

		// The site key is only set by the connect action, never from the form.
		$out['site_key'] = $old['site_key'];
		self::$cache     = null;
		return $out;
	}
}
