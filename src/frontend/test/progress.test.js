import { hideProgress, showProgress } from '../progress';

describe( 'progress pill', () => {
	afterEach( hideProgress );

	it( 'speaks the chosen language and never goes backwards', () => {
		const pill = showProgress( 'zh-Hant', 0.5 );
		showProgress( 'zh-Hant', 0.2 );

		expect( pill.textContent ).toContain( '正在翻譯' );
		expect( pill.textContent ).toContain( '50 %' );
		expect( pill.getAttribute( 'translate' ) ).toBe( 'no' );
		expect(
			document.querySelectorAll( '.simpletrad-progress' )
		).toHaveLength( 1 );
	} );

	it( 'falls back to English, then goes away', () => {
		expect( showProgress( 'is', 0 ).textContent ).toContain(
			'Translating'
		);
		hideProgress();
		expect( document.querySelector( '.simpletrad-progress' ) ).toBeNull();
	} );
} );
