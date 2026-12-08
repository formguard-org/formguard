<?php
// phpcs:ignoreFile
// Trust review #2 (E1 block reports, E2 allow-list in the browser config) and the code review
// of ed11375 (H1 referrer policy, M1 no-intl IDN addresses, M3 masks, L9 slashes/escaping).

namespace FormGuard\WP\Tests;

require_once __DIR__ . '/TestCase.php';

use FormGuard\Sdk\Email;
use FormGuard\Sdk\Hash;
use FormGuard\WP\Admin\MessageLabels;
use FormGuard\WP\Field;
use FormGuard\WP\Frontend;
use FormGuard\WP\Log;
use FormGuard\WP\Options;
use FormGuard\WP\Outcome;
use FormGuard\WP\Report;

final class TrustReview2Test extends TestCase {

	protected function setUp(): void {
		parent::setUp();
		$_SERVER['REMOTE_ADDR'] = '203.0.113.7';
		$GLOBALS['fg_rest']     = array();
	}

	protected function tearDown(): void {
		unset( $_POST['formguard_token'] );
		Email::$forceNoIntl = null;
	}

	private function blocked_token() {
		return $this->token(
			array(
				array( 'your-email', 'email', 'jan@nomx.example', 'invalid', array( 'no_mx' ) ),
				array( 'your-tel', 'phone', '+31 20 123 4567', 'valid' ),
				array( 'website', 'url', 'example.org', 'risky', array( 'unreachable' ) ), // rule off: not blocking
			)
		);
	}

	// ---------------------------------------------------------------- E1 block reports

	public function testReportLogsOnlySignedBlockingEntriesNamedInTheReport() {
		$n = Report::process( array( 'token' => $this->blocked_token(), 'form' => 'wpcf7-f12-o1', 'fields' => array( 'your-email', 'website', 'your-tel' ) ) );
		$this->assertSame( 1, $n );
		$this->assertCount( 1, $this->logged );
		list( $o, $integration, $form ) = $this->logged[0];
		$this->assertSame( 'browser', $integration );
		$this->assertSame( 'wpcf7-f12-o1', $form );
		$this->assertSame( Outcome::BLOCKED, $o->action );
		$this->assertSame( 'api', $o->source );
		$this->assertSame( 'invalid', $o->status );
		$this->assertSame( array( 'no_mx' ), $o->reasons );
		$row = Log::row( $o, $integration, $form );
		$this->assertSame( '***@nomx.example', $row['masked'] );
		$this->assertSame( 'nomx.example', $row['email_domain'] );
		$this->assertSame( Hash::email( 'jan@nomx.example' ), $row['value_hash'] );
		$this->assertSame( 'your-email', $row['field_name'] );
	}

	public function testReportIgnoresFieldsNotNamedAndIsLoggedOncePerToken() {
		$t = $this->blocked_token();
		$this->assertSame( 0, Report::process( array( 'token' => $t, 'form' => 'f', 'fields' => array( 'website' ) ) ) );
		// The token is now marked: a second report with it logs nothing.
		$this->assertSame( 0, Report::process( array( 'token' => $t, 'form' => 'f', 'fields' => array( 'your-email' ) ) ) );
		$this->assertSame( array(), $this->logged );
	}

	public function testReportTrustsNothingButAVerifiedToken() {
		$cases = array(
			'tampered'     => substr( $this->blocked_token(), 0, -3 ) . 'AAA',
			'expired'      => $this->token( array( array( 'e', 'email', 'jan@nomx.example', 'invalid', array( 'no_mx' ) ) ), array( 'exp' => self::NOW - 3600 ) ),
			'other site'   => $this->token( array( array( 'e', 'email', 'jan@nomx.example', 'invalid', array( 'no_mx' ) ) ), array( 'sd' => 'other.example' ) ),
			'v1'           => $this->token( array( array( 'e', 'email', 'jan@nomx.example', 'invalid', array( 'no_mx' ) ) ), array( 'v' => 1 ) ),
			'not a token'  => '<script>alert(1)</script>',
		);
		foreach ( $cases as $what => $t ) {
			$this->assertSame( 0, Report::process( array( 'token' => $t, 'form' => 'f', 'fields' => array( 'e' ) ) ), $what );
		}
		$this->assertSame( 0, Report::process( array( 'token' => $this->blocked_token(), 'form' => 'f', 'fields' => 'your-email' ) ) );
		$this->assertSame( 0, Report::process( array( 'fields' => array( 'your-email' ) ) ) );
		$this->assertSame( array(), $this->logged );
	}

