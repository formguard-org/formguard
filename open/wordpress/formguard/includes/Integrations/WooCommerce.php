<?php
/**
 * WooCommerce: classic checkout (fields of type email/tel/url, errors with
 * array( 'id' => field key ) so WooCommerce shows them inline at the field), the Checkout
 * block / Store API (error notice; the block has no per-field hook for extensions), and the
 * My Account registration form (woocommerce_registration_errors).
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Integrations;

use FormGuard\WP\Field;
use FormGuard\WP\Frontend;

defined( 'ABSPATH' ) || exit;

/**
 * WooCommerce integration.
 */
class WooCommerce extends Integration {

	/**
	 * Id.
	 *
	 * @return string
	 */
	public static function id() {
		return 'woocommerce';
	}

	/**
	 * Is WooCommerce active?
	 *
	 * @return bool
	 */
	public static function available() {
		return class_exists( 'WooCommerce' );
	}

	/**
	 * Hooks.
	 */
	public function register() {
		add_action( 'woocommerce_after_checkout_validation', array( $this, 'checkout' ), 20, 2 );
		add_filter( 'woocommerce_registration_errors', array( $this, 'registration' ), 20, 3 );
		add_action( 'woocommerce_store_api_checkout_update_order_from_request', array( $this, 'store_api' ), 20, 2 );
		add_action( 'woocommerce_before_checkout_form', array( Frontend::class, 'need' ) );
		add_action( 'woocommerce_register_form_start', array( Frontend::class, 'need' ) );
	}

	/**
	 * Classic checkout.
	 *
	 * @param array     $data   Posted data (sanitised by WooCommerce).
	 * @param \WP_Error $errors Errors.
	 */
	public function checkout( $data, $errors ) {
		if ( ! function_exists( 'WC' ) || ! is_object( WC()->checkout() ) ) {
			return;
		}
		$list = array();
		foreach ( (array) WC()->checkout()->get_checkout_fields() as $group ) {
			foreach ( (array) $group as $key => $def ) {
				$type = self::protocol_type( $def['type'] ?? '' );
				if ( null === $type || ! isset( $data[ $key ] ) || ( $errors instanceof \WP_Error && ( $errors->get_error_data( $key . '_validation' ) || $errors->get_error_data( $key . '_required' ) ) ) ) {
					continue;
				}
				$list[] = new Field( $key, $type, (string) $data[ $key ] );
			}
		}
		foreach ( $this->check( 'checkout', $list ) as $key => $outcome ) {
			if ( $outcome->blocks() && $errors instanceof \WP_Error ) {
				$errors->add( $key . '_formguard', esc_html( $outcome->message ), array( 'id' => $key ) );
			}
		}
	}

	/**
	 * My Account registration.
	 *
	 * @param \WP_Error $errors   Errors.
	 * @param string    $username Username.
	 * @param string    $email    Email.
	 * @return \WP_Error
	 */
	public function registration( $errors, $username, $email ) {
		unset( $username );
		$out = $this->check( 'registration', array( new Field( 'email', 'email', (string) $email ) ) );
		if ( isset( $out['email'] ) && $out['email']->blocks() && $errors instanceof \WP_Error ) {
			$errors->add( 'formguard_email', esc_html( $out['email']->message ) );
		}
		return $errors;
	}

	/**
	 * Checkout block (Store API). No token reaches this JSON request, so fail_mode applies.
	 *
	 * @param \WC_Order        $order   Order.
	 * @param \WP_REST_Request $request Request.
	 * @throws \Automattic\WooCommerce\StoreApi\Exceptions\RouteException When a field blocks.
	 */
	public function store_api( $order, $request ) {
		unset( $request );
		if ( ! is_object( $order ) || ! class_exists( '\Automattic\WooCommerce\StoreApi\Exceptions\RouteException' ) ) {
			return;
		}
		$list = array();
		foreach ( array(
			'billing_email'  => array( 'email', 'get_billing_email' ),
			'billing_phone'  => array( 'phone', 'get_billing_phone' ),
			'shipping_phone' => array( 'phone', 'get_shipping_phone' ),
		) as $key => $spec ) {
			if ( method_exists( $order, $spec[1] ) ) {
				$list[] = new Field( $key, $spec[0], (string) $order->{$spec[1]}() );
			}
		}
		foreach ( $this->check( 'checkout-block', $list ) as $outcome ) {
			if ( $outcome->blocks() ) {
				throw new \Automattic\WooCommerce\StoreApi\Exceptions\RouteException( 'formguard_invalid_field', esc_html( $outcome->message ), 400 );
			}
		}
	}
}
