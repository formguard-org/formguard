<?php
/**
 * Settings → FormGuard. Settings API for the options; admin-post actions (nonce +
 * manage_options) for switching FormGuard on and off and allow-list maintenance. While it is
 * switched off the page says so and offers the switch-on button (FormGuard checks nothing then).
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Admin;

use FormGuard\WP\Keys;
use FormGuard\WP\Log;
use FormGuard\WP\Messages;
use FormGuard\WP\Options;

defined( 'ABSPATH' ) || exit;

/**
 * Settings screen.
 */
class SettingsPage {

	const SLUG  = 'formguard';
	const GROUP = 'formguard';

	/**
	 * Hooks.
	 */
	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_init', array( __CLASS__, 'register' ) );
		add_action( 'admin_post_formguard_connect', array( __CLASS__, 'connect' ) );
		add_action( 'admin_post_formguard_disconnect', array( __CLASS__, 'disconnect' ) );
		add_action( 'admin_post_formguard_clear_hashes', array( __CLASS__, 'clear_hashes' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( FORMGUARD_FILE ), array( __CLASS__, 'action_links' ) );
	}

	/**
	 * Menu entry.
	 */
	public static function menu() {
		add_options_page( __( 'FormGuard', 'formguard' ), __( 'FormGuard', 'formguard' ), 'manage_options', self::SLUG, array( __CLASS__, 'render' ) );
	}

	/**
	 * "Settings" link on the Plugins screen.
	 *
	 * @param array $links Links.
	 * @return array
	 */
	public static function action_links( $links ) {
		array_unshift( $links, '<a href="' . esc_url( self::url() ) . '">' . esc_html__( 'Settings', 'formguard' ) . '</a>' );
		return $links;
	}

	/**
	 * Settings page URL.
	 *
	 * @param array $args Extra query args.
	 * @return string
	 */
	public static function url( array $args = array() ) {
		return add_query_arg( array_merge( array( 'page' => self::SLUG ), $args ), admin_url( 'options-general.php' ) );
	}

	/**
	 * Register the setting.
	 */
	public static function register() {
		register_setting(
			self::GROUP,
			Options::KEY,
			array(
				'type'              => 'array',
				'sanitize_callback' => array( self::class, 'sanitize' ),
				'default'           => Options::defaults(),
			)
		);
	}

	/**
	 * Sanitize and react to an explicit mode choice (ends the monitor notice).
	 *
	 * @param mixed $input Input.
	 * @return array
	 */
	public static function sanitize( $input ) {
		$out = Options::sanitize( $input );
		if ( 'auto' !== $out['mode'] ) {
			delete_option( Options::NOTICE_PENDING );
			delete_option( Options::ACTIVE_NOTICE );
		}
		return $out;
	}

