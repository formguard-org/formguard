<?php
// phpcs:ignoreFile

namespace FormGuard\WP\Tests;

use FormGuard\Sdk\Base64Url;
use FormGuard\Sdk\Token\KeySet;
use FormGuard\WP\Engine;
use FormGuard\WP\Options;
use FormGuard\WP\Outcome;

abstract class TestCase extends \PHPUnit\Framework\TestCase {

	/** This site's domain (home_url() in the stubs); tokens are bound to it (spec v2 `sd`). */
	const DOMAIN = 'shop.example.com';
	const NOW  = 1765100100;

	/** @var array<int,array{0:Outcome,1:string,2:string}> */
	protected $logged = array();

	/** @var string */
	protected static $secret;
	/** @var string */
	protected static $public;

	public static function setUpBeforeClass(): void {
		$kp           = sodium_crypto_sign_keypair();
		self::$secret = sodium_crypto_sign_secretkey( $kp );
		self::$public = sodium_crypto_sign_publickey( $kp );
	}

	protected function setUp(): void {
		\WPStub::reset();
		$this->logged = array();
		// Activated long ago: past the monitor period, so 'auto' means active.
		\WPStub::$options[ Options::ACTIVATED_AT ] = self::NOW - 30 * DAY_IN_SECONDS;
		// Switched on (FormGuard checks nothing before that). No token = fail open.
		\WPStub::$options[ Options::ENABLED ] = 1;
		$this->engine();
	}

	/** Settings; 'enabled' => 0|1 switches FormGuard off/on (the consent click). */
	protected function settings( array $s ) {
		if ( array_key_exists( 'enabled', $s ) ) {
			if ( $s['enabled'] ) {
				\WPStub::$options[ Options::ENABLED ] = 1;
			} else {
				unset( \WPStub::$options[ Options::ENABLED ] );
			}
			unset( $s['enabled'] );
		}
		\WPStub::$options[ Options::KEY ] = array_merge( \WPStub::$options[ Options::KEY ] ?? array(), $s );
		Options::flush();
		$this->engine();
	}

	protected function engine() {
		$logged = &$this->logged;
		Engine::set_instance(
			new Engine(
				static function () {
					return new KeySet( array( 'k1' => Base64Url::encode( self::$public ) ) );
				},
				static function ( Outcome $o, $integration, $form ) use ( &$logged ) {
					$logged[] = array( $o, $integration, $form );
				},
				static function () {
					return self::NOW;
				}
			)
		);
		return Engine::instance();
	}

	/**
	 * @param array<int,array{0:string,1:string,2:string,3:string,4?:array,5?:string}> $fields n, t, value, status, reasons, phone country `c`
	 */
	protected function token( array $fields, array $override = array() ) {
		$f = array();
		foreach ( $fields as $x ) {
			$e = array(
				'n' => $x[0],
				't' => $x[1],
				'h' => \FormGuard\Sdk\Hash::forField( $x[1], $x[2] ),
				's' => $x[3],
				'r' => $x[4] ?? array(),
			);
			if ( 'email' === $x[1] && \FormGuard\Sdk\Email::canonicalize( $x[2] ) ) {
				$e['d'] = \FormGuard\Sdk\Email::canonicalize( $x[2] )['domain']; // the domain the API checked (v2 §6)
			}
			if ( isset( $x[5] ) ) {
				$e['c'] = $x[5]; // the phone number's country (v2 §6, 2026-12-08)
			}
			$f[] = $e;
		}
		$payload = array_merge(
			array(
				'v'   => 1,
				'kid' => 'k1',
				'iat' => self::NOW - 10,
				'exp' => self::NOW + 1800,
				'f'   => $f,
			),
			self::site_claim( self::DOMAIN ),
			$override
		);
		$json = json_encode( $payload );
		return Base64Url::encode( $json ) . '.' . Base64Url::encode( sodium_crypto_sign_detached( $json, self::$secret ) );
	}

	/**
	 * Post a verdict token as the browser script does ($_POST['formguard_token']).
	 *
	 * @param array<int,array{0:string,1:string,2:string,3:string,4?:array}> $fields n, t, value, status, reasons
	 */
	protected function post_token( array $fields ) {
		$_POST['formguard_token'] = $this->token( $fields );
	}

	/** The token's site claim (token v2, v2 contract §2): `sd` = the site domain. */
	protected static function site_claim( $domain ) {
		return array( 'v' => 2, 'sd' => $domain );
	}
}
