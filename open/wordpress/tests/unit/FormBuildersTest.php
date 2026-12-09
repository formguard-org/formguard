<?php
// phpcs:ignoreFile
// Gravity Forms, Fluent Forms, Forminator, Ninja Forms and Formidable integrations, called
// the way each form plugin calls its hook (argument shapes copied from the plugins' source;
// Gravity Forms from its developer docs).

namespace FormGuard\WP\Tests;

require_once __DIR__ . '/TestCase.php';
require_once __DIR__ . '/fakes.php';

use FormGuard\WP\Integrations\FluentForms;
use FormGuard\WP\Integrations\Formidable;
use FormGuard\WP\Integrations\Forminator;
use FormGuard\WP\Integrations\GravityForms;
use FormGuard\WP\Integrations\NinjaForms;

final class FormBuildersTest extends TestCase {

	// A typo verdict in a token has no suggestion (the browser script showed it inline).
	const TYPO = 'Please double-check this email address.';


	protected function tearDown(): void {
		$_POST = array();
	}

	// ------------------------------------------------------------------ Gravity Forms

	private function gfField( $id, $type ) {
		return (object) array( 'id' => $id, 'type' => $type );
	}

	public function testGravityFormsInlineError() {
		$gf   = new GravityForms();
		$form = array( 'id' => 3 );
		$_POST = array( 'input_1' => 'john@gmial.com', 'input_2' => '+31 6 12345678', 'input_3' => 'http://printer.local' );
		$this->post_token(
			array(
				array( 'input_1', 'email', 'john@gmial.com', 'risky', array( 'typo_suspected' ) ),
				array( 'input_2', 'phone', '+31 6 12345678', 'valid' ),
				array( 'input_3', 'url', 'http://printer.local', 'invalid', array( 'private_address' ) ),
			)
		);
		$ok   = array( 'is_valid' => true, 'message' => '' );
		$r1   = $gf->validate( $ok, 'john@gmial.com', $form, $this->gfField( 1, 'email' ) );
		$r2   = $gf->validate( $ok, '+31 6 12345678', $form, $this->gfField( 2, 'phone' ) );
		$r3   = $gf->validate( $ok, 'http://printer.local', $form, $this->gfField( 3, 'website' ) );
		$r4   = $gf->validate( $ok, 'whatever', $form, $this->gfField( 4, 'text' ) );
		$this->assertFalse( $r1['is_valid'] );
		$this->assertSame( self::TYPO, $r1['message'] );
		$this->assertTrue( $r2['is_valid'] );
		$this->assertFalse( $r3['is_valid'] );
		$this->assertStringContainsString( 'public web address', $r3['message'] );
		$this->assertSame( $ok, $r4 );
		$this->assertSame( 'gravityforms', $this->logged[0][1] );
		$this->assertSame( '3', $this->logged[0][2] );
		$this->assertSame( 'input_1', $this->logged[0][0]->field->name );
	}

