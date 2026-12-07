<?php
// phpcs:ignoreFile
// P-15: server-side name checks (NameCheck, Engine, the form-builder integrations),
// P-05: the browser-signals setting, P-12: the local blocks vs "Allow" summary.

namespace FormGuard\WP\Tests;

require_once __DIR__ . '/TestCase.php';
require_once __DIR__ . '/fakes.php';

use FormGuard\WP\Field;
use FormGuard\WP\Frontend;
use FormGuard\WP\Integrations\Comments;
use FormGuard\WP\Integrations\FluentForms;
use FormGuard\WP\Integrations\Formidable;
use FormGuard\WP\Integrations\Forminator;
use FormGuard\WP\Integrations\GravityForms;
use FormGuard\WP\Integrations\NinjaForms;
use FormGuard\WP\Integrations\WPForms;
use FormGuard\WP\Log;
use FormGuard\WP\NameCheck;
use FormGuard\WP\Options;
use FormGuard\WP\Outcome;

final class NameChecksTest extends TestCase {

	const URL_MSG     = 'Please leave links out of the name field.';
	const INVALID_MSG = 'Please enter your full name.';

	protected function tearDown(): void {
		$_POST = array();
		unset( $GLOBALS['wpdb'] );
	}

	// ------------------------------------------------------------------ NameCheck (same cases as open/widget/test/checks.test.ts)

	public function testNameRulesMatchTheWidget() {
		$this->assertSame( array(), NameCheck::check( 'Jan de Vries' ) );
		$this->assertSame( array(), NameCheck::check( 'Li' ) );
		$this->assertSame( array(), NameCheck::check( 'Nguyễn Văn An' ) );
		$this->assertSame( array(), NameCheck::check( '王小明' ) );
		$this->assertSame( array(), NameCheck::check( 'Scunthorpe Dickens' ) );
		$this->assertSame( array( 'too_short' ), NameCheck::check( 'J' ) );
		$this->assertSame( array( 'contains_url' ), NameCheck::check( 'Buy now www.spam.example' ) );
		$this->assertSame( array( 'contains_url' ), NameCheck::check( 'cheap-pills.com' ) );
		$this->assertSame( array( 'contains_url' ), NameCheck::check( 'Visit https://example.org now' ) );
		$this->assertSame( array( 'profanity' ), NameCheck::check( 'fuck you' ) );
		$this->assertSame( array( 'gibberish' ), NameCheck::check( 'asdfghjkl' ) );
		$this->assertSame( array( 'gibberish' ), NameCheck::check( 'John 12345' ) );
		$this->assertSame( array(), NameCheck::check( "  \u{00A0}" ) );
		$this->assertSame( array( 'valid', 'risky', 'invalid' ), array( NameCheck::status( array() ), NameCheck::status( array( 'gibberish' ) ), NameCheck::status( array( 'contains_url' ) ) ) );
	}

	public function testGibberishIsConservative() {
		foreach ( array( 'asdfghjk', 'qwertyuiop', 'xkqzvbnrt', 'aaaaaaab', 'dfgdfgdfg', 'zxcvbnm123', 'hjkltrwq' ) as $s ) {
			$this->assertTrue( NameCheck::is_gibberish( $s ), $s );
		}
		$real = array(
			'jan', 'li', 'ng', 'ota', 'schmidt', 'mrschmidt', 'jvdberg', 'angstschweiss', 'krzysztof', 'brzeczyszczykiewicz',
			'mississippi', 'jean-pierre', 'oconnor', 'thompson', 'nguyen', 'wojciechowski', 'christopher', 'pfeiffer',
			'иван', 'александр', '用户', 'محمد', 'κώστας', 'jörg', 'françois', 'strengths', 'rhythms',
		);
		foreach ( $real as $s ) {
			$this->assertFalse( NameCheck::is_gibberish( $s ), $s );
		}
	}

	public function testNonLatinScriptsAreNeverFlagged() {
		foreach ( array( '李', 'Ли', 'ок', 'ﻉ', 'קק', 'ああああああ', 'жжжжжжжж', 'ქქქქქქქ', 'ㅁㄴㅇㄹㅁㄴㅇㄹ', 'Zhang 李' ) as $s ) {
			$this->assertSame( array(), NameCheck::check( $s ), $s );
		}
	}

	// ------------------------------------------------------------------ Engine

	private function name( $value ) {
		return $this->engine()->check( 'test', '1', array( new Field( 'your-name', 'name', $value ) ) )['your-name'];
	}

	public function testLinkInNameBlocksByDefault() {
		$o = $this->name( 'Cheap pills www.example.com' );
		$this->assertTrue( $o->blocks() );
		$this->assertSame( 'invalid', $o->status );
		$this->assertSame( self::URL_MSG, $o->message );
		$this->assertCount( 1, $this->logged );
		$this->assertSame( '*** www.example.com', Log::row( $o, 'test', '1' )['masked'] );
	}

