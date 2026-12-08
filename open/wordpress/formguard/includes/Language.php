<?php
/**
 * The "Messages shown in" setting for messages your server shows (the form plugin's field
 * error). With a fixed language, the plugin's bundled translation of that language is used for
 * the visitor message, whatever the site language; "Automatic" keeps the site language. The
 * browser script gets the same setting through its configuration (Frontend::config()).
 *
 * @package FormGuard
 */

namespace FormGuard\WP;

defined( 'ABSPATH' ) || exit;

/**
 * Visitor messages in the chosen language.
 */
class Language {

	/**
	 * Language code => the bundled languages/formguard-<locale>.mo file's locale.
	 *
	 * @var string[]
	 */
	const LOCALES = array(
		'nl' => 'nl_NL',
		'de' => 'de_DE',
		'fr' => 'fr_FR',
		'es' => 'es_ES',
		'it' => 'it_IT',
		'pt' => 'pt_PT',
		'pl' => 'pl_PL',
		'sv' => 'sv_SE',
		'da' => 'da_DK',
		'nb' => 'nb_NO',
		'fi' => 'fi',
		'cs' => 'cs_CZ',
	);

	/**
	 * Loaded catalogues: language code => (English => translation).
	 *
	 * @var array
	 */
	private static $catalogues = array();

	/**
	 * The visitor message for a blocking reason, in the language chosen on the settings screen
	 * (custom texts stay as the admin wrote them).
	 *
	 * @param string $type   Field type.
	 * @param string $reason Reason code.
	 * @return string
	 */
	public static function visitor( $type, $reason ) {
		$lang = Options::language();
		if ( 'auto' === $lang ) {
			return Messages::visitor( $type, $reason, null );
		}
		$filter = static function ( $translation, $text ) use ( $lang ) {
			return self::translate( $lang, (string) $text );
		};
		add_filter( 'gettext_formguard', $filter, 10, 2 );
		try {
			return Messages::visitor( $type, $reason, null );
		} finally {
			remove_filter( 'gettext_formguard', $filter, 10 );
		}
	}

	/**
	 * One English text in a language; the English text when there is no translation.
	 *
	 * @param string $lang Language code (Options::LANGUAGES).
	 * @param string $text English text.
	 * @return string
	 */
	public static function translate( $lang, $text ) {
		if ( ! isset( self::$catalogues[ $lang ] ) ) {
			self::$catalogues[ $lang ] = isset( self::LOCALES[ $lang ] ) ? self::read_mo( FORMGUARD_DIR . 'languages/formguard-' . self::LOCALES[ $lang ] . '.mo' ) : array();
		}
		$t = self::$catalogues[ $lang ][ $text ] ?? '';
		return '' === $t ? $text : $t;
	}

	/**
	 * Read a gettext .mo file (singular entries only) into English => translation.
	 *
	 * @param string $file Path.
	 * @return array
	 */
	public static function read_mo( $file ) {
		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- a local file shipped with this plugin.
		$data = is_readable( $file ) ? (string) file_get_contents( $file ) : '';
		if ( strlen( $data ) < 28 ) {
			return array();
		}
		$magic = unpack( 'V', substr( $data, 0, 4 ) )[1];
		$e     = 0x950412de === $magic ? 'V' : ( 0xde120495 === $magic ? 'N' : '' );
		if ( '' === $e ) {
			return array();
		}
		$h   = unpack( $e . 'rev/' . $e . 'n/' . $e . 'orig/' . $e . 'trans', substr( $data, 4, 16 ) );
		$out = array();
		for ( $i = 0; $i < $h['n']; $i++ ) {
			$o = unpack( $e . 'len/' . $e . 'off', substr( $data, $h['orig'] + 8 * $i, 8 ) );
			$t = unpack( $e . 'len/' . $e . 'off', substr( $data, $h['trans'] + 8 * $i, 8 ) );
			if ( ! $o || ! $t || $o['off'] + $o['len'] > strlen( $data ) || $t['off'] + $t['len'] > strlen( $data ) ) {
				break;
			}
			$orig = substr( $data, $o['off'], $o['len'] );
			if ( '' === $orig || false !== strpos( $orig, "\0" ) || false !== strpos( $orig, "\x04" ) ) {
				continue; // The header, plurals and entries with a context are not used here.
			}
			$out[ $orig ] = substr( $data, $t['off'], $t['len'] );
		}
		return $out;
	}

	/**
	 * Forget loaded catalogues (tests).
	 */
	public static function reset() {
		self::$catalogues = array();
	}
}
