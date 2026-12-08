<?php
// phpcs:ignoreFile
// Connect-first behaviour: before the admin clicks "Switch on free protection" FormGuard checks
// nothing (no script, no server-side blocking, no API call); the welcome redirect happens
// once, for the activating admin only; connect and disconnect switch protection on and off.

namespace FormGuard\WP\Tests;

require_once __DIR__ . '/TestCase.php';
require_once __DIR__ . '/fakes.php';

use FormGuard\WP\Admin\Notice;
use FormGuard\WP\Admin\SettingsPage;
use FormGuard\WP\Admin\Welcome;
use FormGuard\WP\Frontend;
use FormGuard\WP\Integrations\ContactForm7;
use FormGuard\WP\Options;
use FormGuard\WP\Plugin;

final class ConnectTest extends TestCase {

	protected function setUp(): void {
		parent::setUp();
		\WPAdminStub::reset();
		$GLOBALS['fg_scripts'] = array();
		$_GET                  = array();
		$_REQUEST              = array();
		$_POST                 = array();
	}

	protected function tearDown(): void {
		$_GET     = array();
		$_REQUEST = array();
		$_POST    = array();
	}

	private function disconnected() {
		$this->settings( array( 'enabled' => 0 ) );
	}

	private function redirect( callable $fn ) {
		try {
			$fn();
		} catch ( \WPRedirectException $e ) {
			return $e->location;
		}
		return null;
	}

	private function render( callable $fn ) {
		ob_start();
		$fn();
		return (string) ob_get_clean();
	}

	// ---------------------------------------------------------------- inactive state

	public function testSiteDomainIsTheSpecSiteDomainOfTheHomeUrl() {
		// spec §4.1: one leading www. stripped only when a dot remains, IDNA A-label, lowercase.
		$cases = array(
			'https://shop.example.com'    => 'shop.example.com',
			'https://WWW.Example.com/x'   => 'example.com',
			'https://www.www.example.com' => 'www.example.com',
			'https://www.com'             => 'www.com',
		);
		if ( function_exists( 'idn_to_ascii' ) ) {
			$cases['https://www.müller.de'] = 'xn--mller-kva.de';
		}
		foreach ( $cases as $home => $want ) {
			\WPStub::$home = $home;
			$this->assertSame( $want, Options::site_domain(), $home );
		}
	}

	public function testNotConnectedRegistersNoIntegrationAndNoScript() {
		$this->disconnected();
		Plugin::integrations();
		Frontend::init();
		$this->assertArrayNotHasKey( 'wpcf7_validate_email', \WPStub::$filters, 'no server-side hooks before connecting' );
		$this->assertArrayNotHasKey( 'preprocess_comment', \WPStub::$filters );
		$this->assertArrayNotHasKey( 'wp_enqueue_scripts', \WPStub::$filters, 'no script registered' );
		Frontend::need();
		$this->assertFalse( wp_script_is( Frontend::HANDLE, 'enqueued' ) );
		$this->assertSame( array(), \WPStub::$remote );
	}

	public function testConnectedRegistersIntegrationsAndScript() {
		Plugin::integrations();
		Frontend::init();
		$this->assertArrayHasKey( 'wpcf7_validate_email', \WPStub::$filters );
		$this->assertArrayHasKey( 'preprocess_comment', \WPStub::$filters );
		$this->assertArrayHasKey( 'wp_enqueue_scripts', \WPStub::$filters );
		Frontend::register();
		Frontend::need();
		$this->assertTrue( wp_script_is( Frontend::HANDLE, 'enqueued' ) );
	}

