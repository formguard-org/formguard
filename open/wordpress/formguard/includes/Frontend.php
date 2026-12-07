<?php
/**
 * Front end: registers the bundled browser script and enqueues it only when a supported
 * form is rendered (or everywhere, if the admin chose that). The script is shipped in this
 * plugin's own assets/js directory; nothing is loaded from a third-party host.
 *
 * @package FormGuard
 */

namespace FormGuard\WP;

defined( 'ABSPATH' ) || exit;

/**
 * Script loading and configuration.
 */
class Frontend {

	const HANDLE = 'formguard';

	/**
	 * Has the script been requested on this page?
	 *
	 * @var bool
	 */
	private static $needed = false;

	/**
	 * Register hooks.
	 */
	public static function init() {
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'register' ), 5 );
		add_action( 'login_enqueue_scripts', array( __CLASS__, 'register' ), 5 );
		if ( Options::get( 'load_everywhere' ) ) {
			add_action( 'wp_enqueue_scripts', array( __CLASS__, 'need' ), 20 );
		}
	}

	/**
	 * Register the script and its configuration.
	 */
	public static function register() {
		$args = array(
			'in_footer' => true,
			'strategy'  => 'defer',
		);
		wp_register_script( self::HANDLE, plugins_url( 'assets/js/formguard.min.js', FORMGUARD_FILE ), array(), FORMGUARD_VERSION, $args );
		wp_add_inline_script( self::HANDLE, 'window.formguard = ' . wp_json_encode( self::config() ) . ';', 'before' );
		if ( self::$needed ) {
			wp_enqueue_script( self::HANDLE );
		}
	}

	/**
	 * Ask for the script on this page (integrations call this when they render a form).
	 * Works until the footer is printed.
	 */
	public static function need() {
		self::$needed = true;
		if ( wp_script_is( self::HANDLE, 'registered' ) ) {
			wp_enqueue_script( self::HANDLE );
		}
	}

	/**
	 * Browser configuration (`window.formguard`).
	 *
	 * @return array
	 */
	public static function config() {
		$locale = function_exists( 'determine_locale' ) ? determine_locale() : get_locale();
		// Send our texts when they are in the visitor's language (English, or this plugin is
		// translated -- the plugin ships nl, de, fr and es); then the script loads no language
		// chunk. Otherwise only the admin's custom texts, and the script uses its own built-in
		// translations for the rest. all_visitor() runs first: it loads the translations.
		$messages = Messages::all_visitor();
		if ( 0 !== strncmp( (string) $locale, 'en', 2 ) && ! is_textdomain_loaded( 'formguard' ) ) {
			$messages = Messages::custom();
		}
		$config = array(
			'siteKey'  => (string) Options::get( 'site_key' ),
			// Without a site key the script runs its local checks only and calls no API.
			'api'      => '' === (string) Options::get( 'site_key' ) ? '' : Options::api_base(),
			'mode'     => Options::effective_mode(),
			// Off: the script sends no browser signals (time zone, screen, languages …) to the API.
			'signals'  => (bool) Options::get( 'signals' ),
			'lang'     => strtolower( substr( (string) $locale, 0, 2 ) ),
			'messages' => (object) $messages,
			'rules'    => array(
				'email' => array(
					'blockDisposable' => (bool) Options::get( 'block_disposable' ),
					'blockRole'       => (bool) Options::get( 'block_role' ),
					'blockFree'       => (bool) Options::get( 'block_free' ),
					'blockTypo'       => (bool) Options::get( 'block_typos' ),
				),
				'phone' => array(
					'allowedCountries' => Options::allowed_countries(),
					'blockVoip'        => (bool) Options::get( 'block_voip' ),
				),
				// The same name rules as the server-side check (Engine::check_name()).
				'name'  => array(
					'blockUrl'       => (bool) Options::get( 'block_name_url' ),
					'blockProfanity' => (bool) Options::get( 'block_name_risky' ),
					'blockGibberish' => (bool) Options::get( 'block_name_risky' ),
					'blockTooShort'  => (bool) Options::get( 'block_name_risky' ),
				),
			),
		);
		/**
		 * Filters the browser configuration.
		 *
		 * @param array $config Configuration.
		 */
		return apply_filters( 'formguard_script_config', $config );
	}
}
