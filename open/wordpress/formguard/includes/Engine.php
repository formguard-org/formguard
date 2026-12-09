<?php
/**
 * Server-side enforcement core, shared by every integration.
 *
 * The plugin's one check of its own is value syntax (spec §2.1, the bundled SDK's Syntax class:
 * the same rules as the browser script, the server SDKs and the API). Every email, phone and URL
 * field an integration declares is checked first, in every mode, with or without a token, also
 * with JavaScript off, on a direct POST and with the API down; a failure blocks with that reason
 * and the type's message (monitor mode: would block, logged). A field without a valid token
 * entry bound to its value has no API answer, so the fallback applies too (a phone number also
 * needs 4-17 digits, 6-17 with a plus).
 * Neither the allow-list nor the API's answer for the same value undoes a syntax failure. This
 * is also the API-down fallback.
 *
 * Every other verdict comes from the FormGuard API. The browser script asks the API and puts the
 * signed verdict token (spec §6, bound to this site's domain and to the exact values) into the
 * form; this engine verifies that token offline (each field bound to the type its form plugin
 * declares, spec §6), applies the site's rules (Rules) to the API's verdict, the mode
 * (monitor/active) and logs the result. There is no block-list. A well-formed value without a
 * valid verdict (API unreachable, script blocked, JavaScript off, a changed value, a verdict for
 * another field type, an address that cannot be hashed) is accepted: fail open, unless the site
 * switched on the optional strict setting, which refuses such a submission with the "please
 * submit again" message. Either way a broken, forged or mismatched token is logged, and a
 * submission without any token is counted (Log::count_unchecked), not logged (a syntax block
 * is logged too). The site's allow-list only ever lets a well-formed value through.
 * Integrations only translate their form plugin's data into Field objects and an Outcome back
 * into that plugin's native field error.
 *
 * @package FormGuard
 */

namespace FormGuard\WP;

