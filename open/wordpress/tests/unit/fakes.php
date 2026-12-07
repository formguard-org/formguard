<?php
// phpcs:ignoreFile
// Fakes of the form plugins' classes, shaped like the real APIs the integrations call.

class WPCF7_ContactForm {
	public static $current;
	private $id;
	public function __construct( $id ) { $this->id = $id; }
	public static function get_current() { return self::$current; }
	public function id() { return $this->id; }
}
class WPCF7_Validation {
	public $invalid = array();
	public function invalidate( $tag, $msg ) { $this->invalid[ $tag->name ] = $msg; }
	public function is_valid( $name = null ) { return null === $name ? ! $this->invalid : ! isset( $this->invalid[ $name ] ); }
}
class FakeWPFormsProcess { public $errors = array(); }
function wpforms() {
	static $o;
	if ( ! $o ) {
		$o = new class() {
			public $process;
			public function obj( $n ) { return $this->process; }
		};
		$o->process = new FakeWPFormsProcess();
	}
	return $o;
}
class FakeElementorRecord {
	public $fields;
	public function __construct( $f ) { $this->fields = $f; }
	public function get( $k ) { return 'fields' === $k ? $this->fields : null; }
	public function get_form_settings( $k ) { return 'id' === $k ? 'a1b2c3' : null; }
}
class FakeElementorAjax {
	public $errors = array();
	public function add_error( $id, $msg ) { $this->errors[ $id ] = $msg; }
}
class FakeWCCheckout {
	public function get_checkout_fields() {
		return array(
			'billing' => array(
				'billing_first_name' => array( 'type' => 'text' ),
				'billing_email'      => array( 'type' => 'email' ),
				'billing_phone'      => array( 'type' => 'tel' ),
			),
			'shipping' => array(),
		);
	}
}
function WC() {
	return new class() {
		public function checkout() { return new FakeWCCheckout(); }
	};
}

// Ninja Forms: Ninja_Forms()->form( $id )->get_fields() returns field models with get_id()
// and get_setting() (NF_Database_Models_Field in Ninja Forms 3.x).
class FakeNFField {
	private $id;
	private $s;
	public function __construct( $id, array $settings ) { $this->id = $id; $this->s = $settings; }
	public function get_id() { return $this->id; }
	public function get_setting( $k ) { return $this->s[ $k ] ?? null; }
}
class FakeNFForm {
	public static $fields = array();
	public function get_fields() { return self::$fields; }
}
function Ninja_Forms() {
	return new class() {
		public function form( $id ) { return new FakeNFForm(); }
	};
}
function wp_add_inline_script( $handle, $js, $pos = 'after' ) {
	$GLOBALS['fg_inline'][ $handle ][] = $js;
	return true;
}