	public function testNotConnectedBlocksNothingServerSide() {
		$this->disconnected();
		\WPCF7_ContactForm::$current = new \WPCF7_ContactForm( 42 );
		$_POST  = array( 'your-email' => 'bot@mailinator.com' );
		$this->post_token( array( array( 'your-email', 'email', 'bot@mailinator.com', 'invalid', array( 'disposable' ) ) ) );
		$result = ( new ContactForm7() )->validate( new \WPCF7_Validation(), (object) array( 'name' => 'your-email', 'basetype' => 'email' ) );
		$this->assertTrue( $result->is_valid(), 'even a verdict is ignored: FormGuard is not active' );
		$this->assertSame( array(), $this->logged, 'nothing is checked or logged' );

		$this->settings( array( 'enabled' => 1 ) );
		$result = ( new ContactForm7() )->validate( new \WPCF7_Validation(), (object) array( 'name' => 'your-email', 'basetype' => 'email' ) );
		$this->assertFalse( $result->is_valid(), 'connected: the API verdict applies' );
		unset( $_POST['formguard_token'] );
		$result = ( new ContactForm7() )->validate( new \WPCF7_Validation(), (object) array( 'name' => 'your-email', 'basetype' => 'email' ) );
		$this->assertTrue( $result->is_valid(), 'connected, no verdict (API unreachable, no script): fail open' );
		$this->assertSame( array(), \WPStub::$posts, 'the server reports nothing to the API' );
	}

	public function testSettingsPageSaysInactiveAndOffersTheButton() {
		$this->disconnected();
		$m    = new \ReflectionMethod( SettingsPage::class, 'render_connection' );
		$m->setAccessible( true );
		$html = $this->render( static function () use ( $m ) { $m->invoke( null, Options::all() ); } );
		$this->assertStringContainsString( 'FormGuard is off until you switch it on.', $html );
		$this->assertStringContainsString( 'value="formguard_connect"', $html );
		$this->assertStringContainsString( 'Switch on free protection', $html );
		$this->assertStringContainsString( 'never the address itself', $html );
		$this->assertStringContainsString( 'https://formguard.org/privacy', $html );
		$this->assertStringContainsString( 'https://formguard.org/data', $html );

		$this->settings( array( 'enabled' => 1 ) );
		$html = $this->render( static function () use ( $m ) { $m->invoke( null, Options::all() ); } );
		$this->assertStringContainsString( 'Switched on. FormGuard checks your forms through the FormGuard API, for shop.example.com.', $html );
		$this->assertStringContainsString( 'value="formguard_disconnect"', $html );
		$this->assertStringNotContainsString( 'not active', $html );
	}

	// ---------------------------------------------------------------- welcome redirect

	public function testActivationFlagsTheWelcomeForTheActivatingAdminOnly() {
		$this->disconnected();
		\WPAdminStub::$user = 7;
		Plugin::flag_welcome( false );
		$this->assertSame( 7, get_option( Options::WELCOME ) );

		\WPAdminStub::$user = 8; // another admin loads a page first: no redirect, flag kept
		$this->assertNull( $this->redirect( array( Welcome::class, 'maybe_redirect' ) ) );
		$this->assertSame( 7, get_option( Options::WELCOME ) );

		\WPAdminStub::$user = 7;
		$to = $this->redirect( array( Welcome::class, 'maybe_redirect' ) );
		$this->assertStringContainsString( 'options-general.php?page=formguard&welcome=1', (string) $to );
		$this->assertFalse( get_option( Options::WELCOME ), 'once only' );
		$this->assertNull( $this->redirect( array( Welcome::class, 'maybe_redirect' ) ) );
	}

	public function testNoWelcomeForBulkNetworkCliOrConnectedActivation() {
		$this->disconnected();
		Plugin::flag_welcome( true );
		$this->assertFalse( get_option( Options::WELCOME ), 'network activation' );

		$_REQUEST['action'] = 'activate-selected';
		Plugin::flag_welcome( false );
		$this->assertFalse( get_option( Options::WELCOME ), 'bulk activation' );
		$_REQUEST = array();

		\WPAdminStub::$user = 0;
		Plugin::flag_welcome( false );
		$this->assertFalse( get_option( Options::WELCOME ), 'no logged-in user (WP-CLI, cron)' );
		\WPAdminStub::$user = 1;

		\WPAdminStub::$ajax = true;
		Plugin::flag_welcome( false );
		$this->assertFalse( get_option( Options::WELCOME ), 'AJAX activation' );
		\WPAdminStub::$ajax = false;

		// Flag set, but the page load is the bulk-activation result: flag cleared, no redirect.
		Plugin::flag_welcome( false );
		$_GET['activate-multi'] = 'true';
		$this->assertNull( $this->redirect( array( Welcome::class, 'maybe_redirect' ) ) );
		$this->assertFalse( get_option( Options::WELCOME ) );
		$_GET = array();

		$this->settings( array( 'enabled' => 1 ) );
		Plugin::flag_welcome( false );
		$this->assertFalse( get_option( Options::WELCOME ), 'already connected (re-activation)' );
	}

