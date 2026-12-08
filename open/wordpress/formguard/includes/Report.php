<?php
/**
 * Same-origin REST routes for the browser script: block reports and allow-list questions.
 *
 * Block reports. In active mode the script stops a submit in the
 * browser, so the form never reaches this server and the form plugin hooks never run. The
 * script then sends one small, fire-and-forget report to this same-origin REST route:
 * {token, form, fields} -- the verdict token it already holds, the form's id attribute and the
 * names of the fields it blocked on. Nothing is sent to the FormGuard API.
 *
 * The route needs no login and no nonce (pages are often cached), so nothing in the request is
 * trusted: the body is capped, each network (an IPv4 address, an IPv6 /64) may send a few
 * reports per minute and the whole site at most SITE_RATE (RateLimit: bounded counters, the
 * address itself is not stored), each token is logged once, and only what the token's verified
 * signature proves is logged (Engine::report). The log itself is capped too (Log::prune).
 *
 * Allow-list questions (formguard/v1/allowed): single values allowed from the log are not listed
 * in the page (a hash of an address can be tested against any candidate address offline). When
 * the script is about to block a field, it posts {hash} -- the binding hash the API already
 * receives, never a value -- and gets {allowed: true|false}. Rate-limited per network like
 * reports. The script treats any other answer (429, an error, a security plugin's 401) as
 * "unknown" and then does not block in the browser; this server still applies the allow-list.
 *
 * @package FormGuard
 */

namespace FormGuard\WP;

defined( 'ABSPATH' ) || exit;

/**
 * REST route formguard/v1/report.
 */
class Report {

	const NAMESPACE_V1 = 'formguard/v1';
	const ROUTE        = '/report';
	const ALLOWED      = '/allowed';
	/** A token (up to 16,384 bytes, Engine::clean_token), a form id and 10 field names. */
	const MAX_BODY     = 20480;
	const MAX_FIELDS   = 10;
	const RATE_LIMIT   = 10;
	const RATE_WINDOW  = RateLimit::WINDOW;
	const ALLOWED_RATE = 30;
	/**
	 * Reports per minute for the whole site, whatever the address: 30 times one network's
	 * share (RATE_LIMIT), so a few networks cannot use it up. Under a wide attack some browser
	 * reports are dropped (429); the server-side checks of submitted forms are unaffected.
	 */
	const SITE_RATE = 300;
	/** Per minute, shared by all networks beyond RateLimit::MAX_BUCKETS on /report. */
	const REPORT_OVERFLOW = 100;
	/** Per minute, shared by all networks beyond RateLimit::MAX_BUCKETS on /allowed. */
	const ALLOWED_OVERFLOW = 300;

	/**
	 * Register the route (only while FormGuard is switched on).
	 */
	public static function init() {
		if ( Options::connected() ) {
			add_action( 'rest_api_init', array( __CLASS__, 'register' ) );
		}
	}

	/**
	 * Route registration.
	 */
	public static function register() {
		register_rest_route(
			self::NAMESPACE_V1,
			self::ROUTE,
			array(
				'methods'             => 'POST',
				'callback'            => array( __CLASS__, 'handle' ),
				// Public on purpose: visitors are not logged in. Everything is verified below.
				'permission_callback' => '__return_true',
			)
		);
		register_rest_route(
			self::NAMESPACE_V1,
			self::ALLOWED,
			array(
				'methods'             => 'POST',
				'callback'            => array( __CLASS__, 'handle_allowed' ),
				// Public on purpose, as above: answers only yes/no for one hash, rate-limited.
				'permission_callback' => '__return_true',
			)
		);
	}

	/**
	 * Is one binding hash on the site's allow-list? 200 {allowed: bool}; 400 for anything but a
	 * small JSON body with a SHA-256 hex hash; 413 oversized; 429 over the per-IP limit.
	 *
	 * @param \WP_REST_Request $request Request.
	 * @return \WP_REST_Response
	 */
	public static function handle_allowed( $request ) {
		$body = (string) $request->get_body();
		if ( strlen( $body ) > 256 ) {
			return new \WP_REST_Response( null, 413 );
		}
		if ( ! RateLimit::hit_network( 'a', self::ALLOWED_RATE, self::ALLOWED_OVERFLOW ) ) {
			return new \WP_REST_Response( null, 429 );
		}
		$data = json_decode( $body, true );
		$hash = is_array( $data ) && is_string( $data['hash'] ?? null ) ? strtolower( $data['hash'] ) : '';
		if ( ! preg_match( '/^[a-f0-9]{64}$/', $hash ) ) {
			return new \WP_REST_Response( null, 400 );
		}
		return new \WP_REST_Response( array( 'allowed' => isset( Options::allow_hashes()[ $hash ] ) ), 200 );
	}

	/**
	 * The allow-list route's URL for the browser script. Always set (the route exists whenever
	 * FormGuard is switched on): a page cached before the first value was allowed must still ask.
	 *
	 * @return string
	 */
	public static function allowed_url() {
		return rest_url( self::NAMESPACE_V1 . self::ALLOWED );
	}

	/**
	 * The route's URL for the browser script.
	 *
	 * @return string
	 */
	public static function url() {
		return rest_url( self::NAMESPACE_V1 . self::ROUTE );
	}

	/**
	 * Handle one report. Always answers 204 for a well-sized request (nothing to learn from the
	 * answer); 413 for an oversized body and 429 when the network or the site is over its limit.
	 *
	 * @param \WP_REST_Request $request Request.
	 * @return \WP_REST_Response
	 */
	public static function handle( $request ) {
		$body = (string) $request->get_body();
		if ( strlen( $body ) > self::MAX_BODY ) {
			return new \WP_REST_Response( null, 413 );
		}
		if ( ! RateLimit::hit_network( 'r', self::RATE_LIMIT, self::REPORT_OVERFLOW ) || ! RateLimit::hit_site( 'report', self::SITE_RATE ) ) {
			return new \WP_REST_Response( null, 429 );
		}
		$data = json_decode( $body, true );
		if ( is_array( $data ) ) {
			self::process( $data );
		}
		return new \WP_REST_Response( null, 204 );
	}

	/**
	 * Validate the report's shape and log it through the engine, once per token.
	 *
	 * @param array $data Decoded body.
	 * @return int Entries logged.
	 */
	public static function process( array $data ) {
		$token = Engine::clean_token( $data['token'] ?? '' );
		if ( '' === $token || ! is_array( $data['fields'] ?? null ) ) {
			return 0;
		}
		$names = array();
		foreach ( array_slice( $data['fields'], 0, self::MAX_FIELDS ) as $name ) {
			if ( is_string( $name ) && '' !== $name && strlen( $name ) <= 191 ) {
				$names[] = $name;
			}
		}
		$form = is_string( $data['form'] ?? null ) ? substr( sanitize_key( $data['form'] ), 0, 64 ) : '';
		// Kept a little longer than a token lives (30 minutes): the same token is logged once.
		if ( ! $names || ! RateLimit::once( 'rep_' . $token, 35 * MINUTE_IN_SECONDS ) ) {
			return 0;
		}
		return Engine::instance()->report( $token, $names, $form );
	}
}
