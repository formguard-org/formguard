<?php
/**
 * Server-side enforcement core, shared by every integration.
 *
 * For each protected field: site allow/block-lists, local checks (SDK), the verdict token
 * (protocol v1 §6) when present, the site rules (Policy), the mode (monitor/active) and the
 * fail mode. Integrations only translate their form plugin's data into Field objects and
 * an Outcome back into that plugin's native field error.
 *
 * @package FormGuard
 */

namespace FormGuard\WP;

use FormGuard\Sdk\Check\EmailCheck;
use FormGuard\Sdk\Check\Lists;
use FormGuard\Sdk\Check\PhoneCheck;
use FormGuard\Sdk\Check\Result;
use FormGuard\Sdk\Check\UrlCheck;
use FormGuard\Sdk\Email;
use FormGuard\Sdk\Hash;
use FormGuard\Sdk\Policy;
use FormGuard\Sdk\Token\FieldVerdict;
use FormGuard\Sdk\Token\KeySet;
use FormGuard\Sdk\Token\Verifier;
use FormGuard\Sdk\Token\VerifyResult;

defined( 'ABSPATH' ) || exit;

/**
 * Validation engine.
 */
class Engine {

	/**
	 * Shared instance.
	 *
	 * @var Engine|null
	 */
	private static $instance = null;

	/**
	 * Returns a KeySet; called with true to force a refresh (unknown kid).
	 *
	 * @var callable
	 */
	private $keys;

	/**
	 * Lists.
	 *
	 * @var Lists|null
	 */
	private $lists;

	/**
	 * Receives (Outcome, integration, form id).
	 *
	 * @var callable
	 */
	private $logger;

	/**
	 * Returns unix time.
	 *
	 * @var callable
	 */
	private $clock;

	/**
	 * Per-request memo so a field validated twice is logged once.
	 *
	 * @var Outcome[]
	 */
	private $memo = array();

	/**
	 * Constructor; every dependency is injectable for tests.
	 *
	 * @param callable|null $keys   KeySet provider.
	 * @param Lists|null    $lists  Lists.
	 * @param callable|null $logger Logger.
	 * @param callable|null $clock  Clock.
	 */
	public function __construct( $keys = null, $lists = null, $logger = null, $clock = null ) {
		$this->keys   = $keys ? $keys : array( Keys::class, 'keyset' );
		$this->lists  = $lists;
		$this->logger = $logger ? $logger : array( Log::class, 'record' );
		$this->clock  = $clock ? $clock : 'time';
	}

	/**
	 * Shared instance.
	 *
	 * @return Engine
	 */
	public static function instance() {
		if ( null === self::$instance ) {
			self::$instance = new self();
		}
		return self::$instance;
	}

	/**
	 * Replace the shared instance (tests).
	 *
	 * @param Engine|null $engine Engine.
	 */
	public static function set_instance( $engine ) {
		self::$instance = $engine;
	}

	/**
	 * Is this integration/form protected right now?
	 *
	 * @param string $integration Integration id.
	 * @param string $form_id     Form id.
	 * @return bool
	 */
	public static function applies( $integration, $form_id ) {
		return Options::integration_enabled( $integration ) && ! Options::form_excluded( $integration, (string) $form_id );
	}

	/**
	 * The submitted token, sanitised; '' when absent or malformed.
	 *
	 * @return string
	 */
	public static function token_from_request() {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- the form plugin verifies its own nonce; the token is itself signed.
		$raw = isset( $_POST['formguard_token'] ) ? sanitize_text_field( wp_unslash( $_POST['formguard_token'] ) ) : '';
		return self::clean_token( $raw );
	}

	/**
	 * A token from any source (some form plugins post the form as one encoded string),
	 * '' when absent or malformed.
	 *
	 * @param mixed $raw Raw token.
	 * @return string
	 */
	public static function clean_token( $raw ) {
		$raw = is_string( $raw ) ? trim( $raw ) : '';
		if ( strlen( $raw ) > Verifier::MAX_TOKEN_LENGTH || ! preg_match( '/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/', $raw ) ) {
			return '';
		}
		return $raw;
	}

