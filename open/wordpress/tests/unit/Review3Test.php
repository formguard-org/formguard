<?php
// phpcs:ignoreFile
// Fable final review of 7ad819c: M3 report/log flood limits, L1 /allowed keyed on the IPv6 /64,
// L5 report body cap, L6 allow URL always in the config.

namespace FormGuard\WP\Tests;

require_once __DIR__ . '/TestCase.php';

use FormGuard\Sdk\Hash;
use FormGuard\WP\Log;
use FormGuard\WP\RateLimit;
use FormGuard\WP\Report;

final class Review3Test extends TestCase {

	protected function setUp(): void {
		parent::setUp();
		$_SERVER['REMOTE_ADDR'] = '203.0.113.7';
	}

	protected function tearDown(): void {
		unset( $GLOBALS['wpdb'] );
	}

	private function report( $body = '{}' ) {
		return Report::handle( new \WP_REST_Request( $body ) )->get_status();
	}

	private function allowed( $body = '{}' ) {
		return Report::handle_allowed( new \WP_REST_Request( $body ) )->get_status();
	}

	// ---------------------------------------------------------------- M3 site-wide cap

	public function testReportsAreCappedSiteWidePerMinute() {
		$ok = 0;
		for ( $i = 0; $i < 400; $i++ ) {
			$_SERVER['REMOTE_ADDR'] = '198.51.' . intdiv( $i, 256 ) . '.' . ( $i % 256 ); // a new address every time
			if ( 204 === $this->report() ) {
				++$ok;
			}
		}
		$this->assertSame( Report::SITE_RATE, $ok );
		$this->assertSame( 300, Report::SITE_RATE ); // raised in review 4 (R5)
	}

	// ---------------------------------------------------------------- M3 + L1 IPv6 /64

	public function testNetworkIsTheIpv4AddressOrTheIpv6Slash64() {
		$this->assertSame( '203.0.113.7', RateLimit::network( '203.0.113.7' ) );
		$this->assertSame( RateLimit::network( '2001:db8:1:2::1' ), RateLimit::network( '2001:db8:1:2:ffff:ffff:ffff:ffff' ) );
		$this->assertNotSame( RateLimit::network( '2001:db8:1:2::1' ), RateLimit::network( '2001:db8:1:3::1' ) );
		$this->assertSame( '20010db800010002/64', RateLimit::network( '2001:db8:1:2::1' ) );
		$this->assertSame( '192.0.2.1', RateLimit::network( '::ffff:192.0.2.1' ) );
	}

	public function testReportLimitIsPerIpv6Slash64() {
		for ( $i = 0; $i < Report::RATE_LIMIT; $i++ ) {
			$_SERVER['REMOTE_ADDR'] = '2001:db8:1:2::' . dechex( $i + 1 ); // rotating within one /64
			$this->assertSame( 204, $this->report() );
		}
		$_SERVER['REMOTE_ADDR'] = '2001:db8:1:2:aaaa::1';
		$this->assertSame( 429, $this->report() );
		$_SERVER['REMOTE_ADDR'] = '2001:db8:1:3::1'; // another /64
		$this->assertSame( 204, $this->report() );
	}

	public function testAllowedLimitIsPerIpv6Slash64AndAnswersOnlyForHashes() {
		$h = Hash::email( 'jan@nomx.example' );
		for ( $i = 0; $i < Report::ALLOWED_RATE; $i++ ) {
			$_SERVER['REMOTE_ADDR'] = '2001:db8:9:9::' . dechex( $i + 1 );
			$this->assertSame( 200, $this->allowed( json_encode( array( 'hash' => $h ) ) ) );
		}
		$_SERVER['REMOTE_ADDR'] = '2001:db8:9:9::ffff';
		$this->assertSame( 429, $this->allowed( json_encode( array( 'hash' => $h ) ) ) );
		$_SERVER['REMOTE_ADDR'] = '2001:db8:9:a::1';
		$this->assertSame( 200, $this->allowed( json_encode( array( 'hash' => $h ) ) ) );
		$this->assertSame( 400, $this->allowed( json_encode( array( 'hash' => 'jan@nomx.example' ) ) ) );
	}

	// ---------------------------------------------------------------- M3 bounded storage

