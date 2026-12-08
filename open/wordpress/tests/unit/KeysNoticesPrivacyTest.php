<?php
// phpcs:ignoreFile
// Background key refresh (a submission never waits on a key download once
// keys are cached), switch-on flash text, the one "now active" notice, chunkBase, the
// privacy text and lookups by every identifier the log stores, and multisite uninstall.

namespace FormGuard\WP\Tests;

require_once __DIR__ . '/TestCase.php';

use FormGuard\Sdk\Base64Url;
use FormGuard\Sdk\Hash;
use FormGuard\WP\Admin\Notice;
use FormGuard\WP\Admin\SettingsPage;
use FormGuard\WP\Keys;
use FormGuard\WP\Log;
use FormGuard\WP\Options;
use FormGuard\WP\Privacy;

final class KeysNoticesPrivacyTest extends TestCase {

	const KEYS_URL = 'https://api.formguard.org/v1/keys.json';

	protected function setUp(): void {
		parent::setUp();
		\WPAdminStub::reset();
		\WPPeopleStub::reset();
	}

	protected function tearDown(): void {
		unset( $GLOBALS['wpdb'] );
	}

	private function serveKeys() {
		$doc = json_encode( array( 'v' => 1, 'alg' => 'Ed25519', 'keys' => array( 'k1' => Base64Url::encode( self::$public ) ) ) );
		\WPStub::$remote[ self::KEYS_URL ] = array( 'response' => array( 'code' => 200 ), 'body' => $doc );
	}

	private function render( callable $fn ) {
		ob_start();
		$fn();
		return (string) ob_get_clean();
	}

	// ---------------------------------------------------------------- D14 keys

	public function testFirstFetchIsInTheBackgroundAndCachedFor48Hours() {
		$this->serveKeys();
		$this->assertTrue( Keys::keyset()->isEmpty(), 'never downloaded while a submission waits' );
		$this->assertNotFalse( wp_next_scheduled( Keys::REFRESH_HOOK ) );
		$this->assertArrayNotHasKey( Keys::TRANSIENT, \WPStub::$transients );
		Keys::refresh();
		$this->assertSame( self::$public, Keys::keyset()->get( 'k1' ) );
		$c = \WPStub::$transients[ Keys::TRANSIENT ];
		$this->assertEqualsWithDelta( time(), $c['at'], 5 );
		$this->assertSame( 2 * DAY_IN_SECONDS, Keys::TTL );
	}

	public function testCachedKeysAreServedWithoutDownloadAndStaleOnesRefreshInTheBackground() {
		$b64 = Base64Url::encode( self::$public );
		\WPStub::$transients[ Keys::TRANSIENT ] = array( 'at' => time() - 3600, 'keys' => array( 'k1' => $b64 ) );
		// Fresh cache: no download, nothing scheduled. (wp_remote_get has no answer: a download would fail.)
		$this->assertSame( self::$public, Keys::keyset()->get( 'k1' ) );
		$this->assertFalse( wp_next_scheduled( Keys::REFRESH_HOOK ) );
		// Unknown kid: keys from the cache now, a one-off background refresh queued.
		$this->assertSame( self::$public, Keys::keyset( true )->get( 'k1' ) );
		$this->assertNotFalse( wp_next_scheduled( Keys::REFRESH_HOOK ) );
		// A day old: the same.
		\WPAdminStub::$single = array();
		\WPStub::$transients[ Keys::TRANSIENT ]['at'] = time() - DAY_IN_SECONDS - 1;
		$this->assertSame( self::$public, Keys::keyset()->get( 'k1' ) );
		$this->assertNotFalse( wp_next_scheduled( Keys::REFRESH_HOOK ) );
		// The wp-cron event downloads and stores the new time.
		$this->serveKeys();
		Keys::refresh();
		$this->assertEqualsWithDelta( time(), \WPStub::$transients[ Keys::TRANSIENT ]['at'], 5 );
		// ...at most once per 10 minutes.
		\WPAdminStub::$single = array();
		Keys::keyset( true );
		$this->assertFalse( wp_next_scheduled( Keys::REFRESH_HOOK ), 'just refreshed: nothing queued' );
	}

