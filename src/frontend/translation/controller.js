import { TranslationEngineRegistry } from './engine';
import {
	collectTranslatables,
	applyTranslation,
	isExcluded,
	restoreOriginals,
} from './dom-walker';
import {
	protectTerms,
	restoreTerms,
	hasTranslatableContent,
	hasLeftoverMarker,
	joinSegments,
	collectSegmentTexts,
} from './protect-terms';
import { applyCasePattern, normalizeEngineCasing } from './case-utils';
import { buildGlossary, lookupGlossary } from './glossary';

const MUTATION_DEBOUNCE_MS = 200;
// Progressive engines: texts per batch, and share of the bar for the loading.
const PROGRESSIVE_BATCH = 8;
const LOADING_SHARE = 0.6;

/**
 * Orders texts so that what the visitor is looking at comes first, then the
 * rest of the page downwards, then what is above or hidden (closed menus…).
 *
 * @param {Map<string, Array<Object>>} groups Source text → targets.
 * @return {string[]} Ordered source texts.
 */
export function orderByVisibility( groups ) {
	const height = window.innerHeight;
	const rank = ( { node } ) => {
		const element =
			node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
		const rect = element.getBoundingClientRect();

		if ( ! rect.width && ! rect.height ) {
			return Infinity;
		}
		if ( rect.bottom < 0 ) {
			return Number.MAX_SAFE_INTEGER + rect.bottom;
		}
		return rect.top < height ? 0 : rect.top;
	};

	return Array.from( groups, ( [ text, targets ] ) => ( {
		text,
		rank: Math.min( ...targets.map( rank ) ),
	} ) )
		.sort( ( a, b ) => ( a.rank === b.rank ? 0 : a.rank - b.rank ) )
		.map( ( { text } ) => text );
}

/**
 * Owns the page's translation state: which language is active, the cache of
 * original DOM values, and reacting to dynamically added content (Elementor
 * popups, AJAX, mobile menus, etc.) via a debounced `MutationObserver`.
 *
 * Always translates from the original source text (never chains
 * FR → EN → ES) since `registry.originals` keeps the pristine values for
 * the whole lifetime of the page.
 *
 * Translation pipeline for each collected string:
 * original text → protect terms → translate → restore terms → undo
 * engine-invented casing → reapply source case → DOM (whitespace kept).
 */
export class TranslationController {
	/**
	 * @param {Object} config Localized `SimpleTradConfig` object.
	 */
	constructor( config ) {
		this.config = config;
		this.engines = new TranslationEngineRegistry(
			config.fallbackModelsUrl,
			config.localEngine
		);
		this.registry = new Map(); // node → Map(kind → { original, applied })
		this.currentLanguage = config.sourceLanguage;
		// Language of the latest switch request, possibly still loading.
		this.requestedLanguage = config.sourceLanguage;
		// Bumped on every switch: any translation started for an older
		// request is dropped instead of overwriting the newer language.
		this.requestId = 0;
		// Language of the latest request when it failed, `null` otherwise.
		this.lastFailedLanguage = null;
		// Whether an unfinished progressive pass left translated texts behind.
		this.partlyApplied = false;
		this.listeners = new Set();
		this.observer = null;
		this.mutationQueue = [];
		this.mutationTimer = null;
	}

	/**
	 * Subscribes to state changes (`{ language, status }`), used by the
	 * switcher UI to reflect loading/active states.
	 *
	 * @param {Function} listener Callback.
	 * @return {Function} Unsubscribe function.
	 */
	onStateChange( listener ) {
		this.listeners.add( listener );
		return () => this.listeners.delete( listener );
	}

	emit( state ) {
		this.listeners.forEach( ( listener ) => listener( state ) );
	}

	/**
	 * Starts observing the document for dynamically inserted content once
	 * the initial translation pass (if any) has completed.
	 */
	startObserving() {
		if ( this.observer ) {
			return;
		}

		this.observer = new MutationObserver( ( mutations ) => {
			mutations.forEach( ( mutation ) => {
				mutation.addedNodes.forEach( ( node ) => {
					// A lone text node is scanned through its parent.
					const element =
						node.nodeType === Node.TEXT_NODE
							? node.parentElement
							: node;

					if (
						element?.nodeType === Node.ELEMENT_NODE &&
						! this.mutationQueue.includes( element ) &&
						! isExcluded(
							element,
							this.config.noTranslateClass,
							this.config.excludedSelectors
						)
					) {
						this.mutationQueue.push( element );
					}
				} );
			} );

			if ( this.mutationQueue.length ) {
				clearTimeout( this.mutationTimer );
				this.mutationTimer = setTimeout(
					() => this.flushMutationQueue(),
					MUTATION_DEBOUNCE_MS
				);
			}
		} );

		this.observer.observe( document.body, {
			childList: true,
			subtree: true,
		} );
	}

