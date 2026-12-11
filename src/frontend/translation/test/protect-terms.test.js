import {
	protectTerms,
	restoreTerms,
	splitOnTerms,
	joinSegments,
	hasLeftoverMarker,
} from '../protect-terms';

const MARKERS = /\{\d+\}/g;

describe( 'protectTerms / restoreTerms', () => {
	it( 'is a no-op when no terms are configured', () => {
		const { text, restoreMap } = protectTerms( 'Bienvenue chez Maxev', [] );
		expect( text ).toBe( 'Bienvenue chez Maxev' );
		expect( restoreMap.size ).toBe( 0 );
	} );

	it( 'protects a single term with a letter-free marker and restores it exactly', () => {
		const { text, restoreMap } = protectTerms( 'Bienvenue chez Maxev', [
			'Maxev',
		] );
		expect( text ).toBe( 'Bienvenue chez {0}' );
		expect( text ).not.toMatch( /\p{L}+_|_\p{L}/u );

		const translated = text.replace( 'Bienvenue chez', 'Welcome to' );
		expect( restoreTerms( translated, restoreMap ) ).toBe(
			'Welcome to Maxev'
		);
	} );

	it( 'protects multiple distinct terms in the same sentence', () => {
		const { text, restoreMap } = protectTerms(
			'Maxev présente SimpleTrad',
			[ 'Maxev', 'SimpleTrad' ]
		);
		const translated = text.replace( 'présente', 'presents' );
		expect( restoreTerms( translated, restoreMap ) ).toBe(
			'Maxev presents SimpleTrad'
		);
	} );

	it( 'protects a term that appears multiple times', () => {
		const { text, restoreMap } = protectTerms( 'Maxev aime Maxev', [
			'Maxev',
		] );
		expect( text.match( MARKERS ) ).toHaveLength( 2 );
		const translated = text.replace( 'aime', 'loves' );
		expect( restoreTerms( translated, restoreMap ) ).toBe(
			'Maxev loves Maxev'
		);
	} );

	it( 'matches case-insensitively but restores the exact original casing found in the DOM', () => {
		const { text, restoreMap } = protectTerms( 'BIENVENUE CHEZ MAXEV', [
			'Maxev',
		] );
		expect( Array.from( restoreMap.values() ) ).toEqual( [ 'MAXEV' ] );
		const translated = text.replace( 'BIENVENUE CHEZ', 'WELCOME TO' );
		expect( restoreTerms( translated, restoreMap ) ).toBe(
			'WELCOME TO MAXEV'
		);
	} );

	it( 'handles a longer term containing a shorter configured term without partial corruption', () => {
		const { text, restoreMap } = protectTerms(
			'Bienvenue à l’Hôtel Martinez',
			[ 'Hôtel', 'Hôtel Martinez' ]
		);
		expect( text.match( MARKERS ) ).toHaveLength( 1 );
		expect( restoreTerms( text, restoreMap ) ).toBe(
			'Bienvenue à l’Hôtel Martinez'
		);
	} );

	it( 'merges adjacent terms into a single marker', () => {
		const { text, restoreMap } = protectTerms(
			'Bienvenue chez Aero Concept Universal !',
			[ 'Aero', 'Concept', 'Universal' ]
		);
		expect( text ).toBe( 'Bienvenue chez {0} !' );
		expect( restoreMap.get( '{0}' ) ).toBe( 'Aero Concept Universal' );
	} );

	it( 'only matches whole words', () => {
		const { text } = protectTerms( 'Une conception sur mesure', [
			'Concept',
		] );
		expect( text ).toBe( 'Une conception sur mesure' );
	} );

	it( 'leaves text untouched when the term is not present', () => {
		const { text, restoreMap } = protectTerms( 'Bienvenue chez nous', [
			'Maxev',
		] );
		expect( text ).toBe( 'Bienvenue chez nous' );
		expect( restoreMap.size ).toBe( 0 );
	} );

	it( 'tolerates what engines do to markers: spaces, doubled or swapped brackets', () => {
		const { restoreMap } = protectTerms( 'Bienvenue chez Maxev', [
			'Maxev',
		] );
		[
			'Welcome to { 0 }',
			'Welcome to {{0}}',
			'Welcome to [0]',
			'Welcome to (0)',
		].forEach( ( output ) =>
			expect( restoreTerms( output, restoreMap ) ).toBe(
				'Welcome to Maxev'
			)
		);
	} );

	it( 'returns null instead of displaying code when a marker is lost or duplicated', () => {
		const { restoreMap } = protectTerms( 'Nizar Boubaker', [ 'Nizar' ] );
		expect( restoreTerms( 'Boubaker', restoreMap ) ).toBeNull();
		expect( restoreTerms( '{0} {0} Boubaker', restoreMap ) ).toBeNull();
		expect( restoreTerms( '{7} Boubaker', restoreMap ) ).toBeNull();
		// The real bug: Chrome (Italian) "translated" the old marker.
		expect(
			restoreTerms( '__SEMPLETRAD_TERM_0___ Boubaker', restoreMap )
		).toBeNull();
	} );
} );

describe( 'splitOnTerms / joinSegments', () => {
	it( 'cuts the text around protected terms and glues the translation back', () => {
		const segments = splitOnTerms( 'Merci à Nizar pour tout', [ 'Nizar' ] );
		expect( segments ).toEqual( [
			{ text: 'Merci à ', protected: false },
			{ text: 'Nizar', protected: true },
			{ text: ' pour tout', protected: false },
		] );

		const dictionary = {
			'Merci à': 'Thanks to',
			'pour tout': 'for everything',
		};
		expect( joinSegments( segments, ( text ) => dictionary[ text ] ) ).toBe(
			'Thanks to Nizar for everything'
		);
	} );

	it( 'never asks for a translation of punctuation-only pieces', () => {
		const asked = [];
		const segments = splitOnTerms( 'Nizar, Aero', [ 'Nizar', 'Aero' ] );
		joinSegments( segments, ( text ) => asked.push( text ) );
		expect( asked ).toEqual( [] );
	} );
} );

describe( 'hasLeftoverMarker', () => {
	it( 'spots current and legacy markers', () => {
		expect( hasLeftoverMarker( 'Ciao {0}' ) ).toBe( true );
		expect( hasLeftoverMarker( '__SEMPLETRAD_TERM_0___ BOUBAKER' ) ).toBe(
			true
		);
		expect( hasLeftoverMarker( 'Nizar Boubaker' ) ).toBe( false );
	} );

	it( 'accepts brackets that were already in the source', () => {
		expect( hasLeftoverMarker( 'Note [1]', 'Note [1]' ) ).toBe( false );
	} );
} );
