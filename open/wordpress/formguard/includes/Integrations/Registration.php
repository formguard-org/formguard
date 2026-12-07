<?php
/**
 * WordPress core registration (wp-login.php?action=register): the email field. Errors are
 * added to the WP_Error that wp-login.php shows above the form.
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Integrations;

use FormGuard\WP\Field;
use FormGuard\WP\Frontend;

defined( 'ABSPATH' ) || exit;

/**
 * Core registration integration.
 */
class Registration extends Integration {

	/**
	 * Id.
	 *
	 * @return string
	 */
	public static function id() {
		return 'registration';
	}

	/**
	 * Always available.
	 *
	 * @return bool
	 */
	public static function available() {
		return true;
	}

	/**
	 * Hooks.
	 */
	public function register() {
		add_filter( 'registration_errors', array( $this, 'validate' ), 20, 3 );
		add_action( 'register_form', array( Frontend::class, 'need' ) );
	}

	/**
	 * Validate the registration email.
	 *
	 * @param \WP_Error $errors Errors.
	 * @param string    $login  Sanitised user login.
	 * @param string    $email  User email.
	 * @return \WP_Error
	 */
	public function validate( $errors, $login, $email ) {
		unset( $login );
		if ( $errors instanceof \WP_Error && $errors->get_error_messages( 'invalid_email' ) ) {
			return $errors; // Core already rejected the address.
		}
		$out = $this->check( 'register', array( new Field( 'user_email', 'email', (string) $email ) ) );
		if ( isset( $out['user_email'] ) && $out['user_email']->blocks() && $errors instanceof \WP_Error ) {
			$errors->add( 'formguard_email', '<strong>' . esc_html__( 'Error:', 'formguard' ) . '</strong> ' . esc_html( $out['user_email']->message ) );
		}
		return $errors;
	}
}