	public function testReportSkipsAllowListedValuesAndMonitorMode() {
		Options::add_allow_domain( 'nomx.example' );
		$this->assertSame( 0, Report::process( array( 'token' => $this->blocked_token(), 'form' => 'f', 'fields' => array( 'your-email' ) ) ) );
		$this->settings( array( 'allow_domains' => '' ) );
		Options::add_allow_hash( Hash::email( 'jan@nomx.example' ), 'email', 'j***@nomx.example' );
		$this->assertSame( 0, Report::process( array( 'token' => $this->token( array( array( 'your-email', 'email', 'jan@nomx.example', 'invalid', array( 'no_mx' ) ) ), array( 'iat' => self::NOW - 11 ) ), 'form' => 'f', 'fields' => array( 'your-email' ) ) ) );
		\WPStub::$options[ Options::ALLOW_HASHES ] = array();
		// Monitor mode now, but the report comes from a page cached in active mode that really
		// stopped the submit (a monitor-mode script never reports): logged as it happened (L6).
		$this->settings( array( 'mode' => 'monitor' ) );
		$this->assertSame( 1, Report::process( array( 'token' => $this->token( array( array( 'your-email', 'email', 'jan@nomx.example', 'invalid', array( 'no_mx' ) ) ), array( 'iat' => self::NOW - 12 ) ), 'form' => 'f', 'fields' => array( 'your-email' ) ) ) );
		// Switched off: nothing.
		$this->settings( array( 'mode' => 'active', 'enabled' => 0 ) );
		$this->assertSame( 0, Report::process( array( 'token' => $this->token( array( array( 'your-email', 'email', 'jan@nomx.example', 'invalid', array( 'no_mx' ) ) ), array( 'iat' => self::NOW - 13 ) ), 'form' => 'f', 'fields' => array( 'your-email' ) ) ) );
		$this->assertCount( 1, $this->logged );
		$this->assertSame( Outcome::BLOCKED, $this->logged[0][0]->action );
	}

	public function testReportEndpointCapsTheBodyAndRateLimitsPerAddress() {
		$big = new \WP_REST_Request( str_repeat( 'x', Report::MAX_BODY + 1 ) );
		$this->assertSame( 413, Report::handle( $big )->get_status() );
		for ( $i = 0; $i < Report::RATE_LIMIT; $i++ ) {
			$this->assertSame( 204, Report::handle( new \WP_REST_Request( '{}' ) )->get_status() );
		}
		$this->assertSame( 429, Report::handle( new \WP_REST_Request( '{}' ) )->get_status() );
		// No address is stored (only a salted hash), and no row per address or token (M3).
		$this->assertSame( array(), \WPStub::$transients );
		$this->assertStringNotContainsString( '203.0.113.7', serialize( \WPStub::$options ) );
		$_SERVER['REMOTE_ADDR'] = '203.0.113.8';
		$body = json_encode( array( 'token' => $this->blocked_token(), 'form' => 'x', 'fields' => array( 'your-email' ) ) );
		$this->assertSame( 204, Report::handle( new \WP_REST_Request( $body ) )->get_status() );
		$this->assertCount( 1, $this->logged );
	}

	public function testRouteIsRegisteredOnlyWhenSwitchedOnAndPublicWithoutAuth() {
		Report::init();
		do_action( 'rest_api_init' );
		$this->assertArrayHasKey( 'formguard/v1/report', $GLOBALS['fg_rest'] );
		$this->assertSame( 'POST', $GLOBALS['fg_rest']['formguard/v1/report']['methods'] );
		$this->assertSame( 'POST', $GLOBALS['fg_rest']['formguard/v1/allowed']['methods'] );
		\WPStub::reset();
		$GLOBALS['fg_rest'] = array();
		Report::init();
		do_action( 'rest_api_init' );
		$this->assertSame( array(), $GLOBALS['fg_rest'] );
	}

	// ---------------------------------------------------------------- E2 allow-list + report URL in the script config, H1

	public function testScriptConfigCarriesAllowedDomainsAndUrlsButNoValueHashes() {
		$this->settings( array( 'allow_domains' => "example.org\nfriend.example" ) );
		$c = Frontend::config();
		$this->assertSame( array( 'example.org', 'friend.example' ), $c['allow']['domains'] );
		// Always set (L6): a page cached before the first value was allowed must still ask.
		$this->assertSame( 'https://shop.example.com/wp-json/formguard/v1/allowed', $c['allow']['url'] );
		$this->assertSame( 'https://shop.example.com/wp-json/formguard/v1/report', $c['report'] );
		$h = Hash::email( 'jan@nomx.example' );
		Options::add_allow_hash( $h, 'email', 'j***@nomx.example' );
		$c = Frontend::config();
		$this->assertSame( 'https://shop.example.com/wp-json/formguard/v1/allowed', $c['allow']['url'] );
		$this->assertArrayNotHasKey( 'hashes', $c['allow'] );
		$json = json_encode( $c );
		$this->assertStringNotContainsString( $h, $json ); // the hash of an allowed address is not in the page
		$this->assertStringNotContainsString( 'nomx', $json );
	}

