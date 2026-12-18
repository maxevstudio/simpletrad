/**
 * Progress pill shown while the built-in engine works, in the language the
 * visitor picked. Browsers that translate by themselves never show it.
 */

const LABELS = {
	ar: 'جارٍ الترجمة…',
	cs: 'Překládání…',
	da: 'Oversætter…',
	de: 'Übersetzung läuft…',
	el: 'Μετάφραση…',
	en: 'Translating…',
	es: 'Traduciendo…',
	fi: 'Käännetään…',
	fr: 'Traduction en cours…',
	hu: 'Fordítás…',
	it: 'Traduzione in corso…',
	ja: '翻訳中…',
	ko: '번역 중…',
	nl: 'Bezig met vertalen…',
	pl: 'Tłumaczenie…',
	pt: 'Traduzindo…',
	ro: 'Se traduce…',
	ru: 'Перевод…',
	sv: 'Översätter…',
	tr: 'Çevriliyor…',
	uk: 'Переклад…',
	zh: '正在翻译…',
	'zh-hant': '正在翻譯…',
};

let current = null;

/**
 * Removes the pill.
 */
export function hideProgress() {
	if ( current ) {
		current.element.remove();
		current = null;
	}
}

/**
 * Shows the pill, or updates it.
 *
 * @param {string} language Language being translated into.
 * @param {number} ratio    Progress, from 0 to 1.
 * @return {HTMLElement} The pill.
 */
export function showProgress( language, ratio ) {
	if ( current && current.language !== language ) {
		hideProgress();
	}

	if ( ! current ) {
		const code = language.toLowerCase();
		const labelCode = [ code, code.split( '-' )[ 0 ], 'en' ].find(
			( key ) => LABELS[ key ]
		);
		const element = document.createElement( 'div' );
		const label = document.createElement( 'span' );
		const percent = document.createElement( 'span' );
		const bar = document.createElement( 'span' );

		element.className = 'simpletrad-progress simpletrad-no-translate';
		element.setAttribute( 'translate', 'no' );
		element.setAttribute( 'role', 'status' );
		label.className = 'simpletrad-progress-label';
		label.setAttribute( 'lang', labelCode );
		label.setAttribute( 'dir', 'auto' );
		percent.className = 'simpletrad-progress-percent';
		bar.className = 'simpletrad-progress-bar';
		// Screen readers announce the label once, not every percent.
		percent.setAttribute( 'aria-hidden', 'true' );
		bar.setAttribute( 'aria-hidden', 'true' );
		element.append( label, percent, bar );
		document.body.append( element );
		label.textContent = LABELS[ labelCode ];
		current = { language, element, percent, bar, ratio: 0 };
	}

	// Never goes backwards.
	current.ratio = Math.max( current.ratio, Math.min( 1, ratio ) );
	current.percent.textContent = `${ Math.round( current.ratio * 100 ) } %`;
	current.bar.style.transform = `scaleX(${ current.ratio })`;

	return current.element;
}
