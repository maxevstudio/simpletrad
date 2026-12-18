import { TranslationController } from './translation/controller';
import {
	detectPreferredLanguage,
	getRememberedLanguage,
	rememberLanguage,
} from './locale-detect';
import { closeGuide, showGuide } from './browser-guide';
import { hideProgress, showProgress } from './progress';
import { getLangFromUrl, setLangInUrl, propagateLangToLinks } from './url-lang';

/**
 * Wires every `[data-simpletrad-switcher]` block on the page to a single
 * shared `TranslationController`, resolves the initial language (URL param
 * → browser detection → source language) and keeps every switcher instance
 * (in case the shortcode is used more than once) in sync.
 */
function bootSwitcher() {
	const config = window.SimpleTradConfig;

	if ( ! config ) {
		return;
	}

	const switchers = document.querySelectorAll( '[data-simpletrad-switcher]' );

	if ( ! switchers.length ) {
		return;
	}

	const availableCodes = config.targetLanguages.map( ( lang ) => lang.code );
	const isOffered = ( code ) =>
		code === config.sourceLanguage || availableCodes.includes( code );
	const controller = new TranslationController( config );

	const setButtonsState = ( { language, status } ) => {
		switchers.forEach( ( switcherEl ) => {
			switcherEl
				.querySelectorAll( '.simpletrad-language' )
				.forEach( ( button ) => {
					const code = button.getAttribute( 'data-simpletrad-lang' );
					const isActive = code === language;

					button.classList.toggle( 'is-active', isActive );
					button.setAttribute(
						'aria-pressed',
						isActive ? 'true' : 'false'
					);
					button.classList.toggle(
						'is-loading',
						isActive &&
							[
								'loading',
								'downloading',
								'translating',
							].includes( status )
					);
				} );
		} );
	};

	controller.onStateChange( setButtonsState );
	// Only the built-in engine reports `translating`.
	controller.onStateChange( ( { language, status, progress } ) => {
		if ( status === 'translating' ) {
			showProgress( language, progress );
		} else {
			hideProgress();
		}
	} );

	const activateLanguage = async ( code, options ) => {
		const changed = await controller.setLanguage( code, options );

		if ( changed ) {
			const urlLang = code === config.sourceLanguage ? null : code;
			setLangInUrl( urlLang, config.queryParam );
			propagateLangToLinks( urlLang, config.queryParam );
		}

		return changed;
	};

	switchers.forEach( ( switcherEl ) => {
		switcherEl
			.querySelectorAll( '.simpletrad-language' )
			.forEach( ( button ) => {
				button.addEventListener( 'click', async () => {
					const code = button.getAttribute( 'data-simpletrad-lang' );

					// Compared with the *requested* language so the visitor
					// can change their mind while a translation is loading.
					if ( code !== controller.requestedLanguage ) {
						rememberLanguage( code );
						closeGuide();

						const changed = await activateLanguage( code );

						// A click must never be silent: when no engine could
						// translate (and no newer click took over), show where
						// the browser keeps its own translate command.
						if (
							! changed &&
							controller.lastFailedLanguage === code
						) {
							showGuide(
								config.targetLanguages.find(
									( lang ) => lang.code === code
								)
							);
						}
					}
				} );
			} );
	} );

	// 1) explicit ?lang=xx always wins; 2) then the language the visitor
	// last picked in the switcher; 3) then the browser preference if
	// enabled; 4) otherwise the original source language stays untouched.
	const urlLang = getLangFromUrl( config.queryParam );
	const rememberedLang = getRememberedLanguage();
	let initialLanguage = null;

	if ( urlLang && isOffered( urlLang ) ) {
		initialLanguage = urlLang;
	} else if ( rememberedLang && isOffered( rememberedLang ) ) {
		initialLanguage = rememberedLang;
	} else if ( config.autoDetect ) {
		initialLanguage = detectPreferredLanguage( [
			config.sourceLanguage,
			...availableCodes,
		] );
	}

	setButtonsState( {
		language: initialLanguage || config.sourceLanguage,
		status: 'idle',
	} );

	if ( initialLanguage && initialLanguage !== config.sourceLanguage ) {
		activateLanguage( initialLanguage, { automatic: true } );
	} else {
		controller.startObserving();
	}
}

if ( document.readyState === 'loading' ) {
	document.addEventListener( 'DOMContentLoaded', bootSwitcher );
} else {
	bootSwitcher();
}
