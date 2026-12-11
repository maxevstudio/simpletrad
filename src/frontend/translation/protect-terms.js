/**
 * Protected terms: brand names, proper nouns or expressions the admin never
 * wants translated.
 *
 * Two strategies, both sitting *above* the TranslationEngine abstraction
 * (see translation/controller.js), the engines know nothing about terms:
 *
 * 1. Markers (default). Every run of protected terms is replaced by a short,
 *    letter-free marker such as `{0}` before the text goes to the engine, so
 *    the engine keeps the whole sentence as context. Letters are avoided on
 *    purpose: on-device engines "translate" word-like markers (seen in
 *    Chrome, Italian: `__SIMPLETRAD_TERM_0__` came back as
 *    `__SEMPLETRAD_TERM_0___`).
 * 2. Segments (safety net). When a marker does not come back intact
 *    (dropped, duplicated, mangled), the text is cut around the terms, only
 *    the pieces between them are translated, and everything is glued back
 *    together: the engine never sees the terms nor any marker.
 *
 * Whatever happens, the visitor must never see a marker: `restoreTerms()`
 * returns `null` instead of a half-restored string, and the controller then
 * falls back to segments, or to the source text as a last resort.
 */

/**
 * Letters and digits, used to make sure a term is matched as a whole word
 * ("Concept" must not be found inside "conception").
 */
const WORD_CHAR = /[\p{L}\p{N}]/u;

/**
 * A marker as sent to the engine: `{0}`, `{1}`…
 *
 * @param {number} index Marker index.
 * @return {string} Marker text.
 */
function makeMarker( index ) {
	return `{${ index }}`;
}

/**
 * Tolerant marker pattern for engine output: braces may come back doubled,
 * spaced out, or swapped for square brackets / parentheses.
 */
const MARKER_PATTERN = /[{[(]{1,2}\s*(\d{1,3})\s*[}\])]{1,2}/g;

/**
 * Anything that still looks like a marker (current or legacy) once
 * restoration is done means the result is broken.
 */
const LEFTOVER_PATTERN = /[{[(]\s*\d{1,3}\s*[}\])]|S[IE]MPLE?TRAD_|_TERM_\d/i;

/**
 * Whether `text` contains something worth sending to an engine (at least one
 * letter). Whitespace, punctuation or digits alone are kept as they are.
 *
 * @param {string} text Any text.
 * @return {boolean}
 */
export function hasTranslatableContent( text ) {
	return /\p{L}/u.test( text );
}

/**
 * Cuts `text` into alternating plain / protected segments. Terms are matched
 * case-insensitively, as whole words, longest first (so "Hôtel Martinez"
 * wins over "Hôtel"), and the exact substring found in the DOM is kept, with
 * its real casing. Protected terms separated only by spaces ("Aero Concept
 * Universal") are merged into a single protected segment.
 *
 * @param {string}   text  Original (source-language) text.
 * @param {string[]} terms Protected terms configured in the admin.
 * @return {Array<{text: string, protected: boolean}>} Segments, in order; joined they give back `text`.
 */
export function splitOnTerms( text, terms ) {
	const sortedTerms = ( Array.isArray( terms ) ? terms : [] )
		.map( ( term ) => ( typeof term === 'string' ? term.trim() : '' ) )
		.filter( Boolean )
		.sort( ( a, b ) => b.length - a.length );

	if ( ! sortedTerms.length || ! text ) {
		return text ? [ { text, protected: false } ] : [];
	}

	const lowerText = text.toLowerCase();
	// Character ranges already claimed by a (longer) term.
	const ranges = [];

	const overlaps = ( start, end ) =>
		ranges.some( ( range ) => start < range.end && end > range.start );

	sortedTerms.forEach( ( term ) => {
		const lowerTerm = term.toLowerCase();
		let from = 0;

		// eslint-disable-next-line no-constant-condition -- `from` strictly increases.
		while ( true ) {
			const index = lowerText.indexOf( lowerTerm, from );

			if ( -1 === index ) {
				break;
			}

			const end = index + lowerTerm.length;
			const before = text.charAt( index - 1 );
			const after = text.charAt( end );
			const wholeWord =
				( ! before || ! WORD_CHAR.test( before ) ) &&
				( ! after || ! WORD_CHAR.test( after ) );

			if ( wholeWord && ! overlaps( index, end ) ) {
				ranges.push( { start: index, end } );
			}

			from = index + 1;
		}
	} );

	if ( ! ranges.length ) {
		return [ { text, protected: false } ];
	}

	ranges.sort( ( a, b ) => a.start - b.start );

	const segments = [];
	let cursor = 0;

	ranges.forEach( ( { start, end } ) => {
		const gap = text.slice( cursor, start );
		const previous = segments[ segments.length - 1 ];

		if ( previous && previous.protected && /^\s*$/.test( gap ) ) {
			// "Aero Concept Universal": one protected block, one marker.
			previous.text += gap + text.slice( start, end );
		} else {
			if ( gap ) {
				segments.push( { text: gap, protected: false } );
			}
			segments.push( {
				text: text.slice( start, end ),
				protected: true,
			} );
		}

		cursor = end;
	} );

	if ( cursor < text.length ) {
		segments.push( { text: text.slice( cursor ), protected: false } );
	}

	return segments;
}

