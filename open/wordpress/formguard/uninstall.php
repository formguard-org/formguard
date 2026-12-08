<?php
/**
 * Uninstall: remove the log table, options, transients and the cron event.
 *
 * @package FormGuard
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

/**
 * Remove FormGuard data from the current site.
 */
function formguard_uninstall_site() {
	global $wpdb;
	foreach ( array( 'formguard_settings', 'formguard_allow_hashes', 'formguard_activated_at', 'formguard_monitor_notice', 'formguard_active_notice', 'formguard_enabled', 'formguard_connected_at', 'formguard_welcome_redirect', 'formguard_connect_snooze', 'formguard_db_version', 'formguard_allow_clicks', 'formguard_rate', 'formguard_seen', 'formguard_log_inserts', 'formguard_last_verified', 'formguard_unchecked' ) as $option ) {
		delete_option( $option );
	}
	foreach ( array( 'formguard_keys', 'formguard_keys_lock', 'formguard_admin_error' ) as $transient ) {
		delete_transient( $transient );
	}
	wp_clear_scheduled_hook( 'formguard_daily' );
	wp_clear_scheduled_hook( 'formguard_refresh_keys' );
	$table = esc_sql( $wpdb->prefix . 'formguard_log' );
	// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery, WordPress.DB.DirectDatabaseQuery.SchemaChange -- dropping our own table on uninstall.
	$wpdb->query( "DROP TABLE IF EXISTS {$table}" );
}

if ( is_multisite() ) {
	// Every site of the network, in batches (get_sites() returns 100 by default).
	$formguard_offset = 0;
	do {
		$formguard_sites = get_sites(
			array(
				'fields' => 'ids',
				'number' => 100,
				'offset' => $formguard_offset,
			)
		);
		foreach ( $formguard_sites as $formguard_site_id ) {
			switch_to_blog( $formguard_site_id );
			formguard_uninstall_site();
			restore_current_blog();
		}
		$formguard_offset += 100;
		$formguard_more    = 100 === count( $formguard_sites );
	} while ( $formguard_more );
} else {
	formguard_uninstall_site();
}