	public function testAllowedRouteAnswersYesOrNoForOneHashRateLimited() {
		$h = Hash::email( 'jan@nomx.example' );
		Options::add_allow_hash( $h, 'email', 'j***@nomx.example' );
		$ask = static function ( $body ) {
			return Report::handle_allowed( new \WP_REST_Request( $body ) );
		};
		$r = $ask( json_encode( array( 'hash' => $h ) ) );
		$this->assertSame( 200, $r->get_status() );
		$this->assertSame( array( 'allowed' => true ), $r->data );
		$this->assertSame( array( 'allowed' => false ), $ask( json_encode( array( 'hash' => Hash::email( 'piet@nomx.example' ) ) ) )->data );
		$this->assertSame( 400, $ask( json_encode( array( 'hash' => 'jan@nomx.example' ) ) )->get_status() );
		$this->assertSame( 400, $ask( '{}' )->get_status() );
		$this->assertSame( 413, $ask( str_repeat( 'x', 300 ) )->get_status() );
		for ( $i = 4; $i < Report::ALLOWED_RATE; $i++ ) {
			$ask( '{}' );
		}
		$this->assertSame( 429, $ask( json_encode( array( 'hash' => $h ) ) )->get_status() );
		// A separate counter from the report route.
		$this->assertSame( 204, Report::handle( new \WP_REST_Request( '{}' ) )->get_status() );
	}

	public function testScriptTagGetsReferrerPolicyOrigin() {
		$tag = "<script id=\"formguard-js-before\">window.formguard = {};</script>\n<script src=\"https://shop.example.com/wp-content/plugins/formguard/assets/js/formguard.min.js?ver=1\" id=\"formguard-js\" defer data-wp-strategy=\"defer\"></script>\n";
		$out = Frontend::referrer_policy( $tag, 'formguard' );
		$this->assertStringContainsString( 'id="formguard-js" referrerpolicy="origin"', $out );
		$this->assertSame( 1, substr_count( $out, 'referrerpolicy' ) );
		$old = "<script src='x/formguard.min.js' id='formguard-js'></script>";
		$this->assertStringContainsString( "id='formguard-js' referrerpolicy=\"origin\"", Frontend::referrer_policy( $old, 'formguard' ) );
		$this->assertSame( '<script id="other-js"></script>', Frontend::referrer_policy( '<script id="other-js"></script>', 'other' ) );
	}

	// ---------------------------------------------------------------- M1 IDN address without ext-intl

	public function testIdnAddressOnAHostWithoutIntlIsNoVerdictNotSyntax() {
		$this->post_token( array( array( 'your-email', 'email', 'jan@example.com', 'valid' ) ) );
		Email::$forceNoIntl = true;
		$out = $this->engine()->check( 'cf7', '1', array( new Field( 'your-email', 'email', 'jan@müller.de' ) ) );
		$this->assertFalse( $out['your-email']->blocks() );
		$this->assertSame( 'none', $out['your-email']->source );
		// A truly unhashable address with a valid token still blocks as syntax.
		Email::$forceNoIntl = null;
		$out = $this->engine()->check( 'cf7', '1', array( new Field( 'your-email', 'email', 'jan@' ) ) );
		$this->assertTrue( $out['your-email']->blocks() );
		$this->assertSame( array( 'syntax' ), $out['your-email']->reasons );
	}

	// ---------------------------------------------------------------- M3 masks never store an address

	public function testPhoneAndUrlMasksNeverStoreAnAddressOrText() {
		$this->assertSame( '***', Log::mask( 'phone', 'john1@example.com' ) );
		$this->assertSame( '***', Log::mask( 'phone', 'call me 0612345678' ) );
		$this->assertSame( '+44 2* **** **58', Log::mask( 'phone', '+44 20 7946 0958' ) );
		$this->assertSame( '(201) ***-**23', Log::mask( 'phone', '(201) 555-0123' ) );
		$this->assertSame( 'example.org', Log::mask( 'url', 'https://john@example.org/path?email=john@example.org' ) );
		$this->assertSame( 'example.org', Log::mask( 'url', 'john@example.org' ) );
		$this->assertSame( '***', Log::mask( 'url', 'http://' ) );
		$row = Log::row( new Outcome( new Field( 'tel', 'phone', 'john1@example.com' ) ), 'cf7', '1' );
		$this->assertStringNotContainsString( 'john', json_encode( $row ) );
	}

	// ---------------------------------------------------------------- L9

	public function testCommentFieldsAreUnslashedBeforeHashing() {
		$this->post_token( array( array( 'email', 'email', "o'brien@nomx.example", 'invalid', array( 'no_mx' ) ) ) );
		$c = new \FormGuard\WP\Integrations\Comments();
		try {
			$c->validate( array( 'comment_post_ID' => 5, 'comment_author_email' => "o\\'brien@nomx.example" ) );
			$this->fail( 'the bound invalid verdict must block' );
		} catch ( \WPDieException $e ) {
			$this->assertStringContainsString( 'mail', $e->getMessage() );
		}
	}

	public function testSettingsSanitizeDoesNotUnslashTwice() {
		$out = Options::sanitize( array( 'field_map' => '#a\\:b = email' ) );
		$this->assertSame( '#a\\:b = email', $out['field_map'] );
	}

	// ---------------------------------------------------------------- E12

	public function testNoRoleOrGibberishLogTexts() {
		$generic = MessageLabels::explain( 'some_future_reason' );
		$this->assertSame( $generic, MessageLabels::explain( 'role_account' ) );
		$this->assertSame( $generic, MessageLabels::explain( 'gibberish' ) );
	}
}
