import { TranslationController } from '../controller';
import { TranslationEngineRegistry } from '../engine';

jest.mock( '../engine' );

/**
 * Integration test for the full per-string pipeline wired in
 * `translateRoot()`: protect terms → translate → restore terms → fix case →
 * DOM, using a fake engine so we can assert on exactly what text reaches
 * "the engine" and control what it returns.
 */
describe( 'TranslationController translation pipeline', () => {
	let fakeTranslateBatch;

	beforeEach( () => {
		document.body.innerHTML = '';
		fakeTranslateBatch = jest.fn();

		TranslationEngineRegistry.mockImplementation( () => ( {
			resolve: jest.fn().mockResolvedValue( {
				engine: { translateBatch: fakeTranslateBatch },
				status: 'available',
			} ),
		} ) );
	} );

	function makeController( overrides = {} ) {
		return new TranslationController( {
			sourceLanguage: 'fr',
			targetLanguages: [ { code: 'en' } ],
			noTranslateClass: 'simpletrad-no-translate',
			excludedSelectors: [],
			protectedTerms: [],
			...overrides,
		} );
	}

	it( 'protects a configured term through translation and restores its exact casing', async () => {
		document.body.innerHTML = '<p>Bienvenue chez Maxev</p>';

		fakeTranslateBatch.mockImplementation( ( texts ) =>
			Promise.resolve(
				texts.map( ( text ) =>
					text.replace( 'Bienvenue chez', 'Welcome to' )
				)
			)
		);

		const controller = makeController( { protectedTerms: [ 'Maxev' ] } );
		const success = await controller.translateRoot( document.body, 'en' );

		expect( success ).toBe( true );
		expect( document.body.textContent ).toBe( 'Welcome to Maxev' );

		// The engine itself must never have seen the literal brand name.
		const [ sentTexts ] = fakeTranslateBatch.mock.calls[ 0 ];
		expect( sentTexts[ 0 ] ).not.toContain( 'Maxev' );
	} );

	describe.each( [
		[
			'en',
			{
				'Merci à': 'Thanks to',
				'pour son accueil': 'for his welcome',
				'Coach de boxe': 'Boxing coach',
			},
		],
		[
			'it',
			{
				'Merci à': 'Grazie a',
				'pour son accueil': 'per la sua accoglienza',
				'Coach de boxe': 'Allenatore di boxe',
			},
		],
	] )( 'markers mangled by the engine (%s)', ( language, dictionary ) => {
		// Mimics Chrome's on-device engine on the real site: markers come
		// back "translated" (SIMPLE → SEMPLE, extra underscores) or lost.
		const manglingEngine = ( texts ) =>
			Promise.resolve(
				texts.map( ( text ) => {
					let output = text.replace(
						/\{\d+\}/g,
						'__SEMPLETRAD_TERM_0___'
					);
					Object.entries( dictionary ).forEach( ( [ from, to ] ) => {
						output = output.replace( from, to );
					} );
					return output;
				} )
			);

		it( 'displays the signature "Nizar Boubaker", never code', async () => {
			document.body.innerHTML =
				'<cite>Nizar Boubaker</cite><p>Merci à Nizar pour son accueil</p>';
			fakeTranslateBatch.mockImplementation( manglingEngine );

			const controller = makeController( {
				protectedTerms: [ 'Aero', 'Concept', 'Universal', 'Nizar' ],
			} );
			await controller.translateRoot( document.body, language );

			expect( document.querySelector( 'cite' ).textContent ).toBe(
				'Nizar Boubaker'
			);
			expect( document.querySelector( 'p' ).textContent ).toBe(
				`${ dictionary[ 'Merci à' ] } Nizar ${ dictionary[ 'pour son accueil' ] }`
			);
			expect( document.body.textContent ).not.toMatch( /TRAD|TERM|\{/ );

			// The fallback never sends a protected term or a marker.
			const [ fallbackTexts ] = fakeTranslateBatch.mock.calls[ 1 ];
			fallbackTexts.forEach( ( text ) => {
				expect( text ).not.toMatch( /Nizar|\{/ );
			} );
		} );

		it( 'never sends a string made only of protected terms', async () => {
			document.body.innerHTML =
				'<span>Aero Concept Universal</span><p>Coach de boxe</p>';
			fakeTranslateBatch.mockImplementation( manglingEngine );

			const controller = makeController( {
				protectedTerms: [ 'Aero', 'Concept', 'Universal' ],
			} );
			await controller.translateRoot( document.body, language );

			expect( fakeTranslateBatch.mock.calls[ 0 ][ 0 ] ).toEqual( [
				'Coach de boxe',
			] );
			expect( document.querySelector( 'span' ).textContent ).toBe(
				'Aero Concept Universal'
			);
		} );

		it( 'keeps the source text if the fallback fails too', async () => {
			document.body.innerHTML = '<p>Merci à Nizar pour son accueil</p>';
			fakeTranslateBatch
				.mockImplementationOnce( manglingEngine )
				.mockRejectedValueOnce( new Error( 'engine down' ) );

			const controller = makeController( {
				protectedTerms: [ 'Nizar' ],
			} );
			await controller.translateRoot( document.body, language );

			expect( document.body.textContent ).toBe(
				'Merci à Nizar pour son accueil'
			);
		} );
	} );

	it( 'keeps the sentence whole when the engine preserves the marker', async () => {
		document.body.innerHTML = '<p>Merci à Nizar pour son accueil</p>';
		fakeTranslateBatch.mockImplementation( ( texts ) =>
			Promise.resolve(
				texts.map( ( text ) =>
					text
						.replace( 'Merci à', 'Grazie a' )
						.replace( 'pour son accueil', 'per la sua accoglienza' )
				)
			)
		);

		const controller = makeController( { protectedTerms: [ 'Nizar' ] } );
		await controller.translateRoot( document.body, 'it' );

		expect( fakeTranslateBatch ).toHaveBeenCalledTimes( 1 );
		expect( fakeTranslateBatch.mock.calls[ 0 ][ 0 ] ).toEqual( [
			'Merci à {0} pour son accueil',
		] );
		expect( document.body.textContent ).toBe(
			'Grazie a Nizar per la sua accoglienza'
		);
	} );

	it( 'forces the translated output back to uppercase when the source was fully uppercase', async () => {
		document.body.innerHTML = '<button>RÉSERVER MAINTENANT</button>';
		fakeTranslateBatch.mockResolvedValue( [ 'book now' ] );

		const controller = makeController();
		await controller.translateRoot( document.body, 'en' );

		expect( document.body.textContent ).toBe( 'BOOK NOW' );
	} );

	it( 'only capitalizes the first letter when the source started with a capital', async () => {
		document.body.innerHTML = '<h1>Découvrir nos chambres</h1>';
		fakeTranslateBatch.mockResolvedValue( [ 'discover our rooms' ] );

		const controller = makeController();
		await controller.translateRoot( document.body, 'en' );

		expect( document.body.textContent ).toBe( 'Discover our rooms' );
	} );

	it( 'combines protected terms and case correction without cross-contamination', async () => {
		document.body.innerHTML = '<p>Découvrez SimpleTrad à Cannes</p>';

		fakeTranslateBatch.mockImplementation( ( texts ) =>
			Promise.resolve(
				texts.map( ( text ) =>
					text
						.replace( 'Découvrez', 'Discover' )
						.replace( 'à Cannes', 'in Cannes' )
				)
			)
		);

		const controller = makeController( {
			protectedTerms: [ 'SimpleTrad' ],
		} );
		await controller.translateRoot( document.body, 'en' );

		expect( document.body.textContent ).toBe(
			'Discover SimpleTrad in Cannes'
		);
	} );

	it( 'restores the original text when switching back to the source language, never re-translating it', async () => {
		document.body.innerHTML = '<p>Bonjour</p>';
		fakeTranslateBatch.mockResolvedValue( [ 'Hello' ] );

		const controller = makeController();
		await controller.translateRoot( document.body, 'en' );
		expect( document.body.textContent ).toBe( 'Hello' );

		const { restoreOriginals } = jest.requireActual( '../dom-walker' );
		restoreOriginals( controller.registry );
		expect( document.body.textContent ).toBe( 'Bonjour' );

		fakeTranslateBatch.mockClear();
		await controller.translateRoot( document.body, 'en' );
		// Must translate from the pristine "Bonjour" again, never from "Hello".
		const [ sentTexts ] = fakeTranslateBatch.mock.calls[ 0 ];
		expect( sentTexts ).toContain( 'Bonjour' );
	} );

	it( 'switches between two target languages from the original text', async () => {
		document.body.innerHTML = '<p>Bonjour</p>';
		fakeTranslateBatch.mockImplementation( ( texts, from, to ) =>
			Promise.resolve(
				texts.map( () => ( to === 'it' ? 'Ciao' : 'Hello' ) )
			)
		);

		const controller = makeController();
		await controller.setLanguage( 'en' );
		await controller.setLanguage( 'it' );

		expect( document.body.textContent ).toBe( 'Ciao' );
		expect( fakeTranslateBatch.mock.calls[ 1 ][ 0 ] ).toEqual( [
			'Bonjour',
		] );

		await controller.setLanguage( 'fr' );
		expect( document.body.textContent ).toBe( 'Bonjour' );
	} );

	it( 'drops a slow translation when the visitor switched again meanwhile', async () => {
		document.body.innerHTML = '<p>Bonjour</p>';
		let finishEnglish;
		fakeTranslateBatch.mockImplementation(
			( texts, from, to ) =>
				new Promise( ( resolve ) => {
					if ( to === 'en' ) {
						finishEnglish = () => resolve( [ 'Hello' ] );
					} else {
						resolve( [ 'Ciao' ] );
					}
				} )
		);

		const controller = makeController();
		const english = controller.setLanguage( 'en' );
		await new Promise( ( resolve ) => setTimeout( resolve, 0 ) );
		expect( controller.requestedLanguage ).toBe( 'en' );

		// Back to French while English is still loading.
		await controller.setLanguage( 'fr' );
		finishEnglish();

		expect( await english ).toBe( false );
		expect( document.body.textContent ).toBe( 'Bonjour' );
		expect( controller.currentLanguage ).toBe( 'fr' );
	} );
} );
