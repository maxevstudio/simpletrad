<?php
/**
 * Language models of the built-in translation engine.
 *
 * @package SimpleTrad
 */

namespace SimpleTrad;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Copies Mozilla's translation models into the uploads folder, only for the
 * languages chosen in the settings, and describes them in a manifest the
 * front end reads on demand. Browsers cannot fetch them from Mozilla directly.
 *
 * No translation is ever stored: these are the dictionaries of the engine.
 */
class Models {

	const OPTION   = 'simpletrad_models';
	const HOOK     = 'simpletrad_install_models';
	const LOCK     = 'simpletrad_models_lock';
	const BASE_URL = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/';

	/**
	 * Plugin language code => Mozilla code, where they differ.
	 */
	const CODES = array(
		'zh-Hant' => 'zh_hant',
	);

	/**
	 * Hooks the background installation.
	 */
	public function init() {
		add_action( 'init', array( __CLASS__, 'maybe_schedule' ), 20 );
		add_action( self::HOOK, array( __CLASS__, 'run' ) );
	}

	/**
	 * Every known model, pair => files.
	 *
	 * @return array
	 */
	private static function get_catalog() {
		static $catalog = null;

		if ( null === $catalog ) {
			$catalog = require SIMPLETRAD_PATH . 'includes/data/models.php';
		}

		return $catalog;
	}

	/**
	 * Pairs to chain for each offered language: English is the pivot, so
	 * French to German goes through `fr-en` then `en-de`. `null` when Mozilla
	 * has no model for that language.
	 *
	 * @return array<string, string[]|null>
	 */
	public static function get_routes() {
		$settings = Settings::get_all();
		$routes   = array();

		if ( ! $settings['local_engine'] ) {
			return $routes;
		}

		$catalog = self::get_catalog();
		$source  = self::to_model_code( $settings['source_language'] );

		foreach ( $settings['target_languages'] as $code ) {
			$target = self::to_model_code( $code );
			$route  = array();

			if ( 'en' !== $source ) {
				$route[] = $source . '-en';
			}

			if ( 'en' !== $target ) {
				$route[] = 'en-' . $target;
			}

			$known           = count( array_intersect_key( array_flip( $route ), $catalog ) ) === count( $route );
			$routes[ $code ] = $known ? $route : null;
		}

		return $routes;
	}

	/**
	 * Converts a plugin language code to Mozilla's.
	 *
	 * @param string $code Language code.
	 * @return string
	 */
	private static function to_model_code( $code ) {
		return isset( self::CODES[ $code ] ) ? self::CODES[ $code ] : $code;
	}

	/**
	 * Files needed by the current settings, pair => files. Names carry the
	 * fingerprint, so a file never changes and can be cached for good.
	 *
	 * @return array
	 */
	private static function get_needed() {
		$catalog = self::get_catalog();
		$needed  = array();

		foreach ( array_filter( self::get_routes() ) as $route ) {
			foreach ( $route as $pair ) {
				$needed[ $pair ] = array_map(
					function ( $file ) use ( $pair ) {
						list( $role, $path, $bytes, $md5 ) = $file;

						return array(
							'role'  => $role,
							'path'  => $path,
							'bytes' => $bytes,
							'md5'   => $md5,
							'name'  => $pair . '-' . substr( bin2hex( base64_decode( $md5 ) ), 0, 12 ) . '.bin', // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
						);
					},
					$catalog[ $pair ]
				);
			}
		}

		return $needed;
	}

	/**
	 * Folder and URL of the installed models.
	 *
	 * @return array{dir: string, url: string}
	 */
	private static function get_location() {
		$uploads = wp_upload_dir( null, false );

		return array(
			'dir' => trailingslashit( $uploads['basedir'] ) . 'simpletrad-models/',
			'url' => set_url_scheme( trailingslashit( $uploads['baseurl'] ) . 'simpletrad-models/' ),
		);
	}

	/**
	 * URL of the manifest read by the front end.
	 *
	 * @return string
	 */
	public static function get_manifest_url() {
		return self::get_location()['url'] . 'manifest.json';
	}

	/**
	 * Fingerprint of what should be installed.
	 *
	 * @return string
	 */
	private static function get_signature() {
		$settings = Settings::get_all();

		return md5( wp_json_encode( array( SIMPLETRAD_VERSION, $settings['local_engine'], $settings['source_language'], $settings['target_languages'] ) ) );
	}

