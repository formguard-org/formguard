<?php
// phpcs:ignoreFile
// Review 4: R4 rate-limit maps per route + shared overflow (an IPv6 /56 must not refuse every
// visitor), R5 site-wide report cap + object-cache re-initialisation, R6 log cap by counter.

namespace FormGuard\WP\Tests;

require_once __DIR__ . '/TestCase.php';

use FormGuard\WP\Log;
use FormGuard\WP\RateLimit;
use FormGuard\WP\Report;

final class Review4Test extends TestCase {

	protected function setUp(): void {
		parent::setUp();
		$_SERVER['REMOTE_ADDR'] = '203.0.113.7';
	}

	protected function tearDown(): void {
		unset( $GLOBALS['wpdb'] );
	}

	private function allowed_hit( $now ) {
		return RateLimit::hit_network( 'a', Report::ALLOWED_RATE, Report::ALLOWED_OVERFLOW, $now );
	}

	private function report_hit( $now ) {
		return RateLimit::hit_network( 'r', Report::RATE_LIMIT, Report::REPORT_OVERFLOW, $now )
			&& RateLimit::hit_site( 'report', Report::SITE_RATE, $now );
	}

	// ---------------------------------------------------------------- R4 (reviewer's probe)

	public function testAnIpv6Slash56DoesNotLockOutOtherVisitors() {
		// 256 distinct /64s (one /56) hit both routes at the start of a window.
		for ( $i = 0; $i < 256; $i++ ) {
			$_SERVER['REMOTE_ADDR'] = '2001:db8:0:' . dechex( $i ) . '::1';
			$this->allowed_hit( self::NOW );
			$this->report_hit( self::NOW );
		}
		$_SERVER['REMOTE_ADDR'] = '198.51.100.7';
		$this->assertTrue( $this->allowed_hit( self::NOW + 5 ), 'legit visitor on /allowed' );
		$this->assertTrue( $this->report_hit( self::NOW + 5 ), 'legit visitor on /report' );
		$s = \WPStub::$options[ RateLimit::OPTION ];
		$this->assertCount( RateLimit::MAX_BUCKETS, $s['m']['a'] );
		$this->assertCount( RateLimit::MAX_BUCKETS, $s['m']['r'] );
		$this->assertArrayHasKey( 'report', $s['s'], 'the site counter lives outside the maps' );
		$this->assertLessThan( 40000, strlen( serialize( $s ) ), 'the option stays small' );
		$this->assertStringNotContainsString( '2001:db8', serialize( $s ) );
		$this->assertStringNotContainsString( '198.51.100.7', serialize( $s ) );
	}

	public function testNetworksBeyondAFullMapShareOneOverflowLimit() {
		for ( $i = 0; $i < RateLimit::MAX_BUCKETS; $i++ ) {
			$_SERVER['REMOTE_ADDR'] = '10.1.0.' . $i;
			$this->assertTrue( RateLimit::hit_network( 'x', 5, 3, self::NOW ) );
		}
		// Three new networks fit in the overflow, the fourth does not.
		for ( $i = 0; $i < 3; $i++ ) {
			$_SERVER['REMOTE_ADDR'] = '10.2.0.' . $i;
			$this->assertTrue( RateLimit::hit_network( 'x', 5, 3, self::NOW ) );
		}
		$_SERVER['REMOTE_ADDR'] = '10.2.0.9';
		$this->assertFalse( RateLimit::hit_network( 'x', 5, 3, self::NOW ) );
		// Networks already in the map keep their own limit.
		$_SERVER['REMOTE_ADDR'] = '10.1.0.1';
		$this->assertTrue( RateLimit::hit_network( 'x', 5, 3, self::NOW ) );
		// Another route's map is separate.
		$_SERVER['REMOTE_ADDR'] = '10.2.0.9';
		$this->assertTrue( RateLimit::hit_network( 'y', 5, 3, self::NOW ) );
		// The next window starts empty.
		$this->assertTrue( RateLimit::hit_network( 'x', 5, 3, self::NOW + RateLimit::WINDOW ) );
	}

