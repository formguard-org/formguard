<?php
/**
 * FormGuard shows at most one admin notice at a time, only to administrators:
 *
 * - Switched off: "Switch on free protection", only on the Dashboard and Plugins screens,
 *   dismissible for 7 days (the settings page itself says FormGuard is off).
 * - After it is first switched on: monitor mode explained, on the Dashboard, Plugins and
 *   FormGuard screens, gone for good once dismissed, once a mode is chosen, or once the
 *   monitor period ends.
 * - The day the monitor period ends: "FormGuard is now active", on the same screens, gone
 *   for good once dismissed or a mode is chosen, and after 7 days on its own.
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Admin;

use FormGuard\WP\Options;

defined( 'ABSPATH' ) || exit;

/**
 * Switch-on, monitor-mode and now-active notices.
 */
class Notice {

	/**
	 * Hooks.
	 */
	public static function init() {
		add_action( 'admin_notices', array( __CLASS__, 'render' ) );
		add_action( 'admin_post_formguard_dismiss', array( __CLASS__, 'dismiss' ) );
		add_action( 'admin_post_formguard_dismiss_active', array( __CLASS__, 'dismiss_active' ) );
		add_action( 'admin_post_formguard_snooze', array( __CLASS__, 'snooze' ) );
	}

	/**
	 * Current admin screen id, or ''.
	 *
	 * @return string
	 */
	private static function screen_id() {
		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
		return $screen ? (string) $screen->id : '';
	}

	/**
	 * Should the connect notice show on this screen?
	 *
	 * @return bool
	 */
	public static function connect_due() {
		if ( Options::connected() || ! current_user_can( 'manage_options' ) ) {
			return false;
		}
		if ( (int) get_option( Options::CONNECT_SNOOZE, 0 ) > time() ) {
			return false;
		}
		return in_array( self::screen_id(), array( 'dashboard', 'plugins' ), true );
	}

	/**
	 * Should the notice show on this screen?
	 *
	 * @return bool
	 */
	private static function due() {
		if ( ! Options::connected() || ! get_option( Options::NOTICE_PENDING ) || ! current_user_can( 'manage_options' ) ) {
			return false;
		}
		if ( 'auto' !== Options::get( 'mode' ) || time() >= Options::monitor_until() ) {
			delete_option( Options::NOTICE_PENDING );
			return false;
		}
		return in_array( self::screen_id(), array( 'dashboard', 'plugins', 'settings_page_formguard' ), true );
	}

	/**
	 * Should the "now active" notice show on this screen? Only in automatic mode, from the
	 * end of the monitor period for 7 days, until dismissed.
	 *
	 * @return bool
	 */
	private static function active_due() {
		if ( ! Options::connected() || ! get_option( Options::ACTIVE_NOTICE ) || ! current_user_can( 'manage_options' ) ) {
			return false;
		}
		$ended = Options::monitor_until();
		if ( 'auto' !== Options::get( 'mode' ) || time() >= $ended + Options::MONITOR_DAYS * DAY_IN_SECONDS ) {
			delete_option( Options::ACTIVE_NOTICE );
			return false;
		}
		return time() >= $ended && in_array( self::screen_id(), array( 'dashboard', 'plugins', 'settings_page_formguard' ), true );
	}

	/**
	 * Render.
	 */
	public static function render() {
		if ( self::connect_due() ) {
			self::render_connect();
			return;
		}
		if ( self::active_due() ) {
			self::render_active();
			return;
		}
		if ( ! self::due() ) {
			return;
		}
		$until   = wp_date( get_option( 'date_format' ), Options::monitor_until() );
		$dismiss = wp_nonce_url( admin_url( 'admin-post.php?action=formguard_dismiss' ), 'formguard_dismiss' );
		echo '<div class="notice notice-info"><p><strong>' . esc_html__( 'FormGuard is in monitor mode.', 'formguard' ) . '</strong> ';
		echo esc_html(
			sprintf(
				/* translators: %s: date */
				__( 'Until %s it checks email, phone and web address fields, logs what it would have blocked, and lets every submission through. After that it starts asking visitors to fix invalid entries. You can review the log and choose the mode at any time.', 'formguard' ),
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
	 * The day the monitor period ends: FormGuard now asks visitors to fix invalid entries.
	 */
	private static function render_active() {
		$dismiss = wp_nonce_url( admin_url( 'admin-post.php?action=formguard_dismiss_active' ), 'formguard_dismiss_active' );
		echo '<div class="notice notice-info formguard-active-notice"><p><strong>' . esc_html__( 'FormGuard is now active.', 'formguard' ) . '</strong> ';
		echo esc_html__( 'The monitor period has ended: visitors are now asked to fix invalid entries before the form is sent. Every decision is in the log.', 'formguard' );
		echo '</p><p>';
		printf( '<a class="button" href="%1$s">%2$s</a> ', esc_url( SettingsPage::url( array( 'tab' => 'log' ) ) ), esc_html__( 'View log', 'formguard' ) );
		printf( '<a href="%1$s">%2$s</a>', esc_url( $dismiss ), esc_html__( 'Dismiss', 'formguard' ) );
		echo '</p></div>';
	}

	/**
	 * The switch-on notice: what FormGuard needs, what is sent, the button, "Dismiss for 7 days".
	 */
	private static function render_connect() {
		$snooze = wp_nonce_url( admin_url( 'admin-post.php?action=formguard_snooze' ), 'formguard_snooze' );
		echo '<div class="notice notice-info formguard-connect-notice"><p><strong>' . esc_html__( 'FormGuard is off until you switch it on.', 'formguard' ) . '</strong> ';
		echo esc_html__( 'It checks your forms\' email, phone and web address fields through the free FormGuard API. Nothing is sent until you click the button; after that, visitors\' browsers send the email domain and a one-way hash of the address (never the address itself), phone numbers, web addresses, the page address, the visitor\'s IP address and basic browser information.', 'formguard' ) . ' ';
		printf( '<a href="%1$s">%2$s</a>', esc_url( Welcome::url() ), esc_html__( 'Details', 'formguard' ) );
		echo '</p><p>';
		Welcome::button();
		printf( ' &nbsp; <a href="%1$s">%2$s</a>', esc_url( $snooze ), esc_html__( 'Dismiss for 7 days', 'formguard' ) );
		echo '</p></div>';
	}

	/**
	 * Hide the connect notice for 7 days.
	 */
	public static function snooze() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You are not allowed to do this.', 'formguard' ), '', array( 'response' => 403 ) );
		}
		check_admin_referer( 'formguard_snooze' );
		update_option( Options::CONNECT_SNOOZE, time() + 7 * DAY_IN_SECONDS, false );
		wp_safe_redirect( wp_get_referer() ? wp_get_referer() : admin_url() );
		exit;
	}

	/**
	 * Dismiss the "now active" notice for good.
	 */
	public static function dismiss_active() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You are not allowed to do this.', 'formguard' ), '', array( 'response' => 403 ) );
		}
		check_admin_referer( 'formguard_dismiss_active' );
		delete_option( Options::ACTIVE_NOTICE );
		wp_safe_redirect( wp_get_referer() ? wp_get_referer() : admin_url() );
		exit;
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
