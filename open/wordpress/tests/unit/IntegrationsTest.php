<?php
// phpcs:ignoreFile

namespace FormGuard\WP\Tests;

require_once __DIR__ . '/TestCase.php';
require_once __DIR__ . '/fakes.php';

use FormGuard\WP\Integrations\Comments;
use FormGuard\WP\Integrations\ContactForm7;
use FormGuard\WP\Integrations\Elementor;
use FormGuard\WP\Integrations\Registration;
use FormGuard\WP\Integrations\WooCommerce;
use FormGuard\WP\Integrations\WPForms;
use FormGuard\WP\Keys;
use FormGuard\WP\Options;

final class IntegrationsTest extends TestCase {

	protected function tearDown(): void {
		$_POST = array();
	}

	private function tag( $name, $basetype ) {
		return (object) array( 'name' => $name, 'basetype' => $basetype );
	}

	public function testCf7NativeInlineError() {
		\WPCF7_ContactForm::$current = new \WPCF7_ContactForm( 42 );
		$_POST  = array( 'your-email' => 'john@gmial.com', 'your-tel' => '+31 6 12345678', 'your-url' => 'javascript:alert(1)' );
		$this->post_token(
			array(
				array( 'your-email', 'email', 'john@gmial.com', 'risky', array( 'typo_suspected' ) ),
				array( 'your-tel', 'phone', '+31 6 12345678', 'valid' ),
				array( 'your-url', 'url', 'javascript:alert(1)', 'invalid', array( 'unsupported_scheme' ) ),
			)
		);
		$cf7    = new ContactForm7();
		$result = new \WPCF7_Validation();
		$cf7->validate( $result, $this->tag( 'your-email', 'email' ) );
		$cf7->validate( $result, $this->tag( 'your-tel', 'tel' ) );
		$cf7->validate( $result, $this->tag( 'your-url', 'url' ) );
		$this->assertSame( 'Please double-check this email address.', $result->invalid['your-email'], 'the token has no suggestion; the script showed it inline' );
		$this->assertArrayNotHasKey( 'your-tel', $result->invalid );
		$this->assertArrayHasKey( 'your-url', $result->invalid );
		$this->assertSame( 'cf7', $this->logged[0][1] );
		$this->assertSame( '42', $this->logged[0][2] );
	}

	public function testCf7SkipsFieldsCf7AlreadyRejected() {
		\WPCF7_ContactForm::$current = new \WPCF7_ContactForm( 42 );
		$_POST  = array( 'your-email' => 'x@mailinator.com' );
		$result = new \WPCF7_Validation();
		$result->invalidate( $this->tag( 'your-email', 'email' ), 'CF7 own error' );
		( new ContactForm7() )->validate( $result, $this->tag( 'your-email', 'email' ) );
		$this->assertSame( 'CF7 own error', $result->invalid['your-email'] );
		$this->assertSame( array(), $this->logged );
	}

	public function testCf7ExcludedFormAndAttribute() {
		$this->settings( array( 'excluded_forms' => 'cf7:42' ) );
		\WPCF7_ContactForm::$current = new \WPCF7_ContactForm( 42 );
		$_POST  = array( 'your-email' => 'x@mailinator.com' );
		$result = new \WPCF7_Validation();
		$cf7    = new ContactForm7();
		$cf7->validate( $result, $this->tag( 'your-email', 'email' ) );
		$this->assertSame( array(), $result->invalid );
		$this->assertSame( array( 'data-formguard' => 'off' ), $cf7->form_atts( array() ) );
	}

	public function testCf7TokenBindsToFieldName() {
		$this->settings( array( 'enabled' => 1 ) );
		\WPCF7_ContactForm::$current = new \WPCF7_ContactForm( 42 );
		$_POST  = array(
			'your-email'      => 'jane@example.com',
			'formguard_token' => $this->token( array( array( 'your-email', 'email', 'jane@example.com', 'invalid', array( 'null_mx' ) ) ) ),
		);
		$result = new \WPCF7_Validation();
		( new ContactForm7() )->validate( $result, $this->tag( 'your-email', 'email' ) );
		$this->assertStringContainsString( "can’t receive email", $result->invalid['your-email'] );
	}

	public function testNoTokenNothingBlocked() {
		\WPCF7_ContactForm::$current = new \WPCF7_ContactForm( 42 );
		$_POST  = array( 'your-email' => 'x@mailinator.com' );
		$result = new \WPCF7_Validation();
		( new ContactForm7() )->validate( $result, $this->tag( 'your-email', 'email' ) );
		$this->assertSame( array(), $result->invalid, 'no local checks: without a verdict the form goes through' );
		$this->assertSame( array(), $this->logged );
	}