	public function testWelcomeScreenListsWhatIsSentAndHasNotNow() {
		$this->disconnected();
		$html = $this->render( array( Welcome::class, 'render' ) );
		$this->assertStringContainsString( 'Switch on free protection', $html );
		$this->assertStringContainsString( 'When you click the button: nothing about you or your visitors.', $html );
		$this->assertStringContainsString( 'shop.example.com', $html, 'the domain the API knows the site by' );
		$this->assertStringNotContainsString( 'server sends', $html, 'the server reports nothing (v2 contract §5)' );
		$this->assertStringContainsString( 'never the address itself', $html );
		$this->assertStringContainsString( 'Never sent: names, message text, passwords and payment fields.', $html );
		$this->assertStringContainsString( 'https://formguard.org/privacy', $html );
		$this->assertStringContainsString( 'https://formguard.org/data', $html );
		$this->assertStringContainsString( 'Not now', $html );
		$this->assertSame( array(), \WPStub::$remote, 'rendering sends nothing' );
	}

	// ---------------------------------------------------------------- the one notice

	public function testConnectNoticeOnlyOnDashboardAndPluginsAndSnoozesSevenDays() {
		$this->disconnected();
		foreach ( array( 'dashboard' => true, 'plugins' => true, 'edit-post' => false, 'settings_page_formguard' => false ) as $screen => $shown ) {
			\WPAdminStub::$screen = $screen;
			$html                 = $this->render( array( Notice::class, 'render' ) );
			$this->assertSame( $shown ? 1 : 0, substr_count( $html, 'class="notice' ), $screen );
			if ( $shown ) {
				$this->assertStringContainsString( 'Switch on free protection', $html );
				$this->assertStringContainsString( 'Dismiss for 7 days', $html );
				$this->assertStringNotContainsString( 'monitor mode', $html );
			}
		}
		\WPAdminStub::$screen = 'dashboard';
		\WPAdminStub::$caps   = false;
		$this->assertSame( '', $this->render( array( Notice::class, 'render' ) ), 'administrators only' );
		\WPAdminStub::$caps = true;

		$this->assertSame( 'https://shop.example.com/wp-admin/', $this->redirect( array( Notice::class, 'snooze' ) ) );
		$until = (int) get_option( Options::CONNECT_SNOOZE );
		$this->assertGreaterThan( time() + 6 * DAY_IN_SECONDS, $until );
		$this->assertLessThanOrEqual( time() + 7 * DAY_IN_SECONDS, $until );
		$this->assertSame( '', $this->render( array( Notice::class, 'render' ) ) );
		update_option( Options::CONNECT_SNOOZE, time() - 1 );
		$this->assertStringContainsString( 'Switch on free protection', $this->render( array( Notice::class, 'render' ) ), 'back after 7 days' );
	}

	// ---------------------------------------------------------------- connect / disconnect