	/**
	 * Validate the protected fields of one submission.
	 *
	 * @param string      $integration Integration id.
	 * @param string      $form_id     Form id.
	 * @param Field[]     $fields      Fields.
	 * @param string|null $token       Token, or null to read it from the request.
	 * @return Outcome[] keyed by Field::$key
	 */
	public function check( $integration, $form_id, array $fields, $token = null ) {
		$out = array();
		if ( ! function_exists( 'mb_strtolower' ) ) {
			// Without mbstring the SDK cannot run; let everything through rather than fail.
			foreach ( $fields as $f ) {
				$out[ $f->key ] = new Outcome( $f );
			}
			return $out;
		}
		$token    = null === $token ? self::token_from_request() : (string) $token;
		$site_key = (string) Options::get( 'site_key' );
		$verify   = null;
		$todo     = array();
		foreach ( $fields as $f ) {
			$memo_key = hash( 'sha256', $integration . '|' . $form_id . '|' . $f->name . '|' . $f->type . '|' . $f->value . '|' . $token );
			if ( isset( $this->memo[ $memo_key ] ) ) {
				$out[ $f->key ] = $this->memo[ $memo_key ];
				continue;
			}
			$todo[ $memo_key ] = $f;
		}
		// Names are checked locally only and are never part of a verdict token.
		$api_fields = array_filter(
			$todo,
			static function ( Field $f ) {
				return 'name' !== $f->type;
			}
		);
		if ( $api_fields && '' !== $site_key && '' !== $token ) {
			$verify = $this->verify( $token, $site_key, array_values( $api_fields ) );
		}
		foreach ( $todo as $memo_key => $f ) {
			$o = $this->check_field( $f, $verify, '' !== $site_key );
			if ( Outcome::PASSED !== $o->action || $o->reasons || Options::get( 'log_valid' ) ) {
				call_user_func( $this->logger, $o, $integration, (string) $form_id );
			}
			$this->memo[ $memo_key ] = $o;
			$out[ $f->key ]          = $o;
		}
		return $out;
	}

	/**
	 * Verify the token against the fields; refresh keys once on an unknown kid.
	 *
	 * @param string  $token    Token.
	 * @param string  $site_key Site key.
	 * @param Field[] $fields   Fields.
	 * @return VerifyResult
	 */
	private function verify( $token, $site_key, array $fields ) {
		$list = array();
		foreach ( $fields as $f ) {
			$list[] = array(
				'name'  => $f->name,
				'type'  => $f->type,
				'value' => $f->value,
			);
		}
		$all = array( 'valid', 'invalid', 'risky', 'unknown' ); // the Policy decides, not the verifier.
		$r   = $this->verifier( $site_key, false )->verify( $token, $list, $all );
		if ( 'unknown_kid' === $r->reason ) {
			$r = $this->verifier( $site_key, true )->verify( $token, $list, $all );
		}
		return $r;
	}

	/**
	 * Build a verifier.
	 *
	 * @param string $site_key Site key.
	 * @param bool   $refresh  Refresh keys first.
	 * @return Verifier
	 */
	private function verifier( $site_key, $refresh ) {
		$keys = call_user_func( $this->keys, $refresh );
		return new Verifier( $keys instanceof KeySet ? $keys : new KeySet(), $site_key, 60, $this->clock );
	}

	/**
	 * Lists, loaded lazily from the plugin's lists/ directory.
	 *
	 * @return Lists
	 */
	private function lists() {
		if ( null === $this->lists ) {
			$dir         = (string) apply_filters( 'formguard_lists_dir', FORMGUARD_DIR . 'lists' );
			$this->lists = Lists::fromDirectory( $dir );
		}
		return $this->lists;
	}

