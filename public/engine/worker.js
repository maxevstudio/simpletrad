/**
 * SimpleTrad translation worker: runs Mozilla's Bergamot engine off the main
 * thread. Nothing here is loaded before a visitor asks for a translation.
 *
 *   { id, type: 'load', engine, files, models } → { id, progress } … { id }
 *   { id, type: 'translate', texts }            → { id, texts }
 */
/* global importScripts, loadBergamot, DecompressionStream */
'use strict';

const CACHE_NAME = 'simpletrad-engine';

let bergamot = null;
let service = null;
let route = [];

async function openCache() {
	try {
		return await caches.open( CACHE_NAME );
	} catch ( error ) {
		// Not HTTPS, or private browsing: the HTTP cache still applies.
		return null;
	}
}

/**
 * Reads a file, from the cache when possible, and reports every byte received.
 */
async function download( cache, { url, bytes }, onBytes ) {
	const cached = cache && ( await cache.match( url ).catch( () => null ) );

	if ( cached ) {
		const stored = await cached.arrayBuffer();
		onBytes( bytes );
		return stored;
	}

	const response = await fetch( url );

	if ( ! response.ok ) {
		throw new Error( `${ response.status } ${ url }` );
	}

	const reader = response.body.getReader();
	const chunks = [];
	let seen = 0;

	for (;;) {
		const { done, value } = await reader.read();

		if ( done ) {
			break;
		}

		chunks.push( value );
		// Never more than announced: some servers send the file decompressed.
		const counted = Math.min( value.length, Math.max( 0, bytes - seen ) );
		seen += value.length;
		onBytes( counted );
	}

	const blob = new Blob( chunks );

	if ( cache ) {
		await cache.put( url, new Response( blob ) ).catch( () => {} );
	}

	return blob.arrayBuffer();
}

/**
 * Decompresses gzip data, or returns it as is when the server already did.
 */
async function gunzip( buffer ) {
	const head = new Uint8Array( buffer, 0, 2 );

	if ( head[ 0 ] !== 0x1f || head[ 1 ] !== 0x8b ) {
		return buffer;
	}

	return new Response(
		new Blob( [ buffer ] )
			.stream()
			.pipeThrough( new DecompressionStream( 'gzip' ) )
	).arrayBuffer();
}

function startEngine( wasmBinary ) {
	return new Promise( ( resolve, reject ) => {
		const instance = loadBergamot( {
			// Same value as Firefox: starting small keeps memory low.
			INITIAL_MEMORY: 41943040,
			print() {},
			printErr() {},
			onAbort: () => reject( new Error( 'Engine aborted' ) ),
			onRuntimeInitialized: async () => {
				await Promise.resolve();
				resolve( instance );
			},
			wasmBinary,
		} );
	} );
}

function toAlignedMemory( buffer, alignment ) {
	const memory = new bergamot.AlignedMemory( buffer.byteLength, alignment );
	memory.getByteArrayView().set( new Uint8Array( buffer ) );
	return memory;
}

function buildModel( { from, to, files } ) {
	const vocabs = new bergamot.AlignedMemoryList();
	files.vocabs.forEach( ( vocab ) =>
		vocabs.push_back( toAlignedMemory( vocab, 64 ) )
	);

	const options = {
		'beam-size': '1',
		normalize: '1.0',
		'word-penalty': '0',
		'max-length-break': '128',
		'mini-batch-words': '1024',
		workspace: '128',
		'max-length-factor': '2.0',
		'skip-cost': 'true',
		'cpu-threads': '0',
		quiet: 'true',
		'quiet-translation': 'true',
		'gemm-precision': 'int8shiftAlphaAll',
		alignment: 'soft',
	};
	const config = Object.entries( options )
		.map( ( [ key, value ] ) => `            ${ key }: ${ value }\n` )
		.join( '' );

	return new bergamot.TranslationModel(
		from,
		to,
		`\n${ config }            `,
		toAlignedMemory( files.model, 256 ),
		toAlignedMemory( files.lex, 64 ),
		vocabs,
		null
	);
}

async function load( { engine, models, keep }, onProgress ) {
	const cache = await openCache();
	const all = [ engine, ...models.flatMap( ( model ) => model.files ) ];
	const total = all.reduce( ( sum, file ) => sum + file.bytes, 0 );
	let received = 0;
	const onBytes = ( count ) => {
		received += count;
		onProgress( Math.min( 1, received / total ) );
	};

	importScripts( engine.script );

	const [ wasm, ...buffers ] = await Promise.all(
		all.map( async ( file ) =>
			gunzip( await download( cache, file, onBytes ) )
		)
	);

	bergamot = await startEngine( wasm );
	service = new bergamot.BlockingService( { cacheSize: 0 } );

	let position = 0;
	route = models.map( ( model ) => {
		const files = { vocabs: [] };

		model.files.forEach( ( { role } ) => {
			const buffer = buffers[ position ];
			buffers[ position++ ] = null;

			if ( role === 'vocab' ) {
				files.vocabs.push( buffer );
			} else {
				files[ role ] = buffer;
			}
		} );

		return buildModel( { from: model.from, to: model.to, files } );
	} );

	// Files of an older version, or of a language no longer offered.
	if ( cache ) {
		const requests = await cache.keys().catch( () => [] );
		await Promise.all(
			requests
				.filter( ( request ) => ! keep.includes( request.url ) )
				.map( ( request ) => cache.delete( request ).catch( () => {} ) )
		);
	}
}

/**
 * One text at a time: faster here than batches, which pad short texts.
 */
function translateWith( model, text ) {
	const messages = new bergamot.VectorString();
	const options = new bergamot.VectorResponseOptions();
	messages.push_back( text );
	options.push_back( { qualityScores: false, alignment: false, html: false } );

	const responses = service.translate( model, messages, options );
	const translated = responses.get( 0 ).getTranslatedText();

	messages.delete();
	options.delete();
	responses.delete();

	return translated;
}

self.onmessage = async ( { data } ) => {
	const { id, type } = data;

	try {
		if ( type === 'load' ) {
			let last = -1;
			await load( data, ( ratio ) => {
				const percent = Math.floor( ratio * 100 );

				if ( percent !== last ) {
					last = percent;
					self.postMessage( { id, progress: ratio } );
				}
			} );
			self.postMessage( { id } );
		} else {
			self.postMessage( {
				id,
				texts: data.texts.map( ( text ) =>
					route.reduce(
						( current, model ) =>
							current.trim()
								? translateWith( model, current )
								: current,
						text
					)
				),
			} );
		}
	} catch ( error ) {
		self.postMessage( { id, error: String( error ) } );
	}
};
