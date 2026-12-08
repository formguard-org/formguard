<?php
/**
 * Plugin Name:       FormGuard – Email, Phone & URL Field Validation
 * Plugin URI:        https://formguard.org
 * Description:       Checks email, phone and URL fields in your forms through the free FormGuard API when the visitor leaves a field, and verifies the result on your server. Visitors get a fixable inline message instead of being blocked. Free, no sign-up: one click switches it on.
 * Version:           0.2.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            FormGuard
 * Author URI:        https://formguard.org
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       formguard
 * Domain Path:       /languages
 *
 * @package FormGuard
 */

defined( 'ABSPATH' ) || exit;

define( 'FORMGUARD_VERSION', '0.2.0' );
define( 'FORMGUARD_FILE', __FILE__ );
define( 'FORMGUARD_DIR', plugin_dir_path( __FILE__ ) );

spl_autoload_register(
	static function ( $class_name ) {
		$map = array(
			'FormGuard\\WP\\'  => FORMGUARD_DIR . 'includes/',
			'FormGuard\\Sdk\\' => FORMGUARD_DIR . 'lib/sdk/',
		);
		foreach ( $map as $prefix => $dir ) {
			if ( 0 === strncmp( $class_name, $prefix, strlen( $prefix ) ) ) {
				$file = $dir . str_replace( '\\', '/', substr( $class_name, strlen( $prefix ) ) ) . '.php';
				if ( is_readable( $file ) ) {
					require $file;
				}
				return;
			}
		}
	}
);

register_activation_hook( __FILE__, array( 'FormGuard\\WP\\Plugin', 'activate' ) );
register_deactivation_hook( __FILE__, array( 'FormGuard\\WP\\Plugin', 'deactivate' ) );

add_action( 'plugins_loaded', array( 'FormGuard\\WP\\Plugin', 'boot' ) );
