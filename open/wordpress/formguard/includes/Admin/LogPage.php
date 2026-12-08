<?php
/**
 * Log tab: filters, a human explanation of each reason, and one-click "allow" actions.
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Admin;

use FormGuard\WP\Log;
use FormGuard\WP\Options;

defined( 'ABSPATH' ) || exit;

/**
 * Log screen.
 */
class LogPage {

	const PER_PAGE = 50;

	/**
	 * Hooks.
	 */
	public static function init() {
		add_action( 'admin_post_formguard_allow', array( __CLASS__, 'allow' ) );
	}

	/**
	 * Labels for actions.
	 *
	 * @return array
	 */
	private static function action_labels() {
		return array(
			'blocked'       => __( 'Blocked (visitor asked to fix)', 'formguard' ),
			'would_block'   => __( 'Would block (monitor mode)', 'formguard' ),
			'allowed'       => __( 'Allowed by your allow-list', 'formguard' ),
			'invalid_token' => __( 'Accepted with an invalid token', 'formguard' ),
			'passed'        => __( 'Passed', 'formguard' ),
		);
	}

	/**
	 * Plain-language result detail: what the decision was based on.
	 *
	 * @param array $row Log row.
	 * @return string
	 */
	private static function result_detail( array $row ) {
		if ( 'token' === $row['source'] ) {
			return __( 'Not checked: the FormGuard result sent with the form was not valid', 'formguard' );
		}
		if ( 'none' === $row['source'] ) {
			return __( 'Not checked: no answer from the API', 'formguard' );
		}
		if ( 'api' !== $row['source'] ) {
			return '';
		}
		$by_status = array(
			'valid'   => __( 'Rated valid by the API', 'formguard' ),
			'invalid' => __( 'Rated invalid by the API', 'formguard' ),
			'risky'   => __( 'Rated doubtful by the API', 'formguard' ),
		);
		return $by_status[ $row['status'] ] ?? __( 'Not rated by the API', 'formguard' );
	}

	/**
	 * The form a row came from: the form plugin's name and the form id.
	 *
	 * @param array $row Log row.
	 * @return string
	 */
	private static function form_label( array $row ) {
		if ( 'woocommerce' === $row['integration'] ) {
			$woo = array(
				'checkout'       => __( 'WooCommerce checkout', 'formguard' ),
				'checkout-block' => __( 'WooCommerce Checkout block (not supported)', 'formguard' ), // rows of earlier versions.
				'registration'   => __( 'WooCommerce registration', 'formguard' ),
			);
			if ( isset( $woo[ $row['form_id'] ] ) ) {
				return $woo[ $row['form_id'] ];
			}
		}
		$labels = SettingsPage::integration_labels();
		$name   = isset( $labels[ $row['integration'] ] ) ? $labels[ $row['integration'] ][0] : $row['integration'];
		if ( 'browser' === $row['integration'] ) {
			// Reported by the browser script: the submit was stopped before it reached the form plugin.
			$name = __( 'Stopped in the browser', 'formguard' );
		}
		if ( '' === $row['form_id'] || 'registration' === $row['integration'] ) {
			return $name;
		}
		if ( 'comments' === $row['integration'] ) {
			/* translators: 1: "WordPress comments", 2: post id */
			return sprintf( __( '%1$s, post %2$s', 'formguard' ), $name, $row['form_id'] );
		}
		/* translators: 1: form plugin name, 2: form id */
		return sprintf( __( '%1$s, form %2$s', 'formguard' ), $name, $row['form_id'] );
	}

	/**
	 * Read a filter from the query string.
	 *
	 * @param string $key Key.
	 * @return string
	 */
	private static function filter( $key ) {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only filters.
		return isset( $_GET[ $key ] ) ? sanitize_text_field( wp_unslash( $_GET[ $key ] ) ) : '';
	}