	public function testRiskyNamesAreLoggedNotBlockedByDefault() {
		foreach ( array( 'J' => 'too_short', 'asdfghjkl' => 'gibberish', 'fuck you' => 'profanity' ) as $value => $reason ) {
			$o = $this->name( $value );
			$this->assertSame( Outcome::PASSED, $o->action, $value );
			$this->assertSame( 'risky', $o->status );
			$this->assertSame( array( $reason ), $o->reasons );
			$this->assertSame( '', $o->message );
		}
		$this->assertCount( 3, $this->logged, 'risky names are logged so the admin sees them' );
		$this->assertSame( 'valid', $this->name( 'Jan de Vries' )->status );
		$this->assertCount( 3, $this->logged, 'a valid name is not logged' );
	}

	public function testRiskyNamesBlockWhenTheRuleIsOn() {
		$this->settings( array( 'block_name_risky' => 1 ) );
		$o = $this->name( 'J' );
		$this->assertTrue( $o->blocks() );
		$this->assertSame( self::INVALID_MSG, $o->message );
		$this->settings( array( 'block_name_url' => 0, 'block_name_risky' => 0 ) );
		$this->assertFalse( $this->name( 'www.example.com' )->blocks() );
	}

	public function testNamesIgnoreTokenAndFailClosedAndHonourAllowList() {
		$this->settings( array( 'site_key' => self::SITE, 'fail_mode' => 'closed' ) );
		$o = $this->engine()->check( 'test', '1', array( new Field( 'your-name', 'name', 'Jan de Vries' ), new Field( 'e', 'email', 'jane@example.com' ) ), '' );
		$this->assertFalse( $o['your-name']->blocks(), 'no "unverified" for names: they are never sent to the API' );
		$this->assertTrue( $o['e']->blocks() );
		// A token for the email field is verified; the name field is not part of it.
		$token = $this->token( array( array( 'e', 'email', 'jane@example.com', 'valid' ) ) );
		$o     = $this->engine()->check( 'test', '1', array( new Field( 'your-name', 'name', 'Jan' ), new Field( 'e', 'email', 'jane@example.com' ) ), $token );
		$this->assertFalse( $o['e']->blocks() );
		$this->assertSame( 'local', $o['your-name']->source );
		// One-click allow works for names too.
		$row = Log::row( $this->name( 'www.example.com' ), 'test', '1' );
		Options::add_allow_hash( $row['value_hash'], 'name', $row['masked'] );
		$this->assertSame( Outcome::ALLOWED, $this->name( 'www.example.com' )->action );
	}

	public function testMonitorModeAndMask() {
		$this->settings( array( 'mode' => 'monitor' ) );
		$this->assertSame( Outcome::WOULD_BLOCK, $this->name( 'www.example.com' )->action );
		$this->assertSame( 'J*** d*** V***', Log::mask( 'name', 'Jan de Vries' ) );
		$this->assertSame( '***', Log::mask( 'name', '   ' ) );
	}

	// ------------------------------------------------------------------ Integrations: only fields typed as names

	public function testWPFormsNameFieldSimpleAndFirstLast() {
		wpforms()->process->errors = array();
		$form_data = array( 'id' => 7, 'fields' => array( 1 => array( 'type' => 'name' ), 2 => array( 'type' => 'name' ), 3 => array( 'type' => 'text' ) ) );
		$entry     = array( 'fields' => array( 1 => 'www.example.com', 2 => array( 'first' => 'Jan', 'middle' => '', 'last' => 'www.example.com' ), 3 => 'www.example.com' ) );
		( new WPForms() )->validate( array(), $entry, $form_data );
		$errors = wpforms()->process->errors['7'];
		$this->assertSame( self::URL_MSG, $errors[1] );
		$this->assertSame( self::URL_MSG, $errors[2] );
		$this->assertArrayNotHasKey( 3, $errors, 'text fields are not names' );
		$this->assertSame( 'Jan www.example.com', $this->logged[1][0]->field->value );
	}

	public function testGravityFormsNameField() {
		$gf = new GravityForms();
		$ok = array( 'is_valid' => true, 'message' => '' );
		$r  = $gf->validate( $ok, array( '1.2' => '', '1.3' => 'Jan', '1.6' => 'cheap-pills.com' ), array( 'id' => 3 ), (object) array( 'id' => 1, 'type' => 'name' ) );
		$this->assertFalse( $r['is_valid'] );
		$this->assertSame( self::URL_MSG, $r['message'] );
		$this->assertTrue( $gf->validate( $ok, array( '1.3' => 'Jan', '1.6' => 'de Vries' ), array( 'id' => 3 ), (object) array( 'id' => 1, 'type' => 'name' ) )['is_valid'] );
		$this->assertTrue( $gf->validate( $ok, 'www.example.com', array( 'id' => 3 ), (object) array( 'id' => 2, 'type' => 'text' ) )['is_valid'] );
	}

