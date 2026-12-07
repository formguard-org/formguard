<?php
/**
 * Privacy policy text, personal data exporter and eraser for the local log.
 *
 * @package FormGuard
 */

namespace FormGuard\WP;

defined( 'ABSPATH' ) || exit;

/**
 * GDPR hooks.
 */
class Privacy {

	/**
	 * Register hooks.
	 */
	public static function init() {
		add_action( 'admin_init', array( __CLASS__, 'policy_text' ) );
		add_filter( 'wp_privacy_personal_data_exporters', array( __CLASS__, 'register_exporter' ) );
		add_filter( 'wp_privacy_personal_data_erasers', array( __CLASS__, 'register_eraser' ) );
	}

	/**
	 * Suggested privacy policy text.
	 */
	public static function policy_text() {
		if ( ! function_exists( 'wp_add_privacy_policy_content' ) ) {
			return;
		}
		$connected = '' !== (string) Options::get( 'site_key' );
		$text      = '<p>' . esc_html__( 'This site uses FormGuard to check the email address, phone number and web address fields of its forms for mistakes, such as a misspelt email provider.', 'formguard' ) . '</p>';
		$text     .= '<p>' . esc_html__( 'Checks run in your browser and on this site\'s server. A record of checks that found a problem is kept in this site\'s own database for a limited time: the time, the form, the field type, the result, the email domain and a shortened address (for example j***@example.com), a shortened phone number, the host of a web address, and a one-way hash of the value. Full email addresses are not stored in this record.', 'formguard' ) . '</p>';
		if ( $connected ) {
			if ( Options::get( 'signals' ) ) {
				/* translators: 1: privacy policy URL, 2: terms URL */
				$sent = __( 'When you fill in a form, your browser also sends the following to the FormGuard check service (formguard.org): the domain of your email address and a one-way hash of the address (never the address itself), phone numbers and web addresses you enter, your IP address and basic browser signals. Message text is never sent. See the <a href="%1$s">FormGuard privacy policy</a> and <a href="%2$s">terms</a>.', 'formguard' );
			} else {
				/* translators: 1: privacy policy URL, 2: terms URL */
				$sent = __( 'When you fill in a form, your browser also sends the following to the FormGuard check service (formguard.org): the domain of your email address and a one-way hash of the address (never the address itself), phone numbers and web addresses you enter, and your IP address. Message text is never sent. See the <a href="%1$s">FormGuard privacy policy</a> and <a href="%2$s">terms</a>.', 'formguard' );
			}
			$text .= '<p>' . sprintf(
				wp_kses( $sent, array( 'a' => array( 'href' => array() ) ) ),
				esc_url( 'https://formguard.org/privacy' ),
				esc_url( 'https://formguard.org/terms' )
			) . '</p>';
		}
		wp_add_privacy_policy_content( 'FormGuard', wp_kses_post( $text ) );
	}

	/**
	 * Register the exporter.
	 *
	 * @param array $exporters Exporters.
	 * @return array
	 */
	public static function register_exporter( $exporters ) {
		$exporters['formguard'] = array(
			'exporter_friendly_name' => __( 'FormGuard check log', 'formguard' ),
			'callback'               => array( __CLASS__, 'export' ),
		);
		return $exporters;
	}

	/**
	 * Register the eraser.
	 *
	 * @param array $erasers Erasers.
	 * @return array
	 */
	public static function register_eraser( $erasers ) {
		$erasers['formguard'] = array(
			'eraser_friendly_name' => __( 'FormGuard check log', 'formguard' ),
			'callback'             => array( __CLASS__, 'erase' ),
		);
		return $erasers;
	}

	/**
	 * Export log rows for an email address (matched by its hash).
	 *
	 * @param string $email Email address.
	 * @param int    $page  Page (unused, at most 500 rows).
	 * @return array
	 */
	public static function export( $email, $page = 1 ) {
		unset( $page );
		$items = array();
		foreach ( Log::rows_for_email( $email ) as $row ) {
			$items[] = array(
				'group_id'    => 'formguard',
				'group_label' => __( 'FormGuard check log', 'formguard' ),
				'item_id'     => 'formguard-' . (int) $row['id'],
				'data'        => array(
					array(
						'name'  => __( 'Time (UTC)', 'formguard' ),
						'value' => $row['created_at'],
					),
					array(
						'name'  => __( 'Form', 'formguard' ),
						'value' => $row['integration'] . ' ' . $row['form_id'],
					),
					array(
						'name'  => __( 'Result', 'formguard' ),
						'value' => $row['action'] . ' (' . $row['reasons'] . ')',
					),
					array(
						'name'  => __( 'Stored value', 'formguard' ),
						'value' => $row['masked'],
					),
				),
			);
		}
		return array(
			'data' => $items,
			'done' => true,
		);
	}

	/**
	 * Erase log rows for an email address.
	 *
	 * @param string $email Email address.
	 * @param int    $page  Page.
	 * @return array
	 */
	public static function erase( $email, $page = 1 ) {
		unset( $page );
		$ids     = wp_list_pluck( Log::rows_for_email( $email ), 'id' );
		$removed = Log::delete_ids( $ids );
		return array(
			'items_removed'  => $removed,
			'items_retained' => false,
			'messages'       => array(),
			'done'           => count( $ids ) < 500,
		);
	}
}
