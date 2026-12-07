<?php
/**
 * Bootstrap: activation, cron, integrations, admin.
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
	 * Activation: table, timestamps, cron, the one monitor-mode notice.
	 */
	public static function activate() {
		Log::install();
		if ( ! get_option( Options::ACTIVATED_AT ) ) {
			add_option( Options::ACTIVATED_AT, time(), '', false );
			add_option( Options::NOTICE_PENDING, 1, '', false );
		}
		if ( ! wp_next_scheduled( self::CRON ) ) {
			wp_schedule_event( time() + HOUR_IN_SECONDS, 'daily', self::CRON );
		}
	}

	/**
	 * Deactivation: stop the cron. Data stays until uninstall.
	 */
	public static function deactivate() {
		wp_clear_scheduled_hook( self::CRON );
	}

	/**
	 * Runs on plugins_loaded.
	 */
	public static function boot() {
		add_action( self::CRON, array( __CLASS__, 'daily' ) );
		Privacy::init();

		if ( is_admin() ) {
			Admin\SettingsPage::init();
			Admin\LogPage::init();
			Admin\Notice::init();
			add_action( 'admin_init', array( Log::class, 'maybe_install' ) );
		}

		Frontend::init();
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
		if ( '' !== (string) Options::get( 'site_key' ) ) {
			Keys::fetch();
		}
	}
}
