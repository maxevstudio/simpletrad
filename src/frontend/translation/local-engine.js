const CACHE_NAME = 'simpletrad-engine';
const SESSION_KEY = 'simpletrad-engine';
// The engine holds 200 to 450 MB of memory: give it back once idle.
const IDLE_MS = 30000;

function readSession() {
	try {
		return window.sessionStorage.getItem( SESSION_KEY );
	} catch ( error ) {
		return null;
	}
}

function writeSession( value ) {
	try {
		if ( value ) {
			window.sessionStorage.setItem( SESSION_KEY, value );
		} else {
			window.sessionStorage.removeItem( SESSION_KEY );
		}
	} catch ( error ) {
		// Storage disabled: no protection against repeated crashes, that's all.
	}
}

/**
 * Built-in engine (Mozilla's Bergamot, the one in Firefox), used only where
 * the browser does not let a site translate: Safari, Firefox, every browser
 * on iPhone. It runs in a Worker and downloads nothing until it is needed.
 *
 * Automatic translation (no click) only happens when the language is already
 * on the device: nobody downloads tens of megabytes without asking.
 */
export class LocalTranslationEngine {
	/**
	 * @param {{url: string, version: string, bytes: number, manifest: string}|null} config Engine location, `null` when disabled.
	 */
	constructor( config ) {
		this.config = config || null;
		// Tells the controller to send small batches and show the progress.
		this.progressive = true;
		this.manifestPromise = null;
		this.worker = null;
		this.loading = null;
		this.loadedRoute = '';
		this.pending = new Map();
		this.messageId = 0;
		this.idleTimer = null;

		// Still marked as running from the previous page: the browser killed
		// that page, most likely out of memory. Don't do it twice.
		this.crashed = null !== readSession();

		if ( this.crashed ) {
			writeSession( 'crashed' );
		}

		window.addEventListener( 'pagehide', () => this.dispose() );
	}

	get id() {
		return 'local-engine';
	}

	/**
	 * Languages installed on this site, or `null`.
	 *
	 * @return {Promise<Object|null>}
	 */
	getManifest() {
		if ( ! this.manifestPromise ) {
			this.manifestPromise = window
				.fetch( this.config.manifest, { cache: 'no-cache' } )
				.then( ( response ) =>
					response.ok ? response.json() : null
				)
				.catch( () => null )
				.then( ( manifest ) => {
					if ( ! manifest ) {
						// Let the next click try again.
						this.manifestPromise = null;
					}
					return manifest;
				} );
		}

		return this.manifestPromise;
	}

	/**
	 * Everything the Worker must load for a language, or `null`.
	 *
	 * @param {string} sourceLanguage Source BCP 47 code.
	 * @param {string} targetLanguage Target BCP 47 code.
	 * @return {Promise<{engine: Object, models: Array, keep: string[]}|null>}
	 */
	async getRoute( sourceLanguage, targetLanguage ) {
		const manifest = await this.getManifest();
		const pairs = manifest?.routes?.[ targetLanguage ];

		if ( ! pairs || manifest.source !== sourceLanguage ) {
			return null;
		}

		const absolute = ( path, base ) =>
			new URL( path, new URL( base, window.location.href ) ).href;
		const version = `?ver=${ this.config.version }`;
		const engine = {
			url: absolute( `bergamot.bin${ version }`, this.config.url ),
			script: absolute( `bergamot.js${ version }`, this.config.url ),
			bytes: this.config.bytes,
		};
		const toModel = ( pair ) => {
			const [ from, to ] = pair.split( '-' );

			return {
				from,
				to,
				files: manifest.pairs[ pair ].map( ( file ) => ( {
					role: file.role,
					bytes: file.bytes,
					url: absolute( file.name, this.config.manifest ),
				} ) ),
			};
		};

		return {
			engine,
			models: pairs.map( toModel ),
			keep: [
				engine.url,
				...Object.keys( manifest.pairs ).flatMap( ( pair ) =>
					toModel( pair ).files.map( ( file ) => file.url )
				),
			],
		};
	}

	/**
	 * @param {Object} route Result of `getRoute()`.
	 * @return {Promise<boolean>} Whether every file is already on the device.
	 */
	async isOnDevice( route ) {
		try {
			const cache = await window.caches.open( CACHE_NAME );
			const found = await Promise.all(
				[
					route.engine,
					...route.models.flatMap( ( model ) => model.files ),
				].map( ( file ) => cache.match( file.url ) )
			);

			return found.every( Boolean );
		} catch ( error ) {
			return false;
		}
	}

