<?php
/**
 * Small, bounded rate limiting and "seen once" memory for the public REST routes (Report).
 *
 * With a persistent object cache (Redis, Memcached …) the counters live there. Without one
 * they live in TWO options (not autoloaded) holding small bounded maps, never one database row
 * per visitor address or per token: per-address transients would let anyone add unbounded rows
 * to wp_options by changing their address.
 *
 * Option layout (one window): site-wide counters by fixed name, kept apart from the network
 * maps so no number of networks can crowd them out; one map of network counters per route,
 * each holding at most MAX_BUCKETS networks; and per route one overflow counter shared by every
 * network that arrives once that route's map is full. A full map therefore slows new networks
 * down together (to the route's overflow limit) instead of refusing every visitor.
 *
 * The option counters are read-modify-write, not atomic: two requests at the same moment can
 * both count from the same value, so a limit may be exceeded by the number of concurrent
 * requests. Acceptable for flood control; the object-cache path is atomic (wp_cache_incr).
 *
 * Addresses are never stored: a bucket is a salted hash of the address's network (IPv4: the
 * address; IPv6: its /64, since one connection usually holds a whole /64).
 *
 * @package FormGuard
 */

namespace FormGuard\WP;

defined( 'ABSPATH' ) || exit;

/**
 * Fixed-window counters and a bounded "seen" set.
 */
class RateLimit {

	const OPTION      = 'formguard_rate';
	const SEEN_OPTION = 'formguard_seen';
	const GROUP       = 'formguard';
	const WINDOW      = 60;
	/** Most distinct network counters per route and window (option store). */
	const MAX_BUCKETS = 256;
	/** Most remembered ids (option store); the oldest are dropped first. */
	const MAX_SEEN = 2100;

	/**
	 * Count one request from the current visitor's network on $route; true while the network
	 * is within $limit for this window. Once the route's map is full, a network not yet in it
	 * is counted in the route's shared overflow counter against $overflow_limit instead.
	 *
	 * @param string   $route          Route prefix (short, fixed: 'a', 'r' …).
	 * @param int      $limit          Requests per network per WINDOW seconds.
	 * @param int      $overflow_limit Requests per WINDOW for all networks beyond the map.
	 * @param int|null $now            Unix time (tests).
	 * @return bool
	 */
	public static function hit_network( $route, $limit, $overflow_limit, $now = null ) {
		$route  = (string) $route;
		$bucket = self::visitor_bucket( $route );
		$window = self::window( $now );
		if ( self::object_cache() ) {
			// The cache evicts on its own: no map, so no overflow either.
			return self::cache_hit( 'rl_' . $bucket . '_' . $window, $limit );
		}
		$s   = self::load( $window );
		$map = is_array( $s['m'][ $route ] ?? null ) ? $s['m'][ $route ] : array();
		if ( isset( $map[ $bucket ] ) || count( $map ) < self::MAX_BUCKETS ) {
			$n = (int) ( $map[ $bucket ] ?? 0 );
			if ( $n >= $limit ) {
				return false;
			}
			$s['m'][ $route ][ $bucket ] = $n + 1;
		} else {
			$n = (int) ( $s['o'][ $route ] ?? 0 );
			if ( $n >= $overflow_limit ) {
				return false;
			}
			$s['o'][ $route ] = $n + 1;
		}
		update_option( self::OPTION, $s, false );
		return true;
	}

	/**
	 * Count one request in the site-wide counter $name; true while it is within $limit for
	 * this window. Site counters are kept outside the network maps.
	 *
	 * @param string   $name  Counter name (fixed, e.g. 'report').
	 * @param int      $limit Requests per WINDOW seconds.
	 * @param int|null $now   Unix time (tests).
	 * @return bool
	 */
	public static function hit_site( $name, $limit, $now = null ) {
		$name   = (string) $name;
		$window = self::window( $now );
		if ( self::object_cache() ) {
			return self::cache_hit( 'rl_site_' . $name . '_' . $window, $limit );
		}
		$s = self::load( $window );
		$n = (int) ( $s['s'][ $name ] ?? 0 );
		if ( $n >= $limit ) {
			return false;
		}
		$s['s'][ $name ] = $n + 1;
		update_option( self::OPTION, $s, false );
		return true;
	}

	/**
	 * The current window number.
	 *
	 * @param int|null $now Unix time (tests).
	 * @return int
	 */
	private static function window( $now ) {
		return intdiv( null === $now ? time() : (int) $now, self::WINDOW );
	}

