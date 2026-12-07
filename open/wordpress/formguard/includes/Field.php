<?php
/**
 * A protected form field as seen by an integration.
 *
 * @package FormGuard
 */

namespace FormGuard\WP;

defined( 'ABSPATH' ) || exit;

/**
 * Value object.
 */
class Field {

	/**
	 * HTML name attribute as submitted (used for token binding, protocol v1 §6).
	 *
	 * @var string
	 */
	public $name;

	/**
	 * Protocol type: email|phone|url, or name (checked locally only, never sent to the API).
	 *
	 * @var string
	 */
	public $type;

	/**
	 * Submitted value (unslashed).
	 *
	 * @var string
	 */
	public $value;

	/**
	 * Integration-specific key used to report the error (field id, tag name, …).
	 *
	 * @var string
	 */
	public $key;

	/**
	 * Constructor.
	 *
	 * @param string $name  HTML name.
	 * @param string $type  email|phone|url|name.
	 * @param string $value Value.
	 * @param string $key   Integration key (defaults to name).
	 */
	public function __construct( $name, $type, $value, $key = null ) {
		$this->name  = (string) $name;
		$this->type  = (string) $type;
		$this->value = is_scalar( $value ) ? (string) $value : '';
		$this->key   = null === $key ? $this->name : (string) $key;
	}
}
