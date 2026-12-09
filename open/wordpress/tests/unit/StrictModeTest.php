<?php
// phpcs:ignoreFile
// The optional strict setting (submissions without a valid FormGuard result are refused),
// the default logging of invalid tokens and counting of submissions without one, the status
// lines, the non-public host warning and the server-side message language.

namespace FormGuard\WP\Tests;

require_once __DIR__ . '/TestCase.php';

use FormGuard\Sdk\Token\KeySet;
use FormGuard\WP\Admin\SettingsPage;
use FormGuard\WP\Engine;
use FormGuard\WP\Field;
use FormGuard\WP\Integrations\ContactForm7;
use FormGuard\WP\Language;
use FormGuard\WP\Log;
use FormGuard\WP\Options;
use FormGuard\WP\Outcome;

final class StrictModeTest extends TestCase {

	const VECTORS = __DIR__ . '/../../../spec/vectors.json';

	protected function setUp(): void {
		parent::setUp();
		\WPAdminStub::reset();
		Language::reset();
		$_POST = array();
	}

	private function one( $value, $token, $name = 'e', $type = 'email' ) {
		$out = Engine::instance()->check( 'cf7', '7', array( new Field( $name, $type, $value ) ), $token );
		return $out[ $name ];
	}

	/** A genuine token for jane@example.com rated valid. */
	private function good() {
		return $this->token( array( array( 'e', 'email', 'jane@example.com', 'valid' ) ) );
	}

	/** Every kind of token that does not vouch for jane@example.com on this site. */
	private function bad_tokens() {
		$good = $this->good();
		return array(
			'malformed'     => array( 'not a token', 'token_invalid' ),
			'forged'        => array( 'eyJ2IjoyfQ.' . str_repeat( 'A', 86 ), 'token_invalid' ),
			'bad signature' => array( substr( $good, 0, -3 ) . ( 'AAA' === substr( $good, -3 ) ? 'BBB' : 'AAA' ), 'token_invalid' ),
			'other site'    => array( $this->token( array( array( 'e', 'email', 'jane@example.com', 'valid' ) ), self::site_claim( 'other.example' ) ), 'token_invalid' ),
			'other value'   => array( $this->token( array( array( 'e', 'email', 'someone@example.com', 'valid' ) ) ), 'token_mismatch' ),
			'expired'       => array( $this->token( array( array( 'e', 'email', 'jane@example.com', 'valid' ) ), array( 'exp' => self::NOW - 3600 ) ), 'token_expired' ),
		);
	}

	// ------------------------------------------------------------------ default: fail open

	public function testByDefaultBadTokensAreAcceptedAndLogged() {
		foreach ( $this->bad_tokens() as $what => list( $token, $why ) ) {
			$this->logged = array();
			$this->engine();
			$o = $this->one( 'jane@example.com', $token );
			$this->assertFalse( $o->blocks(), $what );
			$this->assertSame( Outcome::INVALID_TOKEN, $o->action, $what );
			$this->assertSame( array( $why ), $o->reasons, $what );
			$this->assertCount( 1, $this->logged, $what . ': one log row' );
			$this->assertSame( Outcome::INVALID_TOKEN, $this->logged[0][0]->action );
			$row = Log::row( $this->logged[0][0], 'cf7', '7' );
			$this->assertSame( 'invalid_token', $row['action'] );
			$this->assertSame( 'token', $row['source'] );
			$this->assertSame( $why, $row['reasons'] );
		}
		$this->assertSame( 0, Log::unchecked_stats()['n'], 'a token was sent: not counted as missing' );
	}

	public function testByDefaultNoTokenIsAcceptedCountedOnceAndNotLogged() {
		$o = $this->one( 'jane@example.com', '' );
		$this->assertSame( Outcome::PASSED, $o->action );
		$this->assertFalse( $o->blocks() );
		// The same form validated field by field (CF7 does): still one submission.
		$this->one( '+31 6 12345678', '', 'p', 'phone' );
		$this->assertSame( array(), $this->logged, 'no log flood' );
		$s = Log::unchecked_stats();
		$this->assertSame( 1, $s['n'] );
		$this->assertSame( 0, $s['r'] );
		// Empty fields are not a submission to count.
		$this->engine();
		$this->one( '', '' );
		$this->assertSame( 1, Log::unchecked_stats()['n'] );
		// The next request counts again.
		$this->engine();
		$this->one( 'jane@example.com', '' );
		$this->assertSame( 2, Log::unchecked_stats()['n'] );
	}

	public function testOldCountsDropOutOfTheWindow() {
		Log::count_unchecked( false, time() - 40 * DAY_IN_SECONDS );
		Log::count_unchecked( true );
		$this->assertSame( array( 'n' => 1, 'r' => 1, 'days' => 30 ), Log::unchecked_stats() );
		$this->assertCount( 1, get_option( Options::UNCHECKED ), 'old days are pruned on write' );
	}

