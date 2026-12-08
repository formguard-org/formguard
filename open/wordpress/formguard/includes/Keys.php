<?php
/**
 * Downloads the FormGuard API's public verification keys (only once an administrator has
 * clicked "Switch on free protection"). The public keys are downloaded once a day; that
 * request carries no visitor data.
 *
 * The keys are cached in a transient for 48 hours and refreshed in the background by
 * wp-cron (the daily event, and a one-off event when the cache is a day old or a token names
 * a key this site does not have yet). A form submission never waits on a key download while
 * a cached key set exists; only the very first download, before anything is cached, may
 * happen inline. Without keys a submission is accepted (fail open).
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
	const REFRESH_HOOK = 'formguard_refresh_keys';

	/**
	 * How long the cached keys are kept (seconds): two days, so one missed daily refresh
	 * does not empty the cache.
	 */
	const TTL = 2 * DAY_IN_SECONDS;

	/**
	 * Age (seconds) after which a background refresh is scheduled.
	 */
	const STALE_AFTER = DAY_IN_SECONDS;

	/**
	 * Current key set. Serves the cache; a stale cache, or $refresh (a token named an unknown
	 * key), schedules a background refresh instead of downloading now. Only when nothing is
	 * cached at all are the keys downloaded inline, at most once per 10 minutes.
	 *
	 * @param bool $refresh A token named a key that is not in the cache.
	 * @return KeySet
	 */
	public static function keyset( $refresh = false ) {
		$cached = self::cached();
		if ( ! Options::connected() ) {
			return new KeySet( $cached ? $cached['keys'] : array() );
		}
		if ( $cached ) {
			if ( $refresh || time() - $cached['at'] >= self::STALE_AFTER ) {
				self::schedule_refresh();
			}
			return new KeySet( $cached['keys'] );
		}
		if ( get_transient( self::REFRESH_LOCK ) ) {
			return new KeySet();
		}
		set_transient( self::REFRESH_LOCK, 1, 10 * MINUTE_IN_SECONDS );
		$fresh = self::fetch();
		return null === $fresh ? new KeySet() : $fresh;
	}

	/**
	 * The cached keys and when they were downloaded, or null when nothing usable is cached.
	 * Also reads the older cache format (a plain kid => key array, treated as stale).
	 *
	 * @return array{keys: array, at: int}|null
	 */
	public static function cached() {
		$c = get_transient( self::TRANSIENT );
		if ( ! is_array( $c ) || ! $c ) {
			return null;
		}
		if ( isset( $c['keys'] ) && is_array( $c['keys'] ) ) {
			return $c['keys'] ? array(
				'keys' => $c['keys'],
				'at'   => (int) ( $c['at'] ?? 0 ),
			) : null;
		}
		return array(
			'keys' => $c,
			'at'   => 0,
		);
	}

	/**
	 * Ask wp-cron for a one-off background refresh, unless one is queued or a download
	 * happened in the last 10 minutes.
	 */
	public static function schedule_refresh() {
		if ( get_transient( self::REFRESH_LOCK ) || wp_next_scheduled( self::REFRESH_HOOK ) ) {
			return;
		}
		wp_schedule_single_event( time(), self::REFRESH_HOOK );
	}

	/**
	 * Background refresh (the one-off wp-cron event).
	 */
	public static function refresh() {
		if ( ! Options::connected() || get_transient( self::REFRESH_LOCK ) ) {
			return;
		}
		set_transient( self::REFRESH_LOCK, 1, 10 * MINUTE_IN_SECONDS );
		self::fetch();
	}

	/**
	 * Download keys.json and cache it for 48 h. Called on the switch-on click, by wp-cron,
	 * and inline only when nothing is cached yet.
	 *
	 * @return KeySet|null null on failure (the cache is left as it was)
	 */
	public static function fetch() {
		$res = wp_remote_get(
			Options::api_base() . '/v1/keys.json',
			array(
				'timeout'    => 5,
				// A neutral user agent: WordPress's default one would send this site's address.
				'user-agent' => 'FormGuard-WordPress/' . FORMGUARD_VERSION,
				'headers'    => array( 'Accept' => 'application/json' ),
			)
		);
		if ( is_wp_error( $res ) || 200 !== (int) wp_remote_retrieve_response_code( $res ) ) {
			return null;
		}
		$set = KeySet::fromJson( (string) wp_remote_retrieve_body( $res ) );
		if ( $set->isEmpty() ) {
			return null;
		}
		set_transient(
			self::TRANSIENT,
			array(
				'at'   => time(),
				'keys' => $set->toArray(),
			),
			self::TTL
		);
		return $set;
	}
}
