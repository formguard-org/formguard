<?php
/**
 * Gravity Forms: email, phone and website fields. Errors go through the
 * `gform_field_validation` result (is_valid false + message), which Gravity Forms shows
 * as its own validation message under the field.
 *
 * Hook signatures from the Gravity Forms developer docs (docs.gravityforms.com:
 * gform_field_validation, gform_form_tag, gform_enqueue_scripts). Gravity Forms is
 * commercial; this integration is tested against fakes shaped like those docs, not against
 * a real install.
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Integrations;

use FormGuard\WP\Field;
use FormGuard\WP\Frontend;
use FormGuard\WP\Options;

defined( 'ABSPATH' ) || exit;

/**
 * Gravity Forms integration.
 */
class GravityForms extends Integration {

	/**
	 * Gravity Forms field type => protocol type.
	 *
	 * @var string[]
	 */
	const TYPES = array(
		'email'   => 'email',
		'phone'   => 'phone',
		'website' => 'url',
	);

	/**
	 * Id.
	 *
	 * @return string
	 */
	public static function id() {
		return 'gravityforms';
	}

	/**
	 * Is Gravity Forms active?
	 *
	 * @return bool
	 */
	public static function available() {
		return class_exists( 'GFForms' ) || class_exists( 'GFFormDisplay' );
	}

	/**
	 * Hooks.
	 */
	public function register() {
		add_filter( 'gform_field_validation', array( $this, 'validate' ), 20, 4 );
		add_filter( 'gform_form_tag', array( $this, 'form_tag' ), 10, 2 );
		add_action( 'gform_enqueue_scripts', array( $this, 'rendered' ), 10, 1 );
	}

	/**
	 * Form id from a form array.
	 *
	 * @param mixed $form Gravity Forms form object (array).
	 * @return string
	 */
	private static function form_id( $form ) {
		return is_array( $form ) && isset( $form['id'] ) ? (string) $form['id'] : '';
	}

	/**
	 * A form is rendered: load the browser script.
	 *
	 * @param array $form Form.
	 */
	public function rendered( $form ) {
		if ( ! Options::form_excluded( self::id(), self::form_id( $form ) ) ) {
			Frontend::need();
		}
	}

	/**
	 * Mark opted-out forms so the browser script skips them too.
	 *
	 * @param string $form_tag The <form …> tag.
	 * @param array  $form     Form.
	 * @return string
	 */
	public function form_tag( $form_tag, $form ) {
		if ( is_string( $form_tag ) && Options::form_excluded( self::id(), self::form_id( $form ) ) ) {
			$form_tag = (string) preg_replace( '/<form\b/i', '<form data-formguard="off"', $form_tag, 1 );
		}
		return $form_tag;
	}

	/**
	 * Validate one field.
	 *
	 * @param array        $result Array( 'is_valid' => bool, 'message' => string ).
	 * @param string|array $value  Submitted value (array for email with confirmation).
	 * @param array        $form   Form.
	 * @param object       $field  GF_Field.
	 * @return array
	 */
	public function validate( $result, $value, $form, $field ) {
		if ( ! is_array( $result ) || empty( $result['is_valid'] ) || ! is_object( $field ) ) {
			return $result; // Gravity Forms already reported a problem (required, its own format check).
		}
		$gf_type = strtolower( (string) ( $field->type ?? '' ) );
		$type    = 'name' === $gf_type ? 'name' : ( self::TYPES[ $gf_type ] ?? null );
		$fid     = (string) ( $field->id ?? '' );
		if ( null === $type || '' === $fid ) {
			return $result;
		}
		if ( 'name' === $type ) {
			// Simple format: a string; other formats: array( '1.2' => prefix, '1.3' => first, … ).
			$out = $this->check( self::form_id( $form ), array( new Field( 'input_' . $fid, 'name', self::name_value( $value ), $fid ) ) );
			if ( isset( $out[ $fid ] ) && $out[ $fid ]->blocks() ) {
				$result['is_valid'] = false;
				$result['message']  = esc_html( $out[ $fid ]->message );
			}
			return $result;
		}
		if ( is_array( $value ) ) {
			$value = reset( $value ); // Email + confirmation: the first input is the address.
		}
		$name = 'input_' . $fid;
		$raw  = self::posted( array( $name ), is_scalar( $value ) ? (string) $value : '' );
		$out  = $this->check( self::form_id( $form ), array( new Field( $name, $type, $raw, $fid ) ) );
		if ( isset( $out[ $fid ] ) && $out[ $fid ]->blocks() ) {
			$result['is_valid'] = false;
			$result['message']  = esc_html( $out[ $fid ]->message );
		}
		return $result;
	}
}