	public function testGravityFormsEmailConfirmationArrayAndOwnErrors() {
		$this->post_token( array( array( 'input_1', 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) ) ) );
		$gf  = new GravityForms();
		$r   = $gf->validate( array( 'is_valid' => true, 'message' => '' ), array( 'x@mailinator.com', 'x@mailinator.com' ), array( 'id' => 3 ), $this->gfField( 1, 'email' ) );
		$this->assertStringContainsString( 'temporary inbox', $r['message'] );
		$own = array( 'is_valid' => false, 'message' => 'GF own' );
		$this->assertSame( $own, $gf->validate( $own, 'x@mailinator.com', array( 'id' => 3 ), $this->gfField( 1, 'email' ) ) );
	}

	public function testGravityFormsOptOut() {
		$this->settings( array( 'excluded_forms' => 'gravityforms:3' ) );
		$gf = new GravityForms();
		$ok = array( 'is_valid' => true, 'message' => '' );
		$this->assertSame( $ok, $gf->validate( $ok, 'x@mailinator.com', array( 'id' => 3 ), $this->gfField( 1, 'email' ) ) );
		$this->assertSame( "<form data-formguard=\"off\" method='post' id='gform_3'>", $gf->form_tag( "<form method='post' id='gform_3'>", array( 'id' => 3 ) ) );
		$this->assertSame( "<form method='post' id='gform_4'>", $gf->form_tag( "<form method='post' id='gform_4'>", array( 'id' => 4 ) ) );
	}

	public function testGravityFormsToken() {
		$this->settings( array( 'enabled' => 1 ) );
		$_POST = array(
			'input_1'         => 'jane@example.com',
			'formguard_token' => $this->token( array( array( 'input_1', 'email', 'jane@example.com', 'invalid', array( 'null_mx' ) ) ) ),
		);
		$r = ( new GravityForms() )->validate( array( 'is_valid' => true, 'message' => '' ), 'jane@example.com', array( 'id' => 3 ), $this->gfField( 1, 'email' ) );
		$this->assertStringContainsString( "can’t receive email", $r['message'] );
	}

	// ------------------------------------------------------------------ Fluent Forms

	private function ffField( $element, $name ) {
		return array( 'element' => $element, 'name' => $name, 'data_key' => $name, 'raw' => array( 'attributes' => array( 'name' => $name ) ) );
	}

	public function testFluentFormsInlineErrorAndTokenFromDataString() {
		$this->settings( array( 'enabled' => 1 ) );
		$form  = (object) array( 'id' => 5 );
		$token = $this->token(
			array(
				array( 'email', 'email', 'jane@example.com', 'invalid', array( 'null_mx' ) ),
				array( 'url', 'url', 'javascript:alert(1)', 'invalid', array( 'unsupported_scheme' ) ),
			)
		);
		// Fluent Forms posts the whole form url-encoded in `data`; the token is inside it.
		$_POST = array( 'action' => 'fluentform_submit', 'form_id' => '5', 'data' => http_build_query( array( 'email' => 'jane@example.com', 'url' => 'javascript:alert(1)', 'formguard_token' => $token ) ) );
		$ff    = new FluentForms();
		$e1    = $ff->validate( '', $this->ffField( 'input_email', 'email' ), array( 'email' => 'jane@example.com' ), array(), $form, array() );
		$e2    = $ff->validate( '', $this->ffField( 'input_url', 'url' ), array( 'url' => 'javascript:alert(1)' ), array(), $form, array() );
		$this->assertStringContainsString( "can’t receive email", $e1 );
		$this->assertNotSame( '', $e2 );
		$this->assertSame( 'fluentforms', $this->logged[0][1] );
		$this->assertSame( '5', $this->logged[0][2] );
	}

	public function testFluentFormsWithoutTokenPassesAndOwnErrors() {
		$form = (object) array( 'id' => 5 );
		$_POST = array( 'data' => 'email=john%40gmial.com' );
		$ff   = new FluentForms();
		$this->assertSame( '', $ff->validate( '', $this->ffField( 'input_email', 'email' ), array( 'email' => 'john@gmial.com' ), array(), $form, array() ), 'no verdict: fail open' );
		// Fluent Forms' own rule already failed: left alone.
		$this->assertSame( '', $ff->validate( '', $this->ffField( 'input_email', 'email' ), array(), array(), $form, array( 'email' => array( 'email' => 'bad' ) ) ) );
		$this->assertSame( array( 'x' ), $ff->validate( array( 'x' ), $this->ffField( 'input_email', 'email' ), array(), array(), $form, array() ) );
	}

	public function testFluentFormsOptOut() {
		$this->settings( array( 'excluded_forms' => 'fluentforms:5' ) );
		$_POST = array( 'data' => 'email=x%40mailinator.com' );
		$ff = new FluentForms();
		$this->assertSame( '', $ff->validate( '', $this->ffField( 'input_email', 'email' ), array( 'email' => 'x@mailinator.com' ), array(), (object) array( 'id' => 5 ), array() ) );
		$this->assertSame( 'off', $ff->form_atts( array( 'id' => 'fluentform_5' ), (object) array( 'id' => 5 ) )['data-formguard'] );
		$this->assertArrayNotHasKey( 'data-formguard', $ff->form_atts( array(), (object) array( 'id' => 6 ) ) );
	}

	// ------------------------------------------------------------------ Forminator

	public function testForminatorAddsFieldErrors() {
		$_POST = array( 'email-1' => 'x@mailinator.com', 'phone-1' => '+31 6 12345678', 'url-1' => 'http://127.0.0.1/' );
		$this->post_token(
			array(
				array( 'email-1', 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) ),
				array( 'phone-1', 'phone', '+31 6 12345678', 'valid' ),
				array( 'url-1', 'url', 'http://127.0.0.1/', 'invalid', array( 'private_address' ) ),
			)
		);
		$data  = array(
			array( 'name' => 'name-1', 'value' => 'Jan', 'field_type' => 'name' ),
			array( 'name' => 'email-1', 'value' => 'x@mailinator.com', 'field_type' => 'email' ),
			array( 'name' => 'phone-1', 'value' => '+31 6 12345678', 'field_type' => 'phone' ),
			array( 'name' => 'url-1', 'value' => 'http://127.0.0.1/', 'field_type' => 'url' ),
		);
		$errors = ( new Forminator() )->validate( array(), 12, $data );
		$flat   = array_merge( ...$errors );
		$this->assertSame( array( 'email-1', 'url-1' ), array_keys( $flat ) );
		$this->assertStringContainsString( 'temporary inbox', $flat['email-1'] );
		$this->assertSame( '12', $this->logged[0][2] );
	}

	public function testForminatorKeepsItsOwnErrorsAndRunsTwiceSafely() {
		$_POST = array( 'email-1' => 'x@mailinator.com' );
		$this->post_token( array( array( 'email-1', 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) ) ) );
		$data  = array( array( 'name' => 'email-1', 'value' => 'x@mailinator.com', 'field_type' => 'email' ) );
		$f     = new Forminator();
		$own   = array( array( 'email-1' => 'Forminator own' ) );
		$this->assertSame( $own, $f->validate( $own, 12, $data ) );
		// check_errors() can run twice per request (after uploads): no duplicate error.
		$once = $f->validate( array(), 12, $data );
		$this->assertCount( 1, $f->validate( $once, 12, $data ) );
	}

	public function testForminatorOptOut() {
		$this->settings( array( 'excluded_forms' => 'forminator:12' ) );
		$data = array( array( 'name' => 'email-1', 'value' => 'x@mailinator.com', 'field_type' => 'email' ) );
		$f    = new Forminator();
		$this->assertSame( array(), $f->validate( array(), 12, $data ) );
		$this->assertSame( array(), $this->logged );
		$f->rendered( 12, 'quiz' );
		$this->assertSame( '<form id="forminator-module-12">', $f->markup( '<form id="forminator-module-12">' ), 'quizzes are not touched' );
		// rendered() for a custom form records the id for the markup filter.
		$r = new \ReflectionProperty( Forminator::class, 'rendering' );
		$r->setAccessible( true );
		$r->setValue( $f, '12' );
		$this->assertSame( '<form data-formguard="off" id="forminator-module-12" class="forminator-ui">', $f->markup( '<form id="forminator-module-12" class="forminator-ui">' ) );
	}

	// ------------------------------------------------------------------ Ninja Forms

	private function nfData( array $fields, array $extra = array() ) {
		$out = array( 'id' => '2', 'fields' => array(), 'settings' => array(), 'extra' => $extra );
		foreach ( $fields as $id => $value ) {
			$out['fields'][ $id ] = array( 'id' => $id, 'value' => $value, 'key' => 'k' . $id );
		}
		return $out;
	}

	public function testNinjaFormsFieldErrors() {
		\FakeNFForm::$fields = array(
			new \FakeNFField( 5, array( 'type' => 'textbox' ) ),
			new \FakeNFField( 6, array( 'type' => 'email' ) ),
			new \FakeNFField( 7, array( 'type' => 'phone', 'custom_name_attribute' => 'tel' ) ),
		);
		$token = $this->token(
			array(
				array( 'nf-field-6-email', 'email', 'john@gmial.com', 'risky', array( 'typo_suspected' ) ),
				array( 'tel', 'phone', 'abc', 'invalid', array( 'unparseable' ) ),
			)
		);
		$out   = ( new NinjaForms() )->validate( $this->nfData( array( 5 => 'x@mailinator.com', 6 => 'john@gmial.com', 7 => 'abc' ), array( 'formguard_token' => $token ) ) );
		$this->assertArrayNotHasKey( 5, $out['errors']['fields'] );
		$this->assertSame( self::TYPO, $out['errors']['fields'][6] );
		$this->assertArrayHasKey( 7, $out['errors']['fields'] );
		$this->assertSame( 'nf-field-6-email', $this->logged[0][0]->field->name );
		$this->assertSame( 'tel', $this->logged[1][0]->field->name );
		$this->assertSame( 'ninjaforms', $this->logged[0][1] );
		$this->assertSame( '2', $this->logged[0][2] );
	}

	public function testNinjaFormsTokenFromExtraAndOwnErrors() {
		$this->settings( array( 'enabled' => 1 ) );
		\FakeNFForm::$fields = array( new \FakeNFField( 6, array( 'type' => 'email' ) ) );
		$token = $this->token( array( array( 'nf-field-6-email', 'email', 'jane@example.com', 'invalid', array( 'null_mx' ) ) ) );
		$out   = ( new NinjaForms() )->validate( $this->nfData( array( 6 => 'jane@example.com' ), array( 'formguard_token' => $token ) ) );
		$this->assertStringContainsString( "can’t receive email", $out['errors']['fields'][6] );
		$data                       = $this->nfData( array( 6 => 'x@mailinator.com' ) );
		$data['errors']['fields'][6] = 'NF own';
		$this->assertSame( 'NF own', ( new NinjaForms() )->validate( $data )['errors']['fields'][6] );
	}

	public function testNinjaFormsOptOutAndBridgeScript() {
		$this->settings( array( 'excluded_forms' => 'ninjaforms:2' ) );
		\FakeNFForm::$fields = array( new \FakeNFField( 6, array( 'type' => 'email' ) ) );
		$out = ( new NinjaForms() )->validate( $this->nfData( array( 6 => 'x@mailinator.com' ) ) );
		$this->assertArrayNotHasKey( 'errors', $out );
		$nf = new NinjaForms();
		$nf->rendered( 2 );
		$GLOBALS['fg_inline'] = array();
		$nf->enqueue( array( 'form_id' => 2 ) );
		$js = $GLOBALS['fg_inline']['nf-front-end'][0];
		$this->assertStringContainsString( 'formguard_token', $js );
		$this->assertStringContainsString( '})(["2"]);', $js );
	}

	// ------------------------------------------------------------------ Formidable

	private function frmField( $id, $type ) {
		return (object) array( 'id' => $id, 'type' => $type, 'form_id' => 4, 'required' => '0' );
	}

	public function testFormidableFieldErrors() {
		$_POST = array( 'item_meta' => array( 8 => 'x@mailinator.com', 9 => '+31 6 12345678', 10 => 'ftp://example.com' ) );
		$this->post_token(
			array(
				array( 'item_meta[8]', 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) ),
				array( 'item_meta[9]', 'phone', '+31 6 12345678', 'valid' ),
				array( 'item_meta[10]', 'url', 'ftp://example.com', 'invalid', array( 'unsupported_scheme' ) ),
			)
		);
		$f     = new Formidable();
		$e     = array();
		$e     = $f->validate( $e, $this->frmField( 8, 'email' ), 'x@mailinator.com', array( 'id' => 8 ) );
		$e     = $f->validate( $e, $this->frmField( 9, 'phone' ), '+31 6 12345678', array( 'id' => 9 ) );
		$e     = $f->validate( $e, $this->frmField( 10, 'url' ), 'ftp://example.com', array( 'id' => 10 ) );
		$e     = $f->validate( $e, $this->frmField( 11, 'text' ), 'x@mailinator.com', array( 'id' => 11 ) );
		$this->assertSame( array( 'field8', 'field10' ), array_keys( $e ) );
		$this->assertStringContainsString( 'temporary inbox', $e['field8'] );
		$this->assertSame( 'item_meta[8]', $this->logged[0][0]->field->name );
		$this->assertSame( '4', $this->logged[0][2] );
	}

	public function testFormidableKeepsOwnErrorsSkipsRepeatersAndOptOut() {
		$f   = new Formidable();
		$own = array( 'field8' => 'Frm own' );
		$this->assertSame( $own, $f->validate( $own, $this->frmField( 8, 'email' ), 'x@mailinator.com', array( 'id' => 8 ) ) );
		$this->assertSame( array(), $f->validate( array(), $this->frmField( 8, 'email' ), 'x@mailinator.com', array( 'id' => 8, 'parent_field_id' => 20, 'key_pointer' => 0 ) ) );
		$this->settings( array( 'excluded_forms' => 'formidable:4' ) );
		$this->assertSame( array(), ( new Formidable() )->validate( array(), $this->frmField( 8, 'email' ), 'x@mailinator.com', array( 'id' => 8 ) ) );
		$this->assertSame( ' data-token="t" data-formguard="off"', $f->form_atts( ' data-token="t"', (object) array( 'id' => 4 ) ) );
		$this->assertSame( '', $f->form_atts( '', (object) array( 'id' => 5 ) ) );
	}

	public function testFormidableMonitorMode() {
		$this->settings( array( 'mode' => 'monitor' ) );
		$this->post_token( array( array( 'item_meta[8]', 'email', 'x@mailinator.com', 'invalid', array( 'disposable' ) ) ) );
		$e = ( new Formidable() )->validate( array(), $this->frmField( 8, 'email' ), 'x@mailinator.com', array( 'id' => 8 ) );
		$this->assertSame( array(), $e );
		$this->assertSame( 'would_block', $this->logged[0][0]->action );
	}
}
