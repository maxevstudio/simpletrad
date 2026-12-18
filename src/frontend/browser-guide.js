/**
 * Guide towards the browser's own "translate this page" command.
 *
 * Safari and Firefox can translate a page, but give websites no way to start
 * it (Safari drives it through private WebKit calls, see AUDIT.md). When our
 * engine cannot run, a click on a language must still lead somewhere: this
 * card shows the visitor, in the language they just picked, where their
 * browser keeps that command.
 */

const GUIDE_CLASS = 'simpletrad-guide';

/**
 * `%s` is the native name of the chosen language. Every other offered
 * language falls back to English.
 */
export const GUIDE_TEXTS = {
	en: {
		title: 'Translate this page',
		safari: 'Open the page menu in the address bar',
		menu: 'Open your browser menu',
		app: 'Open this page in your usual browser (Safari, Chrome…)',
		translate: 'Choose “Translate”, then “%s”',
		close: 'Close',
	},
	fr: {
		title: 'Traduire cette page',
		safari: 'Ouvrez le menu de la page dans la barre d’adresse',
		menu: 'Ouvrez le menu de votre navigateur',
		app: 'Ouvrez cette page dans votre navigateur habituel (Safari, Chrome…)',
		translate: 'Choisissez « Traduire », puis « %s »',
		close: 'Fermer',
	},
	de: {
		title: 'Diese Seite übersetzen',
		safari: 'Öffnen Sie das Seitenmenü in der Adressleiste',
		menu: 'Öffnen Sie das Menü Ihres Browsers',
		app: 'Öffnen Sie diese Seite in Ihrem üblichen Browser (Safari, Chrome…)',
		translate: 'Wählen Sie „Übersetzen“ und dann „%s“',
		close: 'Schließen',
	},
	es: {
		title: 'Traducir esta página',
		safari: 'Abra el menú de la página en la barra de direcciones',
		menu: 'Abra el menú de su navegador',
		app: 'Abra esta página en su navegador habitual (Safari, Chrome…)',
		translate: 'Elija «Traducir» y después «%s»',
		close: 'Cerrar',
	},
	it: {
		title: 'Traduci questa pagina',
		safari: 'Apri il menu della pagina nella barra degli indirizzi',
		menu: 'Apri il menu del browser',
		app: 'Apri questa pagina nel tuo browser abituale (Safari, Chrome…)',
		translate: 'Scegli “Traduci”, poi “%s”',
		close: 'Chiudi',
	},
	nl: {
		title: 'Deze pagina vertalen',
		safari: 'Open het paginamenu in de adresbalk',
		menu: 'Open het menu van uw browser',
		app: 'Open deze pagina in uw gebruikelijke browser (Safari, Chrome…)',
		translate: 'Kies ‘Vertaal’ en daarna ‘%s’',
		close: 'Sluiten',
	},
	pt: {
		title: 'Traduzir esta página',
		safari: 'Abra o menu da página na barra de endereço',
		menu: 'Abra o menu do navegador',
		app: 'Abra esta página no seu navegador habitual (Safari, Chrome…)',
		translate: 'Escolha “Traduzir” e depois “%s”',
		close: 'Fechar',
	},
	ru: {
		title: 'Перевести эту страницу',
		safari: 'Откройте меню страницы в адресной строке',
		menu: 'Откройте меню браузера',
		app: 'Откройте эту страницу в обычном браузере (Safari, Chrome…)',
		translate: 'Выберите «Перевести», затем «%s»',
		close: 'Закрыть',
	},
};

const ICONS = {
	// The "page menu" drawn by Safari: three lines, the last one shorter.
	safari: '<path d="M4 7h16M4 12h16M4 17h9"/>',
	menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
	app: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
	translate:
		'<path d="M3 5h10M8 3v2M11 5c-1 4-4 7-8 8M5 8c1 2 3 4 6 5M12 21l4.5-10L21 21M13.5 18h6"/>',
};

