/**
 * The glossary is edited as plain text, one `source = translation` per line.
 */

/**
 * @param {Array<{source: string, target: string}>} entries Glossary entries.
 * @return {string} Editable text.
 */
export function entriesToText( entries ) {
	return ( entries || [] )
		.map( ( { source, target } ) => `${ source } = ${ target }` )
		.join( '\n' );
}

/**
 * Incomplete lines are ignored.
 *
 * @param {string} text Edited text.
 * @return {Array<{source: string, target: string}>} Glossary entries.
 */
export function textToEntries( text ) {
	return text
		.split( '\n' )
		.map( ( line ) => {
			const at = line.indexOf( '=' );

			return -1 === at
				? null
				: {
						source: line.slice( 0, at ).trim(),
						target: line.slice( at + 1 ).trim(),
				  };
		} )
		.filter( ( entry ) => entry && entry.source && entry.target );
}
