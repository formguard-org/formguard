<?php
/**
 * Bootstrap: activation, cron, integrations, admin. Form checks run only once an
 * administrator has switched FormGuard on (the "Switch on free protection" click).
 *
 * @package FormGuard
 */

namespace FormGuard\WP;

defined( 'ABSPATH' ) || exit;

/**
 * Plugin wiring.
 */
class Plugin {

	const CRON = 'formguard_daily';

	/**
	 * Integration classes. Add a form plugin by adding one class here.
	 *
	 * @var string[]
	 */
	const INTEGRATIONS = array(
		Integrations\ContactForm7::class,
		Integrations\WPForms::class,
		Integrations\Elementor::class,
		Integrations\GravityForms::class,
		Integrations\FluentForms::class,
		Integrations\Forminator::class,
		Integrations\NinjaForms::class,
		Integrations\Formidable::class,
		Integrations\WooCommerce::class,
		Integrations\Comments::class,
		Integrations\Registration::class,
	);

	/**
	 * Activation: table, timestamp, cron, and the one-time redirect to the welcome screen.
	 * Nothing is sent anywhere here: connecting to the API needs the admin's click.
	 *
	 * @param bool $network_wide Network activation (multisite).
	 */
	public static function activate( $network_wide = false ) {
		Log::install();
		if ( ! get_option( Options::ACTIVATED_AT ) ) {
			add_option( Options::ACTIVATED_AT, time(), '', false );
		}
		if ( ! wp_next_scheduled( self::CRON ) ) {
			wp_schedule_event( time() + HOUR_IN_SECONDS, 'daily', self::CRON );
		}
		self::flag_welcome( $network_wide );
	}

	/**
	 * Remember who activated the plugin, so that admin (and only them) is sent once to the
	 * welcome screen. Not for bulk, network or WP-CLI activation, nor once connected.
	 *
	 * @param bool $network_wide Network activation.
	 */
	public static function flag_welcome( $network_wide = false ) {
		if ( self::single_admin_activation( $network_wide ) && ! Options::connected() ) {
			update_option( Options::WELCOME, (int) get_current_user_id(), false );
		}
	}

	/**
	 * Was the plugin activated on its own by a logged-in admin in the browser (not in bulk,
	 * not network-wide, not through WP-CLI)? Only then does the welcome screen open.
	 *
	 * @param bool $network_wide Network activation.
	 * @return bool
	 */
	public static function single_admin_activation( $network_wide ) {
		if ( $network_wide || ( defined( 'WP_CLI' ) && WP_CLI ) || wp_doing_ajax() || ! get_current_user_id() ) {
			return false;
		}
		// phpcs:ignore WordPress.Security.NonceVerification -- read-only check of the core bulk action; core verified its nonce.
		$action = isset( $_REQUEST['action'] ) ? sanitize_key( wp_unslash( $_REQUEST['action'] ) ) : '';
		// phpcs:ignore WordPress.Security.NonceVerification -- as above.
		$action2 = isset( $_REQUEST['action2'] ) ? sanitize_key( wp_unslash( $_REQUEST['action2'] ) ) : '';
		return 'activate-selected' !== $action && 'activate-selected' !== $action2;
	}

	/**
	 * Deactivation: stop the cron. Data stays until uninstall.
	 */
	public static function deactivate() {
		wp_clear_scheduled_hook( self::CRON );
		wp_clear_scheduled_hook( Keys::REFRESH_HOOK );
	}

	/**
	 * Runs on plugins_loaded.
	 */
	public static function boot() {
		add_action( self::CRON, array( __CLASS__, 'daily' ) );
		add_action( Keys::REFRESH_HOOK, array( Keys::class, 'refresh' ) );
		Privacy::init();

		if ( is_admin() ) {
			Admin\SettingsPage::init();
			Admin\LogPage::init();
			Admin\Notice::init();
			Admin\Welcome::init();
			add_action( 'admin_init', array( Log::class, 'maybe_install' ) );
		}

		Frontend::init();
		Report::init();
		add_action( 'init', array( __CLASS__, 'textdomain' ), 1 );
		add_action( 'init', array( __CLASS__, 'integrations' ), 20 );
	}

	/**
	 * Bundled translations of the visitor messages (languages/, generated from
	 * open/spec/messages.json), unless a wordpress.org language pack is installed. Regional
	 * variants without their own file use the base language (de_AT -> de_DE, nl_BE -> nl_NL).
	 */
	public static function textdomain() {
		$locale = determine_locale();
		if ( 0 === strncmp( $locale, 'en', 2 ) || is_readable( WP_LANG_DIR . '/plugins/formguard-' . $locale . '.mo' ) ) {
			return;
		}
		$file = FORMGUARD_DIR . 'languages/formguard-' . $locale . '.mo';
		$base = array(
			'nl' => 'nl_NL',
			'de' => 'de_DE',
			'fr' => 'fr_FR',
			'es' => 'es_ES',
			'it' => 'it_IT',
			'pt' => 'pt_PT', // pt_BR and other variants use the one bundled Portuguese set.
			'pl' => 'pl_PL',
			'sv' => 'sv_SE',
			'da' => 'da_DK',
			'nb' => 'nb_NO',
			'nn' => 'nb_NO',
			'fi' => 'fi',
			'cs' => 'cs_CZ',
		);
		$lang = strtolower( substr( $locale, 0, 2 ) );
		if ( ! is_readable( $file ) && isset( $base[ $lang ] ) ) {
			$file = FORMGUARD_DIR . 'languages/formguard-' . $base[ $lang ] . '.mo';
		}
		if ( is_readable( $file ) ) {
			load_textdomain( 'formguard', $file, $locale );
		}
	}

	/**
	 * Register available integrations (after form plugins have loaded).
	 */
	public static function integrations() {
		/**
		 * Filters the integration classes.
		 *
		 * @param string[] $classes Classes extending FormGuard\WP\Integrations\Integration.
		 */
		if ( ! Options::connected() ) {
			return; // Switched off: FormGuard checks no form at all.
		}
		$classes = (array) apply_filters( 'formguard_integrations', self::INTEGRATIONS );
		foreach ( $classes as $class ) {
			if ( ! is_string( $class ) || ! class_exists( $class ) || ! is_subclass_of( $class, Integrations\Integration::class ) ) {
				continue;
			}
			if ( $class::available() && Options::integration_enabled( $class::id() ) ) {
				( new $class() )->register();
			}
		}
	}

	/**
	 * Daily cron: prune the log and refresh the public keys.
	 */
	public static function daily() {
		Log::prune();
		if ( Options::connected() ) {
			Keys::fetch();
		}
	}
}
