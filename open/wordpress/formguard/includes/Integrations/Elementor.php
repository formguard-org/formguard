<?php
/**
 * Elementor Pro forms: email, tel and url fields. Errors go through
 * $ajax_handler->add_error( $field_id, $message ), shown under the field by Elementor.
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Integrations;

use FormGuard\WP\Field;
use FormGuard\WP\Frontend;

defined( 'ABSPATH' ) || exit;

/**
 * Elementor Pro integration.
 */
class Elementor extends Integration {

	/**
	 * Id.
	 *
	 * @return string
	 */
	public static function id() {
		return 'elementor';
	}

	/**
	 * Is Elementor Pro active?
	 *
	 * @return bool
	 */
	public static function available() {
		return defined( 'ELEMENTOR_PRO_VERSION' );
	}

	/**
	 * Hooks.
	 */
	public function register() {
		add_action( 'elementor_pro/forms/validation', array( $this, 'validate' ), 20, 2 );
		add_action( 'elementor/frontend/widget/before_render', array( $this, 'rendered' ) );
	}

	/**
	 * A form widget is rendered: load the browser script.
	 *
	 * @param object $widget Elementor widget.
	 */
	public function rendered( $widget ) {
		if ( is_object( $widget ) && method_exists( $widget, 'get_name' ) && 'form' === $widget->get_name() ) {
			Frontend::need();
		}
	}

	/**
	 * Validate a submission.
	 *
	 * @param object $record       ElementorPro\Modules\Forms\Classes\Form_Record.
	 * @param object $ajax_handler ElementorPro\Modules\Forms\Classes\Ajax_Handler.
	 */
	public function validate( $record, $ajax_handler ) {
		if ( ! is_object( $record ) || ! method_exists( $record, 'get' ) ) {
			return;
		}
		$form_id = '';
		if ( method_exists( $record, 'get_form_settings' ) ) {
			$form_id = (string) $record->get_form_settings( 'id' );
		}
		$list = array();
		foreach ( (array) $record->get( 'fields' ) as $id => $field ) {
			$type = self::protocol_type( $field['type'] ?? '' );
			if ( null === $type ) {
				continue;
			}
			$raw    = $field['raw_value'] ?? ( $field['value'] ?? '' );
			$list[] = new Field( "form_fields[{$id}]", $type, is_string( $raw ) ? $raw : '', (string) $id );
		}
		foreach ( $this->check( $form_id, $list ) as $id => $outcome ) {
			if ( $outcome->blocks() && is_object( $ajax_handler ) && method_exists( $ajax_handler, 'add_error' ) ) {
				$ajax_handler->add_error( $id, esc_html( $outcome->message ) );
			}
		}
	}
}
