<?php
// phpcs:ignoreFile

namespace FormGuard\WP\Tests;

require_once __DIR__ . '/TestCase.php';

use FormGuard\WP\Admin\MessageLabels;
use FormGuard\WP\Messages;
use FormGuard\WP\Options;

/**
 * Visitor messages are generated from open/spec/messages.json (open/spec/gen_messages.mjs).
 */
final class MessagesTest extends TestCase {

	const SPEC = __DIR__ . '/../../../spec/messages.json';
	const GEN  = __DIR__ . '/../../../spec/gen_messages.mjs';

	public function testGeneratedFilesAreUpToDate() {
		$node = trim( (string) shell_exec( 'command -v node' ) );
		if ( '' === $node ) {
			$this->markTestSkipped( 'node not installed' );
		}
		exec( escapeshellarg( $node ) . ' ' . escapeshellarg( self::GEN ) . ' --check 2>&1', $out, $code );
		$this->assertSame( 0, $code, implode( "\n", $out ) );
	}

	public function testDefaultsAreTheSpecEnglishTexts() {
		$spec = json_decode( file_get_contents( self::SPEC ), true );
		$want = array_map( function ( $m ) { return $m['en']; }, $spec['messages'] );
		$this->assertSame( $want, Messages::defaults() );
		$this->assertSame( array_keys( $want ), Messages::KEYS );
		$this->assertSame( Messages::KEYS, Options::MESSAGE_KEYS );
		// Every key a visitor can see has a settings label; the free-provider text is never
		// shown (a free provider never blocks).
		$this->assertEqualsCanonicalizing( array_values( array_diff( Messages::KEYS, array( 'email_free' ) ) ), array_keys( MessageLabels::key_labels() ) );
		$this->assertNotContains( 'email_role', Messages::KEYS, 'the API reports no role address' );
	}

	public function testReasonMapAndPriority() {
		$this->assertSame( 'phone_type', Messages::key_for( 'phone', 'premium_rate' ) );
		$this->assertSame( 'url_parked', Messages::key_for( 'url', 'parked_domain' ) );
		$this->assertSame( 'retry', Messages::key_for( 'email', 'unverified' ) );
		$this->assertSame( 'generic', Messages::key_for( 'email', 'new_code' ) );
		$this->assertSame( 'email_gibberish', Messages::key_for( 'email', 'typo_suspected', false ) );
		$this->assertSame( array( 'typo_suspected', 'no_mx', 'disposable' ), Messages::order( array( 'disposable', 'no_mx', 'typo_suspected' ), true ) );
		$this->assertSame( 'generic', Messages::key_for( 'email', 'blocklisted' ), 'no block-list since v2' );
		$this->assertNotContains( 'email_blocked', Messages::KEYS );
		$this->assertSame( array( 'disposable', 'typo_suspected' ), Messages::order( array( 'typo_suspected', 'disposable' ), false ) );
		$this->assertSame( array( 'free_provider', 'zz', 'yy' ), Messages::order( array( 'zz', 'free_provider', 'yy' ), true ) );
		$this->assertSame( 'generic', Messages::key_for( 'email', 'role_account' ), 'v1 reason, no message since the API stopped reporting it' );
	}

	public function testCustomTextsAndOldKeyNames() {
		$this->settings( array( 'messages' => array( 'phone_voip' => 'Old key text', 'email_free' => 'Work address please' ) ) );
		$this->assertSame( 'Old key text', Messages::visitor( 'phone', 'voip' ) );
		$this->assertSame( 'Work address please', Messages::visitor( 'email', 'free_provider' ) );
		$all = Messages::all_visitor();
		$this->assertSame( 'Old key text', $all['phone_type'] );
		$this->assertArrayNotHasKey( 'phone_voip', $all );
		$this->assertSame( 'Did you mean a@gmail.com?', Messages::visitor( 'email', 'typo_suspected', 'a@gmail.com' ) );
		$this->assertSame( Messages::defaults()['email_gibberish'], Messages::visitor( 'email', 'typo_suspected', null ) );
	}

	/**
	 * The shipped .mo files hold the spec translations (read with an independent .mo parser).
	 */
	public function testBundledTranslations() {
		$spec    = json_decode( file_get_contents( self::SPEC ), true );
		$locales = array( 'nl' => 'nl_NL', 'de' => 'de_DE', 'fr' => 'fr_FR', 'es' => 'es_ES' );
		foreach ( $locales as $lang => $locale ) {
			$mo = self::read_mo( FORMGUARD_DIR . 'languages/formguard-' . $locale . '.mo' );
			$this->assertStringContainsString( 'Language: ' . $locale, $mo[''] );
			foreach ( $spec['messages'] as $key => $m ) {
				$this->assertSame( $m[ $lang ], $mo[ $m['en'] ] ?? null, "$locale $key" );
			}
			$this->assertFileExists( FORMGUARD_DIR . 'languages/formguard-' . $locale . '.po' );
		}
	}

	private static function read_mo( $file ) {
		$b = file_get_contents( $file );
		$h = unpack( 'Vmagic/Vrev/Vn/Vorig/Vtrans', $b );
		self::assertSame( 0x950412de, $h['magic'] );
		$out  = array();
		$prev = null;
		for ( $i = 0; $i < $h['n']; $i++ ) {
			$o = unpack( 'Vlen/Voff', substr( $b, $h['orig'] + 8 * $i, 8 ) );
			$t = unpack( 'Vlen/Voff', substr( $b, $h['trans'] + 8 * $i, 8 ) );
			$k = substr( $b, $o['off'], $o['len'] );
			self::assertTrue( null === $prev || strcmp( $prev, $k ) < 0, 'msgids sorted' );
			$prev      = $k;
			$out[ $k ] = substr( $b, $t['off'], $t['len'] );
		}
		return $out;
	}

	public function testLanguageSettingMatchesTheSpecLanguages() {
		$spec = json_decode( file_get_contents( __DIR__ . '/../../../spec/messages.json' ), true );
		$this->assertSame( $spec['languages'], \FormGuard\WP\Options::LANGUAGES );
	}
}