/**
 * Prepares a string for the engine: every protected block is replaced by a
 * letter-free marker (`{0}`, `{1}`…).
 *
 * @param {string}   text  Original (source-language) text.
 * @param {string[]} terms Protected terms configured in the admin.
 * @return {{ text: string, restoreMap: Map<string, string>, segments: Array<{text: string, protected: boolean}> }}
 *         `text` is what goes to the engine, `restoreMap` maps each marker
 *         to the exact original substring, `segments` serves the fallback.
 */
export function protectTerms( text, terms ) {
	const segments = splitOnTerms( text, terms );
	const restoreMap = new Map();

	if ( ! segments.some( ( segment ) => segment.protected ) ) {
		return { text, restoreMap, segments };
	}

	const protectedText = segments
		.map( ( segment ) => {
			if ( ! segment.protected ) {
				return segment.text;
			}

			const marker = makeMarker( restoreMap.size );

			restoreMap.set( marker, segment.text );

			return marker;
		} )
		.join( '' );

	return { text: protectedText, restoreMap, segments };
}

/**
 * Puts the protected terms back into the engine's output. Tolerant of what
 * engines do to markers (extra spaces, doubled or swapped brackets), but
 * strict about the result: every marker must come back exactly once and
 * nothing marker-like may remain. Otherwise returns `null`, never a string
 * with code in it.
 *
 * @param {string}              text       Engine output, still containing markers.
 * @param {Map<string, string>} restoreMap Marker → original substring, from `protectTerms()`.
 * @return {string|null} Restored text, or `null` if it cannot be restored cleanly.
 */
export function restoreTerms( text, restoreMap ) {
	if ( typeof text !== 'string' ) {
		return null;
	}

	if ( ! restoreMap || ! restoreMap.size ) {
		return text;
	}

	const originals = Array.from( restoreMap.values() );
	const seen = new Array( originals.length ).fill( 0 );
	let unknown = false;

	const restored = text.replace( MARKER_PATTERN, ( match, digits ) => {
		const index = Number( digits );

		if ( index >= originals.length ) {
			unknown = true;
			return match;
		}

		seen[ index ]++;

		return originals[ index ];
	} );

	const clean =
		! unknown &&
		seen.every( ( count ) => count === 1 ) &&
		! hasLeftoverMarker( restored, originals.join( ' ' ) );

	return clean ? restored : null;
}

/**
 * Whether `text` still contains something that looks like a marker and that
 * was not already in the source (a page may legitimately show "[1]").
 *
 * @param {string} text   Text about to be displayed.
 * @param {string} source Source text it was translated from.
 * @return {boolean}
 */
export function hasLeftoverMarker( text, source = '' ) {
	return LEFTOVER_PATTERN.test( text ) && ! LEFTOVER_PATTERN.test( source );
}

/**
 * Rebuilds a translated string from segments: protected segments are kept
 * verbatim, plain segments are replaced by their translation while keeping
 * their own leading / trailing whitespace (the engine trims it).
 *
 * @param {Array<{text: string, protected: boolean}>} segments      From `splitOnTerms()`.
 * @param {Function}                                  getTranslated `( trimmedText ) => string`, translation of a plain segment.
 * @return {string} Translated text.
 */
export function joinSegments( segments, getTranslated ) {
	return segments
		.map( ( segment ) => {
			if (
				segment.protected ||
				! hasTranslatableContent( segment.text )
			) {
				return segment.text;
			}

			const [ , lead, core, trail ] = segment.text.match(
				/^(\s*)([\s\S]*?)(\s*)$/
			);
			const translated = getTranslated( core );

			return lead + ( translated || core ).trim() + trail;
		} )
		.join( '' );
}

/**
 * Plain segments of a list of entries that need translating, trimmed and
 * deduplicated, ready for one engine batch.
 *
 * @param {Array<{segments: Array}>} entries Results of `protectTerms()`.
 * @return {string[]} Unique trimmed texts.
 */
export function collectSegmentTexts( entries ) {
	const texts = new Set();

	entries.forEach( ( entry ) =>
		entry.segments.forEach( ( segment ) => {
			if (
				! segment.protected &&
				hasTranslatableContent( segment.text )
			) {
				texts.add( segment.text.trim() );
			}
		} )
	);

	return Array.from( texts );
}
