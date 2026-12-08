<?php
/**
 * Result of validating one field.
 *
 * @package FormGuard
 */

namespace FormGuard\WP;

defined( 'ABSPATH' ) || exit;

/**
 * Value object.
 */
class Outcome {

	const PASSED      = 'passed';
	const BLOCKED     = 'blocked';
	const WOULD_BLOCK = 'would_block';
	const ALLOWED     = 'allowed';
	/** Accepted, but the submitted FormGuard token was broken, forged, expired or for another value. */
	const INVALID_TOKEN = 'invalid_token';

	/**
	 * The field.
	 *
	 * @var Field
	 */
	public $field;

	/**
	 * One of the constants above.
	 *
	 * @var string
	 */
	public $action = self::PASSED;

	/**
	 * Status: valid|invalid|risky|unknown.
	 *
	 * @var string
	 */
	public $status = 'valid';

	/**
	 * Where the verdict came from: api (a verified token), token (an unusable token), none (no
	 * token), local.
	 *
	 * @var string
	 */
	public $source = 'local';

	/**
	 * All reason codes found.
	 *
	 * @var string[]
	 */
	public $reasons = array();

	/**
	 * Reason codes that block under the site rules.
	 *
	 * @var string[]
	 */
	public $blocking = array();

	/**
	 * Suggested corrected value (typo), or null.
	 *
	 * @var string|null
	 */
	public $suggestion = null;

	/**
	 * Visitor message when blocked, else ''.
	 *
	 * @var string
	 */
	public $message = '';

	/**
	 * For a submit the browser script stopped and reported (Engine::report): the value is not
	 * known, only what the verdict token carries: array{hash: string, domain: string}. Else null.
	 *
	 * @var array|null
	 */
	public $reported = null;

	/**
	 * Constructor.
	 *
	 * @param Field $field Field.
	 */
	public function __construct( Field $field ) {
		$this->field = $field;
	}

	/**
	 * Should the integration show the message and stop the submission?
	 *
	 * @return bool
	 */
	public function blocks() {
		return self::BLOCKED === $this->action;
	}
}
