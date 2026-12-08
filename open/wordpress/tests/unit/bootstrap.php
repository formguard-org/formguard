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
	public static $posts = array();
	public static $die = null;
	public static $home = 'https://shop.example.com';
	/** A persistent object cache (wp_using_ext_object_cache) and its contents. */
	public static $ext_cache = false;
	public static $cache = array();
	public static function reset() {
		self::$ext_cache  = false;
		self::$cache      = array();
		self::$options    = array();
		self::$transients = array();
		self::$filters    = array();
		self::$remote     = array();
		self::$posts      = array();
		self::$die        = null;
		self::$home       = 'https://shop.example.com';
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
function wp_using_ext_object_cache() { return WPStub::$ext_cache; }
function wp_cache_add( $k, $v, $g = '', $t = 0 ) { if ( isset( WPStub::$cache[ "$g:$k" ] ) ) { return false; } WPStub::$cache[ "$g:$k" ] = $v; return true; }
function wp_cache_incr( $k, $n = 1, $g = '' ) { if ( ! isset( WPStub::$cache[ "$g:$k" ] ) ) { return false; } return WPStub::$cache[ "$g:$k" ] += $n; }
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
function __( $s, $d = null ) { return $d ? apply_filters( "gettext_{$d}", $s, $s, $d ) : $s; }
function remove_filter( $hook, $cb, $prio = 10 ) {
	foreach ( WPStub::$filters[ $hook ] ?? array() as $i => $f ) {
		if ( $f[0] === $cb ) {
			unset( WPStub::$filters[ $hook ][ $i ] );
		}
	}
	return true;
}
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
function home_url( $p = '' ) { return WPStub::$home . $p; }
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
function wp_remote_post( $url, $args = array() ) { WPStub::$posts[] = array( $url, $args ); return WPStub::$remote[ 'POST ' . $url ] ?? new WP_Error( 'http', 'offline' ); }
function wp_remote_retrieve_response_code( $r ) { return $r['response']['code'] ?? 0; }
function wp_remote_retrieve_body( $r ) { return $r['body'] ?? ''; }
function plugins_url( $p = '', $f = '' ) { return 'https://shop.example.com/wp-content/plugins/formguard/' . $p; }

// Admin screens, redirects and the request context (ConnectTest).
final class WPAdminStub {
	public static $user = 1;
	public static $caps = true;
	public static $ajax = false;
	public static $screen = 'dashboard';
	public static $network_admin = false;
	public static $scheduled = false;
	public static $single = array();
	public static $cleared = array();
	public static function reset() {
		self::$single        = array();
		self::$cleared       = array();
		self::$user          = 1;
		self::$caps          = true;
		self::$ajax          = false;
		self::$screen        = 'dashboard';
		self::$network_admin = false;
		self::$scheduled     = false;
	}
}
class WPRedirectException extends Exception {
	public $location;
}
function get_current_user_id() { return WPAdminStub::$user; }
function current_user_can( $cap ) { return WPAdminStub::$caps; }
function wp_doing_ajax() { return WPAdminStub::$ajax; }
function wp_doing_cron() { return false; }
function is_network_admin() { return WPAdminStub::$network_admin; }
function get_current_screen() { return WPAdminStub::$screen ? (object) array( 'id' => WPAdminStub::$screen ) : null; }
function wp_safe_redirect( $location ) {
	$e           = new WPRedirectException( 'redirect' );
	$e->location = $location;
	throw $e;
}
function wp_get_referer() { return false; }
function check_admin_referer( $action ) { return 1; }
function wp_nonce_field( $action ) { echo '<input type="hidden" name="_wpnonce" value="nonce-' . $action . '">'; }
function wp_nonce_url( $url, $action ) { return $url . '&_wpnonce=nonce-' . $action; }
function admin_url( $p = '' ) { return 'https://shop.example.com/wp-admin/' . $p; }
function add_query_arg( $args, $url ) { return $url . ( false === strpos( $url, '?' ) ? '?' : '&' ) . http_build_query( $args ); }
function submit_button( $text, $type = 'primary', $name = 'submit', $wrap = true ) { echo '<input type="submit" class="button button-' . $type . '" value="' . htmlspecialchars( $text ) . '">'; }
function wp_next_scheduled( $hook ) { return 'formguard_daily' === $hook ? WPAdminStub::$scheduled : ( WPAdminStub::$single[ $hook ] ?? false ); }
function wp_schedule_single_event( $t, $hook, $args = array() ) { WPAdminStub::$single[ $hook ] = $t; return true; }
function wp_clear_scheduled_hook( $hook ) { WPAdminStub::$cleared[] = $hook; unset( WPAdminStub::$single[ $hook ] ); return 0; }
function wp_schedule_event( $t, $r, $hook ) { WPAdminStub::$scheduled = $t; return true; }
function wp_script_is( $h, $what = 'enqueued' ) { return isset( $GLOBALS['fg_scripts'][ $what ][ $h ] ); }
function wp_register_script( $h, $src, $deps = array(), $ver = false, $args = array() ) { $GLOBALS['fg_scripts']['registered'][ $h ] = $src; return true; }
function wp_enqueue_script( $h ) { $GLOBALS['fg_scripts']['enqueued'][ $h ] = true; }
function wp_date( $f, $t = null ) { return gmdate( 'Y-m-d', $t ?? time() ); }

// Privacy (exporter/eraser lookups) and multisite uninstall (KeysNoticesPrivacyTest).
final class WPPeopleStub {
	public static $users = array();     // email => (object) user with ID, user_url
	public static $meta = array();      // user id => array( key => value )
	public static $comments = array();  // email => list of (object) with comment_author_url
	public static $sites = 0;           // number of sites (0: not multisite)
	public static $site_calls = array();
	public static $switched = array();
	public static function reset() {
		self::$users      = array();
		self::$meta       = array();
		self::$comments   = array();
		self::$sites      = 0;
		self::$site_calls = array();
		self::$switched   = array();
	}
}
function is_email( $e ) { return false !== strpos( (string) $e, '@' ) ? $e : false; }
function get_user_by( $field, $value ) { return WPPeopleStub::$users[ $value ] ?? false; }
function get_user_meta( $id, $key, $single = false ) { return WPPeopleStub::$meta[ $id ][ $key ] ?? ''; }
function get_comments( $args ) { return WPPeopleStub::$comments[ $args['author_email'] ] ?? array(); }
function is_multisite() { return WPPeopleStub::$sites > 0; }
function get_sites( $args ) {
	WPPeopleStub::$site_calls[] = $args;
	return array_slice( range( 1, WPPeopleStub::$sites ), (int) $args['offset'], (int) $args['number'] );
}
function switch_to_blog( $id ) { WPPeopleStub::$switched[] = $id; return true; }
function restore_current_blog() { return true; }
function wp_list_pluck( $list, $field ) { return array_map( static function ( $r ) use ( $field ) { return is_array( $r ) ? $r[ $field ] : $r->$field; }, $list ); }
function wp_kses( $s, $allowed = array() ) { return $s; }

// REST route for block reports (Report).
function rest_url( $path = '' ) { return 'https://shop.example.com/wp-json/' . ltrim( $path, '/' ); }
function wp_salt( $scheme = 'auth' ) { return 'test-salt-' . $scheme; }
function register_rest_route( $ns, $route, $args ) { $GLOBALS['fg_rest'][ $ns . $route ] = $args; return true; }
class WP_REST_Response {
	public $data;
	public $status;
	public function __construct( $data = null, $status = 200 ) { $this->data = $data; $this->status = $status; }
	public function get_status() { return $this->status; }
}
class WP_REST_Request {
	private $body;
	public function __construct( $body ) { $this->body = $body; }
	public function get_body() { return $this->body; }
}
