<?php
// phpcs:ignoreFile

namespace FormGuard\WP\Tests;

require_once __DIR__ . '/TestCase.php';

use FormGuard\WP\Engine;
use FormGuard\WP\Field;
use FormGuard\WP\Log;
use FormGuard\WP\Options;
use FormGuard\WP\Outcome;

final class EngineTest extends TestCase {

	private function one( $type, $value, $token = '', $name = 'f' ) {
		$out = Engine::instance()->check( 'cf7', '1', array( new Field( $name, $type, $value ) ), $token );
		return $out[ $name ];
	}

	public function testValidPassesAndIsNotLogged() {
		$o = $this->one( 'email', 'jane@example.com' );
		$this->assertSame( Outcome::PASSED, $o->action );
		$this->assertSame( array(), $this->logged );
	}

	public function testEmptyFieldIsNotChecked() {
		$this->assertSame( Outcome::PASSED, $this->one( 'email', '   ' )->action );
	}

	public function testSyntaxBlocksWithMessage() {
		$o = $this->one( 'email', 'jane@@example' );
		$this->assertTrue( $o->blocks() );
		$this->assertSame( array( 'syntax' ), $o->blocking );
		$this->assertStringContainsString( 'email address like name@example.com', $o->message );
		$this->assertCount( 1, $this->logged );
	}

	public function testTypoSuggestionMessage() {
		$o = $this->one( 'email', 'jane.doe@gmial.com' );
		$this->assertTrue( $o->blocks() );
		$this->assertSame( 'Did you mean jane.doe@gmail.com?', $o->message );
	}

	public function testDistanceTypoDoesNotBlock() {
		$o = $this->one( 'email', 'jane@hotmial.com' );
		$this->assertSame( Outcome::PASSED, $o->action );
		$this->assertContains( 'typo_suspected', $o->reasons );
		$this->assertCount( 1, $this->logged, 'flagged but passed values are logged' );
	}

	public function testDisposableRuleToggle() {
		$this->assertTrue( $this->one( 'email', 'x@mailinator.com' )->blocks() );
		$this->settings( array( 'block_disposable' => 0 ) );
		$this->assertFalse( $this->one( 'email', 'x@mailinator.com' )->blocks() );
	}

	public function testRoleAndFreeOffByDefault() {
		$this->assertFalse( $this->one( 'email', 'info@acme.test' )->blocks() );
		$this->assertFalse( $this->one( 'email', 'jane@gmail.com' )->blocks() );
		$this->settings( array( 'block_role' => 1, 'block_free' => 1 ) );
		$this->assertStringContainsString( 'your own email address', $this->one( 'email', 'info@acme.test' )->message );
		$this->assertStringContainsString( 'work email', $this->one( 'email', 'jane@gmail.com' )->message );
	}

	public function testMonitorModeNeverBlocks() {
		$this->settings( array( 'mode' => 'monitor' ) );
		$o = $this->one( 'email', 'x@mailinator.com' );
		$this->assertSame( Outcome::WOULD_BLOCK, $o->action );
		$this->assertFalse( $o->blocks() );
		$this->assertSame( Outcome::WOULD_BLOCK, $this->logged[0][0]->action );
	}

	public function testAutoModeMonitorsFirstSevenDays() {
		\WPStub::$options[ Options::ACTIVATED_AT ] = self::NOW - 6 * DAY_IN_SECONDS;
		$this->assertSame( Outcome::WOULD_BLOCK, $this->one( 'email', 'x@mailinator.com' )->action );
		\WPStub::$options[ Options::ACTIVATED_AT ] = self::NOW - 7 * DAY_IN_SECONDS - 1;
		$this->engine();
		$this->assertSame( Outcome::BLOCKED, $this->one( 'email', 'x@mailinator.com' )->action );
	}

	public function testAllowAndBlockLists() {
		$this->settings( array( 'allow_domains' => "mailinator.com", 'block_domains' => "spam.example" ) );
		$this->assertSame( Outcome::ALLOWED, $this->one( 'email', 'x@sub.mailinator.com' )->action );
		$o = $this->one( 'email', 'x@spam.example' );
		$this->assertTrue( $o->blocks() );
		$this->assertSame( 'blocklisted', $o->blocking[0] );
		Options::add_allow_hash( \FormGuard\Sdk\Hash::email( 'X+tag@Spam.example' ), 'email', 'x***@spam.example' );
		$this->engine();
		$this->assertSame( Outcome::ALLOWED, $this->one( 'email', 'x@spam.example' )->action );
	}

