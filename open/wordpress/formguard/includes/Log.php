<?php
/**
 * Local check log in the site's own database. Stores no full email address: the email
 * domain, a masked address, a masked phone number, the URL host, and a SHA-256 hash of the
 * value (used for the one-click allow-list and for personal-data export/erasure).
 *
 * @package FormGuard
 */

namespace FormGuard\WP;

use FormGuard\Sdk\Email;
use FormGuard\Sdk\Hash;

defined( 'ABSPATH' ) || exit;

/**
 * Log table access.
 */
class Log {

	const DB_VERSION     = '1';
	const DB_VERSION_KEY = 'formguard_db_version';
	const ALLOW_CLICKS   = 'formguard_allow_clicks';
	const STATS_DAYS     = 30;

	/**
	 * Table name.
	 *
	 * @return string
	 */
	public static function table() {
		global $wpdb;
		return esc_sql( $wpdb->prefix . 'formguard_log' );
	}

	/**
	 * Create or upgrade the table (dbDelta).
	 */
	public static function install() {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		$table   = esc_sql( self::table() );
		$charset = $wpdb->get_charset_collate();
		$sql     = "CREATE TABLE {$table} (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  created_at datetime NOT NULL,
  integration varchar(32) NOT NULL DEFAULT '',
  form_id varchar(64) NOT NULL DEFAULT '',
  field_name varchar(191) NOT NULL DEFAULT '',
  field_type varchar(8) NOT NULL DEFAULT '',
  action varchar(16) NOT NULL DEFAULT '',
  status varchar(10) NOT NULL DEFAULT '',
  source varchar(8) NOT NULL DEFAULT '',
  reasons varchar(255) NOT NULL DEFAULT '',
  email_domain varchar(255) NOT NULL DEFAULT '',
  masked varchar(255) NOT NULL DEFAULT '',
  value_hash char(64) NOT NULL DEFAULT '',
  PRIMARY KEY  (id),
  KEY created_at (created_at),
  KEY value_hash (value_hash),
  KEY action (action)
) {$charset};";
		dbDelta( $sql );
		update_option( self::DB_VERSION_KEY, self::DB_VERSION, false );
	}

	/**
	 * Install when the stored schema version differs (after an update).
	 */
	public static function maybe_install() {
		if ( get_option( self::DB_VERSION_KEY ) !== self::DB_VERSION ) {
			self::install();
		}
	}

	/**
	 * Log one outcome (Engine logger).
	 *
	 * @param Outcome $o           Outcome.
	 * @param string  $integration Integration id.
	 * @param string  $form_id     Form id.
	 */
	public static function record( Outcome $o, $integration, $form_id ) {
		global $wpdb;
		$row = self::row( $o, $integration, $form_id );
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery -- custom table, write-only.
		$wpdb->insert( self::table(), $row );
	}

	/**
	 * Build the stored row (no full email address).
	 *
	 * @param Outcome $o           Outcome.
	 * @param string  $integration Integration id.
	 * @param string  $form_id     Form id.
	 * @return array
	 */
	public static function row( Outcome $o, $integration, $form_id ) {
		$f     = $o->field;
		$value = (string) Email::trim( $f->value );
		$hash  = Hash::forField( $f->type, $value );
		$dom   = '';
		if ( 'email' === $f->type ) {
			$at  = strrpos( $value, '@' );
			$dom = false === $at ? '' : mb_strtolower( substr( $value, $at + 1 ), 'UTF-8' );
			$asc = Email::domain( $value );
			$dom = null !== $asc ? $asc : $dom;
		}
		return array(
			'created_at'   => gmdate( 'Y-m-d H:i:s' ),
			'integration'  => substr( (string) $integration, 0, 32 ),
			'form_id'      => substr( (string) $form_id, 0, 64 ),
			'field_name'   => mb_substr( $f->name, 0, 191, 'UTF-8' ),
			'field_type'   => $f->type,
			'action'       => $o->action,
			'status'       => $o->status,
			'source'       => $o->source,
			'reasons'      => substr( implode( ',', $o->reasons ), 0, 255 ),
			'email_domain' => mb_substr( $dom, 0, 255, 'UTF-8' ),
			'masked'       => mb_substr( self::mask( $f->type, $value ), 0, 255, 'UTF-8' ),
			'value_hash'   => null === $hash ? '' : $hash,
		);
	}

	/**
	 * Mask a value for storage and display.
	 *   email: j***@gmail.com    phone: +31 6 ******78    url: host only
	 *   name: first letter of each word (J*** d* V***); a link in a name is kept as its host
	 *
	 * @param string $type  Field type.
	 * @param string $value Value.
	 * @return string
	 */
	public static function mask( $type, $value ) {
		if ( 'email' === $type ) {
			$at = strrpos( $value, '@' );
			if ( false === $at || 0 === $at ) {
				return '***';
			}
			return mb_substr( $value, 0, 1, 'UTF-8' ) . '***' . mb_strtolower( substr( $value, $at ), 'UTF-8' );
		}
		if ( 'phone' === $type ) {
			$total = preg_match_all( '/\p{Nd}/u', $value );
			if ( ! $total ) {
				return '***';
			}
			$seen = 0;
			// Keep the first 3 and last 2 digits, and all separators.
			return (string) preg_replace_callback(
				'/\p{Nd}/u',
				static function ( $m ) use ( &$seen, $total ) {
					++$seen;
					return ( $seen <= 3 || $seen > $total - 2 ) ? $m[0] : '*';
				},
				mb_substr( $value, 0, 40, 'UTF-8' )
			);
		}
		if ( 'name' === $type ) {
			if ( preg_match( '~(?:https?://)?((?:www\.)?[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+)~iu', $value, $m ) && preg_match( NameCheck::URLISH, $value ) ) {
				return '*** ' . mb_strtolower( $m[1], 'UTF-8' );
			}
			$words = preg_split( '/\s+/u', mb_substr( $value, 0, 80, 'UTF-8' ), -1, PREG_SPLIT_NO_EMPTY );
			$out   = array();
			foreach ( $words as $w ) {
				$out[] = mb_substr( $w, 0, 1, 'UTF-8' ) . '***';
			}
			return $out ? implode( ' ', $out ) : '***';
		}
		if ( 'url' === $type ) {
			$v    = preg_match( '~^[a-z][a-z0-9+.\-]*://~i', $value ) ? $value : 'http://' . $value;
			$host = wp_parse_url( $v, PHP_URL_HOST );
			return is_string( $host ) && '' !== $host ? strtolower( $host ) : '***';
		}
		return '***';
	}

	/**
	 * Query rows for the log screen.
	 *
	 * @param array $filters action, field_type, integration, reason, domain.
	 * @param int   $page    1-based page.
	 * @param int   $per     Rows per page.
	 * @return array{rows: array, total: int}
	 */
	public static function query( array $filters, $page = 1, $per = 50 ) {
		global $wpdb;
		$where = array( '1=1' );
		$args  = array();
		foreach ( array( 'action', 'field_type', 'integration' ) as $col ) {
			if ( ! empty( $filters[ $col ] ) ) {
				$where[] = "{$col} = %s";
				$args[]  = (string) $filters[ $col ];
			}
		}
		if ( ! empty( $filters['reason'] ) ) {
			// Portable "reason in comma list" (no FIND_IN_SET, which SQLite lacks).
			$r       = $wpdb->esc_like( (string) $filters['reason'] );
			$where[] = '( reasons = %s OR reasons LIKE %s OR reasons LIKE %s OR reasons LIKE %s )';
			array_push( $args, (string) $filters['reason'], $r . ',%', '%,' . $r, '%,' . $r . ',%' );
		}
		if ( ! empty( $filters['domain'] ) ) {
			$where[] = 'email_domain LIKE %s';
			$args[]  = '%' . $wpdb->esc_like( (string) $filters['domain'] ) . '%';
		}
		$table  = esc_sql( self::table() );
		$sql_w  = implode( ' AND ', $where );
		$offset = max( 0, ( (int) $page - 1 ) * (int) $per );
		// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared, WordPress.DB.DirectDatabaseQuery -- table and column names are internal constants; every value goes through prepare() placeholders.
		$count_sql = "SELECT COUNT(*) FROM {$table} WHERE {$sql_w}";
		$rows_sql  = "SELECT * FROM {$table} WHERE {$sql_w} ORDER BY id DESC LIMIT %d OFFSET %d";
		$total     = (int) $wpdb->get_var( $args ? $wpdb->prepare( $count_sql, $args ) : $count_sql );
		$rows      = $wpdb->get_results( $wpdb->prepare( $rows_sql, array_merge( $args, array( (int) $per, $offset ) ) ), ARRAY_A );
		// phpcs:enable
		return array(
			'rows'  => is_array( $rows ) ? $rows : array(),
			'total' => $total,
		);
	}

	/**
	 * One row by id.
	 *
	 * @param int $id Row id.
	 * @return array|null
	 */
	public static function get( $id ) {
		global $wpdb;
		$table = esc_sql( self::table() );
		// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery -- custom table.
		$row = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$table} WHERE id = %d", (int) $id ), ARRAY_A );
		return is_array( $row ) ? $row : null;
	}

	/**
	 * Count one "Allow" click from the log screen. Only a number per day is kept (no value,
	 * no user), for the local summary on the log screen; nothing leaves the site.
	 *
	 * @param int|null $now Unix time (tests).
	 */
	public static function count_allow_click( $now = null ) {
		$now            = null === $now ? time() : (int) $now;
		$clicks         = self::allow_clicks();
		$day            = gmdate( 'Y-m-d', $now );
		$cutoff         = gmdate( 'Y-m-d', $now - ( self::STATS_DAYS + 1 ) * DAY_IN_SECONDS );
		$clicks         = array_filter(
			$clicks,
			static function ( $d ) use ( $cutoff ) {
				return $d > $cutoff;
			},
			ARRAY_FILTER_USE_KEY
		);
		$clicks[ $day ] = ( $clicks[ $day ] ?? 0 ) + 1;
		update_option( self::ALLOW_CLICKS, $clicks, false );
	}

	/**
	 * Stored "Allow" clicks per day (Y-m-d => count).
	 *
	 * @return int[]
	 */
	public static function allow_clicks() {
		$c = get_option( self::ALLOW_CLICKS, array() );
		return is_array( $c ) ? array_map( 'intval', $c ) : array();
	}

	/**
	 * Local summary for the log screen over the last STATS_DAYS days: fields blocked, fields
	 * that would have been blocked in monitor mode, and "Allow" clicks.
	 *
	 * @param int|null $now Unix time (tests).
	 * @return array{blocked: int, would_block: int, allow_clicks: int, days: int}
	 */
	public static function stats( $now = null ) {
		global $wpdb;
		$now    = null === $now ? time() : (int) $now;
		$since  = gmdate( 'Y-m-d H:i:s', $now - self::STATS_DAYS * DAY_IN_SECONDS );
		$table  = esc_sql( self::table() );
		$counts = array(
			'blocked'     => 0,
			'would_block' => 0,
		);
		// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery -- custom table.
		$rows = $wpdb->get_results( $wpdb->prepare( "SELECT action, COUNT(*) AS n FROM {$table} WHERE created_at >= %s AND action IN ('blocked','would_block') GROUP BY action", $since ), ARRAY_A );
		foreach ( is_array( $rows ) ? $rows : array() as $r ) {
			$counts[ $r['action'] ] = (int) $r['n'];
		}
		$first  = gmdate( 'Y-m-d', $now - ( self::STATS_DAYS - 1 ) * DAY_IN_SECONDS );
		$clicks = 0;
		foreach ( self::allow_clicks() as $day => $n ) {
			if ( $day >= $first ) {
				$clicks += $n;
			}
		}
		return array(
			'blocked'      => $counts['blocked'],
			'would_block'  => $counts['would_block'],
			'allow_clicks' => $clicks,
			'days'         => self::STATS_DAYS,
		);
	}

	/**
	 * Delete rows older than the retention setting (daily cron).
	 */
	public static function prune() {
		global $wpdb;
		$days   = max( 1, (int) Options::get( 'retention_days' ) );
		$cutoff = gmdate( 'Y-m-d H:i:s', time() - $days * DAY_IN_SECONDS );
		$table  = esc_sql( self::table() );
		// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery -- custom table.
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$table} WHERE created_at < %s", $cutoff ) );
	}

	/**
	 * Rows for an email address (privacy export/erase), found by its hash.
	 *
	 * @param string $email Email address.
	 * @return array
	 */
	public static function rows_for_email( $email ) {
		global $wpdb;
		$hash = Hash::email( (string) $email );
		if ( null === $hash ) {
			return array();
		}
		$table = esc_sql( self::table() );
		// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery -- custom table.
		$rows = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM {$table} WHERE value_hash = %s AND field_type = 'email' ORDER BY id LIMIT 500", $hash ), ARRAY_A );
		return is_array( $rows ) ? $rows : array();
	}

	/**
	 * Delete rows by id.
	 *
	 * @param int[] $ids Ids.
	 * @return int deleted
	 */
	public static function delete_ids( array $ids ) {
		global $wpdb;
		$n = 0;
		foreach ( $ids as $id ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery -- custom table.
			$n += (int) $wpdb->delete( self::table(), array( 'id' => (int) $id ), array( '%d' ) );
		}
		return $n;
	}

	/**
	 * Drop the table (uninstall).
	 */
	public static function drop() {
		global $wpdb;
		$table = esc_sql( self::table() );
		// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery, WordPress.DB.DirectDatabaseQuery.SchemaChange -- uninstall of our own table.
		$wpdb->query( "DROP TABLE IF EXISTS {$table}" );
	}
}