	public function testValidTokenStillDecidesAndIsRemembered() {
		$this->assertFalse( $this->one( 'jane@example.com', $this->good() )->blocks() );
		$this->assertSame( self::NOW, get_option( Options::LAST_VERIFIED ) );
		$this->assertSame( array(), $this->logged );
	}

	// ------------------------------------------------------------------ strict on

	public function testStrictRefusesEveryBadTokenWithTheRetryMessage() {
		$this->settings( array( 'strict' => 1 ) );
		foreach ( $this->bad_tokens() as $what => list( $token, $why ) ) {
			$this->logged = array();
			$this->engine();
			$o = $this->one( 'jane@example.com', $token );
			$this->assertTrue( $o->blocks(), $what );
			$this->assertSame( array( 'unverified' ), $o->blocking );
			$this->assertSame( array( $why ), $o->reasons );
			$this->assertStringContainsString( 'submit again', $o->message, $what );
			$this->assertCount( 1, $this->logged, $what . ': logged as a block' );
		}
	}

	public function testStrictRefusesAMissingTokenCountsItAndDoesNotLogIt() {
		$this->settings( array( 'strict' => 1 ) );
		$o = $this->one( 'jane@example.com', '' );
		$this->assertTrue( $o->blocks() );
		$this->assertStringContainsString( 'submit again', $o->message );
		$this->assertSame( array(), $this->logged );
		$this->assertSame( array( 'n' => 1, 'r' => 1, 'days' => 30 ), Log::unchecked_stats() );
	}

	public function testStrictAcceptsAValidToken() {
		$this->settings( array( 'strict' => 1 ) );
		$this->assertFalse( $this->one( 'jane@example.com', $this->good() )->blocks() );
		// A field the valid token does not name (the browser script left it alone) is not refused.
		$this->assertFalse( $this->one( 'https://example.org', $this->good(), 'site', 'url' )->blocks() );
		// Nor one it names with another type (a field mapping gave it another type). (A value
		// that is well-formed as both a phone number and a URL does not exist: §2.1 decides.)
		$tok = $this->token( array( array( 'p', 'email', 'jane@example.com', 'valid' ) ) );
		$this->assertFalse( $this->one( 'jane@example.com', $tok, 'p', 'email' )->blocks() );
		$tok = $this->token( array( array( 'p', 'phone', '+31 6 12345678', 'valid' ) ) );
		$o   = $this->one( '+31 6 12345678', $tok, 'p', 'url' );
		$this->assertSame( array( 'syntax' ), $o->blocking, 'a phone number is not a URL' );
		$this->assertSame( 'local', $o->source );
	}

	public function testStrictInMonitorModeOnlyWouldBlock() {
		$this->settings( array( 'strict' => 1, 'mode' => 'monitor' ) );
		$o = $this->one( 'jane@example.com', 'not a token' );
		$this->assertFalse( $o->blocks() );
		$this->assertSame( Outcome::WOULD_BLOCK, $o->action );
	}

	public function testStrictStillLetsAllowListedValuesThrough() {
		$this->settings( array( 'strict' => 1, 'allow_domains' => 'example.com' ) );
		$this->assertSame( Outcome::ALLOWED, $this->one( 'jane@example.com', '' )->action );
	}

	public function testWithoutKeysNothingIsHeldAgainstTheVisitor() {
		$this->settings( array( 'strict' => 1 ) );
		$logged = &$this->logged;
		Engine::set_instance(
			new Engine(
				static function () {
					return new KeySet();
				},
				static function ( Outcome $o ) use ( &$logged ) {
					$logged[] = array( $o );
				},
				static function () {
					return self::NOW;
				}
			)
		);
		$o = $this->one( 'jane@example.com', $this->good() );
		$this->assertFalse( $o->blocks(), 'this server cannot verify yet: fail open' );
		$this->assertSame( array(), $this->logged );
	}

	public function testStrictUsesTheFormPluginsOwnFieldError() {
		$this->settings( array( 'strict' => 1 ) );
		\WPCF7_ContactForm::$current = new \WPCF7_ContactForm( 42 );
		$_POST  = array( 'your-email' => 'jane@example.com' );
		$result = new \WPCF7_Validation();
		$tag    = (object) array( 'name' => 'your-email', 'basetype' => 'email', 'type' => 'email*' );
		( new ContactForm7() )->validate( $result, $tag );
		$this->assertStringContainsString( 'submit again', $result->invalid['your-email'] );
		// Off: the same submission goes through.
		$this->settings( array( 'strict' => 0 ) );
		$result = new \WPCF7_Validation();
		( new ContactForm7() )->validate( $result, $tag );
		$this->assertSame( array(), $result->invalid );
	}