	public function testWPForms() {
		$this->post_token(
			array(
				array( 'wpforms[fields][2]', 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) ),
				array( 'wpforms[fields][4]', 'url', 'http://printer.local', 'invalid', array( 'private_address' ) ),
			)
		);
		$form_data = array(
			'id'     => 7,
			'fields' => array(
				1 => array( 'type' => 'name' ),
				2 => array( 'type' => 'email' ),
				3 => array( 'type' => 'email', 'confirmation' => '1' ),
				4 => array( 'type' => 'url' ),
			),
		);
		$entry = array( 'fields' => array( 1 => 'Jane', 2 => 'x@mailinator.com', 3 => array( 'primary' => 'ok@example.com', 'secondary' => 'ok@example.com' ), 4 => 'http://printer.local' ) );
		( new WPForms() )->validate( array(), $entry, $form_data );
		$errors = wpforms()->process->errors;
		$this->assertStringContainsString( 'temporary inbox', $errors['7'][2] );
		$this->assertArrayNotHasKey( 3, $errors['7'] );
		$this->assertStringContainsString( 'public web address', $errors['7'][4] );
		$this->assertSame( 'wpforms[fields][2]', $this->logged[0][0]->field->name );
		$atts = ( new WPForms() )->form_atts( array( 'data' => array() ), $form_data );
		$this->assertArrayNotHasKey( 'formguard', $atts['data'] );
	}

	public function testElementor() {
		$record = new \FakeElementorRecord(
			array(
				'name'  => array( 'type' => 'text', 'raw_value' => 'Jane' ),
				'email' => array( 'type' => 'email', 'raw_value' => 'jane@gmial.com', 'value' => 'jane@gmial.com' ),
				'phone' => array( 'type' => 'tel', 'raw_value' => '12' ),
			)
		);
		$this->post_token(
			array(
				array( 'form_fields[email]', 'email', 'jane@gmial.com', 'risky', array( 'typo_suspected' ) ),
				array( 'form_fields[phone]', 'phone', '12', 'invalid', array( 'too_short' ) ),
			)
		);
		$ajax   = new \FakeElementorAjax();
		( new Elementor() )->validate( $record, $ajax );
		$this->assertSame( array( 'email', 'phone' ), array_keys( $ajax->errors ) );
		$this->assertStringContainsString( 'double-check', $ajax->errors['email'] );
		$this->assertSame( 'form_fields[email]', $this->logged[0][0]->field->name );
		$this->assertSame( 'a1b2c3', $this->logged[0][2] );
	}

	public function testWooCheckoutInlineErrorWithFieldId() {
		$this->post_token(
			array(
				array( 'billing_email', 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) ),
				array( 'billing_phone', 'phone', 'abc', 'invalid', array( 'unparseable' ) ),
			)
		);
		$errors = new \WP_Error();
		( new WooCommerce() )->checkout( array( 'billing_first_name' => 'J', 'billing_email' => 'x@mailinator.com', 'billing_phone' => 'abc' ), $errors );
		$this->assertSame( array( 'id' => 'billing_email' ), $errors->get_error_data( 'billing_email_formguard' ) );
		$this->assertSame( array( 'id' => 'billing_phone' ), $errors->get_error_data( 'billing_phone_formguard' ) );
	}

	public function testWooCheckoutSkipsFieldsWooRejected() {
		$errors = new \WP_Error( 'billing_email_validation', 'not valid', array( 'id' => 'billing_email' ) );
		( new WooCommerce() )->checkout( array( 'billing_email' => 'nonsense' ), $errors );
		$this->assertNull( $errors->get_error_data( 'billing_email_formguard' ) );
	}

	public function testWooRegistration() {
		$this->post_token( array( array( 'email', 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) ) ) );
		$errors = ( new WooCommerce() )->registration( new \WP_Error(), 'u', 'x@mailinator.com' );
		$this->assertNotEmpty( $errors->get_error_messages( 'formguard_email' ) );
		$errors = ( new WooCommerce() )->registration( new \WP_Error(), 'u', 'jane@example.com' );
		$this->assertFalse( $errors->has_errors() );
	}

	public function testCoreRegistration() {
		$this->post_token( array( array( 'user_email', 'email', 'jane@gmial.com', 'invalid', array( 'domain_not_found' ) ) ) );
		$errors = ( new Registration() )->validate( new \WP_Error(), 'u', 'jane@gmial.com' );
		$this->assertStringContainsString( "can’t receive email", $errors->get_error_message( 'formguard_email' ) );
	}

	public function testCommentsUseWpDieWithBackLink() {
		$this->post_token( array( array( 'email', 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) ) ) );
		$c    = new Comments();
		$data = array( 'comment_post_ID' => 5, 'comment_author_email' => 'jane@example.com', 'comment_author_url' => 'https://example.org' );
		$this->assertSame( $data, $c->validate( $data ) );
		try {
			$c->validate( array( 'comment_post_ID' => 5, 'comment_author_email' => 'x@mailinator.com' ) );
			$this->fail( 'expected wp_die' );
		} catch ( \WPDieException $e ) {
			$this->assertTrue( $e->args['back_link'] );
			$this->assertSame( 400, $e->args['response'] );
			$this->assertStringContainsString( 'temporary inbox', $e->getMessage() );
		}
		// logged-in users are not checked
		$this->assertSame( 'x@mailinator.com', $c->validate( array( 'user_id' => 3, 'comment_author_email' => 'x@mailinator.com' ) )['comment_author_email'] );
	}

	public function testMonitorModeLetsEverythingThrough() {
		$this->settings( array( 'mode' => 'monitor' ) );
		\WPCF7_ContactForm::$current = new \WPCF7_ContactForm( 42 );
		$_POST  = array( 'your-email' => 'x@mailinator.com' );
		$this->post_token( array( array( 'your-email', 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) ) ) );
		$result = new \WPCF7_Validation();
		( new ContactForm7() )->validate( $result, $this->tag( 'your-email', 'email' ) );
		$this->assertSame( array(), $result->invalid );
		$this->assertSame( 'would_block', $this->logged[0][0]->action );
	}

	public function testKeysFetchParsesSpecDocumentAndCaches() {
		$this->settings( array( 'enabled' => 1 ) );
		$doc = json_encode( array( 'v' => 1, 'alg' => 'Ed25519', 'keys' => array( 'k1' => \FormGuard\Sdk\Base64Url::encode( self::$public ) ) ) );
		\WPStub::$remote['https://api.formguard.org/v1/keys.json'] = array( 'response' => array( 'code' => 200 ), 'body' => $doc );
		$this->assertTrue( Keys::keyset()->isEmpty(), 'a submission never downloads: nothing cached yet' );
		$this->assertNotFalse( wp_next_scheduled( Keys::REFRESH_HOOK ), 'background download queued' );
		Keys::refresh();
		$set = Keys::keyset();
		$this->assertSame( self::$public, $set->get( 'k1' ) );
		$this->assertArrayHasKey( Keys::TRANSIENT, \WPStub::$transients );
		\WPStub::$remote = array(); // offline now: the cache serves
		$this->assertSame( self::$public, Keys::keyset()->get( 'k1' ) );
		// forced refresh is rate-limited by the lock and keeps the cached keys when offline
		$this->assertSame( self::$public, Keys::keyset( true )->get( 'k1' ) );
	}

	public function testApiBaseFilter() {
		add_filter( 'formguard_api_base', static function () { return 'http://127.0.0.1:9/'; } );
		$this->assertSame( 'http://127.0.0.1:9', Options::api_base() );
	}

	public function testScriptConfig() {
		$c = \FormGuard\WP\Frontend::config();
		$this->assertEquals( new \stdClass(), $c['rules'], 'defaults unchanged: the script\'s own defaults (spec §5) apply' );
		$this->settings( array( 'block_role' => 1, 'block_typos' => 0, 'block_parked' => 1, 'block_risky' => 1, 'allowed_countries' => 'NL,BE', 'field_map' => "input[name=e] = email\n#x = off", 'form_skip' => '#search' ) );
		$c = \FormGuard\WP\Frontend::config();
		$this->assertSame(
			array(
				'email'      => array( 'blockTypo' => false, 'blockParked' => true ),
				'url'        => array( 'blockParked' => true ),
				'blockRisky' => true,
				'phone'      => array( 'allowedCountries' => array( 'NL', 'BE' ) ), // never a defaultCountry
			),
			(array) $c['rules']
		);
		$this->settings( array( 'business_email' => 1, 'accept_disposable' => 1 ) );
		$r = (array) \FormGuard\WP\Frontend::config()['rules'];
		$this->assertSame( array( 'blockTypo' => false, 'blockParked' => true, 'blockFree' => true, 'blockDisposable' => false ), $r['email'] );
		$this->assertArrayNotHasKey( 'siteKey', $c, 'no site key: the API knows the site by its domain' );
		$this->assertSame( 'https://shop.example.com/wp-content/plugins/formguard/assets/js/', $c['chunkBase'], 'language chunks load from the plugin\'s own copy' );
		$this->assertSame( 'https://api.formguard.org', $c['api'] );
		$this->assertSame( '', $c['lang'], 'auto: page language, then the visitor\'s browser' );
		$this->assertSame( 'active', $c['mode'] );
		$this->assertEquals( (object) array( 'input[name=e]' => 'email', '#x' => 'off' ), $c['fields'] );
		$this->assertEquals( (object) array( '#search' => 'off' ), $c['forms'] );
		$this->assertArrayHasKey( 'email_typo', (array) $c['messages'], 'English site: our texts are sent' );
		$this->settings( array( 'language' => 'de' ) );
		$c = \FormGuard\WP\Frontend::config();
		$this->assertSame( 'de', $c['lang'] );
		$this->assertArrayNotHasKey( 'email_typo', (array) $c['messages'], 'fixed other language: the script translates' );
	}
}
