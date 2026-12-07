<?php
/**
 * Minimal WordPress stand-ins so the plugin's logic runs under PHPUnit without WordPress.
 * Only what the plugin calls on the code paths under test is stubbed; behaviour mirrors core
 * closely enough for these tests (options in memory, filters that run registered callbacks).
 */

// phpcs:ignoreFile

require __DIR__ . '/../../vendor/autoload.php';

define( 'ABSPATH', '/tmp/wp/' );
define( 'DAY_IN_SECONDS', 86400 );
define( 'HOUR_IN_SECONDS', 3600 );
define( 'MINUTE_IN_SECONDS', 60 );
define( 'ARRAY_A', 'ARRAY_A' );
define( 'FORMGUARD_FILE', realpath( __DIR__ . '/../../formguard/formguard.php' ) );
define( 'FORMGUARD_DIR', dirname( FORMGUARD_FILE ) . '/' );
define( 'FORMGUARD_VERSION', 'test' );

spl_autoload_register(
	static function ( $class_name ) {
		$map = array(
			'FormGuard\\WP\\'  => FORMGUARD_DIR . 'includes/',
			'FormGuard\\Sdk\\' => FORMGUARD_DIR . 'lib/sdk/',
		);
		foreach ( $map as $prefix => $dir ) {
			if ( 0 === strncmp( $class_name, $prefix, strlen( $prefix ) ) ) {
				$file = $dir . str_replace( '\\', '/', substr( $class_name, strlen( $prefix ) ) ) . '.php';
				if ( is_readable( $file ) ) {
					require $file;
				}
			}
		}
	}
);

final class WPStub {
	public static $options = array();
	public static $transients = array();
	public static $filters = array();
	public static $remote = array();
	public static $die = null;
	public static function reset() {
		self::$options    = array();
		self::$transients = array();
		self::$filters    = array();
		self::$remote     = array();
		self::$die        = null;
		\FormGuard\WP\Options::flush();
	}
}

class WPDieException extends Exception {
	public $title;
	public $args;
}

class WP_Error {
	public $errors = array();
	public $error_data = array();
	public function __construct( $code = '', $message = '', $data = '' ) {
		if ( $code ) {
			$this->add( $code, $message, $data );
		}
	}
	public function add( $code, $message, $data = '' ) {
		$this->errors[ $code ][] = $message;
		if ( '' !== $data ) {
			$this->error_data[ $code ] = $data;
		}
	}
	public function get_error_messages( $code = '' ) {
		if ( '' === $code ) {
			return array_merge( array(), ...array_values( $this->errors ) );
		}
		return $this->errors[ $code ] ?? array();
	}
	public function get_error_message( $code = '' ) {
		$m = $this->get_error_messages( $code );
		return $m ? $m[0] : '';
	}
	public function get_error_data( $code = '' ) {
		return $this->error_data[ $code ] ?? null;
	}
	public function has_errors() {
		return (bool) $this->errors;
	}
}

function is_wp_error( $x ) { return $x instanceof WP_Error; }
function get_option( $k, $d = false ) { return array_key_exists( $k, WPStub::$options ) ? WPStub::$options[ $k ] : $d; }
function update_option( $k, $v, $autoload = null ) { WPStub::$options[ $k ] = apply_filters( "sanitize_option_{$k}", $v, $k ); return true; }
function add_option( $k, $v = '', $d = '', $a = null ) { if ( ! array_key_exists( $k, WPStub::$options ) ) { WPStub::$options[ $k ] = $v; } return true; }
function delete_option( $k ) { unset( WPStub::$options[ $k ] ); return true; }
function get_transient( $k ) { return WPStub::$transients[ $k ] ?? false; }
function set_transient( $k, $v, $t = 0 ) { WPStub::$transients[ $k ] = $v; return true; }
function delete_transient( $k ) { unset( WPStub::$transients[ $k ] ); return true; }
function add_filter( $hook, $cb, $prio = 10, $args = 1 ) { WPStub::$filters[ $hook ][] = array( $cb, $args ); return true; }
function add_action( $hook, $cb, $prio = 10, $args = 1 ) { return add_filter( $hook, $cb, $prio, $args ); }
function apply_filters( $hook, $value, ...$rest ) {
	foreach ( WPStub::$filters[ $hook ] ?? array() as $f ) {
		$value = call_user_func_array( $f[0], array_slice( array_merge( array( $value ), $rest ), 0, $f[1] ) );
	}
	return $value;
}
function do_action( $hook, ...$args ) {
	foreach ( WPStub::$filters[ $hook ] ?? array() as $f ) {
		call_user_func_array( $f[0], array_slice( $args, 0, $f[1] ) );
	}
}
function __( $s, $d = null ) { return $s; }
function _n( $s, $p, $n, $d = null ) { return 1 === $n ? $s : $p; }
function esc_html__( $s, $d = null ) { return htmlspecialchars( $s, ENT_QUOTES ); }
function esc_html( $s ) { return htmlspecialchars( (string) $s, ENT_QUOTES ); }
function esc_attr( $s ) { return htmlspecialchars( (string) $s, ENT_QUOTES ); }
function esc_url( $s ) { return (string) $s; }
function wp_unslash( $v ) { return is_string( $v ) ? stripslashes( $v ) : $v; }
function sanitize_text_field( $s ) { return trim( preg_replace( '/[\r\n\t ]+/', ' ', strip_tags( (string) $s ) ) ); }
function sanitize_textarea_field( $s ) { return trim( strip_tags( (string) $s ) ); }
function sanitize_key( $s ) { return preg_replace( '/[^a-z0-9_\-]/', '', strtolower( (string) $s ) ); }
function absint( $n ) { return abs( (int) $n ); }
function untrailingslashit( $s ) { return rtrim( $s, '/\\' ); }
function wp_json_encode( $v ) { return json_encode( $v ); }
function esc_sql( $s ) { return $s; }
function home_url( $p = '' ) { return 'https://shop.example.com' . $p; }
function wp_parse_url( $u, $c = -1 ) { return parse_url( $u, $c ); }
function is_textdomain_loaded( $d ) { return false; }
function get_locale() { return 'en_US'; }
function determine_locale() { return get_locale(); }
function wp_die( $message = '', $title = '', $args = array() ) {
	$e        = new WPDieException( is_string( $message ) ? $message : '' );
	$e->title = $title;
	$e->args  = $args;
	throw $e;
}
function wp_remote_get( $url, $args = array() ) { return WPStub::$remote[ $url ] ?? new WP_Error( 'http', 'offline' ); }
function wp_remote_post( $url, $args = array() ) { return WPStub::$remote[ 'POST ' . $url ] ?? new WP_Error( 'http', 'offline' ); }
function wp_remote_retrieve_response_code( $r ) { return $r['response']['code'] ?? 0; }
function wp_remote_retrieve_body( $r ) { return $r['body'] ?? ''; }
function plugins_url( $p = '', $f = '' ) { return 'https://shop.example.com/wp-content/plugins/formguard/' . $p; }