	/**
	 * Translates any newly queued nodes into the currently active language.
	 * A no-op while the source language is active, which keeps the observer
	 * cheap and avoids retranslating content that is already correct.
	 */
	async flushMutationQueue() {
		// A switch is under way: it flushes the queue itself once finished.
		if ( this.requestedLanguage !== this.currentLanguage ) {
			return;
		}

		const nodes = this.mutationQueue.splice( 0 );

		if (
			this.currentLanguage === this.config.sourceLanguage ||
			! nodes.length
		) {
			return;
		}

		for ( const node of nodes ) {
			if ( node.isConnected ) {
				// eslint-disable-next-line no-await-in-loop
				await this.translateRoot( node, this.currentLanguage );
				this.partlyApplied = false;
			}
		}
	}

	/**
	 * Translates a DOM subtree into `targetLanguage`, applying results in
	 * place. Safe to call on the whole document or on a single freshly
	 * inserted node.
	 *
	 * @param {Node}   root              Root node to scan and translate.
	 * @param {string} targetLanguage    Target BCP 47 code.
	 * @param {number} [requestId]       Switch request this pass belongs to.
	 * @param {Object} [options]         `{ automatic, report }`: no click behind
	 *                                   this request; tell listeners how far it is.
	 * @param          options.automatic
	 * @param          options.report
	 * @return {Promise<boolean>} Whether translation actually happened.
	 */
	async translateRoot(
		root,
		targetLanguage,
		requestId = this.requestId,
		{ automatic = false, report = false } = {}
	) {
		const groups = collectTranslatables(
			root,
			this.config.noTranslateClass,
			this.config.excludedSelectors,
			this.registry
		);

		if ( ! groups.size ) {
			return true;
		}

		const resolved = await this.engines.resolve(
			this.config.sourceLanguage,
			targetLanguage,
			{ automatic }
		);

		if ( ! resolved || requestId !== this.requestId ) {
			return false;
		}

		const { engine } = resolved;

		if ( ! engine.progressive ) {
			return this.translateTexts(
				Array.from( groups.keys() ),
				groups,
				engine,
				targetLanguage,
				requestId,
				( ratio ) =>
					this.emit( {
						language: targetLanguage,
						status: 'downloading',
						progress: ratio,
					} )
			);
		}

		// Slower engine: show each batch as soon as it is ready.
		const notify = ( progress ) => {
			if ( report && requestId === this.requestId ) {
				this.emit( {
					language: targetLanguage,
					status: 'translating',
					progress,
				} );
			}
		};
		const ordered = orderByVisibility( groups );

		notify( 0 );

		for ( let i = 0; i < ordered.length; i += PROGRESSIVE_BATCH ) {
			// eslint-disable-next-line no-await-in-loop
			const applied = await this.translateTexts(
				ordered.slice( i, i + PROGRESSIVE_BATCH ),
				groups,
				engine,
				targetLanguage,
				requestId,
				( ratio ) => notify( ratio * LOADING_SHARE )
			);

			if ( ! applied ) {
				return false;
			}

			this.partlyApplied = true;
			notify(
				LOADING_SHARE +
					( 1 - LOADING_SHARE ) *
						Math.min(
							1,
							( i + PROGRESSIVE_BATCH ) / ordered.length
						)
			);
		}

		return true;
	}

	/**
	 * Translates some of the collected texts and writes them into the page.
	 *
	 * @param {string[]} texts          Source texts, keys of `groups`.
	 * @param {Map}      groups         Source text → targets.
	 * @param {Object}   engine         Translation engine.
	 * @param {string}   targetLanguage Target BCP 47 code.
	 * @param {number}   requestId      Switch request this pass belongs to.
	 * @param {Function} onProgress     Engine loading progress.
	 * @return {Promise<boolean>} Whether the texts were applied.
	 */
	async translateTexts(
		texts,
		groups,
		engine,
		targetLanguage,
		requestId,
		onProgress
	) {
		// Protected terms and case correction sit *above* the
		// TranslationEngine abstraction: engines only ever see placeholder
		// text and never know about brands/casing at all. Always translate
		// from the pristine source text (never the previously translated
		// result), matching the rest of the plugin's FR → EN / FR → ES
		// (never FR → EN → ES) guarantee.
		const protectedEntries = texts.map( ( text ) =>
			protectTerms( text, this.config.protectedTerms || [] )
		);
		// Strings made only of protected terms (a signature "Nizar", a
		// brand) or of punctuation never go to the engine.
		// Glossary entries are imposed as they are: the engine never sees them.
		const glossary = buildGlossary( this.config.glossary, targetLanguage );
		const imposed = texts.map( ( text ) =>
			lookupGlossary( glossary, text )
		);
		const pending = protectedEntries
			.map( ( entry, index ) => index )
			.filter(
				( index ) =>
					null === imposed[ index ] &&
					protectedEntries[ index ].segments.some(
						( segment ) =>
							! segment.protected &&
							hasTranslatableContent( segment.text )
					)
			);
		const translate = ( batch ) =>
			engine.translateBatch(
				batch,
				this.config.sourceLanguage,
				targetLanguage,
				onProgress
			);

		// Starts as the source text: whatever cannot be translated cleanly
		// stays in the source language rather than showing broken text.
		let translated = texts.slice();

		try {
			const results = pending.length
				? await translate(
						pending.map(
							( index ) => protectedEntries[ index ].text
						)
				  )
				: [];
			const broken = [];

			pending.forEach( ( index, position ) => {
				const restored = restoreTerms(
					results[ position ],
					protectedEntries[ index ].restoreMap
				);

				if ( null === restored ) {
					broken.push( index );
				} else {
					translated[ index ] = restored;
				}
			} );

			// A marker did not survive the engine: translate only the
			// pieces between the protected terms, so neither the terms nor
			// any marker reach the engine, then glue everything back.
			// If that fails too, those strings keep their source text.
			if ( broken.length && requestId === this.requestId ) {
				try {
					translated = await this.translateSegments(
						broken,
						protectedEntries,
						translated,
						translate
					);
				} catch ( fallbackError ) {
					// `translated` still holds the source text for them.
				}
			}
		} catch ( error ) {
			// Browser gesture/permission errors, network errors, etc. must
			// never break the page: keep whatever was already displayed.
			if ( window.WP_DEBUG || process.env.NODE_ENV !== 'production' ) {
				// eslint-disable-next-line no-console
				console.warn(
					'SimpleTrad: translation failed, keeping existing content.',
					error
				);
			}
			return false;
		}

		// The visitor picked another language meanwhile: applying this
		// (now stale) result would override the newer choice.
		if ( requestId !== this.requestId ) {
			return false;
		}

		texts.forEach( ( text, index ) => {
			if ( null !== imposed[ index ] ) {
				applyTranslation( groups.get( text ), imposed[ index ] );
				return;
			}

			let finalText = applyCasePattern(
				text,
				normalizeEngineCasing( text, translated[ index ] )
			);

			// Last resort: never display a marker or engine debris, the
			// source text is better than a broken one.
			if ( hasLeftoverMarker( finalText, text ) ) {
				finalText = text;
			}

			applyTranslation( groups.get( text ), finalText );
		} );

		return true;
	}

