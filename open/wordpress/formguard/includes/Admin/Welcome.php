<?php
/**
 * Welcome screen and the "Switch on free protection" button.
 *
 * FormGuard checks forms through the FormGuard API, so it does nothing until an administrator
 * switches it on with one deliberate click. That click is the consent: nothing is sent
 * before it (nor by it: there is no registration or key), and plugin activation never switches
 * it on. After a single, browser-based plugin activation the activating admin is sent once to
 * the welcome screen
 * (Settings → FormGuard, welcome=1), which lists what will be sent before they decide.
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Admin;

use FormGuard\WP\Options;

defined( 'ABSPATH' ) || exit;

/**
 * Welcome redirect, screen and switch-on button.
 */
class Welcome {

	/**
	 * Hooks.
	 */
	public static function init() {
		add_action( 'admin_init', array( __CLASS__, 'maybe_redirect' ) );
	}

	/**
	 * Welcome screen URL.
	 *
	 * @return string
	 */
	public static function url() {
		return SettingsPage::url( array( 'welcome' => 1 ) );
	}

	/**
	 * Redirect once to the welcome screen after activation: only the admin who activated the
	 * plugin, only in a normal admin page load (not bulk or network activation, not AJAX, not
	 * WP-CLI), and never once FormGuard is switched on. The flag is cleared on the first look.
	 *
	 * @return bool Whether a redirect is due (the redirect itself exits).
	 */
	public static function maybe_redirect() {
		$user = (int) get_option( Options::WELCOME, 0 );
		if ( ! $user ) {
			return false;
		}
		if ( wp_doing_ajax() || ( defined( 'WP_CLI' ) && WP_CLI ) || ( function_exists( 'wp_doing_cron' ) && wp_doing_cron() ) ) {
			return false;
		}
		if ( get_current_user_id() !== $user ) {
			return false; // Leave the flag for the admin who activated the plugin.
		}
		delete_option( Options::WELCOME );
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only: core adds activate-multi after a bulk activation.
		if ( isset( $_GET['activate-multi'] ) || is_network_admin() || Options::connected() || ! current_user_can( 'manage_options' ) ) {
			return false;
		}
		/**
		 * Filters whether to open the welcome screen after activation.
		 *
		 * @param bool $redirect Redirect.
		 */
		if ( ! apply_filters( 'formguard_welcome_redirect', true ) ) {
			return false;
		}
		wp_safe_redirect( self::url() );
		exit;
	}

	/**
	 * The welcome screen (inside Settings → FormGuard, shown while switched off).
	 */
	public static function render() {
		echo '<div class="formguard-welcome" style="max-width:720px">';
		echo '<h2>' . esc_html__( 'Welcome to FormGuard', 'formguard' ) . '</h2>';
		echo '<p>' . esc_html__( 'FormGuard checks the email, phone and web address fields of your forms through the free FormGuard API, and shows visitors a message they can fix. It is free, also for shops and businesses; no account or payment is needed.', 'formguard' ) . '</p>';
		echo '<p><strong>' . esc_html__( 'FormGuard is off until you switch it on.', 'formguard' ) . '</strong> ' . esc_html__( 'Until then it checks no forms and sends nothing anywhere.', 'formguard' ) . '</p>';
		self::disclosure();
		echo '<p>';
		self::button();
		printf( ' &nbsp; <a href="%1$s" class="formguard-not-now">%2$s</a>', esc_url( admin_url( 'plugins.php' ) ), esc_html__( 'Not now', 'formguard' ) );
		echo '</p></div>';
	}

	/**
	 * What is sent, in plain language (readme § External services), with links.
	 */
	public static function disclosure() {
		$domain = Options::site_domain();
		echo '<p><strong>' . esc_html__( 'What is sent to the FormGuard API (api.formguard.org):', 'formguard' ) . '</strong></p><ul class="formguard-disclosure" style="list-style:disc;padding-left:1.5em">';
		echo '<li>' . esc_html(
			sprintf(
				/* translators: %s: this site's domain */
				__( 'When you click the button: nothing about you or your visitors. This site downloads FormGuard\'s public signing keys (then and once a day) and switches the checks on; there is no account and no key. The API recognises this site by its domain (%s).', 'formguard' ),
				$domain
			)
		) . '</li>';
		echo '<li>' . esc_html__( 'When visitors fill in your forms, their browser sends: the domain of the email address and a one-way hash of the address (never the address itself), phone numbers and web addresses typed into the form, the names and types of those fields, the page address and basic browser signals (you can turn the signals off in the settings). Like any web request, it also carries the visitor\'s IP address and browser headers.', 'formguard' ) . '</li>';
		echo '<li>' . esc_html__( 'Never sent: names, message text, passwords and payment fields.', 'formguard' ) . '</li>';
		echo '</ul><p>';
		printf(
			'<a href="%1$s" target="_blank" rel="noopener">%2$s</a> · <a href="%3$s" target="_blank" rel="noopener">%4$s</a> · <a href="%5$s" target="_blank" rel="noopener">%6$s</a>',
			esc_url( 'https://formguard.org/privacy' ),
			esc_html__( 'Privacy policy', 'formguard' ),
			esc_url( 'https://formguard.org/data' ),
			esc_html__( 'What data FormGuard handles', 'formguard' ),
			esc_url( 'https://formguard.org/terms' ),
			esc_html__( 'Terms', 'formguard' )
		);
		echo '</p>';
	}

	/**
	 * The switch-on button: a form posting the nonce-protected formguard_connect action.
	 */
	public static function button() {
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="display:inline">';
		wp_nonce_field( 'formguard_connect' );
		echo '<input type="hidden" name="action" value="formguard_connect">';
		submit_button( __( 'Switch on free protection', 'formguard' ), 'primary', 'formguard-switch-on', false );
		echo '</form>';
	}
}
