<?php
/**
 * Updates from GitHub releases.
 *
 * @package SimpleTrad
 */

namespace SimpleTrad;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Wires SimpleTrad's public GitHub releases into WordPress's native plugin
 * updates (house rule: modeles/plugin-wordpress-mises-a-jour.md).
 *
 * The latest version is described by the `simpletrad.json` manifest attached
 * to every release (built by bin/manifest.py), read from
 * github.com/…/releases/latest/download/. Never from api.github.com: without
 * a token it only allows 60 calls per hour and per IP address, and shared
 * hosts exhaust that quota (no update was ever offered).
 *
 * Auto-updates are switched on once, on first install; the site admin then
 * stays in control through the native "Enable / Disable auto-updates" link.
 */
class Updater {

	const CACHE_KEY = 'simpletrad_release';
	const CACHE_TTL = 15 * MINUTE_IN_SECONDS;

	const ERROR_CACHE_TTL = 30 * MINUTE_IN_SECONDS;

	/**
	 * Registers the WordPress update hooks.
	 */
	public function init() {
		add_filter( 'update_plugins_github.com', array( $this, 'check_update' ), 10, 3 );

		// WordPress only runs its own check every 1 to 12 hours: our answer is
		// added on every read, so a release shows up within 15 minutes.
		add_filter( 'site_transient_update_plugins', array( $this, 'inject_update' ) );
		add_filter( 'plugins_api', array( $this, 'plugin_information' ), 20, 3 );
		add_action( 'upgrader_process_complete', array( $this, 'purge_cache' ), 10, 0 );

		// "Check again" on Dashboard > Updates clears WordPress's own cache:
		// clear ours too.
		add_action( 'delete_site_transient_update_plugins', array( $this, 'purge_cache' ), 10, 0 );
	}

	/**
	 * Switches auto-updates on, exactly like a click on the native link.
	 * Called on first install only, so a later choice is never overridden.
	 */
	public static function enable_auto_updates_once() {
		$auto = (array) get_site_option( 'auto_update_plugins', array() );

		if ( ! in_array( SIMPLETRAD_BASENAME, $auto, true ) ) {
			$auto[] = SIMPLETRAD_BASENAME;
			update_site_option( 'auto_update_plugins', $auto );
		}
	}

	/**
	 * Public URL of the GitHub repository. Filterable so a fork can point
	 * elsewhere.
	 *
	 * @return string
	 */
	private function get_repo_url() {
		return 'https://github.com/' . apply_filters( 'simpletrad_github_repo', 'maxevstudio/simpletrad' );
	}

	/**
	 * Fetches (and caches) the manifest of the latest release.
	 *
	 * @return array|null { version, package, url, changelog }
	 */
	private function get_latest_release() {
		$cached = get_transient( self::CACHE_KEY );

		if ( false !== $cached ) {
			return $cached ? $cached : null;
		}

		// No "Accept: application/json" header: github.com would answer 404
		// instead of redirecting to the file.
		$response = wp_remote_get(
			$this->get_repo_url() . '/releases/latest/download/simpletrad.json',
			array( 'timeout' => 10 )
		);

		$body = is_wp_error( $response ) || 200 !== wp_remote_retrieve_response_code( $response )
			? null
			: json_decode( wp_remote_retrieve_body( $response ), true );

		$version = is_array( $body ) && isset( $body['version'] ) ? (string) $body['version'] : '';
		$package = is_array( $body ) && isset( $body['package'] ) ? (string) $body['package'] : '';

		// Only a release ZIP served over HTTPS by github.com can be installed.
		if ( ! preg_match( '/^\d+\.\d+\.\d+$/', $version ) || 0 !== strpos( $package, 'https://github.com/' ) || '.zip' !== substr( $package, -4 ) ) {
			set_transient( self::CACHE_KEY, array(), self::ERROR_CACHE_TTL );
			return null;
		}

		$release = array(
			'version'   => $version,
			'package'   => $package,
			'url'       => isset( $body['url'] ) ? (string) $body['url'] : $this->get_repo_url(),
			'changelog' => isset( $body['changelog'] ) ? (string) $body['changelog'] : '',
		);

		set_transient( self::CACHE_KEY, $release, self::CACHE_TTL );

		return $release;
	}