	/**
	 * @param {string}  sourceLanguage      Source BCP 47 code.
	 * @param {string}  targetLanguage      Target BCP 47 code.
	 * @param {Object}  [options]           Options.
	 * @param {boolean} [options.automatic] No click behind this request.
	 * @return {Promise<boolean>} Whether this engine can translate right now.
	 */
	async isAvailable(
		sourceLanguage,
		targetLanguage,
		{ automatic = false } = {}
	) {
		if (
			! this.config ||
			this.crashed ||
			! [ 'Worker', 'WebAssembly', 'DecompressionStream' ].every(
				( name ) => name in window
			)
		) {
			return false;
		}

		const route = await this.getRoute( sourceLanguage, targetLanguage );

		return (
			!! route && ( ! automatic || ( await this.isOnDevice( route ) ) )
		);
	}

	/**
	 * Sends a message to the Worker and waits for its answer.
	 *
	 * @param {Object}   message      Message, without its id.
	 * @param {Function} [onProgress] `( ratio ) => void`.
	 * @return {Promise<Object>}
	 */
	send( message, onProgress ) {
		const id = ++this.messageId;

		return new Promise( ( resolve, reject ) => {
			this.pending.set( id, { resolve, reject, onProgress } );
			this.worker.postMessage( { ...message, id } );
		} );
	}

	/**
	 * Starts the Worker with the models of a language, unless already there.
	 *
	 * @param {string}   sourceLanguage Source BCP 47 code.
	 * @param {string}   targetLanguage Target BCP 47 code.
	 * @param {Function} [onProgress]   `( ratio ) => void`.
	 * @return {Promise<void>}
	 */
	async ensureLoaded( sourceLanguage, targetLanguage, onProgress ) {
		const key = `${ sourceLanguage }:${ targetLanguage }`;

		if ( this.worker && this.loadedRoute === key ) {
			return this.loading;
		}

		const route = await this.getRoute( sourceLanguage, targetLanguage );

		if ( ! route ) {
			throw new Error( 'SimpleTrad: language not installed.' );
		}

		// One language at a time in memory.
		this.dispose();
		writeSession( 'running' );
		this.loadedRoute = key;
		this.worker = new window.Worker(
			new URL(
				`worker.js?ver=${ this.config.version }`,
				new URL( this.config.url, window.location.href )
			).href
		);
		this.worker.onmessage = ( { data } ) => {
			const request = this.pending.get( data.id );

			if ( ! request ) {
				return;
			}

			if ( 'progress' in data ) {
				request.onProgress?.( data.progress );
				return;
			}

			this.pending.delete( data.id );

			if ( data.error ) {
				request.reject( new Error( data.error ) );
			} else {
				request.resolve( data );
			}
		};
		this.worker.onerror = () => this.dispose();
		this.loading = this.send( { type: 'load', ...route }, onProgress );

		return this.loading;
	}

	/**
	 * Translates a batch of independent strings.
	 *
	 * @param {string[]} texts          Source strings.
	 * @param {string}   sourceLanguage Source BCP 47 code.
	 * @param {string}   targetLanguage Target BCP 47 code.
	 * @param {Function} [onProgress]   Loading progress, `( ratio ) => void`.
	 * @return {Promise<string[]>} Translated strings, same order as `texts`.
	 */
	async translateBatch( texts, sourceLanguage, targetLanguage, onProgress ) {
		clearTimeout( this.idleTimer );

		try {
			await this.ensureLoaded(
				sourceLanguage,
				targetLanguage,
				onProgress
			);

			const answer = await this.send( { type: 'translate', texts } );

			return answer.texts;
		} catch ( error ) {
			// A Worker that failed is never reused.
			if (
				this.loadedRoute === `${ sourceLanguage }:${ targetLanguage }`
			) {
				this.dispose();
			}
			throw error;
		} finally {
			clearTimeout( this.idleTimer );
			this.idleTimer = setTimeout( () => {
				if ( ! this.pending.size ) {
					this.dispose();
				}
			}, IDLE_MS );
		}
	}

	/**
	 * Stops the Worker and frees its memory.
	 */
	dispose() {
		clearTimeout( this.idleTimer );

		if ( ! this.worker ) {
			return;
		}

		this.worker.terminate();
		this.worker = null;
		this.loading = null;
		this.loadedRoute = '';
		writeSession( null );

		const requests = Array.from( this.pending.values() );
		this.pending.clear();
		requests.forEach( ( { reject } ) =>
			reject( new Error( 'SimpleTrad: engine stopped.' ) )
		);
	}
}