	/**
	 * The stored counters for $window (fresh when the stored ones belong to another window).
	 *
	 * @param int $window Window number.
	 * @return array
	 */
	private static function load( $window ) {
		$s = get_option( self::OPTION, array() );
		if ( ! is_array( $s ) || ( $s['w'] ?? null ) !== $window ) {
			return array(
				'w' => $window,
				's' => array(),
				'm' => array(),
				'o' => array(),
			);
		}
		foreach ( array( 's', 'm', 'o' ) as $k ) {
			$s[ $k ] = is_array( $s[ $k ] ?? null ) ? $s[ $k ] : array();
		}
		return $s;
	}

	/**
	 * Object-cache counter: count one and compare. When the counter is missing (evicted, or
	 * never added), it is added and counted again; fail open only if that fails too.
	 *
	 * @param string $key   Cache key.
	 * @param int    $limit Limit.
	 * @return bool
	 */
	private static function cache_hit( $key, $limit ) {
		$n = wp_cache_incr( $key, 1, self::GROUP );
		if ( false === $n ) {
			wp_cache_add( $key, 0, self::GROUP, 2 * self::WINDOW );
			$n = wp_cache_incr( $key, 1, self::GROUP );
		}
		return false === $n || $n <= $limit;
	}

	/**
	 * True the first time $id is seen within $ttl seconds (then remembered), false afterwards.
	 *
	 * @param string   $id  Identifier (hashed here; may be long).
	 * @param int      $ttl Seconds to remember it.
	 * @param int|null $now Unix time (tests).
	 * @return bool
	 */
	public static function once( $id, $ttl, $now = null ) {
		$now = null === $now ? time() : (int) $now;
		$key = substr( hash( 'sha256', (string) $id ), 0, 24 );
		if ( self::object_cache() ) {
			return (bool) wp_cache_add( 'seen_' . $key, 1, self::GROUP, (int) $ttl );
		}
		$seen = get_option( self::SEEN_OPTION, array() );
		$seen = is_array( $seen ) ? $seen : array();
		if ( isset( $seen[ $key ] ) && (int) $seen[ $key ] > $now ) {
			return false;
		}
		$seen = array_filter(
			$seen,
			static function ( $exp ) use ( $now ) {
				return (int) $exp > $now;
			}
		);
		if ( count( $seen ) >= self::MAX_SEEN ) {
			asort( $seen );
			$seen = array_slice( $seen, count( $seen ) - self::MAX_SEEN + 1, null, true );
		}
		$seen[ $key ] = $now + (int) $ttl;
		update_option( self::SEEN_OPTION, $seen, false );
		return true;
	}

	/**
	 * The network a visitor address belongs to, for rate limiting: an IPv4 address as is, an
	 * IPv6 address as its /64 (an IPv4-mapped IPv6 address as the IPv4 address).
	 *
	 * @param string $ip Address (REMOTE_ADDR).
	 * @return string
	 */
	public static function network( $ip ) {
		$ip = trim( (string) $ip );
		if ( false !== filter_var( $ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6 ) ) {
			$bin = inet_pton( $ip );
			if ( false !== $bin && 16 === strlen( $bin ) ) {
				if ( str_repeat( "\0", 10 ) . "\xff\xff" === substr( $bin, 0, 12 ) ) {
					return (string) inet_ntop( substr( $bin, 12 ) );
				}
				return bin2hex( substr( $bin, 0, 8 ) ) . '/64';
			}
		}
		return $ip;
	}

	/**
	 * Bucket name for the current visitor's network: $prefix + a salted hash (no address).
	 *
	 * @param string $prefix Route prefix.
	 * @return string
	 */
	public static function visitor_bucket( $prefix ) {
		$ip = isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : '';
		return $prefix . substr( hash( 'sha256', self::network( $ip ) . wp_salt( 'nonce' ) ), 0, 16 );
	}

	/**
	 * Remove the stored maps (uninstall).
	 */
	public static function clear() {
		delete_option( self::OPTION );
		delete_option( self::SEEN_OPTION );
	}

	/**
	 * Whether a persistent object cache is in use.
	 *
	 * @return bool
	 */
	private static function object_cache() {
		return function_exists( 'wp_using_ext_object_cache' ) && wp_using_ext_object_cache()
			&& function_exists( 'wp_cache_add' ) && function_exists( 'wp_cache_incr' );
	}
}