	/**
	 * Render the tab.
	 */
	public static function render() {
		$filters = array(
			'action'      => sanitize_key( self::filter( 'fg_action' ) ),
			'field_type'  => sanitize_key( self::filter( 'fg_type' ) ),
			'integration' => sanitize_key( self::filter( 'fg_integration' ) ),
			'reason'      => sanitize_key( self::filter( 'fg_reason' ) ),
			'domain'      => self::filter( 'fg_domain' ),
		);
		$page    = max( 1, absint( self::filter( 'paged' ) ) );
		$result  = Log::query( $filters, $page, self::PER_PAGE );

		echo '<p>' . esc_html(
			sprintf(
				/* translators: %d: days */
				__( 'Checks that found something, stored in this site\'s database for %d days. Full email addresses are never stored: only the domain and a shortened form.', 'formguard' ),
				(int) Options::get( 'retention_days' )
			)
		) . '</p>';

		self::render_summary();

		echo '<form method="get" action="' . esc_url( admin_url( 'options-general.php' ) ) . '" class="formguard-filters">';
		echo '<input type="hidden" name="page" value="' . esc_attr( SettingsPage::SLUG ) . '"><input type="hidden" name="tab" value="log">';
		self::select( 'fg_action', __( 'All results', 'formguard' ), self::action_labels(), $filters['action'] );
		self::select(
			'fg_type',
			__( 'All field types', 'formguard' ),
			array(
				'email' => __( 'Email', 'formguard' ),
				'phone' => __( 'Phone', 'formguard' ),
				'url'   => __( 'URL', 'formguard' ),
			),
			$filters['field_type']
		);
		$integrations = array();
		foreach ( SettingsPage::integration_labels() as $id => $info ) {
			$integrations[ $id ] = $info[0];
		}
		self::select( 'fg_integration', __( 'All forms', 'formguard' ), $integrations, $filters['integration'] );
		printf(
			' <input type="search" name="fg_reason" value="%1$s" placeholder="%2$s"> <input type="search" name="fg_domain" value="%3$s" placeholder="%4$s"> ',
			esc_attr( $filters['reason'] ),
			esc_attr__( 'reason code', 'formguard' ),
			esc_attr( $filters['domain'] ),
			esc_attr__( 'email domain', 'formguard' )
		);
		submit_button( __( 'Filter', 'formguard' ), 'secondary', '', false );
		echo '</form>';

		if ( ! $result['rows'] ) {
			echo '<p><em>' . esc_html__( 'No entries yet.', 'formguard' ) . '</em></p>';
			return;
		}

		echo '<table class="widefat striped formguard-log"><thead><tr>';
		foreach ( array( __( 'Time', 'formguard' ), __( 'Form', 'formguard' ), __( 'Field', 'formguard' ), __( 'Value', 'formguard' ), __( 'Result', 'formguard' ), __( 'Why', 'formguard' ), __( 'Fix a false positive', 'formguard' ) ) as $h ) {
			echo '<th scope="col">' . esc_html( $h ) . '</th>';
		}
		echo '</tr></thead><tbody>';
		$labels = self::action_labels();
		foreach ( $result['rows'] as $row ) {
			$time = wp_date( get_option( 'date_format' ) . ' ' . get_option( 'time_format' ), strtotime( $row['created_at'] . ' UTC' ) );
			echo '<tr>';
			echo '<td>' . esc_html( (string) $time ) . '</td>';
			echo '<td>' . esc_html( self::form_label( $row ) ) . '</td>';
			echo '<td>' . esc_html( $row['field_type'] ) . '<br><code>' . esc_html( $row['field_name'] ) . '</code></td>';
			echo '<td>' . esc_html( $row['masked'] ) . '</td>';
			echo '<td>' . esc_html( $labels[ $row['action'] ] ?? $row['action'] ) . '<br><small>' . esc_html( self::result_detail( $row ) ) . '</small></td>';
			echo '<td>';
			foreach ( array_filter( explode( ',', $row['reasons'] ) ) as $reason ) {
				echo '<code>' . esc_html( $reason ) . '</code> ' . esc_html( MessageLabels::explain( $reason ) ) . '<br>';
			}
			echo '</td><td>';
			self::allow_buttons( $row );
			echo '</td></tr>';
		}
		echo '</tbody></table>';

		$pages = (int) ceil( $result['total'] / self::PER_PAGE );
		if ( $pages > 1 ) {
			$links = paginate_links(
				array(
					'base'    => add_query_arg( 'paged', '%#%' ),
					'format'  => '',
					'current' => $page,
					'total'   => $pages,
				)
			);
			echo '<div class="tablenav"><div class="tablenav-pages">' . wp_kses_post( (string) $links ) . '</div></div>';
		}
	}

