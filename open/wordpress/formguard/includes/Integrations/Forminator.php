<?php
/**
 * Forminator: email, phone and url (website) fields. Errors are added to
 * `forminator_custom_form_submit_errors` as array( field id => message ), which Forminator
 * shows under the field (Forminator_CForm_Front_Action::check_errors, Forminator 1.x).
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Integrations;

use FormGuard\WP\Field;
use FormGuard\WP\Frontend;
use FormGuard\WP\Options;

defined( 'ABSPATH' ) || exit;

/**
 * Forminator integration.
 */
class Forminator extends Integration {

	/**
	 * Forminator field type => protocol type.
	 *
	 * @var string[]
	 */
	const TYPES = array(
		'email' => 'email',
		'phone' => 'phone',
		'url'   => 'url',
	);

	/**
	 * Id of the form being rendered (for the markup filter, which does not get it).
	 *
	 * @var string
	 */
	private $rendering = '';

	/**
	 * Id.
	 *
	 * @return string
	 */
	public static function id() {
		return 'forminator';
	}

	/**
	 * Is Forminator active?
	 *
	 * @return bool
	 */
	public static function available() {
		return defined( 'FORMINATOR_VERSION' ) || class_exists( 'Forminator' );
	}

	/**
	 * Hooks.
	 */
	public function register() {
		add_filter( 'forminator_custom_form_submit_errors', array( $this, 'validate' ), 20, 3 );
		add_action( 'forminator_before_form_render', array( $this, 'rendered' ), 10, 2 );
		add_filter( 'forminator_render_form_markup', array( $this, 'markup' ), 10, 1 );
	}

	/**
	 * A form is rendered: load the browser script.
	 *
	 * @param int    $id        Module id.
	 * @param string $form_type custom-form|quiz|poll.
	 */
	public function rendered( $id, $form_type = 'custom-form' ) {
		$this->rendering = 'custom-form' === $form_type ? (string) $id : '';
		if ( '' !== $this->rendering && ! Options::form_excluded( self::id(), $this->rendering ) ) {
			Frontend::need();
		}
	}

	/**
	 * Mark opted-out forms so the browser script skips them too.
	 *
	 * @param string $html Form markup.
	 * @return string
	 */
	public function markup( $html ) {
		$id = $this->rendering;
		if ( is_string( $html ) && '' !== $id && Options::form_excluded( self::id(), $id ) ) {
			$html = (string) preg_replace( '/<form\b(?=[^>]*\bid="forminator-module-' . preg_quote( $id, '/' ) . '")/', '<form data-formguard="off"', $html, 1 );
		}
		return $html;
	}

	/**
	 * Validate a submission.
	 *
	 * @param array      $errors  List of array( field id => message ).
	 * @param int|string $form_id Form id.
	 * @param array      $data    field_data_array: array( name, value, field_type, … ) per filled field.
	 * @return array
	 */
	public function validate( $errors, $form_id, $data ) {
		$errors = is_array( $errors ) ? $errors : array();
		$failed = array();
		foreach ( $errors as $e ) {
			foreach ( (array) $e as $id => $msg ) {
				$failed[ (string) $id ] = true;
			}
		}
		$list = array();
		foreach ( (array) $data as $item ) {
			$name = (string) ( $item['name'] ?? '' );
			if ( 'name' === ( $item['field_type'] ?? '' ) && '' !== $name ) {
				// Single name: a string, error key "name-1"; multiple: array( first-name, … ),
				// errors keyed by sub-field ("name-1-first-name").
				$value = $item['value'] ?? '';
				$key   = $name;
				if ( is_array( $value ) ) {
					$key = $name . '-' . ( isset( $value['first-name'] ) ? 'first-name' : ( isset( $value['last-name'] ) ? 'last-name' : (string) key( $value ) ) );
				}
				if ( ! isset( $failed[ $name ] ) && ! isset( $failed[ $key ] ) ) {
					$list[] = new Field( $name, 'name', self::name_value( $value ), $key );
				}
				continue;
			}
			$type = self::TYPES[ $item['field_type'] ?? '' ] ?? null;
			if ( null === $type || '' === $name || isset( $failed[ $name ] ) || ! is_scalar( $item['value'] ?? null ) ) {
				continue; // Forminator already reported a problem, or not a field we check.
			}
			$list[] = new Field( $name, $type, self::posted( array( $name ), (string) $item['value'] ) );
		}
		foreach ( $this->check( (string) $form_id, $list ) as $key => $outcome ) {
			if ( $outcome->blocks() ) {
				$errors[] = array( $key => esc_html( $outcome->message ) );
			}
		}
		return $errors;
	}
}
