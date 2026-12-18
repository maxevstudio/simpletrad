import { LocalTranslationEngine } from '../local-engine';

const CONFIG = {
	url: 'https://example.com/plugin/engine/',
	version: '1.2.0',
	bytes: 10,
	manifest: 'https://example.com/uploads/simpletrad-models/manifest.json',
};
const file = ( role, name ) => ( { role, name, bytes: 5 } );
const MANIFEST = {
	source: 'fr',
	routes: { en: [ 'fr-en' ], de: [ 'fr-en', 'en-de' ] },
	pairs: {
		'fr-en': [ file( 'model', 'a.bin' ), file( 'vocab', 'b.bin' ) ],
		'en-de': [ file( 'model', 'c.bin' ) ],
	},
};

describe( 'LocalTranslationEngine', () => {
	let workers;
	let stored;
	let answer;

	beforeEach( () => {
		workers = [];
		stored = new Set();
		answer = ( message ) =>
			message.type === 'load'
				? { id: message.id }
				: {
						id: message.id,
						texts: message.texts.map( ( text ) => `[${ text }]` ),
				  };
		window.sessionStorage.clear();
		window.fetch = jest.fn().mockResolvedValue( {
			ok: true,
			json: () => Promise.resolve( MANIFEST ),
		} );
		window.caches = {
			open: () =>
				Promise.resolve( {
					match: ( url ) =>
						Promise.resolve( stored.has( url ) || undefined ),
				} ),
		};
		window.WebAssembly = window.WebAssembly || {};
		window.DecompressionStream = class {};
		window.Worker = class {
			constructor( url ) {
				this.url = url;
				this.messages = [];
				this.terminate = jest.fn();
				workers.push( this );
			}
			postMessage( message ) {
				this.messages.push( message );
				Promise.resolve().then( () => {
					const data = answer( message );
					if ( data ) {
						this.onmessage( { data } );
					}
				} );
			}
		};
	} );

	it( 'is unavailable when disabled, without any request', async () => {
		const engine = new LocalTranslationEngine( null );

		expect( await engine.isAvailable( 'fr', 'en' ) ).toBe( false );
		expect( window.fetch ).not.toHaveBeenCalled();
	} );

	it( 'is available on click for installed languages only', async () => {
		const engine = new LocalTranslationEngine( CONFIG );

		expect( await engine.isAvailable( 'fr', 'en' ) ).toBe( true );
		expect( await engine.isAvailable( 'fr', 'co' ) ).toBe( false );
		expect( await engine.isAvailable( 'it', 'en' ) ).toBe( false );
		expect( workers ).toHaveLength( 0 );
	} );

	it( 'never downloads a language without a click', async () => {
		const engine = new LocalTranslationEngine( CONFIG );
		const automatic = { automatic: true };

		expect( await engine.isAvailable( 'fr', 'en', automatic ) ).toBe(
			false
		);

		const base = 'https://example.com/uploads/simpletrad-models/';
		stored.add( `${ CONFIG.url }bergamot.bin?ver=1.2.0` );
		stored.add( `${ base }a.bin` );
		stored.add( `${ base }b.bin` );

		expect( await engine.isAvailable( 'fr', 'en', automatic ) ).toBe(
			true
		);
		expect( await engine.isAvailable( 'fr', 'de', automatic ) ).toBe(
			false
		);
	} );

	it( 'loads the models once, through English', async () => {
		const engine = new LocalTranslationEngine( CONFIG );

		expect( await engine.translateBatch( [ 'a' ], 'fr', 'de' ) ).toEqual( [
			'[a]',
		] );
		await engine.translateBatch( [ 'b' ], 'fr', 'de' );

		expect( workers ).toHaveLength( 1 );
		expect( workers[ 0 ].messages.map( ( { type } ) => type ) ).toEqual( [
			'load',
			'translate',
			'translate',
		] );
		expect(
			workers[ 0 ].messages[ 0 ].models.map(
				( { from, to } ) => from + to
			)
		).toEqual( [ 'fren', 'ende' ] );
		engine.dispose();
	} );

	it( 'keeps a single language in memory', async () => {
		const engine = new LocalTranslationEngine( CONFIG );

		await engine.translateBatch( [ 'a' ], 'fr', 'de' );
		await engine.translateBatch( [ 'a' ], 'fr', 'en' );

		expect( workers[ 0 ].terminate ).toHaveBeenCalled();
		expect( workers ).toHaveLength( 2 );
		engine.dispose();
	} );

	it( 'rejects and stops when the worker fails', async () => {
		const engine = new LocalTranslationEngine( CONFIG );
		answer = ( { id } ) => ( { id, error: 'boom' } );

		await expect(
			engine.translateBatch( [ 'a' ], 'fr', 'en' )
		).rejects.toThrow( 'boom' );
		expect( workers[ 0 ].terminate ).toHaveBeenCalled();
		expect( window.sessionStorage ).toHaveLength( 0 );
	} );

	it( 'is not used again after the browser killed the page', async () => {
		const killed = new LocalTranslationEngine( CONFIG );
		await killed.translateBatch( [ 'a' ], 'fr', 'en' );

		// New page, without `pagehide` on the previous one.
		const next = new LocalTranslationEngine( CONFIG );
		expect( await next.isAvailable( 'fr', 'en' ) ).toBe( false );
		killed.dispose();
	} );

	it( 'is used again after a normal navigation', async () => {
		const engine = new LocalTranslationEngine( CONFIG );
		await engine.translateBatch( [ 'a' ], 'fr', 'en' );
		window.dispatchEvent( new window.Event( 'pagehide' ) );

		const next = new LocalTranslationEngine( CONFIG );
		expect( await next.isAvailable( 'fr', 'en' ) ).toBe( true );
	} );
} );