	/**
	 * Installation state.
	 *
	 * @return array{signature: string, ready: bool, error: string, failures: int}
	 */
	private static function get_state() {
		return wp_parse_args(
			get_option( self::OPTION, array() ),
			array(
				'signature' => '',
				'ready'     => false,
				'error'     => '',
				'failures'  => 0,
			)
		);
	}

	/**
	 * Schedules the installation when the settings or the plugin changed.
	 * Runs on every request: one comparison, nothing else when up to date.
	 */
	public static function maybe_schedule() {
		$state = self::get_state();

		if ( $state['ready'] && self::get_signature() === $state['signature'] ) {
			return;
		}

		if ( ! wp_next_scheduled( self::HOOK ) ) {
			// After a failure: 5 min, then 10, 20… up to a day.
			$delay = $state['failures'] ? min( DAY_IN_SECONDS, 300 * pow( 2, $state['failures'] - 1 ) ) : 0;
			wp_schedule_single_event( time() + (int) $delay, self::HOOK );
		}
	}

	/**
	 * Installs missing files for about `$budget` seconds, then schedules the
	 * rest. Safe to call again at any time.
	 *
	 * @param int $budget Seconds after which no new download starts.
	 * @return array Status, see get_status().
	 */
	public static function run( $budget = 20 ) {
		if ( get_transient( self::LOCK ) ) {
			return self::get_status();
		}

		set_transient( self::LOCK, 1, 5 * MINUTE_IN_SECONDS );
		ignore_user_abort( true );

		if ( function_exists( 'set_time_limit' ) ) {
			@set_time_limit( 300 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors -- can be disabled by the host.
		}

		$start     = time();
		$budget    = $budget ? (int) $budget : 20;
		$signature = self::get_signature();
		$needed    = self::get_needed();
		$dir       = self::get_location()['dir'];
		$error     = '';
		$complete  = true;

		if ( $needed && ! wp_mkdir_p( $dir ) ) {
			$error = __( 'Le dossier des médias n’est pas accessible en écriture.', 'simpletrad' );
		}

		foreach ( $needed as $files ) {
			foreach ( $files as $file ) {
				if ( $error || self::is_installed( $dir, $file ) ) {
					continue;
				}

				if ( time() - $start >= $budget ) {
					$complete = false;
					break 2;
				}

				$error = self::download( $dir, $file );
			}
		}

		self::write_manifest( $dir, $needed );

		if ( $complete && ! $error ) {
			self::remove_unused( $dir, $needed );
		}

		$state = self::get_state();
		update_option(
			self::OPTION,
			array(
				'signature' => $signature,
				'ready'     => $complete && ! $error,
				'error'     => $error,
				'failures'  => $error ? $state['failures'] + 1 : 0,
			)
		);
		delete_transient( self::LOCK );
		self::maybe_schedule();

		return self::get_status();
	}

	/**
	 * Whether a file is there, whole.
	 *
	 * @param string $dir  Models folder.
	 * @param array  $file File entry.
	 * @return bool
	 */
	private static function is_installed( $dir, array $file ) {
		return is_file( $dir . $file['name'] ) && filesize( $dir . $file['name'] ) === $file['bytes'];
	}

	/**
	 * Downloads a file, and keeps it only if it is exactly the expected one.
	 *
	 * @param string $dir  Models folder.
	 * @param array  $file File entry.
	 * @return string Error message, empty on success.
	 */
	private static function download( $dir, array $file ) {
		$temporary = $dir . $file['name'] . '.part';
		$response  = wp_remote_get(
			self::BASE_URL . $file['path'],
			array(
				'timeout'    => 120,
				'stream'     => true,
				'filename'   => $temporary,
				'decompress' => false,
				// The default user agent contains the address of the site.
				'user-agent' => 'SimpleTrad/' . SIMPLETRAD_VERSION,
			)
		);

		$valid = ! is_wp_error( $response )
			&& 200 === wp_remote_retrieve_response_code( $response )
			&& is_file( $temporary )
			&& base64_encode( md5_file( $temporary, true ) ) === $file['md5']; // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions

		if ( $valid && rename( $temporary, $dir . $file['name'] ) ) { // phpcs:ignore WordPress.WP.AlternativeFunctions
			clearstatcache();
			return '';
		}

		if ( is_file( $temporary ) ) {
			wp_delete_file( $temporary );
		}

		return is_wp_error( $response )
			? $response->get_error_message()
			/* translators: %s: file name. */
			: sprintf( __( 'Le fichier %s n’a pas pu être téléchargé ou enregistré.', 'simpletrad' ), $file['name'] );
	}

	/**
	 * Describes the languages that are fully installed.
	 *
	 * @param string $dir    Models folder.
	 * @param array  $needed Needed files.
	 */
	private static function write_manifest( $dir, array $needed ) {
		if ( ! is_dir( $dir ) ) {
			return;
		}

		$pairs = array();

		foreach ( $needed as $pair => $files ) {
			foreach ( $files as $file ) {
				if ( ! self::is_installed( $dir, $file ) ) {
					continue 2;
				}
			}

			$pairs[ $pair ] = array_map(
				function ( $file ) {
					return array(
						'role'  => $file['role'],
						'name'  => $file['name'],
						'bytes' => $file['bytes'],
					);
				},
				$files
			);
		}

		$routes = array_filter(
			self::get_routes(),
			function ( $route ) use ( $pairs ) {
				return $route && count( array_intersect_key( array_flip( $route ), $pairs ) ) === count( $route );
			}
		);

		// Written aside then renamed: a visitor never reads half a file.
		$json = wp_json_encode(
			array(
				'source' => Settings::get_all()['source_language'],
				'routes' => (object) $routes,
				'pairs'  => (object) $pairs,
			)
		);

		if ( false !== file_put_contents( $dir . 'manifest.json.part', $json ) ) { // phpcs:ignore WordPress.WP.AlternativeFunctions
			rename( $dir . 'manifest.json.part', $dir . 'manifest.json' ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		}
	}

	/**
	 * Deletes the models of languages no longer offered.
	 *
	 * @param string $dir    Models folder.
	 * @param array  $needed Needed files.
	 */
	private static function remove_unused( $dir, array $needed ) {
		$keep = array();

		foreach ( $needed as $files ) {
			$keep = array_merge( $keep, wp_list_pluck( $files, 'name' ) );
		}

		foreach ( self::list_own_files( $dir ) as $path ) {
			if ( '.bin' === substr( $path, -4 ) && ! in_array( basename( $path ), $keep, true ) ) {
				wp_delete_file( $path );
			}
		}
	}

	/**
	 * Files written by this class, and nothing else.
	 *
	 * @param string $dir Models folder.
	 * @return string[]
	 */
	private static function list_own_files( $dir ) {
		return array_merge(
			(array) glob( $dir . '*-*.bin' ),
			(array) glob( $dir . '*.part' ),
			(array) glob( $dir . 'manifest.json' )
		);
	}

	/**
	 * Installation progress, for the settings screen.
	 *
	 * @return array
	 */
	public static function get_status() {
		$dir    = self::get_location()['dir'];
		$status = array(
			'ready'       => true,
			'error'       => self::get_state()['error'],
			'bytes'       => 0,
			'installed'   => 0,
			'unsupported' => array_keys( array_filter( self::get_routes(), 'is_null' ) ),
		);

		foreach ( self::get_needed() as $files ) {
			foreach ( $files as $file ) {
				$status['bytes'] += $file['bytes'];

				if ( self::is_installed( $dir, $file ) ) {
					$status['installed'] += $file['bytes'];
				} else {
					$status['ready'] = false;
				}
			}
		}

		return $status;
	}

	/**
	 * Removes everything, on uninstall.
	 */
	public static function uninstall() {
		$dir = self::get_location()['dir'];

		foreach ( self::list_own_files( $dir ) as $path ) {
			wp_delete_file( $path );
		}

		if ( is_dir( $dir ) ) {
			@rmdir( $dir ); // phpcs:ignore WordPress.PHP.NoSilencedErrors, WordPress.WP.AlternativeFunctions -- kept if someone added files.
		}

		delete_option( self::OPTION );
		delete_transient( self::LOCK );
		wp_clear_scheduled_hook( self::HOOK );
	}
}