	/**
	 * Decide one field.
	 *
	 * @param Field             $f        Field.
	 * @param VerifyResult|null $verify   Token result, null when no token.
	 * @param bool              $has_site Site key configured.
	 * @return Outcome
	 */
	private function check_field( Field $f, $verify, $has_site ) {
		$o     = new Outcome( $f );
		$value = Email::trim( $f->value );
		if ( null === $value || '' === $value ) {
			return $o; // Required-ness is the form plugin's job.
		}

		if ( 'name' === $f->type ) {
			return $this->check_name( $o, $value );
		}

		$local = $this->local( $f->type, $value );
		$hash  = Hash::forField( $f->type, $value );
		$dom   = 'email' === $f->type ? ( $local->details['domain'] ?? null ) : null;

		// Site allow-list: a domain or the exact value the admin approved.
		if ( ( null !== $hash && isset( Options::allow_hashes()[ $hash ] ) )
			|| ( null !== $dom && self::domain_listed( $dom, Options::allow_domains() ) ) ) {
			$o->action  = Outcome::ALLOWED;
			$o->reasons = $local->reasons;
			return $o;
		}

		$policy        = new Policy(
			array(
				'block_disposable' => (bool) Options::get( 'block_disposable' ),
				'block_role'       => (bool) Options::get( 'block_role' ),
				'block_free'       => (bool) Options::get( 'block_free' ),
				'block_typos'      => (bool) Options::get( 'block_typos' ),
				'block_voip'       => (bool) Options::get( 'block_voip' ),
				'block_risky'      => (bool) Options::get( 'block_risky' ),
			)
		);
		$o->reasons    = $local->reasons;
		$o->status     = $local->status;
		$o->suggestion = $local->suggestion;
		$blocking      = $policy->blocking( $f->type, $local->reasons, null, $local->details );

		if ( null !== $dom && self::domain_listed( $dom, Options::block_domains() ) ) {
			array_unshift( $blocking, 'blocklisted' );
			$o->reasons[] = 'blocklisted';
			$o->status    = Result::INVALID;
		}

		$fv = $verify ? $verify->field( $f->name ) : null;
		if ( $verify && $verify->tokenValid() && $fv && FieldVerdict::BOUND === $fv->binding ) {
			$o->source  = 'api';
			$o->status  = (string) $fv->status;
			$o->reasons = array_values( array_unique( array_merge( $o->reasons, $fv->reasons ) ) );
			$api_block  = $policy->blocking( $f->type, $fv->reasons, $fv->status );
			$blocking   = array_values( array_unique( array_merge( $blocking, $api_block ) ) );
		} elseif ( $has_site && 'closed' === Options::get( 'fail_mode' ) && ! $blocking
			&& ! ( $fv && FieldVerdict::UNHASHABLE === $fv->binding ) ) {
			// Fail closed: no usable verdict for this field. The visitor can simply resubmit
			// once the browser script has checked the field.
			$blocking     = array( 'unverified' );
			$o->reasons[] = 'unverified';
			$o->status    = 'unknown';
		}

		// Message order shared by every client (open/spec/messages.json): a typo with a
		// suggestion first, because its message carries the fix.
		$o->blocking = Messages::order( $blocking, (bool) $o->suggestion );
		if ( ! $blocking ) {
			return $o;
		}
		$o->action  = 'monitor' === Options::effective_mode( (int) call_user_func( $this->clock ) ) ? Outcome::WOULD_BLOCK : Outcome::BLOCKED;
		$suggestion = null;
		if ( 'typo_suspected' === $o->blocking[0] && $o->suggestion ) {
			$at         = strrpos( $value, '@' );
			$suggestion = substr( $value, 0, false === $at ? 0 : $at ) . '@' . $o->suggestion;
		}
		$o->message = Messages::visitor( $f->type, $o->blocking[0], $suggestion );
		return $o;
	}

	/**
	 * Decide a name field: local heuristics only (NameCheck), never the API or fail mode.
	 * A link blocks (rule block_name_url, on by default); too short, random-looking or
	 * profane names are "risky" and block only with block_name_risky.
	 *
	 * @param Outcome $o     Outcome for the field.
	 * @param string  $value Trimmed value.
	 * @return Outcome
	 */
	private function check_name( Outcome $o, $value ) {
		$hash = Hash::value( $value );
		if ( isset( Options::allow_hashes()[ $hash ] ) ) {
			$o->action  = Outcome::ALLOWED;
			$o->reasons = NameCheck::check( $value );
			return $o;
		}
		$o->reasons = NameCheck::check( $value );
		$o->status  = NameCheck::status( $o->reasons );
		$blocking   = array();
		foreach ( $o->reasons as $reason ) {
			$rule = 'contains_url' === $reason ? 'block_name_url' : 'block_name_risky';
			if ( Options::get( $rule ) ) {
				$blocking[] = $reason;
			}
		}
		$o->blocking = Messages::order( $blocking, false );
		if ( ! $blocking ) {
			return $o;
		}
		$o->action  = 'monitor' === Options::effective_mode( (int) call_user_func( $this->clock ) ) ? Outcome::WOULD_BLOCK : Outcome::BLOCKED;
		$o->message = Messages::visitor( 'name', $o->blocking[0] );
		return $o;
	}

	/**
	 * Run the SDK local check for a type.
	 *
	 * @param string $type  email|phone|url.
	 * @param string $value Trimmed value.
	 * @return Result
	 */
	private function local( $type, $value ) {
		switch ( $type ) {
			case 'email':
				return ( new EmailCheck( $this->lists() ) )->check( $value );
			case 'phone':
				return ( new PhoneCheck( Options::allowed_countries() ) )->check( $value );
			case 'url':
				return ( new UrlCheck() )->check( $value );
		}
		return new Result( $type );
	}

	/**
	 * Domain or a parent domain is on a list.
	 *
	 * @param string   $domain Domain.
	 * @param string[] $domains List.
	 * @return bool
	 */
	public static function domain_listed( $domain, array $domains ) {
		$d = strtolower( $domain );
		while ( '' !== $d ) {
			if ( in_array( $d, $domains, true ) ) {
				return true;
			}
			$dot = strpos( $d, '.' );
			$d   = false === $dot ? '' : substr( $d, $dot + 1 );
		}
		return false;
	}

	/**
	 * Reset the per-request memo (tests).
	 */
	public function reset() {
		$this->memo = array();
	}
}