	public function testOlderCacheFormatIsReadAndTreatedAsStale() {
		\WPStub::$transients[ Keys::TRANSIENT ] = array( 'k1' => Base64Url::encode( self::$public ) );
		$this->assertSame( self::$public, Keys::keyset()->get( 'k1' ) );
		$this->assertNotFalse( wp_next_scheduled( Keys::REFRESH_HOOK ) );
	}

	public function testSwitchedOffNeverDownloadsOrSchedules() {
		$this->settings( array( 'enabled' => 0 ) );
		$this->serveKeys();
		$this->assertTrue( Keys::keyset()->isEmpty() );
		Keys::refresh();
		$this->assertArrayNotHasKey( Keys::TRANSIENT, \WPStub::$transients );
		$this->assertFalse( wp_next_scheduled( Keys::REFRESH_HOOK ) );
	}

	// ---------------------------------------------------------------- B6 flash + notice

	public function testSwitchedOnTextFollowsTheMode() {
		\WPStub::$options[ Options::CONNECTED_AT ] = time();
		$this->assertStringStartsWith( 'Switched on. Until ', SettingsPage::switched_on_text() );
		$this->assertStringContainsString( gmdate( 'Y-m-d', time() + 7 * DAY_IN_SECONDS ), SettingsPage::switched_on_text() );
		$this->settings( array( 'mode' => 'monitor' ) );
		$this->assertStringContainsString( 'monitor mode', SettingsPage::switched_on_text() );
		$this->settings( array( 'mode' => 'active' ) );
		$this->assertStringContainsString( 'now asks visitors to fix', SettingsPage::switched_on_text() );
	}

	public function testOneNowActiveNoticeWhenTheMonitorPeriodEnds() {
		\WPAdminStub::$screen = 'dashboard';
		\WPStub::$options[ Options::ACTIVE_NOTICE ]  = 1;
		\WPStub::$options[ Options::NOTICE_PENDING ] = 1;
		\WPStub::$options[ Options::CONNECTED_AT ]   = time() - 3 * DAY_IN_SECONDS;
		$html = $this->render( array( Notice::class, 'render' ) );
		$this->assertStringContainsString( 'monitor mode', $html, 'during the period: the monitor notice' );
		$this->assertStringNotContainsString( 'now active', $html );
		$this->assertStringContainsString( 'email, phone and web address fields', $html );

		\WPStub::$options[ Options::CONNECTED_AT ] = time() - 7 * DAY_IN_SECONDS - 60;
		$html = $this->render( array( Notice::class, 'render' ) );
		$this->assertSame( 1, substr_count( $html, 'class="notice' ) );
		$this->assertStringContainsString( 'FormGuard is now active.', $html );
		$this->assertStringContainsString( 'formguard_dismiss_active', $html );

		try {
			Notice::dismiss_active();
		} catch ( \WPRedirectException $e ) {
		}
		$this->assertFalse( get_option( Options::ACTIVE_NOTICE ) );
		$this->assertSame( '', $this->render( array( Notice::class, 'render' ) ) );
	}

	public function testNowActiveNoticeGoesAwayOnItsOwnAndWithAChosenMode() {
		\WPAdminStub::$screen = 'plugins';
		\WPStub::$options[ Options::ACTIVE_NOTICE ] = 1;
		\WPStub::$options[ Options::CONNECTED_AT ]  = time() - 15 * DAY_IN_SECONDS;
		$this->assertSame( '', $this->render( array( Notice::class, 'render' ) ), 'a week after the switch: gone' );
		$this->assertFalse( get_option( Options::ACTIVE_NOTICE ) );

		\WPStub::$options[ Options::ACTIVE_NOTICE ] = 1;
		SettingsPage::sanitize( array( 'mode' => 'active' ) );
		$this->assertFalse( get_option( Options::ACTIVE_NOTICE ), 'the admin chose a mode' );
	}

	// ---------------------------------------------------------------- D11 settings

