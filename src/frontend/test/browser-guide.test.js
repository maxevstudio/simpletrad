import {
	GUIDE_TEXTS,
	closeGuide,
	detectGuideVariant,
	showGuide,
} from '../browser-guide';

const IOS =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const ANDROID =
	'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko)';
const SAFARI = `${ IOS } Version/27.0 Mobile/15E148 Safari/604.1`;

describe( 'detectGuideVariant', () => {
	it.each( [
		[ 'Safari iPhone', SAFARI, 'safari' ],
		[
			'Safari Mac',
			'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15',
			'safari',
		],
		[
			'Chrome iPhone',
			`${ IOS } CriOS/150.0 Mobile/15E148 Safari/604.1`,
			'menu',
		],
		[
			'Firefox iPhone',
			`${ IOS } FxiOS/150.0 Mobile/15E148 Safari/605.1.15`,
			'menu',
		],
		[
			'Firefox',
			'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:150.0) Gecko/20100101 Firefox/150.0',
			'menu',
		],
		[
			'Chrome Android',
			`${ ANDROID } Chrome/160.0.0.0 Mobile Safari/537.36`,
			'menu',
		],
		[ 'Instagram iPhone', `${ IOS } Mobile/15E148 Instagram 400.0`, 'app' ],
		[ 'vue web iPhone', `${ IOS } Mobile/15E148`, 'app' ],
		[
			'vue web Android',
			'Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/150.0 Mobile Safari/537.36',
			'app',
		],
	] )( '%s', ( name, ua, expected ) => {
		expect( detectGuideVariant( ua ) ).toBe( expected );
	} );
} );

describe( 'showGuide', () => {
	afterEach( closeGuide );

	const german = { code: 'de', name_native: 'Deutsch' };

	it( 'is written in the chosen language and never translated', () => {
		const guide = showGuide( german, SAFARI );

		expect( guide.lang ).toBe( 'de' );
		expect( guide.getAttribute( 'translate' ) ).toBe( 'no' );
		expect( guide.textContent ).toContain( GUIDE_TEXTS.de.safari );
		expect( guide.textContent ).toContain( '„Deutsch“' );
	} );

	it( 'falls back to English for other languages', () => {
		const guide = showGuide(
			{ code: 'ja', name_native: '日本語' },
			SAFARI
		);

		expect( guide.lang ).toBe( 'en' );
		expect( guide.textContent ).toContain( '日本語' );
	} );

	it( 'shows one guide at a time, and closes with Escape', () => {
		showGuide( german, SAFARI );
		showGuide( german, SAFARI );
		expect( document.querySelectorAll( '.simpletrad-guide' ) ).toHaveLength(
			1
		);

		document.dispatchEvent(
			new window.KeyboardEvent( 'keydown', { key: 'Escape' } )
		);
		expect( document.querySelector( '.simpletrad-guide' ) ).toBeNull();
	} );

	it( 'survives the click that opens it, then closes on an outside click', () => {
		const button = document.createElement( 'button' );
		document.body.append( button );
		button.addEventListener( 'click', () => showGuide( german, SAFARI ), {
			once: true,
		} );

		button.click();
		expect( document.querySelector( '.simpletrad-guide' ) ).not.toBeNull();

		button.click();
		expect( document.querySelector( '.simpletrad-guide' ) ).toBeNull();
	} );

	it( 'has every text in every language', () => {
		Object.values( GUIDE_TEXTS ).forEach( ( texts ) => {
			expect( Object.keys( texts ) ).toEqual(
				Object.keys( GUIDE_TEXTS.en )
			);
			expect( texts.translate ).toContain( '%s' );
		} );
	} );
} );
