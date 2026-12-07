<?php
/**
 * Talks to the FormGuard API: site registration (only after the admin clicks "Connect")
 * and the public verification keys. No API call ever happens during a normal page load.
 *
 * @package FormGuard
 */

namespace FormGuard\WP;

use FormGuard\Sdk\Token\KeySet;

defined( 'ABSPATH' ) || exit;

/**
 * API client + key cache.
 */
class Keys {

	const TRANSIENT    = 'formguard_keys';
	const REFRESH_LOCK = 'formguard_keys_lock';

	/**
	 * Current key set. Uses the 24 h transient; fetches only when it is empty, or when
	 * $refresh is true (unknown kid) and no refresh happened in the last 10 minutes.
	 *
	 * @param bool $refresh Force a refresh.
	 * @return KeySet
	 */
	public static function keyset( $refresh = false ) {
		$cached = get_transient( self::TRANSIENT );
		if ( is_array( $cached ) && $cached && ! $refresh ) {
			return new KeySet( $cached );
		}
		if ( '' === (string) Options::get( 'site_key' ) ) {
			return new KeySet( is_array( $cached ) ? $cached : array() );
		}
		if ( get_transient( self::REFRESH_LOCK ) ) {
			return new KeySet( is_array( $cached ) ? $cached : array() );
		}
		set_transient( self::REFRESH_LOCK, 1, 10 * MINUTE_IN_SECONDS );
		$fresh = self::fetch();
		if ( null === $fresh ) {
			return new KeySet( is_array( $cached ) ? $cached : array() );
		}
		return $fresh;
	}

	/**
	 * Fetch keys.json and cache it for 24 h. Called by the daily cron and on unknown kid.
	 *
	 * @return KeySet|null null on failure
	 */
	public static function fetch() {
		$res = wp_remote_get(
			Options::api_base() . '/v1/keys.json',
			array(
				'timeout' => 5,
				'headers' => array( 'Accept' => 'application/json' ),
			)
		);
		if ( is_wp_error( $res ) || 200 !== (int) wp_remote_retrieve_response_code( $res ) ) {
			return null;
		}
		$set = KeySet::fromJson( (string) wp_remote_retrieve_body( $res ) );
		if ( $set->isEmpty() ) {
			return null;
		}
		set_transient( self::TRANSIENT, $set->toArray(), DAY_IN_SECONDS );
		return $set;
	}

	/**
	 * Register this site (POST /v1/sites). Only called from the admin's "Connect" click.
	 *
	 * @return string|\WP_Error site key
	 */
	public static function register_site() {
		$domain = (string) wp_parse_url( home_url(), PHP_URL_HOST );
		if ( '' === $domain ) {
			return new \WP_Error( 'formguard_domain', __( 'Could not determine this site\'s domain.', 'formguard' ) );
		}
		$res = wp_remote_post(
			Options::api_base() . '/v1/sites',
			array(
				'timeout' => 10,
				'headers' => array(
					'Content-Type' => 'application/json',
					'Accept'       => 'application/json',
				),
				'body'    => wp_json_encode( array( 'domain' => $domain ) ),
			)
		);
		if ( is_wp_error( $res ) ) {
			return $res;
		}
		$code = (int) wp_remote_retrieve_response_code( $res );
		$body = json_decode( (string) wp_remote_retrieve_body( $res ), true );
		$key  = is_array( $body ) && isset( $body['site_key'] ) ? (string) $body['site_key'] : '';
		if ( $code < 200 || $code >= 300 || ! preg_match( '/^fg_pub_[A-Za-z0-9_-]{4,128}$/', $key ) ) {
			return new \WP_Error(
				'formguard_register',
				/* translators: %d: HTTP status code */
				sprintf( __( 'The FormGuard API did not return a site key (HTTP %d). Please try again later.', 'formguard' ), $code )
			);
		}
		return $key;
	}
}