	public function testFluentFormsNameContainer() {
		$_POST = array( 'data' => http_build_query( array( 'names' => array( 'first_name' => 'Jan', 'last_name' => 'www.example.com' ) ) ) );
		$field = array( 'element' => 'input_name', 'name' => 'names', 'raw' => array( 'attributes' => array( 'name' => 'names' ) ) );
		$this->assertSame( self::URL_MSG, ( new FluentForms() )->validate( '', $field, array(), array(), (object) array( 'id' => 5 ), array() ) );
		$_POST = array( 'data' => http_build_query( array( 'names' => array( 'first_name' => 'Jan', 'last_name' => 'de Vries' ) ) ) );
		$this->assertSame( '', ( new FluentForms() )->validate( '', $field, array(), array(), (object) array( 'id' => 5 ), array() ) );
	}

	public function testForminatorSingleAndMultipleName() {
		$data   = array(
			array( 'name' => 'name-1', 'value' => 'www.example.com', 'field_type' => 'name' ),
			array( 'name' => 'name-2', 'value' => array( 'first-name' => 'Jan', 'last-name' => 'cheap-pills.com' ), 'field_type' => 'name' ),
			array( 'name' => 'text-1', 'value' => 'www.example.com', 'field_type' => 'text' ),
		);
		$errors = array_merge( ...( new Forminator() )->validate( array(), 12, $data ) );
		$this->assertSame( array( 'name-1', 'name-2-first-name' ), array_keys( $errors ) );
		$this->assertSame( self::URL_MSG, $errors['name-1'] );
		// Forminator's own error on a sub-field wins.
		$own = ( new Forminator() )->validate( array( array( 'name-2-first-name' => 'own' ) ), 12, array( $data[1] ) );
		$this->assertSame( array( array( 'name-2-first-name' => 'own' ) ), $own );
	}

	public function testNinjaFormsFirstAndLastName() {
		\FakeNFForm::$fields = array(
			new \FakeNFField( 1, array( 'type' => 'firstname' ) ),
			new \FakeNFField( 2, array( 'type' => 'lastname' ) ),
			new \FakeNFField( 3, array( 'type' => 'textbox' ) ),
		);
		$data = array( 'id' => '2', 'fields' => array(), 'extra' => array() );
		foreach ( array( 1 => 'Jan', 2 => 'www.example.com', 3 => 'www.example.com' ) as $id => $v ) {
			$data['fields'][ $id ] = array( 'id' => $id, 'value' => $v );
		}
		$out = ( new NinjaForms() )->validate( $data );
		$this->assertSame( array( 2 ), array_keys( $out['errors']['fields'] ) );
		$this->assertSame( self::URL_MSG, $out['errors']['fields'][2] );
	}

	public function testFormidableNameFieldArray() {
		$f = new Formidable();
		$e = $f->validate( array(), (object) array( 'id' => 8, 'type' => 'name', 'form_id' => 4 ), array( 'first' => 'Jan', 'last' => 'www.example.com' ), array( 'id' => 8 ) );
		$this->assertSame( array( 'field8' => self::URL_MSG ), $e );
		$this->assertSame( array(), $f->validate( array(), (object) array( 'id' => 8, 'type' => 'name', 'form_id' => 4 ), array( 'first' => 'Jan', 'last' => 'de Vries' ), array( 'id' => 8 ) ) );
		$this->assertSame( array(), $f->validate( array(), (object) array( 'id' => 9, 'type' => 'text', 'form_id' => 4 ), 'www.example.com', array( 'id' => 9 ) ) );
	}

	public function testCommentAuthorName() {
		$c = new Comments();
		$this->assertSame( 'Jan', $c->validate( array( 'comment_post_ID' => 5, 'comment_author' => 'Jan', 'comment_author_email' => 'jane@example.com' ) )['comment_author'] );
		try {
			$c->validate( array( 'comment_post_ID' => 5, 'comment_author' => 'Best casino www.example.com', 'comment_author_email' => 'jane@example.com' ) );
			$this->fail( 'expected wp_die' );
		} catch ( \WPDieException $e ) {
			$this->assertStringContainsString( self::URL_MSG, $e->getMessage() );
		}
	}

	// ------------------------------------------------------------------ P-05 browser signals, P-15 name rules in the script config

	public function testSignalsSettingAndNameRulesReachTheScript() {
		$c = Frontend::config();
		$this->assertTrue( $c['signals'], 'default unchanged: signals on' );
		$this->assertSame( array( 'blockUrl' => true, 'blockProfanity' => false, 'blockGibberish' => false, 'blockTooShort' => false ), $c['rules']['name'] );
		$this->settings( array( 'signals' => 0, 'block_name_risky' => 1 ) );
		$c = Frontend::config();
		$this->assertFalse( $c['signals'] );
		$this->assertTrue( $c['rules']['name']['blockTooShort'] );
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
