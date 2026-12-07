<?php
/**
 * Formidable Forms: email, phone and url fields, and name fields (local name checks). Errors are added in
 * `frm_validate_field_entry` as $errors['field' . id], which Formidable shows under the
 * field (FrmEntryValidate::validate_field, Formidable 6.x).
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Integrations;

use FormGuard\WP\Field;
use FormGuard\WP\Frontend;
use FormGuard\WP\Options;

defined( 'ABSPATH' ) || exit;

/**
 * Formidable Forms integration.
 */
class Formidable extends Integration {

	/**
	 * Formidable field type => protocol type.
	 *
	 * @var string[]
	 */
	const TYPES = array(
		'email' => 'email',
		'phone' => 'phone',
		'url'   => 'url',
		'name'  => 'name',
	);

	/**
	 * Id.
	 *
	 * @return string
	 */
	public static function id() {
		return 'formidable';
	}

	/**
	 * Is Formidable active?
	 *
	 * @return bool
	 */
	public static function available() {
		return class_exists( 'FrmEntryValidate' ) || class_exists( 'FrmAppHelper' );
	}

	/**
	 * Hooks.
	 */
	public function register() {
		add_filter( 'frm_validate_field_entry', array( $this, 'validate' ), 20, 4 );
		add_filter( 'frm_form_attributes', array( $this, 'form_atts' ), 10, 2 );
		add_action( 'frm_enqueue_form_scripts', array( $this, 'rendered' ), 10, 1 );
	}

	/**
	 * A form is rendered: load the browser script.
	 *
	 * @param array $params FrmForm::get_params( $form ), with form_id.
	 */
	public function rendered( $params ) {
		if ( ! Options::form_excluded( self::id(), (string) ( $params['form_id'] ?? '' ) ) ) {
			Frontend::need();
		}
	}

	/**
	 * Mark opted-out forms so the browser script skips them too.
	 *
	 * @param string $attributes Extra <form> attributes.
	 * @param object $form       Form.
	 * @return string
	 */
	public function form_atts( $attributes, $form = null ) {
		$id = is_object( $form ) && isset( $form->id ) ? (string) $form->id : '';
		if ( '' !== $id && Options::form_excluded( self::id(), $id ) ) {
			$attributes = (string) $attributes . ' data-formguard="off"';
		}
		return $attributes;
	}

	/**
	 * Validate one field.
	 *
	 * @param array  $errors       Errors keyed 'field' . id.
	 * @param object $posted_field Field (id, type, form_id, …).
	 * @param mixed  $value        Sanitised, trimmed value.
	 * @param array  $args         Id, parent_field_id, key_pointer, entry_id.
	 * @return array
	 */
	public function validate( $errors, $posted_field, $value, $args = array() ) {
		$errors = is_array( $errors ) ? $errors : array();
		if ( ! is_object( $posted_field ) ) {
			return $errors;
		}
		$type = self::TYPES[ strtolower( (string) ( $posted_field->type ?? '' ) ) ] ?? null;
		if ( 'name' !== $type && ! is_scalar( $value ) ) {
			return $errors;
		}
		$id  = (string) ( $args['id'] ?? ( $posted_field->id ?? '' ) );
		$key = 'field' . $id;
		// Fields inside a Pro repeater/embedded form (parent_field_id set) are not checked:
		// their names and error keys could not be verified against the free plugin.
		if ( null === $type || '' === $id || ! empty( $args['parent_field_id'] ) || ! empty( $errors[ $key ] ) ) {
			return $errors; // Formidable already reported a problem (required, its own format check).
		}
		$name = 'item_meta[' . $id . ']';
		if ( 'name' === $type ) {
			// The name field posts array( first, middle, last ); checked locally only.
			$out = $this->check( (string) ( $posted_field->form_id ?? '' ), array( new Field( $name, 'name', self::name_value( $value ), $key ) ) );
			if ( isset( $out[ $key ] ) && $out[ $key ]->blocks() ) {
				$errors[ $key ] = esc_html( $out[ $key ]->message );
			}
			return $errors;
		}
		$out = $this->check( (string) ( $posted_field->form_id ?? '' ), array( new Field( $name, $type, self::posted( array( 'item_meta', $id ), (string) $value ), $key ) ) );
		if ( isset( $out[ $key ] ) && $out[ $key ]->blocks() ) {
			$errors[ $key ] = esc_html( $out[ $key ]->message );
		}
		return $errors;
	}
}