/**
 * Where the visitor's browser keeps its translate command:
 * - `safari`: page menu in the address bar (iPhone, iPad, Mac);
 * - `app`: page opened inside another app (Instagram, Facebook…), which has
 *   no translate command at all;
 * - `menu`: main browser menu (Chrome, Edge, Firefox, Samsung…).
 *
 * @param {string} userAgent `navigator.userAgent`.
 * @return {'safari'|'app'|'menu'} Guide variant.
 */
export function detectGuideVariant( userAgent ) {
	const ua = userAgent || '';

	if (
		/FBAN|FBAV|Instagram|LinkedInApp|Snapchat|musical_ly|BytedanceWebview|\bLine\/|; wv\)/.test(
			ua
		)
	) {
		return 'app';
	}

	const isOtherBrowser =
		/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|DuckDuckGo|YaBrowser|Chrome|Chromium|Android/.test(
			ua
		);

	if ( isOtherBrowser || ! /AppleWebKit/.test( ua ) ) {
		return 'menu';
	}

	// Web views inside iOS apps have no "Safari/" token.
	return /Safari\//.test( ua ) ? 'safari' : 'app';
}

function createElement( tag, className, text ) {
	const element = document.createElement( tag );

	element.className = `${ GUIDE_CLASS }${ className }`;

	if ( text ) {
		element.textContent = text;
	}

	return element;
}

function createStep( icon, text ) {
	const step = createElement( 'li', '-step' );
	const badge = createElement( 'span', '-icon' );

	// Static markup only, never any text coming from the page.
	badge.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ ICONS[ icon ] }</svg>`;
	step.append( badge, createElement( 'span', '-text', text ) );

	return step;
}

let closeCurrent = null;

/**
 * Closes the guide if it is open.
 */
export function closeGuide() {
	if ( closeCurrent ) {
		closeCurrent();
	}
}

/**
 * Shows the guide, written in the language the visitor picked.
 *
 * @param {{code: string, name_native: string}} language Chosen language.
 * @param {string}                              [ua]     User agent, for tests.
 * @return {HTMLElement} The guide element.
 */
export function showGuide( language, ua = window.navigator.userAgent ) {
	closeGuide();

	const base = language.code.toLowerCase().split( '-' )[ 0 ];
	const textsLanguage = GUIDE_TEXTS[ base ] ? base : 'en';
	const texts = GUIDE_TEXTS[ textsLanguage ];
	const variant = detectGuideVariant( ua );
	const { ownerDocument } = document.body;
	const previousFocus = ownerDocument.activeElement;

	const guide = createElement( 'div', '' );
	guide.setAttribute( 'role', 'dialog' );
	guide.setAttribute( 'aria-label', texts.title );
	guide.setAttribute( 'lang', textsLanguage );
	// Already in the visitor's language: nobody should translate it again.
	guide.setAttribute( 'translate', 'no' );

	const close = createElement( 'button', '-close', '×' );
	close.type = 'button';
	close.setAttribute( 'aria-label', texts.close );

	const steps = createElement( 'ol', '-steps' );
	steps.append(
		createStep( variant, texts[ variant ] ),
		createStep(
			'translate',
			texts.translate.replace( '%s', () => language.name_native )
		)
	);

	guide.append( createElement( 'p', '-title', texts.title ), steps, close );
	document.body.append( guide );

	const onKeydown = ( event ) => {
		if ( event.key === 'Escape' ) {
			closeGuide();
		}
	};
	const onClick = ( event ) => {
		if ( ! guide.contains( event.target ) ) {
			closeGuide();
		}
	};

	closeCurrent = () => {
		closeCurrent = null;
		document.removeEventListener( 'keydown', onKeydown );
		document.removeEventListener( 'click', onClick, true );

		const hadFocus = guide.contains( ownerDocument.activeElement );

		guide.remove();

		if ( hadFocus && previousFocus && previousFocus.isConnected ) {
			previousFocus.focus( { preventScroll: true } );
		}
	};

	close.addEventListener( 'click', closeGuide );
	document.addEventListener( 'keydown', onKeydown );
	// Capture phase: the click that opens the guide is usually still bubbling
	// up to the document, and must not close it right away.
	document.addEventListener( 'click', onClick, true );
	close.focus( { preventScroll: true } );

	return guide;
}
