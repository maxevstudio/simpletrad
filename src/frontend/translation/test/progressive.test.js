import { TranslationController } from '../controller';
import { TranslationEngineRegistry } from '../engine';

jest.mock( '../engine' );

describe( 'progressive engine', () => {
	let translateBatch;
	let resolve;
	let controller;
	let states;

	beforeEach( () => {
		document.body.innerHTML = Array.from(
			{ length: 20 },
			( item, index ) => `<p>Texte ${ index }</p>`
		).join( '' );
		translateBatch = jest.fn( ( texts ) =>
			Promise.resolve(
				texts.map( ( text ) => text.replace( 'Texte', 'Text' ) )
			)
		);
		resolve = jest.fn( () =>
			Promise.resolve( {
				engine: { progressive: true, translateBatch },
				status: 'available',
			} )
		);
		TranslationEngineRegistry.mockImplementation( () => ( { resolve } ) );
		controller = new TranslationController( {
			sourceLanguage: 'fr',
			noTranslateClass: 'simpletrad-no-translate',
			excludedSelectors: [],
			protectedTerms: [],
		} );
		states = [];
		controller.onStateChange( ( state ) => states.push( state ) );
	} );

	afterEach( () => controller.observer?.disconnect() );

	it( 'translates everything in small batches and reports progress', async () => {
		expect( await controller.setLanguage( 'en' ) ).toBe( true );
		expect( translateBatch ).toHaveBeenCalledTimes( 3 );
		expect( document.body.textContent ).not.toContain( 'Texte' );

		const progress = states
			.filter( ( { status } ) => status === 'translating' )
			.map( ( state ) => state.progress );
		expect( progress[ 0 ] ).toBe( 0 );
		expect( progress[ progress.length - 1 ] ).toBeCloseTo( 1 );
		expect( states[ states.length - 1 ].status ).toBe( 'idle' );
	} );

	it( 'tells the engines when nobody clicked', async () => {
		await controller.setLanguage( 'en', { automatic: true } );
		expect( resolve ).toHaveBeenCalledWith( 'fr', 'en', {
			automatic: true,
		} );
	} );

	it( 'puts the original page back when it fails halfway', async () => {
		const original = document.body.innerHTML;
		translateBatch.mockImplementationOnce( ( texts ) =>
			Promise.resolve( texts.map( () => 'Text' ) )
		);
		translateBatch.mockImplementationOnce( () =>
			Promise.reject( new Error( 'boom' ) )
		);

		expect( await controller.setLanguage( 'en' ) ).toBe( false );
		expect( document.body.innerHTML ).toBe( original );
		expect( controller.lastFailedLanguage ).toBe( 'en' );
		expect( console ).toHaveWarned();
	} );

	it( 'stops when the visitor goes back to the original', async () => {
		const original = document.body.innerHTML;
		const switching = controller.setLanguage( 'en' );
		translateBatch.mockImplementation( async ( texts ) => {
			await controller.setLanguage( 'fr' );
			return texts.map( () => 'Text' );
		} );

		expect( await switching ).toBe( false );
		expect( translateBatch ).toHaveBeenCalledTimes( 1 );
		expect( document.body.innerHTML ).toBe( original );
	} );

	it( 'never translates into the old language during a switch', async () => {
		await controller.setLanguage( 'en' );
		translateBatch.mockClear();

		const languages = [];
		translateBatch.mockImplementation( async ( texts, from, to ) => {
			languages.push( to );
			// A popup opened meanwhile. Batches outlast the debounce delay.
			if ( languages.length === 1 ) {
				const popup = document.createElement( 'p' );
				popup.textContent = 'Ajout';
				document.body.append( popup );
			}
			await new Promise( ( done ) => setTimeout( done, 250 ) );
			return texts.map( ( text ) => `${ to } ${ text }` );
		} );

		expect( await controller.setLanguage( 'zh' ) ).toBe( true );
		// The popup is translated right after the switch.
		for (
			let i = 0;
			i < 100 && ! document.body.textContent.includes( 'Zh Ajout' );
			i++
		) {
			await new Promise( ( done ) => setTimeout( done, 20 ) );
		}

		expect( new Set( languages ) ).toEqual( new Set( [ 'zh' ] ) );
		expect( document.body.textContent ).toContain( 'Zh Ajout' );
	} );
} );
