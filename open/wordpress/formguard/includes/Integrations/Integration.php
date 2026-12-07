<?php
/**
 * Base class for form-plugin integrations.
 *
 * Adding a form plugin = one file: extend this class, implement id(), available() and
 * register(), and add the class to Plugin::INTEGRATIONS (or the `formguard_integrations`
 * filter). An integration translates the form plugin's submission into Field objects,
 * asks the Engine, and turns a blocking Outcome into the form plugin's own field error.
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Integrations;

use FormGuard\WP\Engine;
use FormGuard\WP\Field;
use FormGuard\WP\Outcome;

defined( 'ABSPATH' ) || exit;

/**
 * Integration contract.
 */
abstract class Integration {

	/**
	 * Stable id used in settings and the log (e.g. "cf7").
	 *
	 * @return string
	 */
	abstract public static function id();

	/**
	 * Is the form plugin active? Must be cheap (class_exists / function_exists / defined).
	 *
	 * @return bool
	 */
	abstract public static function available();

	/**
	 * Hook into the form plugin.
	 */
	abstract public function register();

	/**
	 * Map a form plugin field type to a protocol type.
	 *
	 * @param string $type Form plugin type.
	 * @return string|null email|phone|url or null when not protected
	 */
	public static function protocol_type( $type ) {
		$type = rtrim( strtolower( (string) $type ), '*' );
		$map  = array(
			'email' => 'email',
			'tel'   => 'phone',
			'phone' => 'phone',
			'url'   => 'url',
		);
		return $map[ $type ] ?? null;
	}

	/**
	 * A name field's value as one string: the parts of a first/middle/last name field are
	 * joined with spaces, so the name is judged as a whole (a lone initial is not "too short").
	 * Name fields are checked locally only (Engine::check_name()) and never sent anywhere.
	 *
	 * @param mixed $value String, or array of name parts.
	 * @return string
	 */
	protected static function name_value( $value ) {
		if ( is_array( $value ) ) {
			$parts = array();
			foreach ( $value as $part ) {
				if ( is_string( $part ) && '' !== trim( $part ) ) {
					$parts[] = trim( $part );
				}
			}
			return implode( ' ', $parts );
		}
		return is_scalar( $value ) ? (string) $value : '';
	}

	/**
	 * The raw submitted value at a $_POST path, or $fallback when it is absent or not a string.
	 *
	 * The raw value is needed because the verdict token binds a hash of exactly what the
	 * visitor typed (protocol v1 §3); form plugins sanitise their copy, which can change it.
	 * It is only hashed, checked and masked, never output or stored as is.
	 *
	 * @param string[] $path     Keys, e.g. array( 'item_meta', '12' ).
	 * @param string   $fallback Value to use when the POST has none (the form plugin's copy).
	 * @return string
	 */
	protected static function posted( array $path, $fallback = '' ) {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- the form plugin verifies its own nonce before validation runs.
		$v = $_POST;
		foreach ( $path as $key ) {
			if ( ! is_array( $v ) || ! isset( $v[ $key ] ) ) {
				return is_scalar( $fallback ) ? (string) $fallback : '';
			}
			$v = $v[ $key ];
		}
		// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- see above: hashed and checked only.
		return is_string( $v ) ? wp_unslash( $v ) : ( is_scalar( $fallback ) ? (string) $fallback : '' );
	}

	/**
	 * Run the engine for this integration.
	 *
	 * @param string      $form_id Form id.
	 * @param Field[]     $fields  Fields.
	 * @param string|null $token   Token when the form plugin does not post it as its own
	 *                             field; null reads $_POST['formguard_token'].
	 * @return Outcome[] by Field::$key; empty when the form is not protected
	 */
	protected function check( $form_id, array $fields, $token = null ) {
		if ( ! $fields || ! Engine::applies( static::id(), (string) $form_id ) ) {
			return array();
		}
		return Engine::instance()->check( static::id(), (string) $form_id, $fields, $token );
	}
}