	/**
	 * Fallback for strings whose markers the engine mangled: translates the
	 * plain pieces between protected terms in one batch and rebuilds each
	 * string around its untouched terms. A string still failing keeps its
	 * source text.
	 *
	 * @param {number[]} indexes    Indexes of the strings to redo.
	 * @param {Array}    entries    Results of `protectTerms()`, by index.
	 * @param {string[]} translated Current results, by index.
	 * @param {Function} translate  `( texts ) => Promise<string[]>`.
	 * @return {Promise<string[]>} Updated results.
	 */
	async translateSegments( indexes, entries, translated, translate ) {
		const result = translated.slice();
		const pieces = collectSegmentTexts(
			indexes.map( ( index ) => entries[ index ] )
		);
		const pieceTranslations = pieces.length
			? await translate( pieces )
			: [];
		const lookup = new Map(
			pieces.map( ( piece, position ) => [
				piece,
				pieceTranslations[ position ],
			] )
		);

		indexes.forEach( ( index ) => {
			result[ index ] = joinSegments(
				entries[ index ].segments,
				( text ) => lookup.get( text )
			);
		} );

		return result;
	}

	/**
	 * Switches the whole page to `targetLanguage`, or restores the original
	 * source content when `targetLanguage` is the source language itself.
	 *
	 * @param {string}  targetLanguage      Target BCP 47 code.
	 * @param {Object}  [options]           Options.
	 * @param {boolean} [options.automatic] No click behind this switch.
	 * @return {Promise<boolean>} Whether the switch succeeded.
	 */
	async setLanguage( targetLanguage, { automatic = false } = {} ) {
		const requestId = ++this.requestId;

		this.requestedLanguage = targetLanguage;
		this.lastFailedLanguage = null;

		if ( targetLanguage === this.config.sourceLanguage ) {
			restoreOriginals( this.registry );
			this.partlyApplied = false;
			this.currentLanguage = this.config.sourceLanguage;
			this.emit( { language: this.currentLanguage, status: 'idle' } );
			return true;
		}

		// From now on: what appears during the switch is translated after it.
		this.startObserving();
		this.emit( { language: targetLanguage, status: 'loading' } );

		const success = await this.translateRoot(
			document.body,
			targetLanguage,
			requestId,
			{ automatic, report: true }
		);

		if ( requestId !== this.requestId ) {
			// Superseded by a newer switch, which owns the state now.
			return false;
		}

		if ( success ) {
			this.partlyApplied = false;
			this.currentLanguage = targetLanguage;
			this.emit( { language: targetLanguage, status: 'idle' } );
			this.flushMutationQueue();
		} else {
			// Half a page in each language is worse than the original.
			if ( this.partlyApplied ) {
				restoreOriginals( this.registry );
				this.partlyApplied = false;
				this.currentLanguage = this.config.sourceLanguage;
			}

			this.requestedLanguage = this.currentLanguage;
			this.lastFailedLanguage = targetLanguage;
			this.emit( {
				language: this.currentLanguage,
				status: 'unavailable',
				requestedLanguage: targetLanguage,
			} );
		}

		return success;
	}
}