use FormGuard\Sdk\Email;
use FormGuard\Sdk\Hash;
use FormGuard\Sdk\Policy;
use FormGuard\Sdk\Syntax;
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
	 * Field types the API checks and the server enforces.
	 *
	 * @var string[]
	 */
	const TYPES = array( 'email', 'phone', 'url' );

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
	 * Receives (bool refused) for a submission without a token.
	 *
	 * @var callable
	 */
	private $counter;

	/**
	 * Per-request memo so a field validated twice is logged once.
	 *
	 * @var Outcome[]
	 */
	private $memo = array();

	/**
	 * Forms whose missing token was already counted in this request (integration|form id):
	 * some integrations validate one field at a time.
	 *
	 * @var bool[]
	 */
	private $counted = array();

	/**
	 * Token-level verifier reasons that mean the token is not usable for this site. The other
	 * token-level reasons (sodium_missing; unknown_kid while this site has no keys at all) mean
	 * this server cannot verify anything: never held against the visitor.
	 *
	 * @var string[]
	 */
	const INVALID_REASONS = array( 'malformed', 'unknown_kid', 'bad_signature', 'bad_version', 'site_mismatch', 'site_key_mismatch' );

	/**
	 * Constructor; every dependency is injectable for tests.
	 *
	 * @param callable|null $keys   KeySet provider.
	 * @param callable|null $logger Logger.
	 * @param callable|null $clock   Clock.
	 * @param callable|null $counter Receives (bool refused) once per submission without a token.
	 */
	public function __construct( $keys = null, $logger = null, $clock = null, $counter = null ) {
		$this->keys    = $keys ? $keys : array( Keys::class, 'keyset' );
		$this->logger  = $logger ? $logger : array( Log::class, 'record' );
		$this->clock   = $clock ? $clock : 'time';
		$this->counter = $counter ? $counter : array( Log::class, 'count_unchecked' );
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
	 * Is this integration/form protected right now? Never before the site is connected.
	 *
	 * @param string $integration Integration id.
	 * @param string $form_id     Form id.
	 * @return bool
	 */
	public static function applies( $integration, $form_id ) {
		return Options::connected() && Options::integration_enabled( $integration ) && ! Options::form_excluded( $integration, (string) $form_id );
	}

	/**
	 * The submitted token, sanitised; '' when absent or malformed.
	 *
	 * @return string
	 */
	public static function token_from_request() {
		return self::clean_token( self::raw_token_from_request() );
	}

	/**
	 * The submitted token as posted (sanitised text, not yet checked), '' when absent.
	 *
	 * @return string
	 */
	public static function raw_token_from_request() {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- the form plugin verifies its own nonce; the token is itself signed.
		return isset( $_POST['formguard_token'] ) ? sanitize_text_field( wp_unslash( $_POST['formguard_token'] ) ) : '';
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
	 * @param Field[]     $fields      Fields (email|phone|url; other types are ignored).
	 * @param string|null $token       Token as submitted (raw), or null to read it from the request.
	 * @return Outcome[] keyed by Field::$key
	 */
	public function check( $integration, $form_id, array $fields, $token = null ) {
		$out    = array();
		$raw    = null === $token ? self::raw_token_from_request() : ( is_string( $token ) ? $token : '' );
		$token  = self::clean_token( $raw );
		$posted = '' !== trim( $raw );
		$verify = null;
		$todo   = array();
		foreach ( $fields as $f ) {
			if ( ! in_array( $f->type, self::TYPES, true ) || ! function_exists( 'mb_strtolower' ) ) {
				$out[ $f->key ] = new Outcome( $f ); // Not checked (the SDK needs mbstring).
				continue;
			}
			$memo_key = hash( 'sha256', $integration . '|' . $form_id . '|' . $f->name . '|' . $f->type . '|' . $f->value . '|' . $token );
			if ( isset( $this->memo[ $memo_key ] ) ) {
				$out[ $f->key ] = $this->memo[ $memo_key ];
				continue;
			}
			$todo[ $memo_key ] = $f;
		}
		if ( $todo && '' !== $token && Options::connected() ) {
			$verify = $this->verify( $token, Options::site_domain(), array_values( $todo ) );
		}
		$state   = $this->token_state( $posted, $token, $verify );
		$missing = false;
		$refused = false;
		foreach ( $todo as $memo_key => $f ) {
			$o     = $this->check_field( $f, $verify, $state );
			$local = 'local' === $o->source && Outcome::PASSED !== $o->action;
			if ( 'none' === $state && ( $local || in_array( 'token_missing', $o->reasons, true ) ) ) {
				// No token at all: counted per submission, not logged (a bot flood would fill the
				// log) -- except a syntax block, which is logged like any block.
				$missing = true;
				$refused = $refused || Outcome::PASSED !== $o->action;
			}
			if ( $local || ( ! in_array( 'token_missing', $o->reasons, true )
				&& ( Outcome::PASSED !== $o->action || array_diff( $o->reasons, self::INFORMATIONAL ) || Options::get( 'log_valid' ) ) ) ) {
				call_user_func( $this->logger, $o, $integration, (string) $form_id );
			}
			$this->memo[ $memo_key ] = $o;
			$out[ $f->key ]          = $o;
		}
		$form = $integration . '|' . $form_id;
		if ( $missing && ! isset( $this->counted[ $form ] ) ) {
			$this->counted[ $form ] = true;
			call_user_func( $this->counter, $refused );
		}
		if ( 'valid' === $state ) {
			Options::note_verified( (int) call_user_func( $this->clock ) );
		}
		return $out;
	}

	/**
	 * Reasons that alone are no reason to log a passing value: a free provider is information
	 * (it blocks only with the business-email setting, and is then logged as a block).
	 *
	 * @var string[]
	 */
	const INFORMATIONAL = array( 'free_provider' );

	/**
	 * What the submitted token is worth: 'none' (no token posted), 'invalid' (malformed, forged,
	 * bad signature, another site, unknown key), 'expired', 'valid', or 'unverifiable' (this
	 * server cannot verify: no keys downloaded yet, or no sodium).
	 *
	 * @param bool              $posted A token was posted.
	 * @param string            $token  Clean token ('' when malformed).
	 * @param VerifyResult|null $verify Verifier result.
	 * @return string
	 */
	private function token_state( $posted, $token, $verify ) {
		if ( ! $posted ) {
			return 'none';
		}
		if ( '' === $token ) {
			return 'invalid';
		}
		if ( ! $verify ) {
			return 'unverifiable';
		}
		if ( $verify->tokenValid() ) {
			return 'valid';
		}
		if ( 'unknown_kid' === $verify->reason ) {
			$keys = call_user_func( $this->keys, false );
			if ( ! $keys instanceof KeySet || $keys->isEmpty() ) {
				return 'unverifiable';
			}
		}
		if ( in_array( $verify->reason, array( 'expired', 'not_yet_valid' ), true ) ) {
			return 'expired';
		}
		return in_array( $verify->reason, self::INVALID_REASONS, true ) ? 'invalid' : 'unverifiable';
	}

	/**
	 * Log a submit the browser script stopped (active mode). Such a submit never reaches the
	 * form plugin, so the script reports it (Report: same-origin endpoint). Nothing in the report
	 * is trusted except the verdict token: its signature, site domain and expiry are verified
	 * with the bundled SDK, and only token entries named in the report whose signed status
	 * blocks under this site's rules are logged (masked: the token holds no value, only the
	 * binding hash and, for email, the domain). Values on the site's allow-list are skipped. The
	 * current mode does not matter: a script in monitor mode never stops or reports a submit, so
	 * a report while this site is in monitor mode comes from a page cached in active mode that
	 * really stopped the submit -- it is logged as blocked, as it happened.
	 *
	 * @param string   $token   Verdict token.
	 * @param string[] $names   Field names the script blocked on.
	 * @param string   $form_id Form identifier from the page (informational only).
	 * @return int Entries logged.
	 */
	public function report( $token, array $names, $form_id ) {
		$token = self::clean_token( $token );
		if ( '' === $token || ! $names || ! Options::connected() || ! function_exists( 'mb_strtolower' ) ) {
			return 0;
		}
		$domain = Options::site_domain();
		$r      = $this->verifier( $domain, false )->decode( $token );
		if ( 'unknown_kid' === $r->reason ) {
			$r = $this->verifier( $domain, true )->decode( $token );
		}
		if ( ! $r->accepted || ! is_array( $r->payload ) || ! is_array( $r->payload['f'] ?? null ) ) {
			return 0;
		}
		$logged = 0;
		$seen   = array();
		foreach ( $r->payload['f'] as $e ) {
			$entry = self::report_entry( $e );
			if ( null === $entry || isset( $seen[ $entry['n'] ] ) || ! in_array( $entry['n'], $names, true ) ) {
				continue;
			}
			$seen[ $entry['n'] ] = true;
			if ( isset( Options::allow_hashes()[ $entry['h'] ] )
				|| ( '' !== $entry['d'] && self::domain_listed( $entry['d'], Options::allow_domains() ) ) ) {
				continue; // The site's allow-list lets it through (the script does not block it either).
			}
			$blocking = self::site_rules( $entry['t'], $entry['r'], $entry['s'], $this->policy()->blocking( $entry['t'], $entry['r'], $entry['s'] ), $entry['c'] );
			if ( ! $blocking ) {
				continue;
			}
			$o           = new Outcome( new Field( $entry['n'], $entry['t'], '' ) );
			$o->action   = Outcome::BLOCKED;
			$o->source   = 'api';
			$o->status   = $entry['s'];
			$o->reasons  = $entry['r'];
			$o->blocking = Messages::order( $blocking, false );
			$o->reported = array(
				'hash'   => $entry['h'],
				'domain' => $entry['d'],
			);
			call_user_func( $this->logger, $o, 'browser', $form_id );
			++$logged;
		}
		return $logged;
	}

	/**
	 * One well-formed entry of a verified token's `f` list, or null.
	 *
	 * @param mixed $e Entry.
	 * @return array{n: string, t: string, h: string, d: string, s: string, r: string[], c: string|null}|null
	 */
	private static function report_entry( $e ) {
		if ( ! is_array( $e ) || ! is_string( $e['n'] ?? null ) || '' === $e['n'] || ! in_array( $e['t'] ?? null, self::TYPES, true )
			|| ! is_string( $e['h'] ?? null ) || ! preg_match( '/^[a-f0-9]{64}$/', $e['h'] )
			|| ! in_array( $e['s'] ?? null, array( 'valid', 'invalid', 'risky', 'unknown' ), true ) ) {
			return null;
		}
		$reasons = array();
		foreach ( is_array( $e['r'] ?? null ) ? $e['r'] : array() as $reason ) {
			if ( is_string( $reason ) && preg_match( '/^[a-z0-9_]{1,40}$/', $reason ) ) {
				$reasons[] = $reason;
			}
		}
		$domain = 'email' === $e['t'] && is_string( $e['d'] ?? null ) ? Options::clean_domain( $e['d'] ) : '';
		// The phone number's country (token `c`, spec §6), when the API read a valid number.
		$country = 'phone' === $e['t'] && is_string( $e['c'] ?? null ) && preg_match( '/^[A-Z]{2}$/', $e['c'] ) ? $e['c'] : null;
		return array(
			'n' => mb_substr( $e['n'], 0, 191, 'UTF-8' ),
			't' => $e['t'],
			'h' => $e['h'],
			'd' => $domain,
			's' => $e['s'],
			'r' => array_slice( array_values( array_unique( $reasons ) ), 0, 10 ),
			'c' => $country,
		);
	}

	/**
	 * Verify the token against the fields; refresh keys once on an unknown kid.
	 *
	 * @param string  $token  Token.
	 * @param string  $domain This site's domain (token `sd`).
	 * @param Field[] $fields Fields.
	 * @return VerifyResult
	 */
	private function verify( $token, $domain, array $fields ) {
		$list = array();
		foreach ( $fields as $f ) {
			// The type is the one this site's form plugin declares, never the token's: the
			// verifier binds the token entry's `t` to it (spec §6, `type_mismatch`).
			$list[] = array(
				'name'  => $f->name,
				'type'  => $f->type,
				'value' => $f->value,
			);
		}
		$all = array( 'valid', 'invalid', 'risky', 'unknown' ); // the site rules decide, not the verifier.
		$r   = $this->verifier( $domain, false )->verify( $token, $list, $all );
		if ( 'unknown_kid' === $r->reason ) {
			$r = $this->verifier( $domain, true )->verify( $token, $list, $all );
		}
		return $r;
	}

	/**
	 * Build a verifier bound to this site's domain (token v2: `sd` must equal it; the plugin
	 * uses no site key). The one place that knows the SDK verifier's constructor.
	 *
	 * @param string $domain  Site domain.
	 * @param bool   $refresh Refresh keys first.
	 * @return Verifier
	 */
	private function verifier( $domain, $refresh ) {
		$keys = call_user_func( $this->keys, $refresh );
		return new Verifier( $keys instanceof KeySet ? $keys : new KeySet(), $domain, null, 60, $this->clock );
	}

	/**
	 * The optional site settings (spec §5, all off by default) over
	 * the SDK Policy's answer, from the reasons in the verdict token, so a visitor who skips the
	 * browser script meets the same rules:
	 *  - business_email: an answered address from a free provider (`free_provider`) blocks;
	 *  - accept_disposable: `disposable` no longer blocks (other reasons of an invalid answer do);
	 *  - allowed phone countries: the browser script sends the list with the number,
	 *    so the API's `country_not_allowed` is normally in the token already. The server does
	 *    not rely on that request (a visitor can send a check without the list): it checks the
	 *    token's own phone country `c` against Options::allowed_countries(). A country not on the
	 *    list blocks with `country_not_allowed`. A token entry WITHOUT `c` for a phone field, on a
	 *    site with a list, blocks when the token says the number is valid (`valid` or
	 *    `risky`): the API signs `c` for every number it read as valid, so a valid verdict
	 *    without one comes from an older API version and cannot show the number is allowed
	 *    (fail closed). The same for `country_unknown` without `c`: the API could not tell the
	 *    country, so nothing shows the number is on the list (an API that received the list
	 *    never answers it: it tries every listed country). Otherwise, without `c` and not valid
	 *    (`invalid` or another `unknown`), the API's status decides as before: an invalid number
	 *    blocks by its own reasons, any other `unknown` never blocks.
	 * Same rules as the browser script (open/widget/src/verdict.ts blockingReasons(), which
	 * applies the list to `details.region`).
	 *
	 * @param string      $type     Field type.
	 * @param string[]    $reasons  API reasons from the token.
	 * @param string      $status   API status from the token.
	 * @param string[]    $blocking The Policy's blocking reasons.
	 * @param string|null $country  Phone only: the token's `c` (null when absent).
	 * @return string[]
	 */
	public static function site_rules( $type, array $reasons, $status, array $blocking, $country = null ) {
		if ( 'phone' === $type ) {
			$list = Options::allowed_countries();
			// No `c`: a valid/risky number (an older API version) or one whose country the
			// API could not tell (`country_unknown`) is not shown to be on the list, so it blocks.
			if ( $list && ! in_array( 'country_not_allowed', $blocking, true )
				&& ( null !== $country ? ! in_array( $country, $list, true )
					: in_array( $status, array( 'valid', 'risky' ), true ) || in_array( 'country_unknown', $reasons, true ) ) ) {
				$blocking   = array_values( array_diff( $blocking, array( 'invalid' ) ) );
				$blocking[] = 'country_not_allowed';
			}
			return $blocking;
		}
		if ( 'email' !== $type ) {
			return $blocking;
		}
		if ( Options::get( 'accept_disposable' ) && in_array( 'disposable', $reasons, true ) ) {
			$blocking = array_values( array_diff( $blocking, array( 'disposable' ) ) );
			// Policy gives the generic ['invalid'] when only informational reasons remain.
			$other = array_diff( $reasons, array( 'disposable', 'free_provider', 'typo_confirmed' ) );
			if ( ! $other ) {
				$blocking = array_values( array_diff( $blocking, array( 'invalid' ) ) );
			}
		}
		if ( Options::get( 'business_email' ) && 'unknown' !== $status && in_array( 'free_provider', $reasons, true )
			&& ! in_array( 'free_provider', $blocking, true ) ) {
			$blocking   = array_values( array_diff( $blocking, array( 'invalid' ) ) );
			$blocking[] = 'free_provider';
		}
		return $blocking;
	}

	/**
	 * The site's rules over the API status (spec §5 table), from the PHP SDK.
	 *
	 * @return Policy
	 */
	private function policy() {
		return new Policy( Options::rules() );
	}

	/**
	 * Decide one field.
	 *
	 * @param Field             $f      Field.
	 * @param VerifyResult|null $verify Token result, null when no token.
	 * @param string            $state  Engine::token_state().
	 * @return Outcome
	 */
	private function check_field( Field $f, $verify, $state ) {
		$o     = new Outcome( $f );
		$value = Email::trim( $f->value );
		if ( '' === $value || ( null === $value && '' === $f->value ) ) {
			return $o; // Required-ness is the form plugin's job.
		}
		$fv    = 'valid' === $state && $verify ? $verify->field( $f->name ) : null;
		$bound = $fv && FieldVerdict::BOUND === $fv->binding;

		// Value syntax (spec §2.1), before the allow-list and the token: every declared field,
		// every mode. Only a field with a valid token entry bound to its current value has an
		// API answer; every other field (no valid token, not in the token, a changed value)
		// gets the fallback too (phone digit bounds). Invalid UTF-8 is a syntax error.
		if ( null === $value ) {
			$local = 'syntax';
		} else {
			$local = $bound ? Syntax::check( $f->type, $value ) : Syntax::fallback( $f->type, $value );
		}
		if ( null !== $local ) {
			// The API's answer for the same value does not undo it; its reasons are kept for the log.
			$o->source  = 'local';
			$o->status  = 'invalid';
			$o->reasons = array_values( array_unique( array_merge( array( $local ), $bound ? $fv->reasons : array() ) ) );
			$blocking   = array( $local );
		} else {
			$hash = Hash::forField( $f->type, $value );
			$dom  = 'email' === $f->type ? self::email_domain( $value ) : null;

			// Site allow-list: a domain or the exact value the admin approved. It only ever lets a
			// well-formed value through.
			if ( ( null !== $hash && isset( Options::allow_hashes()[ $hash ] ) )
				|| ( null !== $dom && self::domain_listed( $dom, Options::allow_domains() ) ) ) {
				$o->action = Outcome::ALLOWED;
				return $o;
			}
			if ( ! $bound ) {
				// No usable verdict (API unreachable, script blocked, JavaScript off, a changed
				// value, a verdict for another field type, an address that passes §2.1 but cannot
				// be hashed -- binding `unhashable`, never `syntax`): fail open, unless strict is on.
				return $this->unverified( $o, $fv, $state );
			}
			$o->source  = 'api';
			$o->status  = (string) $fv->status;
			$o->reasons = array_values( array_unique( $fv->reasons ) );
			$blocking   = self::site_rules( $f->type, $fv->reasons, (string) $fv->status, $this->policy()->blocking( $f->type, $fv->reasons, (string) $fv->status ), isset( $fv->country ) ? $fv->country : null );
		}

		$o->blocking = Messages::order( $blocking, false );
		if ( ! $blocking ) {
			return $o;
		}
		$o->action  = $this->block_action();
		$o->message = Language::visitor( $f->type, $o->blocking[0] );
		return $o;
	}

	/**
	 * Blocked, or would be blocked in monitor mode.
	 *
	 * @return string
	 */
	private function block_action() {
		return 'monitor' === Options::effective_mode( (int) call_user_func( $this->clock ) ) ? Outcome::WOULD_BLOCK : Outcome::BLOCKED;
	}

	/**
	 * A field without a usable verdict. Accepted by default (fail open); an invalid or
	 * mismatched token is marked for the log. With the strict setting a missing, invalid,
	 * expired or mismatched token is refused with the "please submit again" message. Never
	 * refused: a field the valid token does not name or names with another type (the browser
	 * script leaves some fields alone, and a field mapping can give a field another type than
	 * its form plugin does), and anything this server cannot verify (no keys downloaded yet).
	 *
	 * @param Outcome           $o     Outcome (source/status set here).
	 * @param FieldVerdict|null $fv    The token's verdict for the field, if the token is valid.
	 * @param string            $state Engine::token_state().
	 * @return Outcome
	 */
	private function unverified( Outcome $o, $fv, $state ) {
		$o->source = 'none';
		$o->status = 'unknown';
		$why       = null;
		if ( 'none' === $state ) {
			$why = 'token_missing';
		} elseif ( 'invalid' === $state ) {
			$why = 'token_invalid';
		} elseif ( 'expired' === $state ) {
			$why = 'token_expired';
		} elseif ( 'valid' === $state && $fv && in_array( $fv->binding, array( FieldVerdict::HASH_MISMATCH, FieldVerdict::DOMAIN_MISMATCH ), true ) ) {
			$why = 'token_mismatch';
		}
		if ( null === $why ) {
			return $o;
		}
		$o->reasons = array( $why );
		if ( 'token_missing' !== $why ) {
			$o->source = 'token';
			$o->action = Outcome::INVALID_TOKEN;
		}
		if ( Options::get( 'strict' ) ) {
			$o->blocking = array( 'unverified' );
			$o->action   = $this->block_action();
			$o->message  = Language::visitor( $o->field->type, 'unverified' );
		}
		return $o;
	}

	/**
	 * Lower-cased domain of an email address ('' parts give null). Used only to match the
	 * site's own allow-list (after the syntax check).
	 *
	 * @param string $value Address.
	 * @return string|null
	 */
	public static function email_domain( $value ) {
		$at = strrpos( $value, '@' );
		if ( false === $at ) {
			return null;
		}
		$d = Options::clean_domain( substr( $value, $at + 1 ) );
		return '' === $d ? null : $d;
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
