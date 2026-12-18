import { TextareaControl } from '@wordpress/components';
import { useState } from '@wordpress/element';
import { __ } from '@wordpress/i18n';
import { entriesToText, textToEntries } from '../glossary-text';

/**
 * One text area per offered language, with one "texte = traduction" per line.
 * @param root0
 * @param root0.catalog
 * @param root0.languages
 * @param root0.value
 * @param root0.onChange
 */
export default function GlossaryField( {
	catalog,
	languages,
	value,
	onChange,
} ) {
	// What is being typed, incomplete lines included.
	const [ drafts, setDrafts ] = useState( {} );

	return (
		<>
			<p>
				{ __(
					'Imposez la traduction des textes courts que le navigateur comprend mal. Une ligne par texte : La Carte = Menu.',
					'simpletrad'
				) }
			</p>
			{ languages.map( ( code ) => {
				const entry = catalog.find( ( item ) => item.code === code );

				return (
					<TextareaControl
						key={ code }
						label={ entry ? entry.name_fr : code }
						value={
							drafts[ code ] ??
							entriesToText( value && value[ code ] )
						}
						onChange={ ( text ) => {
							setDrafts( { ...drafts, [ code ]: text } );
							onChange( {
								...value,
								[ code ]: textToEntries( text ),
							} );
						} }
						rows={ 4 }
					/>
				);
			} ) }
			<p className="simpletrad-admin__hint">
				{ __(
					'La traduction s’applique quand le texte est seul (bouton, menu, titre), pas au milieu d’une phrase. Le glossaire passe avant les termes protégés. Il agit dans Chrome et Edge ; Safari et Firefox utilisent leur propre traduction.',
					'simpletrad'
				) }
			</p>
		</>
	);
}
