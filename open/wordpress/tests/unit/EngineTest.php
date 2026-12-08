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

	/** Outcome for a value the API judged ($status, $reasons) via a token bound to it. */
	private function api( $type, $value, $status, array $reasons = array() ) {
		return $this->one( $type, $value, $this->token( array( array( 'f', $type, $value, $status, $reasons ) ) ) );
	}

	public function testNoTokenFailsOpenAndChecksNothing() {
		foreach ( array( 'jane@@example', 'x@mailinator.com', 'call me', 'javascript:alert(1)' ) as $v ) {
			$o = $this->one( false !== strpos( $v, '@' ) ? 'email' : ( 'call me' === $v ? 'phone' : 'url' ), $v );
			$this->assertSame( Outcome::PASSED, $o->action, $v );
			$this->assertSame( 'none', $o->source );
		}
		$this->assertSame( array(), $this->logged, 'nothing judged, nothing logged' );
	}

	public function testNamesAndOtherTypesAreIgnored() {
		$out = Engine::instance()->check( 'cf7', '1', array( new Field( 'n', 'name', 'www.spam.example' ), new Field( 'c', 'company', 'ACME' ) ), '' );
		$this->assertSame( Outcome::PASSED, $out['n']->action );
		$this->assertSame( Outcome::PASSED, $out['c']->action );
		$this->assertSame( array(), $this->logged );
	}

	public function testEmptyFieldIsNotChecked() {
		$this->assertSame( Outcome::PASSED, $this->one( 'email', '   ' )->action );
	}

	public function testApiSyntaxBlocksWithMessageAndIsLogged() {
		$o = $this->api( 'email', 'jane@@example', 'invalid', array( 'syntax' ) );
		$this->assertTrue( $o->blocks() );
		$this->assertSame( array( 'syntax' ), $o->blocking );
		$this->assertStringContainsString( 'email address like name@example.com', $o->message );
		$this->assertCount( 1, $this->logged );
	}

	public function testApiValidPassesAndIsNotLogged() {
		$o = $this->api( 'phone', '+31 6 12345678', 'valid' );
		$this->assertSame( Outcome::PASSED, $o->action );
		$this->assertSame( 'api', $o->source );
		$this->assertSame( array(), $this->logged );
	}

	public function testTypoWithoutSuggestionInTheToken() {
		$o = $this->api( 'email', 'jane.doe@gmial.com', 'risky', array( 'typo_suspected' ) );
		$this->assertTrue( $o->blocks(), 'block_typos is on by default' );
		$this->assertNotSame( '', $o->message );
	}

	public function testInvalidAlwaysBlocksRiskyFollowsTheRules() {
		// Spec §5 table: "invalid" (here a disposable address) always blocks; no setting.
		$this->assertTrue( $this->api( 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) )->blocks() );
		// Defaults on: typos and premium-rate numbers.
		$this->assertTrue( $this->api( 'email', 'john@gmial.com', 'risky', array( 'typo_suspected' ) )->blocks() );
		$this->assertTrue( $this->api( 'phone', '+44 909 8790000', 'risky', array( 'premium_rate' ) )->blocks() );
		// Defaults off: parked, gibberish, unreachable.
		$this->assertFalse( $this->api( 'url', 'parked.example', 'risky', array( 'parked_domain' ) )->blocks() );
		$this->assertFalse( $this->api( 'email', 'qwrtzp@example.com', 'risky', array( 'gibberish' ) )->blocks() );
		$this->assertFalse( $this->api( 'url', 'down.example', 'risky', array( 'unreachable' ) )->blocks() );
		$this->settings( array( 'block_typos' => 0, 'block_parked' => 1, 'block_gibberish' => 1, 'block_unreachable' => 1 ) );
		// block_gibberish is a setting of earlier versions: stored, but no longer a rule.
		$this->assertFalse( $this->api( 'email', 'john@gmial.com', 'risky', array( 'typo_suspected' ) )->blocks() );
		$this->assertTrue( $this->api( 'url', 'parked.example', 'risky', array( 'parked_domain' ) )->blocks() );
		$this->assertFalse( $this->api( 'email', 'qwrtzp@example.com', 'risky', array( 'gibberish' ) )->blocks() );
		$this->assertTrue( $this->api( 'url', 'down.example', 'risky', array( 'unreachable' ) )->blocks() );
	}

	public function testRoleIsNoSettingFreeProviderNeverBlocks() {
		$this->assertFalse( $this->api( 'email', 'info@acme.test', 'risky', array( 'role_account' ) )->blocks() );
		$this->assertFalse( $this->api( 'email', 'jane@gmail.com', 'risky', array( 'free_provider' ) )->blocks() );
		// A block_role stored by an earlier version is ignored (the API does not inspect the part before the @).
		$this->settings( array( 'block_role' => 1 ) );
		$this->assertFalse( $this->api( 'email', 'info@acme.test', 'risky', array( 'role_account' ) )->blocks() );
		$this->assertArrayNotHasKey( 'block_role', Options::rules() );
		$this->settings( array( 'block_risky' => 1 ) );
		$this->assertFalse( $this->api( 'email', 'jane@gmail.com', 'risky', array( 'free_provider' ) )->blocks(), 'information, never a block (spec §5)' );
	}

	public function testUnknownNeverBlocksRiskyOnlyWithTheRule() {
		$this->assertFalse( $this->api( 'url', 'example.org', 'unknown', array( 'unreachable' ) )->blocks() );
		$this->assertFalse( $this->api( 'url', 'example.org', 'risky', array( 'something_new' ) )->blocks() );
		$this->settings( array( 'block_risky' => 1 ) );
		$this->assertTrue( $this->api( 'url', 'example.org', 'risky', array( 'something_new' ) )->blocks() );
	}

	public function testMonitorModeNeverBlocks() {
		$this->settings( array( 'mode' => 'monitor' ) );
		$o = $this->api( 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) );
		$this->assertSame( Outcome::WOULD_BLOCK, $o->action );
		$this->assertFalse( $o->blocks() );
		$this->assertSame( Outcome::WOULD_BLOCK, $this->logged[0][0]->action );
	}

	public function testAutoModeMonitorsFirstSevenDays() {
		\WPStub::$options[ Options::ACTIVATED_AT ] = self::NOW - 6 * DAY_IN_SECONDS;
		$this->assertSame( Outcome::WOULD_BLOCK, $this->api( 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) )->action );
		\WPStub::$options[ Options::ACTIVATED_AT ] = self::NOW - 7 * DAY_IN_SECONDS - 1;
		$this->engine();
		$this->assertSame( Outcome::BLOCKED, $this->api( 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) )->action );
	}

	public function testAllowListOnlyLetsValuesThrough() {
		$this->settings( array( 'allow_domains' => "mailinator.com" ) );
		$this->assertSame( Outcome::ALLOWED, $this->api( 'email', 'x@sub.mailinator.com', 'invalid', array( 'disposable' ) )->action );
		Options::add_allow_hash( \FormGuard\Sdk\Hash::email( 'X+tag@Spam.example' ), 'email', 'x***@spam.example' );
		$this->engine();
		$this->assertSame( Outcome::ALLOWED, $this->api( 'email', 'x@spam.example', 'invalid', array( 'no_mx' ) )->action );
	}

	public function testNoBlockListWithoutAnApiVerdictNothingIsBlocked() {
		// A block-list stored by an earlier version is ignored: no local checks (v2 §5).
		$this->settings( array( 'block_domains' => "spam.example" ) );
		$o = $this->one( 'email', 'x@spam.example' );
		$this->assertSame( Outcome::PASSED, $o->action, 'API unreachable: show nothing, block nothing' );
		$this->assertSame( 'none', $o->source );
		$this->assertSame( array(), $o->blocking );
		$this->assertSame( array(), $this->logged );
		$this->assertFalse( method_exists( Options::class, 'block_domains' ) );
		Options::add_allow_domain( 'ok.example' ); // any save drops the stored legacy setting
		$this->assertArrayNotHasKey( 'block_domains', get_option( Options::KEY ) );
		$this->assertSame( array( 'ok.example' ), Options::allow_domains() );
	}

	public function testVerdictForAnotherTypeDoesNotApply() {
		// Spec §6 type binding: a phone verdict (phone and URL share the value hash) does not
		// cover a URL field of the same name, nor an email verdict a phone field. No verdict:
		// fail open, whatever the token says.
		$tok = $this->token( array( array( 'f', 'phone', '+31 6 12345678', 'invalid', array( 'too_short' ) ) ) );
		$o   = $this->one( 'url', '+31 6 12345678', $tok );
		$this->assertSame( Outcome::PASSED, $o->action );
		$this->assertSame( 'none', $o->source );
		$this->assertTrue( $this->one( 'phone', '+31 6 12345678', $tok )->blocks(), 'the field it was made for' );
		$this->engine();
		$tok = $this->token( array( array( 'f', 'email', 'user@example.com', 'valid' ) ) );
		$o   = $this->one( 'phone', 'user@example.com', $tok );
		$this->assertSame( 'none', $o->source, 'an email verdict is not a phone verdict' );
		$this->assertSame( 'unknown', $o->status );
	}

	public function testPhoneAndUrlVerdicts() {
		$this->assertTrue( $this->api( 'phone', 'call me', 'invalid', array( 'unparseable' ) )->blocks() );
		$this->assertSame( 'Sorry, this form doesn’t accept phone numbers from this country.', $this->api( 'phone', '+31 6 12345678', 'invalid', array( 'country_not_allowed' ) )->message );
		$this->assertTrue( $this->api( 'url', 'javascript:alert(1)', 'invalid', array( 'unsupported_scheme' ) )->blocks() );
	}

	public function testTokenIgnoredWhenSwitchedOff() {
		$this->settings( array( 'enabled' => 0 ) );
		$this->assertFalse( $this->api( 'email', 'jane@example.com', 'invalid', array( 'no_mx' ) )->blocks() );
	}

	public function testUnhashableEmailWithAValidTokenIsSyntax() {
		$tok = $this->token( array( array( 'other', 'phone', '+31 6 12345678', 'valid' ) ) );
		$o   = $this->one( 'email', 'not-an-address', $tok );
		$this->assertTrue( $o->blocks(), 'v2 contract §6' );
		$this->assertSame( array( 'syntax' ), $o->blocking );
		$this->assertFalse( $this->one( 'email', 'not-an-address' )->blocks(), 'no token: fail open' );
	}

	public function testApiInvalidBlocks() {
		$o = $this->api( 'email', 'jane@example.com', 'invalid', array( 'no_mx' ) );
		$this->assertTrue( $o->blocks() );
		$this->assertSame( 'api', $o->source );
		$this->assertSame( array( 'no_mx' ), $o->blocking );
		$this->assertStringContainsString( "can’t receive email", $o->message );
	}

	public function testApiVerdictRespectsSiteRules() {
		$tok = $this->token( array( array( 'f', 'phone', '+31 6 12345678', 'risky', array( 'voip' ) ) ) );
		$this->assertFalse( $this->one( 'phone', '+31 6 12345678', $tok )->blocks() );
		$this->settings( array( 'block_voip' => 1 ) );
		$this->assertStringContainsString( 'mobile or landline', $this->one( 'phone', '+31 6 12345678', $tok )->message );
	}

	public function testChangedValueExpiredOrForeignTokenFailsOpen() {
		$tok = $this->token( array( array( 'f', 'email', 'jane@example.com', 'valid' ) ) );
		$o   = $this->one( 'email', 'x@mailinator.com', $tok );
		$this->assertFalse( $o->blocks(), 'the token does not vouch for another value' );
		$this->assertSame( 'none', $o->source );
		$tok = $this->token( array( array( 'f', 'email', 'jane@example.com', 'invalid', array( 'no_mx' ) ) ), array( 'exp' => self::NOW - 120 ) );
		$this->assertFalse( $this->one( 'email', 'jane@example.com', $tok )->blocks() );
		$tok = $this->token( array( array( 'f', 'email', 'jane@example.com', 'invalid', array( 'no_mx' ) ) ), self::site_claim( 'other.example' ) );
		$this->assertFalse( $this->one( 'email', 'jane@example.com', $tok )->blocks() );
	}

	public function testUnknownKidRefreshesKeysOnce() {
		$this->settings( array( 'enabled' => 1 ) );
		$calls = array();
		Engine::set_instance(
			new Engine(
				static function ( $refresh ) use ( &$calls ) {
					$calls[] = $refresh;
					return new \FormGuard\Sdk\Token\KeySet( $refresh ? array( 'k1' => \FormGuard\Sdk\Base64Url::encode( self::$public ) ) : array() );
				},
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
		$this->assertSame( 'No throwaways, please.', $this->api( 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) )->message );
	}

	public function testLogRowStoresNoFullAddress() {
		$o   = $this->api( 'email', 'Jane.Doe@Mailinator.com', 'invalid', array( 'disposable' ) );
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
				'block_role'        => '1',
				'allowed_countries' => 'nl, be;xx1, D',
				'retention_days'    => '9999',
				'allow_domains'     => "@Example.COM\nnot a domain\nsub.example.org.",
				'excluded_forms'    => "cf7:12\n<script>\nwpforms:*",
				'messages'          => array( 'generic' => '<b>Hi</b> there' ),
				'site_key'          => 'fg_pub_injected',
				'block_domains'     => "spam.example",
				'integrations'      => array( 'cf7' => '1' ),
				'field_map'         => "input[name=e] = Email\n#tel=phone\nbad line\n.x = bogus\n#news = off",
				'form_skip'         => "#search\n\n# comment\n.login form",
				'language'          => 'xx',
			)
		);
		$this->assertSame( 'active', $out['mode'] );
		$this->assertArrayNotHasKey( 'fail_mode', $out );
		$this->assertArrayNotHasKey( 'block_role', $out, 'gone: the API does not inspect the part before the @' );
		$this->assertSame( 0, $out['block_typos'], 'an unticked box is off' );
		$this->assertArrayNotHasKey( 'block_disposable', $out, 'gone: invalid always blocks' );
		$this->assertSame( 'NL, BE', $out['allowed_countries'] );
		$this->assertSame( 365, $out['retention_days'] );
		$this->assertSame( "example.com\nsub.example.org", $out['allow_domains'] );
		$this->assertSame( "cf7:12\nwpforms:*", $out['excluded_forms'] );
		$this->assertSame( 'Hi there', $out['messages']['generic'] );
		$this->assertArrayNotHasKey( 'site_key', $out, 'there is no site key, and nothing switches FormGuard on from the form' );
		$this->assertArrayNotHasKey( 'block_domains', $out, 'gone: no block-list, only the API blocks' );
		$this->assertSame( "input[name=e] = email\n#tel = phone\n#news = off", $out['field_map'] );
		$this->assertSame( "#search\n.login form", $out['form_skip'] );
		$this->assertSame( 'auto', $out['language'] );
		$this->assertTrue( (bool) get_option( Options::ENABLED ) );
		$this->assertSame( 0, $out['integrations']['wpforms'] );
	}

	public function testMemoLogsOnce() {
		$tok = $this->token( array( array( 'f', 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) ) ) );
		Engine::instance()->check( 'cf7', '1', array( new Field( 'f', 'email', 'x@mailinator.com' ) ), $tok );
		Engine::instance()->check( 'cf7', '1', array( new Field( 'f', 'email', 'x@mailinator.com' ) ), $tok );
		$this->assertCount( 1, $this->logged );
	}
}