	public function testConnectSwitchesOnWithoutRegistrationStartsMonitorPeriodAndSwapsTheNotice() {
		$this->disconnected();
		update_option( Options::WELCOME, 1 );
		update_option( Options::CONNECT_SNOOZE, time() + DAY_IN_SECONDS );
		$doc = json_encode( array( 'v' => 1, 'alg' => 'Ed25519', 'keys' => array( 'k1' => \FormGuard\Sdk\Base64Url::encode( self::$public ) ) ) );
		\WPStub::$remote['https://api.formguard.org/v1/keys.json'] = array( 'response' => array( 'code' => 200 ), 'body' => $doc );

		$to = $this->redirect( array( SettingsPage::class, 'connect' ) );
		$this->assertStringContainsString( 'fg_msg=connected', (string) $to );
		Options::flush();
		$this->assertTrue( Options::connected() );
		$this->assertNull( Options::get( 'site_key' ), 'no site key' );
		$this->assertArrayHasKey( 'formguard_keys', \WPStub::$transients, 'public keys fetched' );
		$this->assertEqualsWithDelta( time(), (int) get_option( Options::CONNECTED_AT ), 5 );
		$this->assertSame( 1, get_option( Options::NOTICE_PENDING ) );
		$this->assertFalse( get_option( Options::WELCOME ) );
		$this->assertFalse( get_option( Options::CONNECT_SNOOZE ) );
		// Monitor period counts from switching on, not from the (old) activation.
		$this->assertSame( 'monitor', Options::effective_mode( time() ) );
		$this->assertEqualsWithDelta( time() + 7 * DAY_IN_SECONDS, Options::monitor_until(), 5 );
		// Exactly one notice now: monitor mode, no connect notice.
		$html = $this->render( array( Notice::class, 'render' ) );
		$this->assertSame( 1, substr_count( $html, 'class="notice' ) );
		$this->assertStringContainsString( 'monitor mode', $html );
		$this->assertStringNotContainsString( 'Switch on free protection', $html );
	}

	public function testConnectWithTheApiUnreachableStillSwitchesOn() {
		$this->disconnected();
		$to = $this->redirect( array( SettingsPage::class, 'connect' ) );
		$this->assertStringContainsString( 'fg_msg=keys_failed', (string) $to, 'an error, not "Switched on"' );
		Options::flush();
		$this->assertTrue( Options::connected(), 'nothing to register: the keys are fetched again later' );
		$this->assertArrayNotHasKey( 'formguard_keys', \WPStub::$transients );
		$this->assertNotFalse( wp_next_scheduled( \FormGuard\WP\Keys::REFRESH_HOOK ), 'retried in the background' );
		$_GET['fg_msg'] = 'keys_failed';
		ob_start();
		foreach ( array( 'flash', 'render_connection' ) as $private ) {
			$m = new \ReflectionMethod( SettingsPage::class, $private );
			$m->setAccessible( true );
			$m->invoke( null );
		}
		$html = (string) ob_get_clean();
		unset( $_GET['fg_msg'] );
		$this->assertStringContainsString( 'notice-error', $html );
		$this->assertStringContainsString( 'verification keys could not be downloaded', $html );
		$this->assertStringNotContainsString( 'Switched on. FormGuard now', $html );
		$this->assertStringContainsString( 'Verification keys not downloaded yet', $html, 'status line' );
	}

	public function testConnectRequiresManageOptions() {
		$this->disconnected();
		\WPAdminStub::$caps = false;
		$this->expectException( \WPDieException::class );
		SettingsPage::connect();
	}

	public function testDisconnectReturnsToTheInactiveState() {
		\WPStub::$transients['formguard_keys'] = array( 'k1' => 'x' );
		update_option( Options::CONNECTED_AT, self::NOW );
		$to = $this->redirect( array( SettingsPage::class, 'disconnect' ) );
		$this->assertStringContainsString( 'fg_msg=disconnected', (string) $to );
		Options::flush();
		$this->assertFalse( Options::connected() );
		$this->assertArrayNotHasKey( 'formguard_keys', \WPStub::$transients );
		$this->assertFalse( Engine_applies_cf7() );
		\WPAdminStub::$screen = 'plugins';
		$this->assertStringContainsString( 'Switch on free protection', $this->render( array( Notice::class, 'render' ) ) );
		// Reconnecting later does not restart the monitor period.
		$this->redirect( array( SettingsPage::class, 'connect' ) );
		$this->assertSame( self::NOW, get_option( Options::CONNECTED_AT ) );
	}
}

function Engine_applies_cf7() {
	return \FormGuard\WP\Engine::applies( 'cf7', '1' );
}
