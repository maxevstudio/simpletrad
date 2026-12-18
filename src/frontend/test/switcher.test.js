/**
 * Boots the real switcher, with or without a fake browser `Translator`.
 */
const flush = async () => {
	for ( let i = 0; i < 30; i++ ) {
		// eslint-disable-next-line no-await-in-loop
		await Promise.resolve();
	}
};

function boot( { translator, autoDetect = false } = {} ) {
	window.localStorage.clear();
	window.history.replaceState( null, '', '/' );
	document.body.innerHTML = `
		<h1>Bonjour</h1><a id="carte">La Carte</a>
		<div data-simpletrad-switcher translate="no">
			<button class="simpletrad-language" data-simpletrad-lang="fr">FR</button>
			<button class="simpletrad-language" data-simpletrad-lang="en">EN</button>
		</div>`;
	delete window.Translator;

	if ( translator ) {
		window.Translator = translator;
	}

	window.SimpleTradConfig = {
		sourceLanguage: 'fr',
		targetLanguages: [ { code: 'en', name_native: 'English' } ],
		autoDetect,
		excludedSelectors: [],
		protectedTerms: [ 'La Carte' ],
		glossary: { en: [ { source: 'La carte', target: 'Menu' } ] },
		queryParam: 'lang',
		noTranslateClass: 'simpletrad-no-translate',
	};
	jest.isolateModules( () => require( '../switcher' ) );
}

const click = ( code ) =>
	document.querySelector( `[data-simpletrad-lang="${ code }"]` ).click();
const guide = () => document.querySelector( '.simpletrad-guide' );
const fakeTranslator = ( status ) => ( {
	availability: jest.fn().mockResolvedValue( status ),
	create: jest.fn().mockResolvedValue( {
		translate: jest.fn( async ( text ) => `EN ${ text }` ),
	} ),
} );

describe( 'switcher', () => {
	it( 'shows the guide on every click when the browser has no engine', async () => {
		boot();
		click( 'en' );
		await flush();
		expect( guide() ).not.toBeNull();
		expect( window.location.search ).toBe( '' );
		expect( document.querySelector( 'h1' ).textContent ).toBe( 'Bonjour' );

		guide().querySelector( 'button' ).click();
		expect( guide() ).toBeNull();

		click( 'en' );
		await flush();
		expect( guide() ).not.toBeNull();
	} );

	it( 'never shows the guide without a click', async () => {
		boot( { autoDetect: true } );
		await flush();
		expect( guide() ).toBeNull();
	} );

	it.each( [ 'available', 'downloadable', 'downloading' ] )(
		'translates without any guide when the model is %s',
		async ( status ) => {
			boot( { translator: fakeTranslator( status ) } );
			click( 'en' );
			await flush();
			expect( guide() ).toBeNull();
			expect( document.querySelector( 'h1' ).textContent ).toBe(
				'EN Bonjour'
			);
			expect( window.location.search ).toBe( '?lang=en' );
			// Glossary wins over the protected term.
			expect( document.getElementById( 'carte' ).textContent ).toBe(
				'Menu'
			);
		}
	);

	it( 'shows the guide when the engine fails', async () => {
		const translator = fakeTranslator( 'downloadable' );
		translator.create.mockRejectedValue( new Error( 'network' ) );
		boot( { translator } );
		click( 'en' );
		await flush();
		expect( console ).toHaveWarned();
		expect( guide() ).not.toBeNull();
	} );

	it( 'shows the guide when the browser never answers', async () => {
		jest.useFakeTimers();
		boot( { translator: { availability: () => new Promise( () => {} ) } } );
		click( 'en' );
		await flush();
		expect( guide() ).toBeNull();
		jest.advanceTimersByTime( 4000 );
		await flush();
		expect( guide() ).not.toBeNull();
		jest.useRealTimers();
	} );
} );
