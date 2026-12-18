/**
 * Per-language glossary: translations imposed by the admin for short,
 * isolated texts ("La Carte" → "Menu"), where engines lack any context and
 * often guess wrong.
 *
 * An entry only applies when it is the *whole* text of an element. Replacing
 * it inside sentences would break them ("la carte bancaire" → "Menu
 * bancaire").
 */

function normalize( text ) {
	return text
		.trim()
		.replace( /\s+/g, ' ' )
		.replace( /’/g, "'" )
		.toLowerCase();
}

/**
 * @param {Object} glossary Setting: `{ en: [ { source, target } ] }`.
 * @param {string} language Target BCP 47 code.
 * @return {Map<string, string>} Normalized source → imposed translation.
 */
export function buildGlossary( glossary, language ) {
	const entries = ( glossary && glossary[ language ] ) || [];

	return new Map(
		entries
			.filter( ( entry ) => entry && entry.source && entry.target )
			.map( ( { source, target } ) => [ normalize( source ), target ] )
	);
}

/**
 * Imposed translation of `text`, or `null`. The target keeps the casing the
 * admin typed, except for a text fully in capitals, which stays in capitals.
 *
 * @param {Map<string, string>} glossary From `buildGlossary()`.
 * @param {string}              text     Whole source text.
 * @return {string|null} Translation, or `null` when not in the glossary.
 */
export function lookupGlossary( glossary, text ) {
	const target = glossary.get( normalize( text ) );

	if ( undefined === target ) {
		return null;
	}

	const isUpper =
		text.length > 1 &&
		text === text.toUpperCase() &&
		text !== text.toLowerCase();

	return isUpper ? target.toUpperCase() : target;
}