	public function testRoleAndRandomTypingSettingsAreGone() {
		$this->settings( array( 'block_role' => 1, 'block_gibberish' => 1 ) );
		$this->assertArrayNotHasKey( 'block_role', Options::rules() );
		$this->assertArrayNotHasKey( 'block_gibberish', Options::rules() );
		$this->assertEquals( new \stdClass(), \FormGuard\WP\Frontend::config()['rules'], 'stored old values reach neither the script nor the policy' );
		$out = Options::sanitize( array( 'mode' => 'auto' ) );
		$this->assertArrayNotHasKey( 'block_role', $out, 'dropped on the next save' );
		$this->assertArrayNotHasKey( 'block_gibberish', $out );
		$labels = \FormGuard\WP\Admin\MessageLabels::key_labels();
		$this->assertArrayNotHasKey( 'email_role', $labels );
		$this->assertArrayHasKey( 'email_free', $labels, 'shown with the business-email setting' );
		$this->assertArrayHasKey( 'email_gibberish', $labels, 'the typo-without-suggestion message stays editable' );
	}

	// ---------------------------------------------------------------- B10 privacy

	public function testSuggestedPrivacyTextListsWhatIsSent() {
		$t = Privacy::suggested_text();
		foreach ( array( 'field name and type', 'names and types of those form fields', 'IP address', 'browser headers', 'never the address itself', 'browser signals' ) as $want ) {
			$this->assertStringContainsString( $want, $t );
		}
		$this->settings( array( 'signals' => 0 ) );
		$this->assertStringNotContainsString( 'browser signals', Privacy::suggested_text() );
		$this->settings( array( 'enabled' => 0 ) );
		$this->assertStringNotContainsString( 'IP address', Privacy::suggested_text(), 'switched off: nothing is sent' );
	}

	public function testExporterFindsRowsByEmailWebsiteAndPhoneHashes() {
		$email = 'john@example.com';
		\WPPeopleStub::$users[ $email ]  = (object) array( 'ID' => 7, 'user_url' => 'https://john.example/' );
		\WPPeopleStub::$meta[7]          = array( 'billing_phone' => '+44 20 7946 0958' );
		\WPPeopleStub::$comments[ $email ] = array( (object) array( 'comment_author_url' => 'http://blog.example' ) );
		$h = Privacy::hashes_for( $email );
		foreach ( array( Hash::email( $email ), Hash::value( 'https://john.example/' ), Hash::value( 'john.example' ), Hash::value( '+44 20 7946 0958' ), Hash::value( 'blog.example' ) ) as $want ) {
			$this->assertContains( $want, $h );
		}
		$GLOBALS['wpdb'] = new class() {
			public $prefix = 'wp_';
			public $last   = '';
			public function prepare( $sql, ...$args ) {
				$args = is_array( $args[0] ?? null ) ? $args[0] : $args;
				return vsprintf( str_replace( '%s', "'%s'", $sql ), $args );
			}
			public function get_results( $sql, $output = null ) {
				$this->last = $sql;
				return array( array( 'id' => 3, 'created_at' => '2026-12-01 10:00:00', 'integration' => 'cf7', 'form_id' => '5', 'field_type' => 'phone', 'field_name' => 'tel', 'action' => 'blocked', 'reasons' => 'premium_rate', 'masked' => '+44 2* **** **58' ) );
			}
		};
		$out = Privacy::export( $email );
		$this->assertCount( 1, $out['data'] );
		$this->assertStringContainsString( "value_hash IN ('" . Hash::email( $email ) . "'", $GLOBALS['wpdb']->last );
		$this->assertStringContainsString( Hash::value( '+44 20 7946 0958' ), $GLOBALS['wpdb']->last );
		$this->assertSame( array(), Log::rows_for_hashes( array( 'not-a-hash' ) ) );
	}

	// ---------------------------------------------------------------- B10 uninstall

	public function testUninstallCoversEveryMultisiteSite() {
		\WPPeopleStub::$sites = 230;
		$GLOBALS['wpdb'] = new class() {
			public $prefix = 'wp_';
			public $queries = 0;
			public function query( $sql ) { ++$this->queries; return true; }
		};
		if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
			define( 'WP_UNINSTALL_PLUGIN', 'formguard/formguard.php' );
		}
		require FORMGUARD_DIR . 'uninstall.php';
		$this->assertSame( range( 1, 230 ), \WPPeopleStub::$switched );
		$this->assertCount( 3, \WPPeopleStub::$site_calls );
		$this->assertSame( 230, $GLOBALS['wpdb']->queries );
		$this->assertContains( Keys::REFRESH_HOOK, \WPAdminStub::$cleared );
	}
}