	public function testPhoneAndUrl() {
		$this->assertTrue( $this->one( 'phone', 'call me' )->blocks() );
		$this->assertFalse( $this->one( 'phone', '+31 6 12345678' )->blocks() );
		$this->settings( array( 'allowed_countries' => 'BE' ) );
		$this->assertSame( 'Sorry, this form doesn’t accept phone numbers from this country.', $this->one( 'phone', '+31 6 12345678' )->message );
		$this->assertTrue( $this->one( 'url', 'javascript:alert(1)' )->blocks() );
		$this->assertFalse( $this->one( 'url', 'example.org/about' )->blocks() );
	}

	public function testTokenIgnoredWithoutSiteKey() {
		$tok = $this->token( array( array( 'f', 'email', 'jane@example.com', 'invalid', array( 'no_mx' ) ) ) );
		$this->assertFalse( $this->one( 'email', 'jane@example.com', $tok )->blocks() );
	}

	public function testApiInvalidBlocks() {
		$this->settings( array( 'site_key' => self::SITE ) );
		$tok = $this->token( array( array( 'f', 'email', 'jane@example.com', 'invalid', array( 'no_mx' ) ) ) );
		$o   = $this->one( 'email', 'jane@example.com', $tok );
		$this->assertTrue( $o->blocks() );
		$this->assertSame( 'api', $o->source );
		$this->assertSame( array( 'no_mx' ), $o->blocking );
		$this->assertStringContainsString( "can’t receive email", $o->message );
	}

	public function testApiValidPasses() {
		$this->settings( array( 'site_key' => self::SITE ) );
		$tok = $this->token( array( array( 'f', 'phone', '+31 6 12345678', 'valid' ) ) );
		$o   = $this->one( 'phone', '+31 6 12345678', $tok );
		$this->assertSame( Outcome::PASSED, $o->action );
		$this->assertSame( 'api', $o->source );
	}

	public function testApiVerdictRespectsSiteRules() {
		$this->settings( array( 'site_key' => self::SITE ) );
		$tok = $this->token( array( array( 'f', 'email', 'jane@gmail.com', 'invalid', array( 'free_provider' ) ) ) );
		$this->assertFalse( $this->one( 'email', 'jane@gmail.com', $tok )->blocks() );
		$tok = $this->token( array( array( 'f', 'phone', '+31 6 12345678', 'risky', array( 'voip' ) ) ) );
		$this->assertFalse( $this->one( 'phone', '+31 6 12345678', $tok )->blocks() );
		$this->settings( array( 'block_voip' => 1 ) );
		$this->assertStringContainsString( 'mobile or landline', $this->one( 'phone', '+31 6 12345678', $tok )->message );
	}

	public function testHashMismatchFallsBackToLocalWhenOpen() {
		$this->settings( array( 'site_key' => self::SITE ) );
		$tok = $this->token( array( array( 'f', 'email', 'jane@example.com', 'valid' ) ) );
		// value changed after the check: the token does not vouch for it, local checks decide
		$o = $this->one( 'email', 'x@mailinator.com', $tok );
		$this->assertTrue( $o->blocks() );
		$this->assertSame( 'local', $o->source );
		$this->assertFalse( $this->one( 'email', 'other@example.com', $tok )->blocks() );
	}

	public function testExpiredOrForeignTokenFallsBackToLocal() {
		$this->settings( array( 'site_key' => self::SITE ) );
		$tok = $this->token( array( array( 'f', 'email', 'jane@example.com', 'invalid', array( 'no_mx' ) ) ), array( 'exp' => self::NOW - 120 ) );
		$this->assertFalse( $this->one( 'email', 'jane@example.com', $tok )->blocks() );
		$tok = $this->token( array( array( 'f', 'email', 'jane@example.com', 'invalid', array( 'no_mx' ) ) ), array( 'sk' => 'fg_pub_other' ) );
		$this->assertFalse( $this->one( 'email', 'jane@example.com', $tok )->blocks() );
	}

	public function testFailClosed() {
		$this->settings( array( 'site_key' => self::SITE, 'fail_mode' => 'closed' ) );
		$o = $this->one( 'email', 'jane@example.com', '' );
		$this->assertTrue( $o->blocks() );
		$this->assertSame( array( 'unverified' ), $o->blocking );
		$this->assertStringContainsString( 'submit again', $o->message );
		$tok = $this->token( array( array( 'f', 'email', 'jane@example.com', 'valid' ) ) );
		$this->assertFalse( $this->one( 'email', 'jane@example.com', $tok )->blocks() );
		// without a site key, closed mode cannot apply: local only
		$this->settings( array( 'site_key' => '' ) );
		$this->assertFalse( $this->one( 'email', 'jane@example.com', '' )->blocks() );
	}

