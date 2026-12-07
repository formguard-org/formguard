<?php
/**
 * WPForms (Lite and Pro): email, phone and url fields, and name fields (local name checks). Errors go into
 * wpforms()->process->errors[form][field], which WPForms shows under the field.
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Integrations;

use FormGuard\WP\Field;
use FormGuard\WP\Frontend;
use FormGuard\WP\Options;

defined( 'ABSPATH' ) || exit;

/**
 * WPForms integration.
 */
class WPForms extends Integration {

	/**
	 * Id.
	 *
	 * @return string
	 */
	public static function id() {
		return 'wpforms';
	}

	/**
	 * Is WPForms active?
	 *
	 * @return bool
	 */
	public static function available() {
		return function_exists( 'wpforms' );
	}

	/**
	 * Hooks.
	 */
	public function register() {
		add_action( 'wpforms_process', array( $this, 'validate' ), 20, 3 );
		add_filter( 'wpforms_frontend_form_atts', array( $this, 'form_atts' ), 10, 2 );
		add_action( 'wpforms_frontend_output_before', array( $this, 'rendered' ), 10, 1 );
	}

	/**
	 * Form rendered: load the browser script.
	 *
	 * @param array $form_data Form data.
	 */
	public function rendered( $form_data ) {
		if ( ! Options::form_excluded( self::id(), (string) ( $form_data['id'] ?? '' ) ) ) {
			Frontend::need();
		}
	}

	/**
	 * Mark opted-out forms for the browser script.
	 *
	 * @param array $atts      Form attributes.
	 * @param array $form_data Form data.
	 * @return array
	 */
	public function form_atts( $atts, $form_data ) {
		if ( Options::form_excluded( self::id(), (string) ( $form_data['id'] ?? '' ) ) ) {
			$atts['data']['formguard'] = 'off';
		}
		return $atts;
	}

	/**
	 * Validate after WPForms' own validation and formatting.
	 *
	 * @param array $fields    Formatted fields.
	 * @param array $entry     Raw (unslashed) submission.
	 * @param array $form_data Form data.
	 */
	public function validate( $fields, $entry, $form_data ) {
		$form_id = (string) ( $form_data['id'] ?? '' );
		$process = function_exists( 'wpforms' ) ? wpforms()->obj( 'process' ) : null;
		if ( '' === $form_id || ! $process ) {
			return;
		}
		$list = array();
		foreach ( (array) ( $form_data['fields'] ?? array() ) as $id => $def ) {
			if ( ! empty( $process->errors[ $form_id ][ $id ] ) ) {
				continue;
			}
			if ( 'name' === ( $def['type'] ?? '' ) ) {
				// Simple format: a string; first/last formats: array( first, middle, last ).
				$list[] = new Field( "wpforms[fields][{$id}]", 'name', self::name_value( $entry['fields'][ $id ] ?? '' ), (string) $id );
				continue;
			}
			$type = self::protocol_type( $def['type'] ?? '' );
			if ( null === $type ) {
				continue;
			}
			// The raw submitted value is what the browser hashed (formatting may decode punycode).
			$raw  = $entry['fields'][ $id ] ?? '';
			$name = "wpforms[fields][{$id}]";
			if ( is_array( $raw ) ) {
				$raw   = $raw['primary'] ?? '';
				$name .= '[primary]';
			}
			$list[] = new Field( $name, $type, is_string( $raw ) ? $raw : '', (string) $id );
		}
		foreach ( $this->check( $form_id, $list ) as $id => $outcome ) {
			if ( $outcome->blocks() ) {
				$process->errors[ $form_id ][ $id ] = esc_html( $outcome->message );
			}
		}
	}
}
