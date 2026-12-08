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
		wp_add_privacy_policy_content( 'FormGuard', wp_kses_post( self::suggested_text() ) );
	}

	/**
	 * The suggested privacy policy paragraphs (HTML), matching what the plugin stores and,
	 * once switched on, what visitors' browsers send.
	 *
	 * @return string
	 */
	public static function suggested_text() {
		$text  = '<p>' . esc_html__( 'This site uses FormGuard to check the email address, phone number and web address fields of its forms for mistakes, such as a misspelt email provider.', 'formguard' ) . '</p>';
		$text .= '<p>' . esc_html__( 'Form fields are checked by the FormGuard check service while you fill them in; this site\'s server confirms the result when you send the form. A record of checks that found a problem is kept in this site\'s own database for a limited time: the time, the form, the field name and type, the result, the email domain and a shortened address (for example j***@example.com), a shortened phone number, the host of a web address, and a one-way hash of the value. Full email addresses are not stored in this record.', 'formguard' ) . '</p>';
		if ( ! Options::connected() ) {
			return $text;
		}
		$sent = esc_html__( 'When you fill in a form, your browser sends the following to the FormGuard check service (formguard.org): the domain of your email address and a one-way hash of the address (never the address itself), the phone numbers and web addresses you enter, the names and types of those form fields, and the address of the page. Like any request on the web, it also carries your IP address and the usual browser headers (such as browser type, language and the referring page).', 'formguard' );
		if ( Options::get( 'signals' ) ) {
			$sent .= ' ' . esc_html__( 'It also sends basic browser signals (time zone, languages, screen size and similar device details), which help FormGuard tell real browsers from automated scripts. The time zone and languages also help work out which country a phone number written without a country code belongs to; no other check result depends on them.', 'formguard' );
		}
		/* translators: 1: privacy policy URL, 2: terms URL */
		$links = __( 'Message text is never sent. See the <a href="%1$s">FormGuard privacy policy</a> and <a href="%2$s">terms</a>.', 'formguard' );
		$sent .= ' ' . sprintf(
			wp_kses( $links, array( 'a' => array( 'href' => array() ) ) ),
			esc_url( 'https://formguard.org/privacy' ),
			esc_url( 'https://formguard.org/terms' )
		);
		return $text . '<p>' . $sent . '</p>';
	}

	/**
	 * Value hashes the log may hold for a person, found from their email address: the
	 * address itself, and, when this site knows them, their website (user profile, comments)
	 * and phone numbers (WooCommerce billing and shipping phone). The log stores phone
	 * numbers and web addresses only as a hash of what was typed, so a value typed
	 * differently from the stored one is not found; the URL is also tried without its scheme
	 * and trailing slash.
	 *
	 * @param string $email Email address.
	 * @return string[] SHA-256 hex hashes
	 */
	public static function hashes_for( $email ) {
		$email  = (string) $email;
		$hashes = array( \FormGuard\Sdk\Hash::email( $email ) );
		$urls   = array();
		$phones = array();
		$user   = function_exists( 'get_user_by' ) ? get_user_by( 'email', $email ) : false;
		if ( $user ) {
			$urls[] = (string) $user->user_url;
			foreach ( array( 'billing_phone', 'shipping_phone' ) as $meta ) {
				$phones[] = (string) get_user_meta( $user->ID, $meta, true );
			}
		}
		if ( function_exists( 'get_comments' ) && is_email( $email ) ) {
			$comments = get_comments(
				array(
					'author_email' => $email,
					'number'       => 200,
					'status'       => 'all',
				)
			);
			foreach ( (array) $comments as $c ) {
				$urls[] = (string) $c->comment_author_url;
			}
		}
		foreach ( array_unique( $urls ) as $url ) {
			$bare = rtrim( (string) preg_replace( '~^https?://~i', '', $url ), '/' );
			foreach ( array( $url, rtrim( $url, '/' ), $bare ) as $v ) {
				if ( '' !== trim( $v ) ) {
					$hashes[] = \FormGuard\Sdk\Hash::value( $v );
				}
			}
		}
		foreach ( array_unique( $phones ) as $phone ) {
			if ( '' !== trim( $phone ) ) {
				$hashes[] = \FormGuard\Sdk\Hash::value( $phone );
			}
		}
		return array_values( array_unique( array_filter( $hashes ) ) );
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
	 * Export log rows for an email address (matched by its hash, and by the hashes of the
	 * person's website and phone numbers this site knows; see hashes_for()).
	 *
	 * @param string $email Email address.
	 * @param int    $page  Page (unused, at most 500 rows).
	 * @return array
	 */
	public static function export( $email, $page = 1 ) {
		unset( $page );
		$items = array();
		foreach ( Log::rows_for_hashes( self::hashes_for( $email ) ) as $row ) {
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
						'name'  => __( 'Field', 'formguard' ),
						'value' => $row['field_type'] . ' ' . $row['field_name'],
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
	 * Erase log rows for an email address (the same rows as the export).
	 *
	 * @param string $email Email address.
	 * @param int    $page  Page.
	 * @return array
	 */
	public static function erase( $email, $page = 1 ) {
		unset( $page );
		$ids     = wp_list_pluck( Log::rows_for_hashes( self::hashes_for( $email ) ), 'id' );
		$removed = Log::delete_ids( $ids );
		return array(
			'items_removed'  => $removed,
			'items_retained' => false,
			'messages'       => array(),
			'done'           => count( $ids ) < 500,
		);
	}
}
