<?php
/**
 * The one admin notice FormGuard ever shows: after activation, explaining monitor mode.
 * Shown only to administrators, only on the Dashboard, Plugins and FormGuard screens, and
 * gone for good once dismissed, once a mode is chosen, or once the monitor period ends.
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Admin;

use FormGuard\WP\Options;

defined( 'ABSPATH' ) || exit;

/**
 * Monitor-mode notice.
 */
class Notice {

	/**
	 * Hooks.
	 */
	public static function init() {
		add_action( 'admin_notices', array( __CLASS__, 'render' ) );
		add_action( 'admin_post_formguard_dismiss', array( __CLASS__, 'dismiss' ) );
	}

	/**
	 * Should the notice show on this screen?
	 *
	 * @return bool
	 */
	private static function due() {
		if ( ! get_option( Options::NOTICE_PENDING ) || ! current_user_can( 'manage_options' ) ) {
			return false;
		}
		if ( 'auto' !== Options::get( 'mode' ) || time() >= Options::monitor_until() ) {
			delete_option( Options::NOTICE_PENDING );
			return false;
		}
		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
		return $screen && in_array( $screen->id, array( 'dashboard', 'plugins', 'settings_page_formguard' ), true );
	}

	/**
	 * Render.
	 */
	public static function render() {
		if ( ! self::due() ) {
			return;
		}
		$until   = wp_date( get_option( 'date_format' ), Options::monitor_until() );
		$dismiss = wp_nonce_url( admin_url( 'admin-post.php?action=formguard_dismiss' ), 'formguard_dismiss' );
		echo '<div class="notice notice-info"><p><strong>' . esc_html__( 'FormGuard is in monitor mode.', 'formguard' ) . '</strong> ';
		echo esc_html(
			sprintf(
				/* translators: %s: date */
				__( 'Until %s it checks email, phone, URL and name fields and logs what it would have blocked, but lets every submission through. After that it starts asking visitors to fix invalid entries. You can review the log and choose the mode at any time.', 'formguard' ),
				$until
			)
		);
		echo '</p><p>';
		printf( '<a class="button button-primary" href="%1$s">%2$s</a> ', esc_url( SettingsPage::url() ), esc_html__( 'Choose mode', 'formguard' ) );
		printf( '<a class="button" href="%1$s">%2$s</a> ', esc_url( SettingsPage::url( array( 'tab' => 'log' ) ) ), esc_html__( 'View log', 'formguard' ) );
		printf( '<a href="%1$s">%2$s</a>', esc_url( $dismiss ), esc_html__( 'Dismiss', 'formguard' ) );
		echo '</p></div>';
	}

	/**
	 * Dismiss for good.
	 */
	public static function dismiss() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You are not allowed to do this.', 'formguard' ), '', array( 'response' => 403 ) );
		}
		check_admin_referer( 'formguard_dismiss' );
		delete_option( Options::NOTICE_PENDING );
		wp_safe_redirect( wp_get_referer() ? wp_get_referer() : admin_url() );
		exit;
	}
}