	/**
	 * Render the page (tabs: settings, log).
	 */
	public static function render() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only tab switch.
		$tab = isset( $_GET['tab'] ) && 'log' === $_GET['tab'] ? 'log' : 'settings';
		echo '<div class="wrap"><h1>' . esc_html__( 'FormGuard', 'formguard' ) . '</h1>';
		echo '<nav class="nav-tab-wrapper">';
		printf( '<a href="%s" class="nav-tab %s">%s</a>', esc_url( self::url() ), 'settings' === $tab ? 'nav-tab-active' : '', esc_html__( 'Settings', 'formguard' ) );
		printf( '<a href="%s" class="nav-tab %s">%s</a>', esc_url( self::url( array( 'tab' => 'log' ) ) ), 'log' === $tab ? 'nav-tab-active' : '', esc_html__( 'Log', 'formguard' ) );
		echo '</nav>';
		self::flash();
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only screen switch.
		if ( isset( $_GET['welcome'] ) && ! Options::connected() ) {
			Welcome::render();
		} elseif ( 'log' === $tab ) {
			LogPage::render();
		} else {
			self::render_settings();
		}
		echo '</div>';
	}

	/**
	 * Show the result of an admin-post action.
	 */
	private static function flash() {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- display-only message code.
		$code     = isset( $_GET['fg_msg'] ) ? sanitize_key( wp_unslash( $_GET['fg_msg'] ) ) : '';
		$messages = array(
			'connected'    => array( 'success', self::switched_on_text() ),
			'disconnected' => array( 'success', __( 'Switched off. FormGuard no longer checks your forms and sends nothing to the API.', 'formguard' ) ),
			'cleared'      => array( 'success', __( 'Allowed values cleared.', 'formguard' ) ),
			'allowed'      => array( 'success', __( 'Added to the allow-list. This value will no longer be blocked.', 'formguard' ) ),
			'keys_failed'  => array( 'error', self::keys_failed_text() ),
		);
		if ( isset( $messages[ $code ] ) && $messages[ $code ][1] ) {
			printf( '<div class="notice notice-%1$s"><p>%2$s</p></div>', esc_attr( $messages[ $code ][0] ), esc_html( $messages[ $code ][1] ) );
		}
	}

	/**
	 * The message after the switch-on click when the verification keys could not be downloaded.
	 *
	 * @return string
	 */
	public static function keys_failed_text() {
		return __( 'FormGuard is switched on, but the verification keys could not be downloaded from the FormGuard API. Until they are, your server cannot verify any result and accepts every submission without a check. FormGuard tries again in the background; reload this page later to see the status.', 'formguard' );
	}

	/**
	 * The message after the switch-on click: what happens now, given the mode.
	 *
	 * @return string
	 */
	public static function switched_on_text() {
		if ( 'monitor' !== Options::effective_mode() ) {
			return __( 'Switched on. FormGuard now asks visitors to fix invalid entries before the form is sent.', 'formguard' );
		}
		if ( 'auto' !== Options::get( 'mode' ) ) {
			return __( 'Switched on. FormGuard only logs what it would block (monitor mode) and lets every submission through.', 'formguard' );
		}
		return sprintf(
			/* translators: %s: date */
			__( 'Switched on. Until %s FormGuard only logs what it would block; from then on, visitors are asked to fix invalid entries.', 'formguard' ),
			wp_date( get_option( 'date_format' ), Options::monitor_until() )
		);
	}

	/**
	 * The settings form.
	 */
	private static function render_settings() {
		$o    = Options::all();
		$name = Options::KEY;
		self::render_connection();

		echo '<form method="post" action="options.php">';
		settings_fields( self::GROUP );

		echo '<h2>' . esc_html__( 'Mode', 'formguard' ) . '</h2><table class="form-table" role="presentation">';
		echo '<tr><th scope="row">' . esc_html__( 'Blocking', 'formguard' ) . '</th><td><fieldset>';
		$until = wp_date( get_option( 'date_format' ), Options::monitor_until() );
		$modes = array(
			/* translators: %s: date */
			'auto'    => sprintf( __( 'Monitor until %s, then block (default)', 'formguard' ), $until ),
			'monitor' => __( 'Monitor only: never block, log what would have been blocked', 'formguard' ),
			'active'  => __( 'Active: show the visitor a message they can fix, and stop the submission until it is fixed', 'formguard' ),
		);
		foreach ( $modes as $value => $label ) {
			printf( '<label><input type="radio" name="%1$s[mode]" value="%2$s" %3$s> %4$s</label><br>', esc_attr( $name ), esc_attr( $value ), checked( $o['mode'], $value, false ), esc_html( $label ) );
		}
		echo '<p class="description">' . esc_html(
			sprintf(
				/* translators: %s: monitor or active */
				__( 'Right now FormGuard is: %s.', 'formguard' ),
				'monitor' === Options::effective_mode() ? __( 'monitoring', 'formguard' ) : __( 'active', 'formguard' )
			)
		) . '</p></fieldset></td></tr>';

		echo '<tr><th scope="row">' . esc_html__( 'If the API cannot be reached', 'formguard' ) . '</th><td><p class="description">' . esc_html__( 'Submissions are accepted without a check: FormGuard never stops a form because of its own outage.', 'formguard' ) . ' ' . esc_html__( 'This does not hold if you switch on the strict setting below.', 'formguard' ) . '</p></td></tr>';
		echo '<tr><th scope="row">' . esc_html__( 'Submissions without a check', 'formguard' ) . '</th><td>';
		printf(
			'<label><input type="checkbox" name="%1$s[strict]" value="1" %2$s> %3$s</label>',
			esc_attr( $name ),
			checked( ! empty( $o['strict'] ), true, false ),
			esc_html__( 'Reject submissions that were not checked by FormGuard', 'formguard' )
		);
		echo '<p class="description">' . esc_html__( 'Off by default. When on, a form is refused, with a message asking the visitor to submit again, if an email, phone or web address field arrives without a valid FormGuard result: none at all, a forged or broken one, or one made for another value or another site.', 'formguard' ) . '</p>';
		echo '<p class="description">' . esc_html__( 'The price: visitors with JavaScript turned off, pages from a cache made before FormGuard was switched on, privacy or optimisation tools that block the script, and every visitor while the FormGuard API cannot be reached can then not send your forms. Forms or fields you told the browser script to skip are refused too; add such forms to "Skip these forms" below as well. Even with this on, FormGuard is not a bot blocker: a script can ask the API just like a browser.', 'formguard' ) . '</p>';
		echo '</td></tr>';
		echo '</table>';

		echo '<h2>' . esc_html__( 'Email', 'formguard' ) . '</h2><table class="form-table" role="presentation">';
		echo '<tr><th scope="row"></th><td><p class="description">' . esc_html__( 'Values that are certainly wrong (a domain that does not exist or cannot receive mail) are always blocked; disposable addresses too, unless you accept them below. The other options decide about doubtful ones.', 'formguard' ) . '</p></td></tr>';
		self::checkbox_row( 'block_typos', __( 'Block email domain typos (e.g. gmial.com) and suggest the fix', 'formguard' ), $o );
		self::checkbox_row( 'block_parked', __( 'Block parked domains (email and web addresses)', 'formguard' ), $o );
		self::checkbox_row( 'block_risky', __( 'Also block other doubtful values', 'formguard' ), $o );
		self::checkbox_row( 'business_email', __( 'Only accept business email addresses (block free providers such as gmail.com)', 'formguard' ), $o );
		self::checkbox_row( 'accept_disposable', __( 'Accept disposable (temporary inbox) addresses', 'formguard' ), $o );
		self::textarea_row( 'allow_domains', __( 'Always allow these domains', 'formguard' ), $o, __( 'One domain per line. Subdomains are included.', 'formguard' ) );
		$count = count( Options::allow_hashes() );
		echo '<tr><th scope="row">' . esc_html__( 'Allowed individual values', 'formguard' ) . '</th><td>';
		/* translators: %d: number of values */
		echo esc_html( sprintf( _n( '%d value allowed from the log.', '%d values allowed from the log.', $count, 'formguard' ), $count ) );
		echo '</td></tr></table>';

		echo '<h2>' . esc_html__( 'Phone', 'formguard' ) . '</h2><table class="form-table" role="presentation">';
		printf(
			'<tr><th scope="row"><label for="fg-countries">%1$s</label></th><td><input type="text" id="fg-countries" class="regular-text" name="%2$s[allowed_countries]" value="%3$s" placeholder="US, GB, DE"><p class="description">%4$s</p></td></tr>',
			esc_html__( 'Allowed countries', 'formguard' ),
			esc_attr( $name ),
			esc_attr( $o['allowed_countries'] ),
			esc_html__( 'Two-letter country codes, comma separated, e.g. NL, BE (UK counts as GB; other values are dropped). A number written without a country code is tried in each of these countries. Empty = all countries. Your server holds submissions to this list too, using the signed result of the browser script. A submission without any FormGuard result (the script did not run or the API could not be reached) still goes through: the plugin fails open by design.', 'formguard' )
		);
		self::checkbox_row( 'block_premium_rate', __( 'Block premium-rate numbers', 'formguard' ), $o );
		self::checkbox_row( 'block_voip', __( 'Block VoIP numbers (the line type comes from the API)', 'formguard' ), $o );
		echo '</table>';

		echo '<h2>' . esc_html__( 'Web address', 'formguard' ) . '</h2><table class="form-table" role="presentation">';
		self::checkbox_row( 'block_unreachable', __( 'Block websites that cannot be reached', 'formguard' ), $o );
		echo '</table>';

		echo '<h2>' . esc_html__( 'Forms', 'formguard' ) . '</h2><table class="form-table" role="presentation">';
		echo '<tr><th scope="row">' . esc_html__( 'Protect', 'formguard' ) . '</th><td><fieldset>';
		foreach ( self::integration_labels() as $id => $info ) {
			printf(
				'<label><input type="checkbox" name="%1$s[integrations][%2$s]" value="1" %3$s> %4$s</label> <span class="description">%5$s</span><br>',
				esc_attr( $name ),
				esc_attr( $id ),
				checked( ! empty( $o['integrations'][ $id ] ), true, false ),
				esc_html( $info[0] ),
				esc_html( $info[1] ? __( '(detected)', 'formguard' ) : __( '(not active)', 'formguard' ) )
			);
		}
		echo '<p class="description">' . esc_html__( 'Email, phone and URL fields are found by their type, and for plain text fields by their name or label; no per-form setup is needed.', 'formguard' ) . '</p></fieldset></td></tr>';
		self::textarea_row( 'excluded_forms', __( 'Skip these forms', 'formguard' ), $o, __( 'One per line as integration:form-id, e.g. cf7:123, wpforms:45, gravityforms:2, fluentforms:3, forminator:12, ninjaforms:1, formidable:4, elementor:a1b2c3, comments:* .', 'formguard' ) );
		self::checkbox_row( 'load_everywhere', __( 'Load the browser script on every page (only needed for forms rendered in unusual ways)', 'formguard' ), $o );
		self::textarea_row( 'field_map', __( 'Field mapping (browser)', 'formguard' ), $o, __( 'Only if a field is not recognised or should be left alone. One per line as CSS selector = email, phone, url or off, e.g. input[name=contact_mail] = email or #newsletter-email = off. Add ?formguard-debug to a page address to see what is detected.', 'formguard' ) );
		self::textarea_row( 'form_skip', __( 'Skip forms (browser)', 'formguard' ), $o, __( 'CSS selectors of forms the browser script should leave alone, one per line, e.g. #search-form.', 'formguard' ) );
		echo '</table>';

		echo '<h2>' . esc_html__( 'Language', 'formguard' ) . '</h2><table class="form-table" role="presentation">';
		$lang_help = __( 'Used for the messages in the browser and for the errors your server shows when a form is sent. Your own texts below are shown as you wrote them.', 'formguard' );
		echo '<tr><th scope="row"><label for="fg-language">' . esc_html__( 'Messages shown in', 'formguard' ) . '</label></th><td><select id="fg-language" name="' . esc_attr( $name ) . '[language]">';
		$languages = array(
			'auto' => __( 'Automatic: the site language, else the visitor\'s browser language', 'formguard' ),
			'en'   => 'English',
			'nl'   => 'Nederlands',
			'de'   => 'Deutsch',
			'fr'   => 'Français',
			'es'   => 'Español',
			'it'   => 'Italiano',
			'pt'   => 'Português',
			'pl'   => 'Polski',
			'sv'   => 'Svenska',
			'da'   => 'Dansk',
			'nb'   => 'Norsk bokmål',
			'fi'   => 'Suomi',
			'cs'   => 'Čeština',
		);
		foreach ( $languages as $code => $label ) {
			printf( '<option value="%1$s" %2$s>%3$s</option>', esc_attr( $code ), selected( Options::language(), $code, false ), esc_html( $label ) );
		}
		echo '</select><p class="description">' . esc_html( $lang_help ) . '</p></td></tr></table>';

		echo '<h2>' . esc_html__( 'Browser signals', 'formguard' ) . '</h2><table class="form-table" role="presentation">';
		self::checkbox_row( 'signals', __( 'Send basic browser signals with each API check', 'formguard' ), $o );
		echo '<tr><th scope="row"></th><td><p class="description">' . esc_html__( 'They help us tell real browsers from automated scripts. The time zone and languages also help work out which country a phone number written without a country code belongs to; no other check result depends on them. Only sent while FormGuard is switched on. The signals are: time zone, browser language(s), screen width and height, pixel ratio, number of CPU cores, device memory and touch support. No canvas or audio fingerprinting. Turn this off and the browser script sends none of them; the checks still work.', 'formguard' ) . '</p></td></tr>';
		echo '</table>';

		echo '<h2>' . esc_html__( 'Log', 'formguard' ) . '</h2><table class="form-table" role="presentation">';
		printf(
			'<tr><th scope="row"><label for="fg-retention">%1$s</label></th><td><input type="number" min="1" max="365" id="fg-retention" class="small-text" name="%2$s[retention_days]" value="%3$d"> %4$s</td></tr>',
			esc_html__( 'Keep entries for', 'formguard' ),
			esc_attr( $name ),
			(int) $o['retention_days'],
			esc_html__( 'days', 'formguard' )
		);
		self::checkbox_row( 'log_valid', __( 'Also log submissions that passed every check', 'formguard' ), $o );
		echo '</table>';

		echo '<h2>' . esc_html__( 'Messages shown to visitors', 'formguard' ) . '</h2>';
		echo '<p>' . esc_html__( 'Leave empty to use the default text (translated into the site language).', 'formguard' ) . '</p><table class="form-table" role="presentation">';
		$defaults = Messages::defaults();
		$custom   = Messages::custom();
		foreach ( MessageLabels::key_labels() as $key => $label ) {
			printf(
				'<tr><th scope="row"><label for="fg-msg-%1$s">%2$s</label></th><td><input type="text" class="large-text" id="fg-msg-%1$s" name="%3$s[messages][%1$s]" value="%4$s" placeholder="%5$s"></td></tr>',
				esc_attr( $key ),
				esc_html( $label ),
				esc_attr( $name ),
				esc_attr( $custom[ $key ] ?? '' ),
				esc_attr( $defaults[ $key ] ?? '' )
			);
		}
		echo '</table>';
		submit_button();
		echo '</form>';

		if ( $count ) {
			echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
			wp_nonce_field( 'formguard_clear_hashes' );
			echo '<input type="hidden" name="action" value="formguard_clear_hashes">';
			submit_button( __( 'Clear allowed individual values', 'formguard' ), 'secondary', 'formguard-clear-hashes', false );
			echo '</form>';
		}
	}

	/**
	 * Switch on/off box.
	 */
	private static function render_connection() {
		echo '<h2>' . esc_html__( 'Protection', 'formguard' ) . '</h2>';
		echo '<p>' . esc_html__( 'FormGuard helps real visitors fix mistyped or unusable email addresses, phone numbers and web addresses. It is a quality aid, not bot or spam protection.', 'formguard' ) . '</p>';
		if ( Options::connected() ) {
			self::render_host_warning();
			echo '<p class="formguard-active">' . esc_html(
				sprintf(
					/* translators: %s: this site's domain */
					__( 'Switched on. FormGuard checks your forms through the FormGuard API, for %s.', 'formguard' ),
					Options::site_domain()
				)
			) . '</p>';
			echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
			wp_nonce_field( 'formguard_disconnect' );
			echo '<input type="hidden" name="action" value="formguard_disconnect">';
			submit_button( __( 'Switch off', 'formguard' ), 'secondary', 'formguard-switch-off', false );
			echo ' <span class="description">' . esc_html__( 'Switching off stops all form checks until you switch FormGuard on again.', 'formguard' ) . '</span>';
			echo '</form>';
			self::render_status();
			return;
		}
		self::render_host_warning();
		echo '<div class="notice notice-warning inline formguard-inactive"><p><strong>' . esc_html__( 'FormGuard is off until you switch it on.', 'formguard' ) . '</strong> ' . esc_html__( 'Until then it checks no forms and sends nothing anywhere. Switching on is free; no account or payment is needed.', 'formguard' ) . '</p></div>';
		Welcome::disclosure();
		echo '<p>';
		Welcome::button();
		echo '</p>';
		echo '<p class="description">' . esc_html__( 'You can prepare the settings below now; they take effect once you switch FormGuard on.', 'formguard' ) . '</p>';
	}

	/**
	 * Warn when this site's address is not a public host name: the API refuses checks from
	 * such pages (403 origin_not_allowed), so the script stays silent and nothing is checked.
	 */
	private static function render_host_warning() {
		if ( Options::site_is_public() ) {
			return;
		}
		echo '<div class="notice notice-error inline formguard-host"><p>' . esc_html(
			sprintf(
				/* translators: %s: this site's domain, e.g. localhost */
				__( 'This site\'s address (%s) is not a public host name: it is localhost, an IP address, or a name such as .test, .local or .localhost. The FormGuard API refuses checks from such pages, so nothing is checked here. Use a site with a public domain name (a staging site or a tunnel works).', 'formguard' ),
				Options::site_domain()
			)
		) . '</p></div>';
	}

	/**
	 * Status lines while switched on: when the keys were downloaded, when a valid result was
	 * last verified, and how many submissions arrived without any result.
	 */
	private static function render_status() {
		$format  = get_option( 'date_format' ) . ' ' . get_option( 'time_format' );
		$lines   = array();
		$keys    = Keys::downloaded_at();
		$lines[] = $keys
			/* translators: %s: date and time */
			? sprintf( __( 'Verification keys downloaded: %s.', 'formguard' ), wp_date( $format, $keys ) )
			: __( 'Verification keys not downloaded yet: until they are, every submission is accepted without a check. FormGuard tries again in the background.', 'formguard' );
		$last    = (int) get_option( Options::LAST_VERIFIED, 0 );
		$lines[] = $last
			/* translators: %s: date and time */
			? sprintf( __( 'Last valid FormGuard result verified on a submission: %s.', 'formguard' ), wp_date( $format, $last ) )
			: __( 'No valid FormGuard result verified on a submission yet.', 'formguard' );
		$u       = Log::unchecked_stats();
		$lines[] = sprintf(
			/* translators: 1: number of submissions, 2: number of days */
			_n( '%1$d submission in the last %2$d days arrived without any FormGuard result (JavaScript off, the script blocked, or a direct post). These are counted, not logged.', '%1$d submissions in the last %2$d days arrived without any FormGuard result (JavaScript off, the script blocked, or a direct post). These are counted, not logged.', $u['n'], 'formguard' ),
			$u['n'],
			$u['days']
		);
		if ( $u['r'] ) {
			/* translators: %d: number of submissions */
			$lines[] = sprintf( _n( '%d of them was refused (strict setting).', '%d of them were refused (strict setting).', $u['r'], 'formguard' ), $u['r'] );
		}
		echo '<ul class="formguard-status">';
		foreach ( $lines as $line ) {
			echo '<li>' . esc_html( $line ) . '</li>';
		}
		echo '</ul>';
	}

	/**
	 * Checkbox row.
	 *
	 * @param string $key   Setting.
	 * @param string $label Label.
	 * @param array  $o     Settings.
	 */
	private static function checkbox_row( $key, $label, array $o ) {
		printf(
			'<tr><th scope="row"></th><td><label><input type="checkbox" name="%1$s[%2$s]" value="1" %3$s> %4$s</label></td></tr>',
			esc_attr( Options::KEY ),
			esc_attr( $key ),
			checked( ! empty( $o[ $key ] ), true, false ),
			esc_html( $label )
		);
	}

	/**
	 * Textarea row.
	 *
	 * @param string $key   Setting.
	 * @param string $label Label.
	 * @param array  $o     Settings.
	 * @param string $help  Help text.
	 */
	private static function textarea_row( $key, $label, array $o, $help ) {
		printf(
			'<tr><th scope="row"><label for="fg-%1$s">%2$s</label></th><td><textarea id="fg-%1$s" class="large-text code" rows="4" name="%3$s[%1$s]">%4$s</textarea><p class="description">%5$s</p></td></tr>',
			esc_attr( $key ),
			esc_html( $label ),
			esc_attr( Options::KEY ),
			esc_textarea( (string) $o[ $key ] ),
			esc_html( $help )
		);
	}

	/**
	 * Integration labels and whether the form plugin is present.
	 *
	 * @return array id => array( label, detected )
	 */
	public static function integration_labels() {
		return array(
			'cf7'          => array( __( 'Contact Form 7', 'formguard' ), \FormGuard\WP\Integrations\ContactForm7::available() ),
			'wpforms'      => array( __( 'WPForms', 'formguard' ), \FormGuard\WP\Integrations\WPForms::available() ),
			'elementor'    => array( __( 'Elementor Pro forms', 'formguard' ), \FormGuard\WP\Integrations\Elementor::available() ),
			'gravityforms' => array( __( 'Gravity Forms', 'formguard' ), \FormGuard\WP\Integrations\GravityForms::available() ),
			'fluentforms'  => array( __( 'Fluent Forms', 'formguard' ), \FormGuard\WP\Integrations\FluentForms::available() ),
			'forminator'   => array( __( 'Forminator', 'formguard' ), \FormGuard\WP\Integrations\Forminator::available() ),
			'ninjaforms'   => array( __( 'Ninja Forms', 'formguard' ), \FormGuard\WP\Integrations\NinjaForms::available() ),
			'formidable'   => array( __( 'Formidable Forms', 'formguard' ), \FormGuard\WP\Integrations\Formidable::available() ),
			'woocommerce'  => array( __( 'WooCommerce checkout and registration', 'formguard' ), \FormGuard\WP\Integrations\WooCommerce::available() ),
			'comments'     => array( __( 'WordPress comments', 'formguard' ), true ),
			'registration' => array( __( 'WordPress registration', 'formguard' ), true ),
		);
	}

	/**
	 * Verify an admin-post request.
	 *
	 * @param string $action Nonce action.
	 */
	public static function guard( $action ) {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You are not allowed to do this.', 'formguard' ), '', array( 'response' => 403 ) );
		}
		check_admin_referer( $action );
	}

	/**
	 * Redirect back with a message code.
	 *
	 * @param string $code Message code.
	 * @param array  $args Extra args.
	 */
	public static function back( $code, array $args = array() ) {
		wp_safe_redirect( self::url( array_merge( $args, array( 'fg_msg' => $code ) ) ) );
		exit;
	}

	/**
	 * Switch on ("Switch on free protection"): the admin's explicit consent to using the API.
	 * Nothing is registered and no key is requested: the API knows the site by its domain.
	 */
	public static function connect() {
		self::guard( 'formguard_connect' );
		update_option( Options::ENABLED, 1, true );
		// First time on: protection starts now, with the 7-day monitor period and its one notice.
		if ( ! get_option( Options::CONNECTED_AT ) ) {
			add_option( Options::CONNECTED_AT, time(), '', false );
			add_option( Options::NOTICE_PENDING, 1, '', false );
			add_option( Options::ACTIVE_NOTICE, 1, '', false );
		}
		delete_option( Options::WELCOME );
		delete_option( Options::CONNECT_SNOOZE );
		Options::flush();
		delete_transient( Keys::REFRESH_LOCK );
		// Public verification keys. On failure, say so (nothing can be verified until they
		// are downloaded) and retry in the background.
		if ( null === Keys::fetch() ) {
			Keys::schedule_refresh();
			self::back( 'keys_failed' );
		}
		self::back( 'connected' );
	}

	/**
	 * Switch off: FormGuard is switched off again (no script, no checks, nothing sent). Only
	 * this site's own state changes; nothing is deleted anywhere else.
	 */
	public static function disconnect() {
		self::guard( 'formguard_disconnect' );
		delete_option( Options::ENABLED );
		Options::flush();
		delete_transient( Keys::TRANSIENT );
		self::back( 'disconnected' );
	}

	/**
	 * Clear allow-listed value hashes.
	 */
	public static function clear_hashes() {
		self::guard( 'formguard_clear_hashes' );
		delete_option( Options::ALLOW_HASHES );
		self::back( 'cleared' );
	}
}