	public function testStrictSettingIsSavedAsAPlainFlagOffByDefault() {
		$this->assertSame( 0, Options::defaults()['strict'] );
		$this->assertSame( 1, Options::sanitize( array( 'strict' => '1' ) )['strict'] );
		$this->assertSame( 0, Options::sanitize( array() )['strict'] );
	}

	// ------------------------------------------------------------------ log noise

	public function testPassingFreeProviderIsNotLogged() {
		$tok = $this->token( array( array( 'e', 'email', 'jane@gmail.com', 'valid', array( 'free_provider' ) ) ) );
		$this->assertFalse( $this->one( 'jane@gmail.com', $tok )->blocks() );
		$this->assertSame( array(), $this->logged );
		$this->engine();
		$this->settings( array( 'business_email' => 1 ) );
		$this->assertTrue( $this->one( 'jane@gmail.com', $tok )->blocks() );
		$this->assertCount( 1, $this->logged, 'with the business-email setting it is a block, and logged' );
	}

	// ------------------------------------------------------------------ non-public host

	public function testNonPublicHostsMatchTheSpecVectors() {
		$sites = json_decode( file_get_contents( self::VECTORS ), true )['sites'];
		foreach ( $sites as $s ) {
			if ( null !== $s['site_domain'] ) {
				$this->assertSame( $s['public'], Options::site_is_public( $s['site_domain'] ), $s['input'] );
			}
		}
		foreach ( array( 'localhost', 'mysite.test', 'wp.local', 'dev.localhost', '192.168.1.20', '::1', 'shop.example', 'nas.lan', 'intranet' ) as $d ) {
			$this->assertFalse( Options::site_is_public( $d ), $d );
		}
		foreach ( array( 'example.com', 'shop.example.com', 'test.com', 'local.nl', 'xn--bcher-kva.de' ) as $d ) {
			$this->assertTrue( Options::site_is_public( $d ), $d );
		}
	}

	public function testSettingsScreenWarnsOnANonPublicHost() {
		$m = new \ReflectionMethod( SettingsPage::class, 'render_connection' );
		$m->setAccessible( true );
		ob_start();
		$m->invoke( null );
		$html = (string) ob_get_clean();
		$this->assertStringNotContainsString( 'not a public host name', $html );
		$this->assertStringContainsString( 'not bot or spam protection', $html );
		\WPStub::$home = 'http://localhost:8080';
		ob_start();
		$m->invoke( null );
		$html = (string) ob_get_clean();
		$this->assertStringContainsString( 'not a public host name', $html );
		$this->assertStringContainsString( '(localhost)', $html );
		// Also before switching on.
		$this->settings( array( 'enabled' => 0 ) );
		\WPStub::$home = 'http://mysite.test';
		ob_start();
		$m->invoke( null );
		$this->assertStringContainsString( 'not a public host name', (string) ob_get_clean() );
	}

	public function testStatusLines() {
		\WPStub::$transients['formguard_keys'] = array( 'at' => self::NOW, 'keys' => array( 'k1' => 'x' ) );
		update_option( Options::LAST_VERIFIED, self::NOW );
		Log::count_unchecked( true );
		$m = new \ReflectionMethod( SettingsPage::class, 'render_connection' );
		$m->setAccessible( true );
		ob_start();
		$m->invoke( null );
		$html = (string) ob_get_clean();
		$this->assertStringContainsString( 'Verification keys downloaded: ', $html );
		$this->assertStringContainsString( 'Last valid FormGuard result verified on a submission: ', $html );
		$this->assertStringContainsString( 'without any FormGuard result', $html );
		$this->assertStringContainsString( 'refused (strict setting)', $html );
	}

	// ------------------------------------------------------------------ language

	public function testServerMessagesFollowTheChosenLanguage() {
		$this->settings( array( 'strict' => 1 ) );
		$en = $this->one( 'jane@example.com', '' )->message;
		$this->assertStringContainsString( 'submit again', $en, 'automatic: the site language (English here)' );
		$this->settings( array( 'strict' => 1, 'language' => 'de' ) );
		$de = $this->one( 'jane@example.com', '' )->message;
		$this->assertNotSame( $en, $de );
		$this->assertSame( Language::translate( 'de', $en ), $de );
		$tok = $this->token( array( array( 'e', 'email', 'x@nomx.example', 'invalid', array( 'no_mx' ) ) ) );
		$this->engine();
		$this->assertStringContainsString( 'E-Mail', $this->one( 'x@nomx.example', $tok )->message );
		$this->assertSame( array(), \WPStub::$filters['gettext_formguard'] ?? array(), 'the language switch is undone' );
		// A custom text is shown as written.
		$this->settings( array( 'language' => 'de', 'messages' => array( 'email_domain' => 'Mine' ) ) );
		$this->assertSame( 'Mine', $this->one( 'x@nomx.example', $tok )->message );
	}
}
