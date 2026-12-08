<?php
/**
 * Server-side enforcement core, shared by every integration.
 *
 * The plugin does no checking of its own: every verdict comes from the FormGuard API. The
 * browser script asks the API and puts the signed verdict token (spec §6, bound to this
 * site's domain and to the exact values) into the form; this engine verifies that token
 * offline (each field bound to the type its form plugin declares, spec §6), applies the site's
 * rules (Rules) to the API's verdict, the mode (monitor/active) and logs the result. Only a
 * verdict from the API can block: there is no block-list. A submission without a valid verdict
 * for a field (API unreachable, script blocked, JavaScript off, a changed value, a verdict for
 * another field type) is accepted: fail open. The site's allow-list only ever lets a value
 * through. Integrations only translate their form plugin's data into Field objects and an
 * Outcome back into that plugin's native field error.
 *
 * @package FormGuard
 */

namespace FormGuard\WP;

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
	 * Per-request memo so a field validated twice is logged once.
	 *
	 * @var Outcome[]
	 */
	private $memo = array();

	/**
	 * Constructor; every dependency is injectable for tests.
	 *
	 * @param callable|null $keys   KeySet provider.
	 * @param callable|null $logger Logger.
	 * @param callable|null $clock  Clock.
	 */
	public function __construct( $keys = null, $logger = null, $clock = null ) {
		$this->keys   = $keys ? $keys : array( Keys::class, 'keyset' );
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
	 * @param Field[]     $fields      Fields (email|phone|url; other types are ignored).
	 * @param string|null $token       Token, or null to read it from the request.
	 * @return Outcome[] keyed by Field::$key
	 */
	public function check( $integration, $form_id, array $fields, $token = null ) {
		$out    = array();
		$token  = null === $token ? self::token_from_request() : (string) $token;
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
		foreach ( $todo as $memo_key => $f ) {
			$o = $this->check_field( $f, $verify );
			if ( Outcome::PASSED !== $o->action || $o->reasons || Options::get( 'log_valid' ) ) {
				call_user_func( $this->logger, $o, $integration, (string) $form_id );
			}
			$this->memo[ $memo_key ] = $o;
			$out[ $f->key ]          = $o;
		}
		return $out;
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
	 * The optional site settings (spec §5, owner decision 2026-12-08, all off by default) over
	 * the SDK Policy's answer, from the reasons in the verdict token, so a visitor who skips the
	 * browser script meets the same rules:
	 *  - business_email: an answered address from a free provider (`free_provider`) blocks;
	 *  - accept_disposable: `disposable` no longer blocks (other reasons of an invalid answer do);
	 *  - allowed phone countries (review M2): the browser script sends the list with the number,
	 *    so the API's `country_not_allowed` is normally in the token already. The server does
	 *    not rely on that request (a visitor can send a check without the list): it checks the
	 *    token's own phone country `c` against Options::allowed_countries(). A country not on the
	 *    list blocks with `country_not_allowed`. A token entry WITHOUT `c` for a phone field, on a
	 *    site with a list, blocks when the token says the number is valid (`valid` or
	 *    `risky`): the API signs `c` for every number it read as valid, so a valid verdict
	 *    without one comes from an API before 2026-12-08 and cannot show the number is allowed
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
			// No `c`: a valid/risky number (an API before 2026-12-08) or one whose country the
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
	 * @return Outcome
	 */
	private function check_field( Field $f, $verify ) {
		$o     = new Outcome( $f );
		$value = Email::trim( $f->value );
		if ( null === $value || '' === $value ) {
			return $o; // Required-ness is the form plugin's job.
		}
		$hash = Hash::forField( $f->type, $value );
		$dom  = 'email' === $f->type ? self::email_domain( $value ) : null;

		// Site allow-list: a domain or the exact value the admin approved. It only ever lets a
		// value through; nothing on this site blocks without a verdict from the API.
		if ( ( null !== $hash && isset( Options::allow_hashes()[ $hash ] ) )
			|| ( null !== $dom && self::domain_listed( $dom, Options::allow_domains() ) ) ) {
			$o->action = Outcome::ALLOWED;
			return $o;
		}

		$fv = $verify && $verify->tokenValid() ? $verify->field( $f->name ) : null;
		if ( $fv && FieldVerdict::BOUND === $fv->binding ) {
			$o->source  = 'api';
			$o->status  = (string) $fv->status;
			$o->reasons = array_values( array_unique( $fv->reasons ) );
			$blocking   = self::site_rules( $f->type, $fv->reasons, (string) $fv->status, $this->policy()->blocking( $f->type, $fv->reasons, (string) $fv->status ), isset( $fv->country ) ? $fv->country : null );
		} elseif ( $fv && 'email' === $f->type && FieldVerdict::UNHASHABLE === $fv->binding && ! Email::isUnsupported( $value ) ) {
			// A valid token, but the submitted address cannot be hashed: not an address the API
			// could have checked (v2 contract §6: unhashable email = syntax). An address that is
			// only unhashable because this host lacks ext-intl (jan@müller.de) is no verdict.
			$o->source  = 'api';
			$o->status  = 'invalid';
			$o->reasons = array( 'syntax' );
			$blocking   = array( 'syntax' );
		} else {
			// No usable verdict (API unreachable, script blocked, JavaScript off, a changed
			// value, a verdict for another field type): fail open. Nothing is checked here.
			$o->source = 'none';
			$o->status = 'unknown';
			return $o;
		}

		$o->blocking = Messages::order( $blocking, false );
		if ( ! $blocking ) {
			return $o;
		}
		$o->action  = 'monitor' === Options::effective_mode( (int) call_user_func( $this->clock ) ) ? Outcome::WOULD_BLOCK : Outcome::BLOCKED;
		$o->message = Messages::visitor( $f->type, $o->blocking[0], null );
		return $o;
	}

	/**
	 * Lower-cased domain of an email address ('' parts give null). Used only to match the
	 * site's own allow-list; no check of the address is made here.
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
