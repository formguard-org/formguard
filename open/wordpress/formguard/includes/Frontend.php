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
		if ( ! Options::connected() ) {
			return; // Not connected: no script anywhere.
		}
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'register' ), 5 );
		add_action( 'login_enqueue_scripts', array( __CLASS__, 'register' ), 5 );
		add_filter( 'script_loader_tag', array( __CLASS__, 'referrer_policy' ), 10, 2 );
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
	 * Our script tag gets referrerpolicy="origin": a page address can carry personal data in
	 * its query string (/contact?email=…), and the script's own requests must never pass it on.
	 * (The script also sends its API calls with referrerPolicy "origin".)
	 *
	 * @param string $tag    Script tag HTML.
	 * @param string $handle Script handle.
	 * @return string
	 */
	public static function referrer_policy( $tag, $handle ) {
		if ( self::HANDLE !== $handle || false !== strpos( $tag, 'referrerpolicy=' ) ) {
			return $tag;
		}
		return (string) preg_replace( '/(<script\b[^>]*\bid=(["\'])' . self::HANDLE . '-js\2)/', '$1 referrerpolicy="origin"', $tag, 1 );
	}

	/**
	 * Ask for the script on this page (integrations call this when they render a form).
	 * Works until the footer is printed.
	 */
	public static function need() {
		if ( ! Options::connected() ) {
			return;
		}
		self::$needed = true;
		if ( wp_script_is( self::HANDLE, 'registered' ) ) {
			wp_enqueue_script( self::HANDLE );
		}
	}

	/**
	 * Site rules for the browser script: only those the admin changed from the spec §5
	 * defaults (the script has the same defaults built in), plus allowed phone countries.
	 * Widget names (open/widget/src/config.ts): email.blockTypo/blockParked,
	 * email.blockFree/blockDisposable, phone.blockPremiumRate/blockVoip/allowedCountries,
	 * url.blockUnreachable/blockParked, rules.blockRisky.
	 *
	 * @return object
	 */
	private static function rules() {
		$map   = array(
			'block_typos'        => array( 'email', 'blockTypo' ),
			'block_premium_rate' => array( 'phone', 'blockPremiumRate' ),
			'block_parked'       => array( array( 'email', 'url' ), 'blockParked' ),
			'block_voip'         => array( 'phone', 'blockVoip' ),
			'block_unreachable'  => array( 'url', 'blockUnreachable' ),
		);
		$rules = array();
		foreach ( Options::changed_rules() as $rule => $on ) {
			if ( 'block_risky' === $rule ) {
				$rules['blockRisky'] = $on;
				continue;
			}
			foreach ( (array) $map[ $rule ][0] as $type ) {
				$rules[ $type ][ $map[ $rule ][1] ] = $on;
			}
		}
		$countries = Options::allowed_countries();
		if ( $countries ) {
			// The list only (review H1): never a defaultCountry, which would lock every number
			// to the first country. The API tries each allowed country; the server enforces the
			// list too, from the token's phone country `c` (Engine::site_rules()).
			$rules['phone']['allowedCountries'] = $countries;
		}
		if ( Options::get( 'business_email' ) ) {
			$rules['email']['blockFree'] = true;
		}
		if ( Options::get( 'accept_disposable' ) ) {
			$rules['email']['blockDisposable'] = false;
		}
		return (object) $rules;
	}

	/**
	 * Browser configuration (`window.formguard`).
	 *
	 * @return array
	 */
	public static function config() {
		$locale = function_exists( 'determine_locale' ) ? determine_locale() : get_locale();
		// Send our texts when they are in the visitor's language (English, or this plugin is
		// translated -- the plugin ships the 12 other languages of the visitor messages); then the script loads no language
		// chunk. Otherwise only the admin's custom texts, and the script uses its own built-in
		// translations for the rest. all_visitor() runs first: it loads the translations.
		$messages  = Messages::all_visitor();
		$site_lang = strtolower( substr( (string) $locale, 0, 2 ) );
		$language  = Options::language();
		if ( ( 'en' !== $site_lang && ! is_textdomain_loaded( 'formguard' ) )
			|| ( 'auto' !== $language && $language !== $site_lang ) ) {
			// Our texts would be in another language than the visitor sees: send only the
			// admin's own texts; the script translates the rest itself.
			$messages = Messages::custom();
		}
		$config = array(
			// No site key: the API knows the site by its domain (v2 contract §1).
			'api'       => Options::api_base(),
			'mode'      => Options::effective_mode(),
			// Off: the script sends no browser signals (time zone, screen, languages …) to the API.
			'signals'   => (bool) Options::get( 'signals' ),
			// '' = auto: the page language (<html lang>, the site language), then the visitor's
			// browser languages, then English.
			'lang'      => 'auto' === $language ? '' : $language,
			'messages'  => (object) $messages,
			// Selector mapping, without changing the forms (v2 contract §4).
			'fields'    => (object) Options::field_map(),
			'forms'     => (object) Options::form_skip(),
			'rules'     => self::rules(),
			// The site's allow-list, so the browser does not stop an allowed value either: email
			// domains inline; single values allowed from the log are NOT listed in the page (a
			// hash of an address can be tested offline): the script asks this site's REST
			// route, only for a field it is about to block ('' when no value is allowed).
			'allow'     => array(
				'domains' => Options::allow_domains(),
				'url'     => Report::allowed_url(),
			),
			// Where the script reports a submit it stopped (active mode), so the log on this
			// site shows it: this site's own REST route; nothing goes to the FormGuard API.
			'report'    => Report::url(),
			// Language chunks load from this plugin's own copy, also when an optimiser inlines
			// or moves the script (the script could then not tell where it came from).
			'chunkBase' => plugins_url( 'assets/js/', FORMGUARD_FILE ),
		);
		/**
		 * Filters the browser configuration.
		 *
		 * @param array $config Configuration.
		 */
		return apply_filters( 'formguard_script_config', $config );
	}
}
