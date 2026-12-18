<?php
/**
 * Uninstall handler for SimpleTrad.
 *
 * SimpleTrad never stores translations anywhere (no database rows, no post
 * meta, no custom tables). Its settings and the language files of the built-in
 * engine are removed here so uninstallation leaves no trace.
 *
 * @package SimpleTrad
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

require_once __DIR__ . '/includes/class-models.php';

SimpleTrad\Models::uninstall();
delete_option( 'simpletrad_settings' );

// Multisite: clean up the option on every site of the network.
if ( is_multisite() ) {
	$site_ids = get_sites( array( 'fields' => 'ids' ) );

	foreach ( $site_ids as $site_id ) {
		switch_to_blog( $site_id );
		SimpleTrad\Models::uninstall();
		delete_option( 'simpletrad_settings' );
		restore_current_blog();
	}
}
