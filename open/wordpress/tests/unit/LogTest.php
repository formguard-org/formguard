<?php
// phpcs:ignoreFile
// P-05: the browser-signals setting, P-12: the local blocks vs "Allow" summary.

namespace FormGuard\WP\Tests;

require_once __DIR__ . '/TestCase.php';

use FormGuard\WP\Frontend;
use FormGuard\WP\Log;
use FormGuard\WP\Options;

final class LogTest extends TestCase {

	protected function tearDown(): void {
		unset( $GLOBALS['wpdb'] );
	}

	// ------------------------------------------------------------------ P-05 browser signals, field mapping and language in the script config

	public function testSignalsSettingReachesTheScriptAndNoNameRules() {
		$c = Frontend::config();
		$this->assertTrue( $c['signals'], 'default unchanged: signals on' );
		$this->assertArrayNotHasKey( 'name', (array) $c['rules'], 'names are not checked (v2 contract §5)' );
		$this->assertArrayNotHasKey( 'siteKey', $c );
		$this->settings( array( 'signals' => 0 ) );
		$c = Frontend::config();
		$this->assertFalse( $c['signals'] );
		// The settings form: an unticked box is absent from the POST and means off.
		$this->assertSame( 0, Options::sanitize( array( 'mode' => 'auto' ) )['signals'] );
		$this->assertSame( 1, Options::sanitize( array( 'signals' => '1' ) )['signals'] );
	}

	// ------------------------------------------------------------------ P-12 local summary

	public function testAllowClickCounterKeepsOnlyRecentDays() {
		Log::count_allow_click( self::NOW - 40 * DAY_IN_SECONDS );
		Log::count_allow_click( self::NOW - DAY_IN_SECONDS );
		Log::count_allow_click( self::NOW );
		Log::count_allow_click( self::NOW );
		$clicks = Log::allow_clicks();
		$this->assertSame( array( gmdate( 'Y-m-d', self::NOW - DAY_IN_SECONDS ) => 1, gmdate( 'Y-m-d', self::NOW ) => 2 ), $clicks );
		$this->assertArrayNotHasKey( 'autoload', $clicks );
	}

	public function testStatsCountBlocksAndAllowClicksInTheLast30Days() {
		$GLOBALS['wpdb'] = new class() {
			public $prefix = 'wp_';
			public $last   = '';
			public function prepare( $sql, ...$args ) {
				$args = is_array( $args[0] ?? null ) ? $args[0] : $args;
				return vsprintf( str_replace( '%s', "'%s'", $sql ), $args );
			}
			public function get_results( $sql, $output = null ) {
				$this->last = $sql;
				return array( array( 'action' => 'blocked', 'n' => '4' ), array( 'action' => 'would_block', 'n' => '9' ) );
			}
		};
		\WPStub::$options[ Log::ALLOW_CLICKS ] = array(
			gmdate( 'Y-m-d', self::NOW - 31 * DAY_IN_SECONDS ) => 5, // outside the window
			gmdate( 'Y-m-d', self::NOW - 29 * DAY_IN_SECONDS ) => 1,
			gmdate( 'Y-m-d', self::NOW ) => 2,
		);
		$s = Log::stats( self::NOW );
		$this->assertSame( array( 'blocked' => 4, 'would_block' => 9, 'allow_clicks' => 3, 'days' => 30 ), $s );
		$this->assertStringContainsString( "created_at >= '" . gmdate( 'Y-m-d H:i:s', self::NOW - 30 * DAY_IN_SECONDS ) . "'", $GLOBALS['wpdb']->last );
		$this->assertStringContainsString( 'wp_formguard_log', $GLOBALS['wpdb']->last );
	}
}