	public function testCountersAndSeenTokensStayInTwoBoundedOptions() {
		for ( $i = 0; $i < 2 * RateLimit::MAX_BUCKETS; $i++ ) {
			$_SERVER['REMOTE_ADDR'] = '10.0.' . intdiv( $i, 256 ) . '.' . ( $i % 256 );
			RateLimit::hit_network( 'b', 5, 1000, self::NOW );
		}
		$this->assertSame( array(), \WPStub::$transients, 'no transient row per address' );
		$this->assertCount( RateLimit::MAX_BUCKETS, \WPStub::$options[ RateLimit::OPTION ]['m']['b'] );
		$this->assertSame( RateLimit::MAX_BUCKETS, \WPStub::$options[ RateLimit::OPTION ]['o']['b'], 'the rest share the overflow counter' );
		// The next window starts empty.
		$this->assertTrue( RateLimit::hit_network( 'b', 5, 1000, self::NOW + RateLimit::WINDOW ) );
		$this->assertCount( 1, \WPStub::$options[ RateLimit::OPTION ]['m']['b'] );

		for ( $i = 0; $i < RateLimit::MAX_SEEN + 50; $i++ ) {
			$this->assertTrue( RateLimit::once( 'tok' . $i, 2100, self::NOW + $i ) );
		}
		$this->assertCount( RateLimit::MAX_SEEN, \WPStub::$options[ RateLimit::SEEN_OPTION ] );
		$this->assertFalse( RateLimit::once( 'tok' . ( RateLimit::MAX_SEEN + 49 ), 2100, self::NOW + RateLimit::MAX_SEEN + 50 ) );
		// Expired entries are forgotten.
		$this->assertTrue( RateLimit::once( 'tok' . ( RateLimit::MAX_SEEN + 49 ), 60, self::NOW + 10000 ) );
		$this->assertCount( 1, \WPStub::$options[ RateLimit::SEEN_OPTION ] );
	}

	public function testObjectCacheIsUsedWhenAvailable() {
		\WPStub::$ext_cache = true;
		for ( $i = 0; $i < 3; $i++ ) {
			$this->assertTrue( RateLimit::hit_site( 'x', 3, self::NOW ) );
		}
		$this->assertFalse( RateLimit::hit_site( 'x', 3, self::NOW ) );
		$this->assertTrue( RateLimit::once( 'tok', 60 ) );
		$this->assertFalse( RateLimit::once( 'tok', 60 ) );
		$this->assertArrayNotHasKey( RateLimit::OPTION, \WPStub::$options );
		$this->assertArrayNotHasKey( RateLimit::SEEN_OPTION, \WPStub::$options );
	}

	// ---------------------------------------------------------------- M3 log row cap

	public function testPruneKeepsOnlyTheNewestRows() {
		$GLOBALS['wpdb'] = new class() {
			public $prefix    = 'wp_';
			public $insert_id = 0;
			public $queries   = array();
			public function prepare( $sql, ...$args ) {
				$args = is_array( $args[0] ?? null ) ? $args[0] : $args;
				return vsprintf( str_replace( '%s', "'%s'", $sql ), $args );
			}
			public function get_var( $sql ) {
				$this->queries[] = $sql;
				return '70000';
			}
			public function query( $sql ) {
				$this->queries[] = $sql;
				return 1;
			}
			public function insert( $t, $row ) {
				++$this->insert_id;
				return 1;
			}
		};
		$this->settings( array( 'retention_days' => 30 ) );
		Log::prune();
		$q = $GLOBALS['wpdb']->queries;
		$this->assertStringContainsString( 'DELETE FROM wp_formguard_log WHERE created_at <', $q[0] );
		$this->assertSame( 'SELECT id FROM wp_formguard_log ORDER BY id DESC LIMIT 1 OFFSET 50000', $q[1] );
		$this->assertSame( 'DELETE FROM wp_formguard_log WHERE id <= 70000', $q[2] );
		$this->assertSame( 50000, Log::MAX_ROWS );

		// Also between two daily prunes: every CAP_EVERY inserts.
		$GLOBALS['wpdb']->queries = array();
		$o                        = new \FormGuard\WP\Outcome( new \FormGuard\WP\Field( 'e', 'email', 'jan@example.com' ) );
		for ( $i = 0; $i < Log::CAP_EVERY; $i++ ) {
			Log::record( $o, 'cf7', '1' );
		}
		$this->assertCount( 2, $GLOBALS['wpdb']->queries );
	}

	// ---------------------------------------------------------------- L5 body cap

	public function testReportBodyFitsAFullTokenAndTenNamesButIsStillCapped() {
		$body = json_encode(
			array(
				'token'  => str_repeat( 'a', 16000 ) . '.' . str_repeat( 'b', 383 ),
				'form'   => str_repeat( 'f', 64 ),
				'fields' => array_fill( 0, 10, str_repeat( 'n', 128 ) ),
			)
		);
		$this->assertLessThanOrEqual( Report::MAX_BODY, strlen( $body ) );
		$this->assertSame( 204, $this->report( $body ) );
		$this->assertSame( 413, $this->report( str_repeat( 'x', Report::MAX_BODY + 1 ) ) );
	}
}