	/**
	 * Version on disk: right after an update, the constant is still the
	 * previous one.
	 *
	 * @return string
	 */
	private function get_installed_version() {
		$data = get_file_data( SIMPLETRAD_FILE, array( 'Version' => 'Version' ) );

		return ! empty( $data['Version'] ) ? $data['Version'] : SIMPLETRAD_VERSION;
	}

	/**
	 * Answers WordPress's native check for plugins whose `Update URI` is on
	 * github.com. WordPress compares the versions itself.
	 *
	 * @param array|false $update      Answer so far.
	 * @param array       $plugin_data Plugin headers.
	 * @param string      $plugin_file Plugin basename.
	 * @return array|false
	 */
	public function check_update( $update, $plugin_data, $plugin_file ) {
		if ( SIMPLETRAD_BASENAME !== $plugin_file ) {
			return $update;
		}

		$release = $this->get_latest_release();

		if ( ! $release ) {
			return $update;
		}

		return array(
			'id'      => $this->get_repo_url(),
			'slug'    => 'simpletrad',
			'version' => $release['version'],
			'url'     => $release['url'],
			'package' => $release['package'],
		);
	}

	/**
	 * Lists SimpleTrad under `response` (newer release) or `no_update`. It is
	 * listed even when the check failed: otherwise WordPress hides the
	 * "Enable / Disable auto-updates" link.
	 *
	 * @param object $transient Update transient.
	 * @return object
	 */
	public function inject_update( $transient ) {
		if ( ! is_object( $transient ) ) {
			return $transient;
		}

		$installed = $this->get_installed_version();
		$release   = $this->get_latest_release();

		if ( ! $release ) {
			$release = array(
				'version' => $installed,
				'package' => '',
				'url'     => $this->get_repo_url(),
			);
		}

		$item = (object) array(
			'id'            => $this->get_repo_url(),
			'slug'          => 'simpletrad',
			'plugin'        => SIMPLETRAD_BASENAME,
			'new_version'   => $release['version'],
			'url'           => $release['url'],
			'package'       => $release['package'],
			'icons'         => array(),
			'banners'       => array(),
			'banners_rtl'   => array(),
			'compatibility' => new \stdClass(),
		);

		$transient->response  = isset( $transient->response ) ? (array) $transient->response : array();
		$transient->no_update = isset( $transient->no_update ) ? (array) $transient->no_update : array();

		if ( $release['package'] && version_compare( $release['version'], $installed, '>' ) ) {
			$transient->response[ SIMPLETRAD_BASENAME ] = $item;
			unset( $transient->no_update[ SIMPLETRAD_BASENAME ] );
		} else {
			$transient->no_update[ SIMPLETRAD_BASENAME ] = $item;
			unset( $transient->response[ SIMPLETRAD_BASENAME ] );
		}

		return $transient;
	}

	/**
	 * Provides the "View details" popup content in the Plugins screen.
	 *
	 * @param false|object|array $result Existing result.
	 * @param string             $action Requested action.
	 * @param object             $args   Request args.
	 * @return false|object
	 */
	public function plugin_information( $result, $action, $args ) {
		if ( 'plugin_information' !== $action || empty( $args->slug ) || 'simpletrad' !== $args->slug ) {
			return $result;
		}

		$release = $this->get_latest_release();

		if ( ! $release ) {
			return $result;
		}

		return (object) array(
			'name'          => 'SimpleTrad',
			'slug'          => 'simpletrad',
			'version'       => $release['version'],
			'author'        => 'Maxev',
			'homepage'      => $this->get_repo_url(),
			'download_link' => $release['package'],
			'requires'      => '6.4',
			'requires_php'  => '7.4',
			'sections'      => array( 'changelog' => wpautop( esc_html( $release['changelog'] ) ) ),
		);
	}

	/**
	 * Clears the cached release.
	 */
	public function purge_cache() {
		delete_transient( self::CACHE_KEY );
		delete_transient( 'simpletrad_github_release' ); // Cache of versions up to 1.0.4.
	}
}
