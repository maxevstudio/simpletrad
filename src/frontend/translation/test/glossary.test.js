import { buildGlossary, lookupGlossary } from '../glossary';
import { entriesToText, textToEntries } from '../../../admin/glossary-text';

describe( 'glossary', () => {
	const glossary = buildGlossary(
		{
			en: [
				{ source: 'La Carte', target: 'Menu' },
				{ source: "Chambre d'hôtes", target: 'Guest room' },
			],
		},
		'en'
	);

	it( 'matches the whole text, whatever its case, spaces or apostrophes', () => {
		expect( lookupGlossary( glossary, 'la  carte' ) ).toBe( 'Menu' );
		expect( lookupGlossary( glossary, 'LA CARTE' ) ).toBe( 'MENU' );
		expect( lookupGlossary( glossary, 'Chambre d’hôtes' ) ).toBe(
			'Guest room'
		);
	} );

	it( 'leaves sentences and other languages alone', () => {
		expect( lookupGlossary( glossary, 'La carte bancaire' ) ).toBeNull();
		expect( buildGlossary( { en: [] }, 'de' ).size ).toBe( 0 );
		expect( buildGlossary( undefined, 'de' ).size ).toBe( 0 );
	} );

	it( 'round-trips through the admin text area', () => {
		const entries = [ { source: 'Envoyer', target: 'Send' } ];

		expect( textToEntries( 'Envoyer = Send\nLa Car\n= x\n' ) ).toEqual(
			entries
		);
		expect( entriesToText( entries ) ).toBe( 'Envoyer = Send' );
	} );
} );
