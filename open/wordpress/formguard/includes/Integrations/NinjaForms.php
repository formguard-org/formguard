<?php
/**
 * Ninja Forms: email and phone fields (Ninja Forms has no URL field type), and first/last
 * name fields (local name checks). Errors are set
 * in `ninja_forms_submit_data` as $form_data['errors']['fields'][ field id ], which Ninja
 * Forms returns as that field's error and shows under it (NF_AJAX_Controllers_Submission,
 * Ninja Forms 3.x).
 *
 * Ninja Forms submits a JSON copy of its own field models, not the <form>, so the token the
 * browser script puts into the form is copied into the submission's `extra` data by a small
 * script attached to Ninja Forms' own front-end script.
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
 * Ninja Forms integration.
 */
class NinjaForms extends Integration {

	/**
	 * Ninja Forms field type => protocol type.
	 *
	 * @var string[]
	 */
	const TYPES = array(
		'email'     => 'email',
		'phone'     => 'phone',
		'firstname' => 'name',
		'lastname'  => 'name',
	);

	/**
	 * Opted-out form ids rendered on this page.
	 *
	 * @var string[]
	 */
	private $excluded = array();

	/**
	 * Id.
	 *
	 * @return string
	 */
	public static function id() {
		return 'ninjaforms';
	}

	/**
	 * Is Ninja Forms active?
	 *
	 * @return bool
	 */
	public static function available() {
		return function_exists( 'Ninja_Forms' );
	}

	/**
	 * Hooks.
	 */
	public function register() {
		add_filter( 'ninja_forms_submit_data', array( $this, 'validate' ), 20, 1 );
		add_action( 'ninja_forms_before_form_display', array( $this, 'rendered' ), 10, 1 );
		add_action( 'ninja_forms_enqueue_scripts', array( $this, 'enqueue' ), 10, 1 );
	}

	/**
	 * A form is rendered: load the browser script.
	 *
	 * @param int $form_id Form id.
	 */
	public function rendered( $form_id ) {
		if ( Options::form_excluded( self::id(), (string) $form_id ) ) {
			$this->excluded[] = (string) absint( $form_id );
		} else {
			Frontend::need();
		}
	}

	/**
	 * Attach the token bridge (and the opt-out marker) to Ninja Forms' front-end script.
	 *
	 * @param array $args Array( 'form_id' => id ).
	 */
	public function enqueue( $args = array() ) {
		unset( $args );
		if ( function_exists( 'wp_add_inline_script' ) ) {
			wp_add_inline_script( 'nf-front-end', self::bridge_js( $this->excluded ), 'after' );
		}
	}

	/**
	 * The bridge script: copies the form's formguard_token into the submission's extra data
	 * just before Ninja Forms submits, and marks opted-out forms with data-formguard="off".
	 *
	 * @param string[] $excluded Opted-out form ids.
	 * @return string
	 */
	public static function bridge_js( array $excluded ) {
		return '(function(ex){var w=window;w.formguardNfOff=(w.formguardNfOff||[]).concat(ex);if(w.formguardNf)return;w.formguardNf=1;'
			. 'function c(id){return document.getElementById("nf-form-"+id+"-cont");}'
			. 'function go(){if(typeof nfRadio==="undefined")return;'
			. 'nfRadio.channel("forms").on("before:submit",function(m){var e=c(m.get("id")),'
			. 'i=e&&e.querySelector("input[name=formguard_token]"),x=m.get("extra")||{};'
			. 'if(i&&i.value){x.formguard_token=i.value;}else{delete x.formguard_token;}m.set("extra",x);});'
			. 'nfRadio.channel("form").on("render:view",function(v){var id=v&&v.model&&v.model.get("id"),'
			. 'f=id&&w.formguardNfOff.indexOf(String(id))>=0&&c(id);f=f&&f.querySelector("form");if(f)f.setAttribute("data-formguard","off");});}'
			. 'if(typeof nfRadio!=="undefined"){go();}else{document.addEventListener("DOMContentLoaded",go);}'
			. '})(' . wp_json_encode( array_values( array_unique( $excluded ) ) ) . ');';
	}

	/**
	 * Validate a submission.
	 *
	 * @param array $form_data Array( id, fields => array( id => array( id, value, key ) ), extra, … ).
	 * @return array
	 */
	public function validate( $form_data ) {
		if ( ! is_array( $form_data ) || ! isset( $form_data['id'], $form_data['fields'] ) || ! is_array( $form_data['fields'] ) ) {
			return $form_data;
		}
		$form_id = (string) $form_data['id'];
		$defs    = self::field_defs( $form_id );
		$list    = array();
		foreach ( $form_data['fields'] as $fid => $sub ) {
			$def  = $defs[ (string) $fid ] ?? null;
			$type = $def ? ( self::TYPES[ $def['type'] ] ?? null ) : null;
			if ( null === $type || ! is_array( $sub ) || ! is_scalar( $sub['value'] ?? null ) || ! empty( $form_data['errors']['fields'][ $fid ] ) ) {
				continue;
			}
			// The input's name attribute, as Ninja Forms' templates render it.
			$name   = '' !== $def['name'] ? $def['name'] : 'nf-field-' . $fid . '-' . $def['type'];
			$list[] = new Field( $name, $type, (string) $sub['value'], (string) $fid );
		}
		$token = Engine::clean_token( $form_data['extra']['formguard_token'] ?? '' );
		foreach ( $this->check( $form_id, $list, $token ) as $fid => $outcome ) {
			if ( $outcome->blocks() ) {
				$form_data['errors']['fields'][ $fid ] = esc_html( $outcome->message );
			}
		}
		return $form_data;
	}

	/**
	 * Field types and name attributes of a form, from Ninja Forms' own field models.
	 *
	 * @param string $form_id Form id.
	 * @return array id => array( type, name )
	 */
	private static function field_defs( $form_id ) {
		$out = array();
		if ( ! function_exists( 'Ninja_Forms' ) || ! is_numeric( $form_id ) ) {
			return $out;
		}
		$form = Ninja_Forms()->form( (int) $form_id );
		foreach ( (array) ( is_object( $form ) && method_exists( $form, 'get_fields' ) ? $form->get_fields() : array() ) as $field ) {
			if ( ! is_object( $field ) || ! method_exists( $field, 'get_setting' ) ) {
				continue;
			}
			$id         = method_exists( $field, 'get_id' ) ? (string) $field->get_id() : '';
			$out[ $id ] = array(
				'type' => strtolower( (string) $field->get_setting( 'type' ) ),
				'name' => (string) $field->get_setting( 'custom_name_attribute' ),
			);
		}
		return $out;
	}
}
