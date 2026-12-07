<?php
/**
 * Local name heuristics on the server (protocol spec §5 "name"): contains_url, profanity,
 * gibberish, too_short. Names are never sent to the API.
 *
 * Ported from the browser script so both sides judge a name the same way:
 *   open/widget/src/checks/name.ts      checkNameLocal()
 *   open/widget/src/checks/gibberish.ts isGibberish(), hasKeyboardRun()
 * One deliberate difference: too_short is never reported for a name that contains a letter
 * from a script other than Latin (a one-character name can be complete in some scripts);
 * the script reports it. Keep the lists and thresholds in step with those files.
 *
 * @package FormGuard
 */

namespace FormGuard\WP;

use FormGuard\Sdk\Email;

defined( 'ABSPATH' ) || exit;

/**
 * Name checks.
 */
class NameCheck {

	/**
	 * Whole-word profanity list (open/widget/src/checks/name.ts PROFANITY). Deliberately small;
	 * words that are also ordinary words or surnames in some language are left out.
	 *
	 * @var string[]
	 */
	const PROFANITY = array(
		'fuck',
		'fucker',
		'fucking',
		'motherfucker',
		'shit',
		'bullshit',
		'cunt',
		'asshole',
		'bitch',
		'dickhead',
		'wanker',
		'twat',
		'arschloch',
		'wichser',
		'fotze',
		'hurensohn',
		'klootzak',
		'kutwijf',
		'connard',
		'salope',
		'encule',
		'enculé',
		'pendejo',
		'gilipollas',
		'hijoputa',
		'cabron',
		'cabrón',
		'puta',
	);

	/**
	 * A link in a name (open/widget/src/checks/name.ts URLISH).
	 */
	const URLISH = '/(?:https?:\/\/|www\.|\b[\p{L}\p{N}-]+\.(?:com|net|org|info|biz|ru|xyz|top|io|co|online|site|shop|club|link|click)\b)/iu';

	/**
	 * Keyboard rows for the "keyboard mash" rule (open/widget/src/checks/gibberish.ts).
	 *
	 * @var string[]
	 */
	const KEYBOARD_ROWS = array( 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'azertyuiop', 'qwertzuiop', '1234567890' );

	/**
	 * Reason codes for a submitted name; empty when nothing was found.
	 *
	 * @param string $raw Name as submitted.
	 * @return string[]
	 */
	public static function check( $raw ) {
		$s = Email::trim( (string) $raw );
		if ( null === $s || '' === $s ) {
			return array();
		}
		if ( preg_match( self::URLISH, $s ) ) {
			return array( 'contains_url' );
		}
		$reasons = array();
		$letters = (string) preg_replace( '/[^\p{L}]/u', '', $s );
		// One letter is not a name. Two letters can be (Li, Ng, Bo).
		if ( mb_strlen( $letters, 'UTF-8' ) < 2 && ! self::has_non_latin( $s ) ) {
			$reasons[] = 'too_short';
		}
		$words = array_filter( preg_split( '/[^\p{L}]+/u', mb_strtolower( $s, 'UTF-8' ) ) );
		if ( array_intersect( $words, self::PROFANITY ) ) {
			$reasons[] = 'profanity';
		}
		// Digits in a name are almost always junk; three or more are treated as gibberish.
		$gibberish = preg_match_all( '/\p{N}/u', $s ) >= 3;
		foreach ( $words as $w ) {
			$gibberish = $gibberish || self::is_gibberish( $w );
		}
		if ( $gibberish ) {
			$reasons[] = 'gibberish';
		}
		return $reasons;
	}

	/**
	 * Status the reasons give the field: invalid for a link, risky for the rest.
	 *
	 * @param string[] $reasons Reason codes.
	 * @return string valid|invalid|risky
	 */
	public static function status( array $reasons ) {
		if ( in_array( 'contains_url', $reasons, true ) ) {
			return 'invalid';
		}
		return $reasons ? 'risky' : 'valid';
	}

	/**
	 * Contains a letter from a script other than Latin.
	 *
	 * @param string $s Text.
	 * @return bool
	 */
	public static function has_non_latin( $s ) {
		return (bool) preg_match( '/(?!\p{Latin})\p{L}/u', $s );
	}

	/**
	 * True when a word looks like random typing (open/widget/src/checks/gibberish.ts).
	 * Strings with any non-Latin letter, and anything shorter than 6 letters, never are.
	 *
	 * @param string $input Text.
	 * @return bool
	 */
	public static function is_gibberish( $input ) {
		$lower = mb_strtolower( (string) $input, 'UTF-8' );
		if ( self::has_non_latin( $lower ) ) {
			return false;
		}
		$letters = (string) preg_replace( '/[^\p{L}]/u', '', self::strip_accents( $lower ) );
		$len     = mb_strlen( $letters, 'UTF-8' );
		if ( $len < 6 ) {
			return false;
		}
		// Same character 4+ times in a row ("aaaa").
		if ( preg_match( '/(\p{L})\1{3,}/u', $letters ) ) {
			return true;
		}
		// A 5-key run on a keyboard row ("asdfg", "qwert"), either direction.
		foreach ( self::KEYBOARD_ROWS as $row ) {
			$last = strlen( $row ) - 5;
			for ( $i = 0; $i <= $last; $i++ ) {
				$run = substr( $row, $i, 5 );
				if ( false !== strpos( $letters, $run ) || false !== strpos( $letters, strrev( $run ) ) ) {
					return true;
				}
			}
		}
		$vowels = preg_match_all( '/[aeiouy]/', $letters );
		// Long strings with no or almost no vowels; initials glued to a surname ("mrschmidt")
		// must pass, hence the high length floor for the ratio rule.
		if ( ( $len >= 8 && 0 === $vowels ) || ( $len >= 12 && $vowels / $len < 0.1 ) ) {
			return true;
		}
		// 9+ consonants in a row (German "angstschweiss" has 8).
		if ( preg_match( '/[^aeiouy]{9,}/u', $letters ) ) {
			return true;
		}
		// The same 2–3 letter chunk repeated 3+ times: "dfgdfgdfg", "asasas".
		return (bool) preg_match( '/(\p{L}{2,3})\1{2,}/u', $letters );
	}

	/**
	 * Remove combining accents so "é" counts as a vowel (JS: normalize('NFD') + strip \p{M}).
	 *
	 * @param string $s Lower-cased text.
	 * @return string
	 */
	private static function strip_accents( $s ) {
		if ( class_exists( 'Normalizer' ) ) {
			$nfd = \Normalizer::normalize( $s, \Normalizer::FORM_D );
			if ( is_string( $nfd ) ) {
				return (string) preg_replace( '/\p{M}/u', '', $nfd );
			}
		}
		return function_exists( 'remove_accents' ) ? remove_accents( $s ) : $s;
	}
}
