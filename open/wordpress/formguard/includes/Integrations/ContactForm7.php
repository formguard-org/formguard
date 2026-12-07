<?php
/**
 * Contact Form 7: email, tel and url tags. Errors appear as CF7's own inline tip under
 * the field (WPCF7_Validation::invalidate).
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Integrations;

use FormGuard\WP\Field;
use FormGuard\WP\Frontend;
use FormGuard\WP\Options;

defined( 'ABSPATH' ) || exit;

/**
 * Contact Form 7 integration.
 */
class ContactForm7 extends Integration {

	/**
	 * Id.
	 *
	 * @return string
	 */
	public static function id() {
		return 'cf7';
	}

	/**
	 * Is CF7 active?
	 *
	 * @return bool
	 */
	public static function available() {
		return defined( 'WPCF7_VERSION' ) || class_exists( 'WPCF7_ContactForm' );
	}

	/**
	 * Hooks.
	 */
	public function register() {
		foreach ( array( 'email', 'email*', 'tel', 'tel*', 'url', 'url*' ) as $tag ) {
			add_filter( "wpcf7_validate_{$tag}", array( $this, 'validate' ), 20, 2 );
		}
		add_filter( 'wpcf7_form_additional_atts', array( $this, 'form_atts' ) );
		add_action( 'wpcf7_contact_form', array( $this, 'rendered' ) );
	}

	/**
	 * Current form id.
	 *
	 * @return string
	 */
	private static function form_id() {
		$form = class_exists( 'WPCF7_ContactForm' ) ? \WPCF7_ContactForm::get_current() : null;
		return $form ? (string) $form->id() : '';
	}

	/**
	 * A form is being rendered: load the browser script.
	 */
	public function rendered() {
		if ( ! Options::form_excluded( self::id(), self::form_id() ) ) {
			Frontend::need();
		}
	}

	/**
	 * Mark opted-out forms so the browser script skips them too.
	 *
	 * @param array $atts Attributes.
	 * @return array
	 */
	public function form_atts( $atts ) {
		if ( Options::form_excluded( self::id(), self::form_id() ) ) {
			$atts['data-formguard'] = 'off';
		}
		return $atts;
	}

	/**
	 * Validate one tag.
	 *
	 * @param \WPCF7_Validation $result Result.
	 * @param \WPCF7_FormTag    $tag    Tag.
	 * @return \WPCF7_Validation
	 */
	public function validate( $result, $tag ) {
		$name = isset( $tag->name ) ? (string) $tag->name : '';
		$type = self::protocol_type( isset( $tag->basetype ) ? $tag->basetype : '' );
		if ( '' === $name || null === $type ) {
			return $result;
		}
		if ( is_object( $result ) && method_exists( $result, 'is_valid' ) && ! $result->is_valid( $name ) ) {
			return $result; // CF7 already reported a problem (required, its own format check).
		}
		// The raw value is needed: the token binds a hash of exactly what was typed (protocol
		// v1 §3). It is only hashed, checked and masked, never output or stored as is.
		// phpcs:ignore WordPress.Security.NonceVerification.Missing, WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- see above; CF7 handles its nonce.
		$value = isset( $_POST[ $name ] ) && is_string( $_POST[ $name ] ) ? wp_unslash( $_POST[ $name ] ) : '';
		$out   = $this->check( self::form_id(), array( new Field( $name, $type, $value ) ) );
		if ( isset( $out[ $name ] ) && $out[ $name ]->blocks() ) {
			$result->invalidate( $tag, $out[ $name ]->message );
		}
		return $result;
	}
}
