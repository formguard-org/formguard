<?php
/**
 * Fluent Forms: email, phone (Pro) and url fields, and the name field (local name checks). Errors are returned from
 * `fluentform/validate_input_item_{element}`, which Fluent Forms shows under the field
 * (FormValidationService::validateSubmission, Fluent Forms 6.x).
 *
 * Fluent Forms posts the form as one url-encoded `data` string, so the token the browser
 * script put into the form arrives inside it, not as its own POST field.
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Integrations;

use FormGuard\WP\Engine;
use FormGuard\WP\Field;
use FormGuard\WP\Frontend;
use FormGuard\WP\Options;

defined( 'ABSPATH' ) || exit;

/**
 * Fluent Forms integration.
 */
class FluentForms extends Integration {

	/**
	 * Fluent Forms element => protocol type.
	 *
	 * @var string[]
	 */
	const TYPES = array(
		'input_email' => 'email',
		'phone'       => 'phone',
		'input_url'   => 'url',
		'input_name'  => 'name',
	);

	/**
	 * The parsed `data` string of this request.
	 *
	 * @var array|null
	 */
	private $data = null;

	/**
	 * Id.
	 *
	 * @return string
	 */
	public static function id() {
		return 'fluentforms';
	}

	/**
	 * Is Fluent Forms active?
	 *
	 * @return bool
	 */
	public static function available() {
		return defined( 'FLUENTFORM' ) || function_exists( 'wpFluentForm' );
	}

	/**
	 * Hooks.
	 */
	public function register() {
		foreach ( array_keys( self::TYPES ) as $element ) {
			add_filter( "fluentform/validate_input_item_{$element}", array( $this, 'validate' ), 20, 6 );
		}
		add_filter( 'fluentform/html_attributes', array( $this, 'form_atts' ), 10, 2 );
		add_action( 'fluentform/before_form_render', array( $this, 'rendered' ), 10, 1 );
	}

	/**
	 * Form id from the form model.
	 *
	 * @param mixed $form Form (object with ->id).
	 * @return string
	 */
	private static function form_id( $form ) {
		return is_object( $form ) && isset( $form->id ) ? (string) $form->id : '';
	}

	/**
	 * A form is rendered: load the browser script.
	 *
	 * @param object $form Form.
	 */
	public function rendered( $form ) {
		if ( ! Options::form_excluded( self::id(), self::form_id( $form ) ) ) {
			Frontend::need();
		}
	}

	/**
	 * Mark opted-out forms so the browser script skips them too.
	 *
	 * @param array  $atts <form> attributes.
	 * @param object $form Form.
	 * @return array
	 */
	public function form_atts( $atts, $form ) {
		if ( is_array( $atts ) && Options::form_excluded( self::id(), self::form_id( $form ) ) ) {
			$atts['data-formguard'] = 'off';
		}
		return $atts;
	}

	/**
	 * The url-encoded form as the browser sent it (raw values and the token).
	 *
	 * @return array
	 */
	private function data() {
		if ( null === $this->data ) {
			$this->data = array();
			// phpcs:ignore WordPress.Security.NonceVerification.Missing, WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- Fluent Forms verifies its nonce; values are hashed and checked only, the token is validated by Engine.
			$raw = isset( $_POST['data'] ) && is_string( $_POST['data'] ) ? wp_unslash( $_POST['data'] ) : '';
			if ( '' !== $raw ) {
				parse_str( $raw, $this->data );
			}
		}
		return $this->data;
	}

	/**
	 * Validate one field.
	 *
	 * @param string|array $error    Error so far ('' or messages).
	 * @param array        $field    Field definition (element, name, raw…).
	 * @param array        $formData Sanitised submission.
	 * @param array        $fields   All fields.
	 * @param object       $form     Form.
	 * @param array        $errors   Errors from Fluent Forms' own rules, keyed by input name.
	 * @return string|array
	 */
	public function validate( $error, $field, $formData, $fields, $form, $errors = array() ) { // phpcs:ignore WordPress.NamingConventions.ValidVariableName.VariableNotSnakeCase -- mirrors the hook.
		unset( $fields );
		$type = self::TYPES[ $field['element'] ?? '' ] ?? null;
		$name = (string) ( $field['name'] ?? '' );
		if ( null === $type || '' === $name || ! empty( $error ) || ! empty( $errors[ $name ] ) ) {
			return $error; // Fluent Forms already reported a problem (required, its own format check).
		}
		$data = $this->data();
		if ( 'name' === $type ) {
			// The name container: array( first_name, middle_name, last_name ).
			$value = self::name_value( $data[ $name ] ?? ( $formData[ $name ] ?? '' ) ); // phpcs:ignore WordPress.NamingConventions.ValidVariableName.VariableNotSnakeCase
		} else {
			$value = isset( $data[ $name ] ) && is_string( $data[ $name ] ) ? $data[ $name ] : ( $formData[ $name ] ?? '' ); // phpcs:ignore WordPress.NamingConventions.ValidVariableName.VariableNotSnakeCase
		}
		$token = Engine::clean_token( $data['formguard_token'] ?? '' );
		$out   = $this->check( self::form_id( $form ), array( new Field( $name, $type, is_scalar( $value ) ? (string) $value : '' ) ), $token );
		if ( isset( $out[ $name ] ) && $out[ $name ]->blocks() ) {
			return esc_html( $out[ $name ]->message );
		}
		return $error;
	}
}
