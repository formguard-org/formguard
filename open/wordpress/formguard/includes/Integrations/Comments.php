<?php
/**
 * WordPress comments: author name (local name checks), email and website. WordPress core reports comment errors
 * with wp_die() and a back link (that is how its own "please fill the required fields"
 * error works); the visitor's text stays in the browser history.
 *
 * @package FormGuard
 */

namespace FormGuard\WP\Integrations;

use FormGuard\WP\Field;
use FormGuard\WP\Frontend;

defined( 'ABSPATH' ) || exit;

/**
 * Core comments integration.
 */
class Comments extends Integration {

	/**
	 * Id.
	 *
	 * @return string
	 */
	public static function id() {
		return 'comments';
	}

	/**
	 * Always available.
	 *
	 * @return bool
	 */
	public static function available() {
		return true;
	}

	/**
	 * Hooks.
	 */
	public function register() {
		add_filter( 'preprocess_comment', array( $this, 'validate' ), 20 );
		add_action( 'comment_form_before', array( Frontend::class, 'need' ) );
	}

	/**
	 * Validate a new comment.
	 *
	 * @param array $data Comment data.
	 * @return array
	 */
	public function validate( $data ) {
		// Logged-in users, pingbacks/trackbacks and admin replies are not checked.
		if ( ! empty( $data['user_id'] ) || ! empty( $data['user_ID'] ) || ( isset( $data['comment_type'] ) && in_array( $data['comment_type'], array( 'pingback', 'trackback' ), true ) ) ) {
			return $data;
		}
		$post_id = (string) ( $data['comment_post_ID'] ?? '' );
		$list    = array();
		if ( ! empty( $data['comment_author'] ) ) {
			$list[] = new Field( 'author', 'name', (string) $data['comment_author'] );
		}
		if ( ! empty( $data['comment_author_email'] ) ) {
			$list[] = new Field( 'email', 'email', (string) $data['comment_author_email'] );
		}
		if ( ! empty( $data['comment_author_url'] ) ) {
			$list[] = new Field( 'url', 'url', (string) $data['comment_author_url'] );
		}
		foreach ( $this->check( $post_id, $list ) as $outcome ) {
			if ( $outcome->blocks() ) {
				wp_die(
					'<p>' . esc_html( $outcome->message ) . '</p>',
					esc_html__( 'Please check your comment details', 'formguard' ),
					array(
						'response'  => 400,
						'back_link' => true,
					)
				);
			}
		}
		return $data;
	}
}