	/**
	 * Local summary: blocks vs "Allow" clicks in the last 30 days. Counted
	 * from this site's own log table and a per-day click counter; nothing is sent anywhere.
	 */
	private static function render_summary() {
		$s = Log::stats();
		echo '<div class="formguard-summary" style="background:#fff;border:1px solid #c3c4c7;border-left:4px solid #0B6B57;padding:8px 12px;margin:12px 0;max-width:900px">';
		echo '<p style="margin:.3em 0"><strong>' . esc_html(
			sprintf(
				/* translators: %d: number of days */
				__( 'Last %d days', 'formguard' ),
				(int) $s['days']
			)
		) . '</strong></p><p style="margin:.3em 0">';
		$parts = array(
			/* translators: %d: number of form fields */
			sprintf( _n( '%d field blocked (visitor asked to fix it)', '%d fields blocked (visitor asked to fix them)', $s['blocked'], 'formguard' ), $s['blocked'] ),
			/* translators: %d: number of form fields */
			sprintf( _n( '%d field would have been blocked (monitor mode)', '%d fields would have been blocked (monitor mode)', $s['would_block'], 'formguard' ), $s['would_block'] ),
			/* translators: %d: number of clicks */
			sprintf( _n( '%d "Allow" click (false positive fixed)', '%d "Allow" clicks (false positives fixed)', $s['allow_clicks'], 'formguard' ), $s['allow_clicks'] ),
		);
		echo esc_html( implode( ' · ', $parts ) ) . '</p>';
		$note = __( 'Counted on this site only; nothing is sent anywhere.', 'formguard' );
		if ( (int) Options::get( 'retention_days' ) < $s['days'] ) {
			$note .= ' ' . sprintf(
				/* translators: %d: number of days */
				__( 'Log entries are kept for %d days, so older blocks are not counted.', 'formguard' ),
				(int) Options::get( 'retention_days' )
			);
		}
		echo '<p class="description" style="margin:.3em 0">' . esc_html( $note ) . '</p></div>';
	}

	/**
	 * Allow buttons for a row.
	 *
	 * @param array $row Log row.
	 */
	private static function allow_buttons( array $row ) {
		if ( ! in_array( $row['action'], array( 'blocked', 'would_block' ), true ) ) {
			return;
		}
		$targets = array();
		if ( '' !== $row['value_hash'] ) {
			$targets['value'] = 'email' === $row['field_type'] ? __( 'Allow this address', 'formguard' ) : __( 'Allow this value', 'formguard' );
		}
		if ( 'email' === $row['field_type'] && '' !== $row['email_domain'] ) {
			/* translators: %s: email domain */
			$targets['domain'] = sprintf( __( 'Allow all of %s', 'formguard' ), $row['email_domain'] );
		}
		foreach ( $targets as $what => $label ) {
			echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="display:inline">';
			wp_nonce_field( 'formguard_allow_' . (int) $row['id'] );
			echo '<input type="hidden" name="action" value="formguard_allow"><input type="hidden" name="id" value="' . (int) $row['id'] . '"><input type="hidden" name="what" value="' . esc_attr( $what ) . '">';
			submit_button( $label, 'small', '', false );
			echo '</form> ';
		}
	}

	/**
	 * A filter select.
	 *
	 * @param string $name    Name.
	 * @param string $all     "All" label.
	 * @param array  $options Options.
	 * @param string $current Current value.
	 */
	private static function select( $name, $all, array $options, $current ) {
		echo '<select name="' . esc_attr( $name ) . '"><option value="">' . esc_html( $all ) . '</option>';
		foreach ( $options as $value => $label ) {
			echo '<option value="' . esc_attr( $value ) . '" ' . selected( $current, $value, false ) . '>' . esc_html( $label ) . '</option>';
		}
		echo '</select> ';
	}

	/**
	 * "Allow this": add the value hash or the email domain to the site allow-list.
	 */
	public static function allow() {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- the nonce is per row id, verified on the next line.
		$id = isset( $_POST['id'] ) ? absint( $_POST['id'] ) : 0;
		SettingsPage::guard( 'formguard_allow_' . $id );
		$row = Log::get( $id );
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- verified by SettingsPage::guard() above.
		$what = isset( $_POST['what'] ) ? sanitize_key( wp_unslash( $_POST['what'] ) ) : '';
		if ( $row ) {
			if ( 'domain' === $what && 'email' === $row['field_type'] ) {
				Options::add_allow_domain( $row['email_domain'] );
				Log::count_allow_click();
			} elseif ( 'value' === $what ) {
				Options::add_allow_hash( $row['value_hash'], $row['field_type'], $row['masked'] );
				Log::count_allow_click();
			}
		}
		SettingsPage::back( 'allowed', array( 'tab' => 'log' ) );
	}
}
