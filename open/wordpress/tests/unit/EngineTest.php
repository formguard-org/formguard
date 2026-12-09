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

	public function testNoTokenFailsOpenForWellFormedValues() {
		foreach ( array( 'email' => 'x@mailinator.com', 'phone' => '+31 6 12345678', 'url' => 'example.org/contact' ) as $t => $v ) {
			$o = $this->one( $t, $v );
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
		// (No value is well-formed as two types, so §2.1 blocks such a value first.)
		$tok = $this->token( array( array( 'f', 'phone', '+31 6 12345678', 'invalid', array( 'too_short' ) ) ) );
		$o   = $this->one( 'url', '+31 6 12345678', $tok );
		$this->assertSame( 'local', $o->source, 'a phone verdict is not a URL verdict' );
		$this->assertSame( array( 'syntax' ), $o->reasons, 'the phone verdict\'s reasons are not taken over' );
		$o = $this->one( 'phone', '+31 6 12345678', $tok );
		$this->assertTrue( $o->blocks(), 'the field it was made for' );
		$this->assertSame( 'api', $o->source );
		$this->engine();
		$tok = $this->token( array( array( 'f', 'email', 'user@example.com', 'valid' ) ) );
		$o   = $this->one( 'phone', 'user@example.com', $tok );
		$this->assertSame( 'local', $o->source, 'an email verdict is not a phone verdict' );
		$this->assertSame( array( 'syntax' ), $o->reasons );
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

	public function testMalformedEmailIsSyntaxWithOrWithoutAToken() {
		$tok = $this->token( array( array( 'other', 'phone', '+31 6 12345678', 'valid' ) ) );
		foreach ( array( $tok, '', 'not a token' ) as $t ) {
			$o = $this->one( 'email', 'not-an-address', $t );
			$this->assertTrue( $o->blocks() );
			$this->assertSame( array( 'syntax' ), $o->blocking );
			$this->assertSame( 'local', $o->source );
			$this->engine();
		}
	}

	// ---------------------------------------------------------------- value syntax (spec §2.1)

	const JUNK = '>!@#$%^&*().t t@example.com';

	public function testJunkLocalPartWithAValidTokenBlocksSyntax() {
		// The reported case: hashable, so the browser could get a token rated valid for it.
		$tok = $this->token( array( array( 'f', 'email', self::JUNK, 'valid', array( 'free_provider' ) ) ) );
		$o   = $this->one( 'email', self::JUNK, $tok );
		$this->assertTrue( $o->blocks() );
		$this->assertSame( 'local', $o->source );
		$this->assertSame( 'invalid', $o->status );
		$this->assertSame( array( 'syntax' ), $o->blocking );
		$this->assertSame( array( 'syntax', 'free_provider' ), $o->reasons, 'the API reasons are kept for the log' );
		$this->assertStringContainsString( 'email address like name@example.com', $o->message );
		$this->assertCount( 1, $this->logged );
	}

	public function testJunkWithoutATokenBlocksAndIsLoggedAndCounted() {
		// JavaScript off / direct POST: no token at all.
		$o = $this->one( 'email', self::JUNK );
		$this->assertTrue( $o->blocks() );
		$this->assertSame( array( 'syntax' ), $o->blocking );
		$this->assertCount( 1, $this->logged, 'a syntax block is logged like any block' );
		$this->assertSame( 1, Log::unchecked_stats()['n'], 'and the missing token is still counted' );
		$this->assertSame( 1, Log::unchecked_stats()['r'] );
		// Broken, expired and foreign tokens too.
		foreach ( array( 'garbage', $this->token( array( array( 'f', 'email', self::JUNK, 'valid' ) ), array( 'exp' => self::NOW - 120 ) ) ) as $t ) {
			$this->engine();
			$this->assertSame( array( 'syntax' ), $this->one( 'email', self::JUNK, $t )->blocking );
		}
	}

	public function testValidAddressWithoutATokenPasses() {
		$o = $this->one( 'email', 'jan@example.com' );
		$this->assertSame( Outcome::PASSED, $o->action );
		$this->assertSame( array( 'token_missing' ), $o->reasons );
		$this->assertSame( array(), $this->logged );
	}

	public function testSyntaxInEveryMode() {
		$this->settings( array( 'mode' => 'monitor' ) );
		$o = $this->one( 'email', self::JUNK );
		$this->assertSame( Outcome::WOULD_BLOCK, $o->action, 'monitor mode only logs' );
		$this->assertCount( 1, $this->logged );
		$this->settings( array( 'mode' => 'active', 'strict' => 1 ) );
		$o = $this->one( 'email', self::JUNK, $this->token( array( array( 'f', 'email', self::JUNK, 'valid' ) ) ) );
		$this->assertSame( array( 'syntax' ), $o->blocking, 'strict: the syntax reason, not "submit again"' );
		$this->assertTrue( $o->blocks() );
	}

	public function testPhoneAndUrlSyntaxAndFallback() {
		$this->assertSame( array( 'syntax' ), $this->one( 'phone', '1-800-FLOWERS' )->blocking );
		$this->assertSame( array( 'unsupported_scheme' ), $this->one( 'url', 'javascript:alert(1)' )->blocking );
		$this->assertSame( array( 'syntax' ), $this->one( 'url', 'https://example.com/<x>' )->blocking );
		$this->assertStringContainsString( 'phone', $this->one( 'phone', '0612345678!!' )->message );
		// No API answer for the field: the fallback's digit bounds.
		$this->assertSame( array( 'too_short' ), $this->one( 'phone', '123' )->blocking );
		$this->assertSame( array( 'too_long' ), $this->one( 'phone', '+31 6 1234 5678 9012 3456' )->blocking );
		// With a valid token bound to the value, the digit bounds are the API's business.
		$tok = $this->token( array( array( 'f', 'phone', '123', 'valid' ) ) );
		$this->assertFalse( $this->one( 'phone', '123', $tok )->blocks() );
	}

	public function testValidTokenWithoutTheFieldGetsTheFallback() {
		// Decided per field: a valid token that does not list the field, or binds another
		// value, is no API answer for it.
		$tok = $this->token( array( array( 'other', 'email', 'jane@example.com', 'valid' ) ) );
		$o   = $this->one( 'phone', '123', $tok );
		$this->assertSame( array( 'too_short' ), $o->blocking );
		$this->assertSame( 'local', $o->source );
		$this->engine();
		$tok = $this->token( array( array( 'f', 'phone', '1234567', 'valid' ) ) );
		$this->assertSame( array( 'too_short' ), $this->one( 'phone', '123', $tok )->blocking );
	}

	public function testAllowListDoesNotOverrideSyntax() {
		Options::add_allow_domain( 'example.com' );
		Options::add_allow_hash( \FormGuard\Sdk\Hash::email( self::JUNK ), 'email', 'junk' );
		$this->engine();
		$this->assertSame( array( 'syntax' ), $this->one( 'email', self::JUNK )->blocking );
		$this->assertSame( Outcome::ALLOWED, $this->one( 'email', 'jan@example.com' )->action );
	}

	public function testUnhashableButWellFormedEmailIsNoVerdict() {
		// Passes §2.1, but IDNA (spec §2) refuses the domain: no verdict, never syntax.
		$tok = $this->token( array( array( 'other', 'phone', '+31 6 12345678', 'valid' ) ) );
		foreach ( array( 'a@xn--zz.com', "a@\u{05E9}\u{05DC}\u{05D5}\u{05DD}abc.com" ) as $v ) {
			$this->assertNull( \FormGuard\Sdk\Email::hash( $v ) );
			$this->assertFalse( $this->one( 'email', $v, $tok )->blocks(), $v );
			$this->assertFalse( $this->one( 'email', $v )->blocks(), $v );
		}
		$this->assertSame( array(), $this->logged );
	}

	public function testInvalidUtf8IsSyntax() {
		$this->assertSame( array( 'syntax' ), $this->one( 'email', "a\xC3(@example.com" )->blocking );
	}

	public function testSyntaxVectorsFromTheSpec() {
		// Every case of open/spec/syntax-vectors.json (read from the spec, not a copy) through the
		// bundled SDK class the engine uses.
		$file = dirname( __DIR__, 3 ) . '/spec/syntax-vectors.json';
		$this->assertFileExists( $file );
		$d = json_decode( file_get_contents( $file ), true );
		$this->assertGreaterThan( 200, count( $d['vectors'] ) );
		foreach ( $d['vectors'] as $v ) {
			$this->assertSame( $v['syntax'], \FormGuard\Sdk\Syntax::check( $v['type'], $v['input'] ), $v['type'] . ' ' . json_encode( $v['input'] ) );
			$this->assertSame( $v['fallback'], \FormGuard\Sdk\Syntax::fallback( $v['type'], $v['input'] ), $v['type'] . ' ' . json_encode( $v['input'] ) );
		}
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
		$this->assertSame( 'token', $o->source );
		$this->assertSame( Outcome::INVALID_TOKEN, $o->action, 'accepted, but logged as a token for another value' );
		$this->assertSame( array( 'token_mismatch' ), $o->reasons );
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

	/** Optional site settings (all off by default), enforced from the token's reasons. */
	public function testBusinessEmailAndAcceptDisposable() {
		// defaults: a free provider passes, a disposable address blocks
		$this->assertFalse( $this->api( 'email', 'jane@gmail.com', 'valid', array( 'free_provider' ) )->blocks() );
		$this->assertTrue( $this->api( 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) )->blocks() );
		$this->settings( array( 'business_email' => 1, 'accept_disposable' => 1 ) );
		$o = $this->api( 'email', 'jane@gmail.com', 'valid', array( 'free_provider' ) );
		$this->assertTrue( $o->blocks() );
		$this->assertSame( array( 'free_provider' ), $o->blocking );
		$this->assertStringContainsString( 'work email', $o->message );
		$this->assertFalse( $this->api( 'email', 'jane@gmail.com', 'unknown', array( 'free_provider' ) )->blocks(), 'unknown never blocks' );
		$this->assertFalse( $this->api( 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) )->blocks() );
		$o = $this->api( 'email', 'x@nomx.example', 'invalid', array( 'disposable', 'no_mx' ) );
		$this->assertSame( array( 'no_mx' ), $o->blocking, 'other reasons of an invalid answer still block' );
		$this->assertFalse( $this->api( 'email', 'jane@gmial.com', 'valid', array( 'typo_confirmed' ) )->blocks() );
	}

	public function testAllowedCountriesComeBackAsATokenReason() {
		$this->settings( array( 'allowed_countries' => 'NL, BE' ) );
		$this->assertTrue( $this->api( 'phone', '+49 30 12345678', 'invalid', array( 'country_not_allowed' ) )->blocks() );
		$this->assertSame( array( 'NL', 'BE' ), Options::allowed_countries() );
	}

	/** The server checks the token's phone country `c` against the site's list. */
	public function testAllowedCountriesFromTheTokenCountry() {
		$tel = '0470 12 34 56';
		$phone = function ( $status, array $reasons, $c = null ) use ( $tel ) {
			$x = array( 'f', 'phone', $tel, $status, $reasons );
			if ( null !== $c ) {
				$x[] = $c;
			}
			return $this->one( 'phone', $tel, $this->token( array( $x ) ) );
		};
		// no list: the country does not matter
		$this->assertFalse( $phone( 'valid', array(), 'DE' )->blocks() );
		$this->assertFalse( $phone( 'valid', array() )->blocks() );
		$this->assertFalse( $phone( 'unknown', array( 'country_unknown' ) )->blocks(), 'no list: unknown never blocks' );
		$this->settings( array( 'allowed_countries' => 'NL, BE' ) );
		$this->assertFalse( $phone( 'valid', array(), 'BE' )->blocks(), 'a Belgian number on an NL, BE site' );
		$this->assertFalse( $phone( 'valid', array(), 'NL' )->blocks() );
		// a country not on the list blocks, even when the check request carried no list
		$o = $phone( 'valid', array(), 'DE' );
		$this->assertTrue( $o->blocks() );
		$this->assertSame( array( 'country_not_allowed' ), $o->blocking );
		$this->assertSame( array( 'country_not_allowed' ), $phone( 'risky', array( 'voip' ), 'DE' )->blocking );
		// the API's own reason is not doubled
		$this->assertSame( array( 'country_not_allowed' ), $phone( 'invalid', array( 'country_not_allowed' ), 'DE' )->blocking );
		// no `c` (an API before 2026-12-08): blocks only when the token says the number is valid
		$this->assertSame( array( 'country_not_allowed' ), $phone( 'valid', array() )->blocking );
		$this->assertSame( array( 'country_not_allowed' ), $phone( 'risky', array( 'voip' ) )->blocking );
		$this->assertSame( array( 'invalid_for_region' ), $phone( 'invalid', array( 'invalid_for_region' ) )->blocking );
		// country_unknown without `c`: the number is not shown to be on the list -> blocked
		$o = $phone( 'unknown', array( 'country_unknown' ) );
		$this->assertTrue( $o->blocks(), 'a number of unknown country on a site with a list' );
		$this->assertSame( array( 'country_not_allowed' ), $o->blocking );
		$this->assertFalse( $phone( 'unknown', array( 'timeout' ) )->blocks(), 'other unknown answers never block' );
		// a malformed `c` counts as absent
		$this->assertSame( array( 'country_not_allowed' ), $phone( 'valid', array(), 'be' )->blocking );
		// other field types never carry or need one
		$this->assertFalse( $this->api( 'email', 'jane@example.com', 'valid' )->blocks() );
		$this->assertFalse( $this->api( 'url', 'https://example.com', 'valid' )->blocks() );
	}

	public function testReportedStopUsesTheTokenCountry() {
		$this->settings( array( 'allowed_countries' => 'NL, BE' ) );
		$ok  = $this->token( array( array( 'tel', 'phone', '0470 12 34 56', 'valid', array(), 'BE' ) ) );
		$bad = $this->token( array( array( 'tel', 'phone', '030 12345678', 'valid', array(), 'DE' ) ) );
		$this->assertSame( 0, Engine::instance()->report( $ok, array( 'tel' ), 'f1' ) );
		$this->assertSame( 1, Engine::instance()->report( $bad, array( 'tel' ), 'f1' ) );
		$this->assertSame( array( 'country_not_allowed' ), end( $this->logged )[0]->blocking );
	}

	/**
	 * Plugin 0.1.0 -> 0.2.0 with "NL, BE" stored by 0.1.0: no Belgian regression. The
	 * browser gets the list only (no defaultCountry locking numbers to NL), and the server lets a
	 * Belgian number through on the API's verdict (`c` = BE).
	 */
	public function testUpgradeFrom010WithNlBeKeepsBelgianNumbers() {
		// the option row exactly as 0.1.0 saved it (its sanitize: "NL, BE"), no 0.2.0 settings yet
		\WPStub::$options[ Options::KEY ] = array( 'mode' => 'active', 'allowed_countries' => 'NL, BE', 'block_typos' => 1, 'block_premium_rate' => 1 );
		Options::flush();
		$this->engine();
		$this->assertSame( array( 'NL', 'BE' ), Options::allowed_countries() );
		$rules = (array) \FormGuard\WP\Frontend::config()['rules'];
		$this->assertSame( array( 'allowedCountries' => array( 'NL', 'BE' ) ), $rules['phone'] );
		$this->assertArrayNotHasKey( 'defaultCountry', $rules['phone'] );
		// the API (H1) reads "0470 12 34 56" as Belgian: valid, `c` BE -> accepted
		$tel = '0470 12 34 56';
		$o   = $this->one( 'phone', $tel, $this->token( array( array( 'f', 'phone', $tel, 'valid', array(), 'BE' ) ) ) );
		$this->assertSame( Outcome::PASSED, $o->action );
		$this->assertSame( array(), $o->blocking );
		// and a Dutch one still passes, a German one is held to the list
		$this->assertFalse( $this->one( 'phone', '06 12345678', $this->token( array( array( 'f', 'phone', '06 12345678', 'valid', array(), 'NL' ) ) ) )->blocks() );
		$this->assertTrue( $this->one( 'phone', '030 12345678', $this->token( array( array( 'f', 'phone', '030 12345678', 'valid', array(), 'DE' ) ) ) )->blocks() );
		// saving the settings page once keeps the list as it was
		$this->assertSame( 'NL, BE', Options::sanitize( array( 'allowed_countries' => Options::get( 'allowed_countries' ) ) )['allowed_countries'] );
	}

	public function testCountryCodesAreNormalised() {
		// ISO2 only, UK -> GB, alpha-3 / names / unknown codes dropped, order kept
		$this->assertSame( array( 'NL', 'GB', 'BE' ), Options::country_codes( 'nl, uk; GB be NLD Belgium XX EU ZZ 1' ) );
		$this->assertSame( array(), Options::country_codes( 'XX, EU, NLD' ), 'nothing valid left: no restriction' );
		$this->assertSame( 'GB, DE', Options::sanitize( array( 'allowed_countries' => 'uk de deu' ) )['allowed_countries'] );
		// a value stored by an older version is normalised when read
		$this->settings( array( 'allowed_countries' => 'nl, UK, xx' ) );
		$this->assertSame( array( 'NL', 'GB' ), Options::allowed_countries() );
		$this->settings( array( 'allowed_countries' => 'XX' ) );
		$this->assertSame( array(), Options::allowed_countries() );
		$this->assertArrayNotHasKey( 'phone', (array) \FormGuard\WP\Frontend::config()['rules'] );
	}

	public function testNewSettingsAreSanitisedAndOldOnesStayDropped() {
		$out = Options::sanitize( array( 'business_email' => '1', 'allowed_countries' => 'be; nl, xx1' ) );
		$this->assertSame( 1, $out['business_email'] );
		$this->assertSame( 0, $out['accept_disposable'] );
		$this->assertSame( 'BE, NL', $out['allowed_countries'] );
		$this->assertArrayNotHasKey( 'block_free', $out );
	}
}
