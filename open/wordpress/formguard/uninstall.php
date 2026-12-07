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
	foreach ( array( 'formguard_settings', 'formguard_allow_hashes', 'formguard_activated_at', 'formguard_monitor_notice', 'formguard_db_version', 'formguard_allow_clicks' ) as $option ) {
		delete_option( $option );
	}
	foreach ( array( 'formguard_keys', 'formguard_keys_lock', 'formguard_admin_error' ) as $transient ) {
		delete_transient( $transient );
	}
	wp_clear_scheduled_hook( 'formguard_daily' );
	$table = esc_sql( $wpdb->prefix . 'formguard_log' );
	// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery, WordPress.DB.DirectDatabaseQuery.SchemaChange -- dropping our own table on uninstall.
	$wpdb->query( "DROP TABLE IF EXISTS {$table}" );
}

if ( is_multisite() ) {
	foreach ( get_sites( array( 'fields' => 'ids' ) ) as $formguard_site_id ) {
		switch_to_blog( $formguard_site_id );
		formguard_uninstall_site();
		restore_current_blog();
	}
} else {
	formguard_uninstall_site();
}