	public function testUnknownKidRefreshesKeysOnce() {
		$this->settings( array( 'site_key' => self::SITE ) );
		$calls = array();
		Engine::set_instance(
			new Engine(
				static function ( $refresh ) use ( &$calls ) {
					$calls[] = $refresh;
					return new \FormGuard\Sdk\Token\KeySet( $refresh ? array( 'k1' => \FormGuard\Sdk\Base64Url::encode( self::$public ) ) : array() );
				},
				\FormGuard\Sdk\Check\Lists::fromArrays( array(), array(), array() ),
				static function () {},
				static function () {
					return self::NOW;
				}
			)
		);
		$tok = $this->token( array( array( 'f', 'email', 'jane@example.com', 'invalid', array( 'no_mx' ) ) ) );
		$this->assertTrue( $this->one( 'email', 'jane@example.com', $tok )->blocks() );
		$this->assertSame( array( false, true ), $calls );
	}

	public function testCustomMessage() {
		$this->settings( array( 'messages' => array( 'email_disposable' => 'No throwaways, please.' ) ) );
		$this->assertSame( 'No throwaways, please.', $this->one( 'email', 'x@mailinator.com' )->message );
	}

	public function testLogRowStoresNoFullAddress() {
		$o   = $this->one( 'email', 'Jane.Doe@Mailinator.com' );
		$row = Log::row( $o, 'cf7', '7' );
		$this->assertSame( 'J***@mailinator.com', $row['masked'] );
		$this->assertSame( 'mailinator.com', $row['email_domain'] );
		$this->assertSame( \FormGuard\Sdk\Hash::email( 'jane.doe@mailinator.com' ), $row['value_hash'] );
		$this->assertStringNotContainsString( 'Jane.Doe', json_encode( $row ) );
		$this->assertSame( 'disposable', $row['reasons'] );
	}

	public function testMasks() {
		$this->assertSame( '+31 6 ******78', Log::mask( 'phone', '+31 6 12345678' ) );
		$this->assertSame( 'example.org', Log::mask( 'url', 'https://user:pw@Example.org/secret?q=1' ) );
		$this->assertSame( 'example.org', Log::mask( 'url', 'example.org/x' ) );
		$this->assertSame( 'j***@müller.de', Log::mask( 'email', 'jörg@MÜLLER.de' ) );
	}

	public function testExcludedFormsAndIntegrations() {
		$this->settings( array( 'excluded_forms' => "cf7:12\nwpforms:*" ) );
		$this->assertFalse( Engine::applies( 'cf7', '12' ) );
		$this->assertTrue( Engine::applies( 'cf7', '13' ) );
		$this->assertFalse( Engine::applies( 'wpforms', '5' ) );
		$this->settings( array( 'integrations' => array( 'comments' => 0 ) ) );
		$this->assertFalse( Engine::applies( 'comments', '1' ) );
		$this->assertTrue( Engine::applies( 'some_addon', '1' ), 'filter-added integrations default on' );
	}

	public function testOptionsSanitize() {
		$out = Options::sanitize(
			array(
				'mode'              => 'active',
				'fail_mode'         => 'bogus',
				'block_role'        => '1',
				'allowed_countries' => 'nl, be;xx1, D',
				'retention_days'    => '9999',
				'allow_domains'     => "@Example.COM\nnot a domain\nsub.example.org.",
				'excluded_forms'    => "cf7:12\n<script>\nwpforms:*",
				'messages'          => array( 'generic' => '<b>Hi</b> there' ),
				'site_key'          => 'fg_pub_injected',
				'integrations'      => array( 'cf7' => '1' ),
			)
		);
		$this->assertSame( 'active', $out['mode'] );
		$this->assertSame( 'open', $out['fail_mode'] );
		$this->assertSame( 1, $out['block_role'] );
		$this->assertSame( 0, $out['block_disposable'] );
		$this->assertSame( 'NL, BE', $out['allowed_countries'] );
		$this->assertSame( 365, $out['retention_days'] );
		$this->assertSame( "example.com\nsub.example.org", $out['allow_domains'] );
		$this->assertSame( "cf7:12\nwpforms:*", $out['excluded_forms'] );
		$this->assertSame( 'Hi there', $out['messages']['generic'] );
		$this->assertSame( '', $out['site_key'], 'site key cannot be set from the form' );
		$this->assertSame( 0, $out['integrations']['wpforms'] );
	}

	public function testMemoLogsOnce() {
		Engine::instance()->check( 'cf7', '1', array( new Field( 'f', 'email', 'x@mailinator.com' ) ), '' );
		Engine::instance()->check( 'cf7', '1', array( new Field( 'f', 'email', 'x@mailinator.com' ) ), '' );
		$this->assertCount( 1, $this->logged );
	}
}