	public function testAddressesInOneSlash64AreOneNetwork() {
		$ok = 0;
		for ( $i = 0; $i < 100; $i++ ) {
			$_SERVER['REMOTE_ADDR'] = '2001:db8:1:2:' . dechex( $i ) . '::9';
			$ok += RateLimit::hit_network( 'r', Report::RATE_LIMIT, Report::REPORT_OVERFLOW, self::NOW ) ? 1 : 0;
		}
		$this->assertSame( Report::RATE_LIMIT, $ok );
	}

	// ---------------------------------------------------------------- R5 site cap

	public function testAFewNetworksCannotExhaustTheSiteWideReportCap() {
		$this->assertGreaterThanOrEqual( 20 * Report::RATE_LIMIT, Report::SITE_RATE );
		$n = 0;
		for ( $i = 0; $i < 8; $i++ ) {
			$_SERVER['REMOTE_ADDR'] = '203.0.113.' . $i;
			for ( $j = 0; $j < 20; $j++ ) {
				$n += $this->report_hit( self::NOW ) ? 1 : 0;
			}
		}
		$this->assertSame( 8 * Report::RATE_LIMIT, $n );
		$_SERVER['REMOTE_ADDR'] = '198.51.100.7';
		$this->assertTrue( $this->report_hit( self::NOW + 1 ), 'a legit report still gets through' );
	}

	public function testObjectCacheCounterIsReinitialisedWhenMissing() {
		\WPStub::$ext_cache = true;
		$this->assertTrue( RateLimit::hit_site( 'report', 2, self::NOW ) );
		$this->assertTrue( RateLimit::hit_site( 'report', 2, self::NOW ) );
		$this->assertFalse( RateLimit::hit_site( 'report', 2, self::NOW ) );
		// Evicted: the counter starts again at one instead of failing open forever.
		\WPStub::$cache = array();
		$this->assertTrue( RateLimit::hit_site( 'report', 2, self::NOW ) );
		$this->assertSame( 1, array_values( \WPStub::$cache )[0] );
		$this->assertTrue( RateLimit::hit_site( 'report', 2, self::NOW ) );
		$this->assertFalse( RateLimit::hit_site( 'report', 2, self::NOW ) );
		// Per network as well; no option row is written.
		for ( $i = 0; $i < 3; $i++ ) {
			$this->assertTrue( RateLimit::hit_network( 'r', 3, 0, self::NOW ) );
		}
		$this->assertFalse( RateLimit::hit_network( 'r', 3, 0, self::NOW ) );
		$this->assertArrayNotHasKey( RateLimit::OPTION, \WPStub::$options );
	}

	// ---------------------------------------------------------------- R6 log cap by counter

	public function testLogCapRunsEveryCapEveryInsertsWhateverTheIds() {
		$GLOBALS['wpdb'] = new class() {
			public $prefix    = 'wp_';
			public $insert_id = 1;
			public $fail      = false;
			public $queries   = array();
			public function prepare( $sql, ...$args ) {
				$args = is_array( $args[0] ?? null ) ? $args[0] : $args;
				return vsprintf( $sql, $args );
			}
			public function get_var( $sql ) {
				$this->queries[] = $sql;
				return '0';
			}
			public function query( $sql ) {
				$this->queries[] = $sql;
				return 0;
			}
			public function insert( $t, $row ) {
				if ( $this->fail ) {
					return false;
				}
				$this->insert_id += 2; // auto_increment_increment = 2: ids are always odd
				return 1;
			}
		};
		$o = new \FormGuard\WP\Outcome( new \FormGuard\WP\Field( 'e', 'email', 'jan@example.com' ) );
		for ( $i = 0; $i < Log::CAP_EVERY - 1; $i++ ) {
			Log::record( $o, 'cf7', '1' );
		}
		$this->assertCount( 0, $GLOBALS['wpdb']->queries );
		// A failed insert is not counted.
		$GLOBALS['wpdb']->fail = true;
		Log::record( $o, 'cf7', '1' );
		$this->assertCount( 0, $GLOBALS['wpdb']->queries );
		$GLOBALS['wpdb']->fail = false;
		Log::record( $o, 'cf7', '1' );
		$this->assertCount( 1, $GLOBALS['wpdb']->queries, 'cap_rows ran (one SELECT; nothing to delete)' );
		$this->assertSame( 0, \WPStub::$options[ Log::INSERTS_OPTION ] );
	}
}
