<?php
// phpcs:ignoreFile

namespace FormGuard\WP\Tests;

use FormGuard\Sdk\Base64Url;
use FormGuard\Sdk\Check\Lists;
use FormGuard\Sdk\Token\KeySet;
use FormGuard\WP\Engine;
use FormGuard\WP\Options;
use FormGuard\WP\Outcome;

abstract class TestCase extends \PHPUnit\Framework\TestCase {

	const SITE = 'fg_pub_unit0000000000';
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
		$this->engine();
	}

	protected function settings( array $s ) {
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
				Lists::fromDirectory( __DIR__ . '/../../../server-sdk/php/tests/fixtures/lists' ),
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
	 * @param array<int,array{0:string,1:string,2:string,3:string,4?:array}> $fields n, t, value, status, reasons
	 */
	protected function token( array $fields, array $override = array() ) {
		$f = array();
		foreach ( $fields as $x ) {
			$f[] = array(
				'n' => $x[0],
				't' => $x[1],
				'h' => \FormGuard\Sdk\Hash::forField( $x[1], $x[2] ),
				's' => $x[3],
				'r' => $x[4] ?? array(),
			);
		}
		$payload = array_merge(
			array(
				'v'   => 1,
				'kid' => 'k1',
				'sk'  => self::SITE,
				'iat' => self::NOW - 10,
				'exp' => self::NOW + 1800,
				'f'   => $f,
			),
			$override
		);
		$json = json_encode( $payload );
		return Base64Url::encode( $json ) . '.' . Base64Url::encode( sodium_crypto_sign_detached( $json, self::$secret ) );
	}
}
