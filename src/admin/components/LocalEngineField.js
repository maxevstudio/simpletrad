import { useEffect, useState } from '@wordpress/element';
import { ToggleControl } from '@wordpress/components';
import { __, sprintf } from '@wordpress/i18n';

import { fetchModels, installModels } from '../api';

const toMegabytes = ( bytes ) => Math.round( bytes / 1e6 );

/**
 * Built-in engine: on/off, and the installation of its language files. The
 * screen drives the installation while it is open, WP-Cron does it otherwise.
 *
 * @param {Object}   props           Component props.
 * @param {Array}    props.catalog   Language catalogue.
 * @param {boolean}  props.value     Whether the engine is enabled.
 * @param {Function} props.onChange  Called with the new value.
 * @param {number}   props.saveCount Changes each time settings are saved.
 * @return {JSX.Element} The field.
 */
export default function LocalEngineField( {
	catalog,
	value,
	onChange,
	saveCount,
} ) {
	const [ status, setStatus ] = useState( null );
	const [ failed, setFailed ] = useState( false );

	useEffect( () => {
		let active = true;

		const follow = async () => {
			setFailed( false );

			try {
				let next = await fetchModels();
				let stalled = 0;

				while ( active ) {
					setStatus( next );

					if ( next.ready || stalled > 5 ) {
						return;
					}

					const before = next.installed;
					next = await installModels();

					// Error, or WP-Cron is already on it: wait a little.
					if ( next.installed === before && ! next.ready ) {
						stalled++;
						await new Promise( ( resolve ) =>
							setTimeout( resolve, 3000 )
						);
					} else {
						stalled = 0;
					}
				}
			} catch ( error ) {
				if ( active ) {
					setFailed( true );
				}
			}
		};

		follow();

		return () => {
			active = false;
		};
	}, [ saveCount ] );

	const unsupported = ( status?.unsupported || [] )
		.map(
			( code ) =>
				catalog.find( ( language ) => language.code === code )
					?.name_fr || code
		)
		.join( ', ' );
	let message = '';

	if ( failed ) {
		message = __(
			'L’installation des langues se poursuivra en arrière-plan.',
			'simpletrad'
		);
	} else if ( status && ! status.ready ) {
		message = sprintf(
			/* translators: 1: installed megabytes, 2: total megabytes. */
			__( 'Installation des langues : %1$d Mo sur %2$d.', 'simpletrad' ),
			toMegabytes( status.installed ),
			toMegabytes( status.bytes )
		);
	} else if ( status && status.bytes ) {
		message = sprintf(
			/* translators: %d: megabytes used on the server. */
			__( 'Langues installées (%d Mo sur l’hébergement).', 'simpletrad' ),
			toMegabytes( status.bytes )
		);
	}

	return (
		<div className="simpletrad-admin__engine">
			<ToggleControl
				__nextHasNoMarginBottom
				label={ __(
					'Traduire aussi sur iPhone, Safari et Firefox',
					'simpletrad'
				) }
				help={ __(
					'Chrome sur ordinateur et Edge traduisent eux-mêmes la page. Ailleurs, SimpleTrad utilise son propre moteur, téléchargé par le visiteur au premier clic sur une langue (28 Mo pour l’anglais, 45 à 65 Mo pour les autres).',
					'simpletrad'
				) }
				checked={ value }
				onChange={ onChange }
			/>
			{ message && (
				<p className="simpletrad-admin__hint" role="status">
					{ message }
				</p>
			) }
			{ status && ! status.ready && status.error && (
				<p className="simpletrad-admin__hint">{ status.error }</p>
			) }
			{ unsupported && (
				<p className="simpletrad-admin__hint">
					{ sprintf(
						/* translators: %s: list of languages. */
						__(
							'Pas de moteur pour : %s. Sur ces navigateurs, le visiteur voit où lancer la traduction lui-même.',
							'simpletrad'
						),
						unsupported
					) }
				</p>
			) }
		</div>
	);
}
