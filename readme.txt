=== SimpleTrad ===
Contributors: maxev
Tags: translation, multilingual, language switcher, front-end translation
Requires at least: 6.4
Tested up to: 6.7
Requires PHP: 7.4
Stable tag: 1.2.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Traduit visuellement le front-end de votre site dans le navigateur du
visiteur, sans jamais dupliquer une seule page WordPress.

== Description ==

SimpleTrad traduit le contenu *visible* de vos pages directement dans le
navigateur de vos visiteurs, sans dupliquer aucun contenu WordPress (pages,
articles, CPT, menus, médias, taxonomies) et sans stocker la moindre
traduction en base de données.

= Ce que SimpleTrad n'est pas =

* Ce n'est pas un plugin SEO multilingue : pas de `/en/`, `/es/`, pas de
  `hreflang`, pas de sitemap multilingue.
* Ce n'est pas un système à la WPML/Polylang/Weglot/ConveyThis : aucune page
  supplémentaire, aucune base de traductions à synchroniser.
* Ce n'est pas un service SaaS : aucune clé API, aucun abonnement, aucun
  quota de caractères.

= Fonctionnalités principales =

* Réglages React natifs WordPress (une seule page, pas de sous-menus).
* Sélection de langues sans limite, avec recherche par nom français, nom
  natif ou code ISO/BCP 47.
* Shortcode `[simpletrad]` avec aperçu en direct dans l'administration.
* Détection automatique de la langue du navigateur.
* Paramètre `?lang=xx` léger, sans cookie ni stockage local.
* Exclusions de traduction via classe CSS, attribut `translate="no"` ou
  sélecteurs personnalisés.
* Traduction en un clic, sur l'appareil du visiteur : par le navigateur dans
  Chrome et Edge, par un moteur intégré sur iPhone, dans Safari et Firefox.
* Glossaire par langue pour imposer la traduction des textes courts.

== Installation ==

1. Téléversez le dossier `simpletrad` dans `/wp-content/plugins/`, ou
   installez le ZIP depuis **Extensions → Ajouter**.
2. Activez le plugin.
3. Configurez SimpleTrad depuis le nouveau menu d'administration.
4. Ajoutez le shortcode `[simpletrad]` où vous souhaitez afficher le
   sélecteur de langues.

== Frequently Asked Questions ==

= SimpleTrad crée-t-il de nouvelles pages WordPress pour chaque langue ? =

Non. Chaque page WordPress reste unique ; seule sa version affichée dans le
navigateur change selon la langue choisie.

= Les traductions sont-elles stockées quelque part ? =

Non, jamais : ni en base de données, ni en post meta, ni en option, ni en
`localStorage`, ni en cookie. Les fichiers copiés
dans `uploads/simpletrad-models/` sont les modèles de langue du moteur. Voir `AUDIT.md` et le README pour le détail.

= Faut-il une clé API pour traduire ? =

Non. La v1.0.0 ne nécessite aucune clé Google Cloud, DeepL, Microsoft
Translator ni aucun abonnement.

== Changelog ==

= 1.2.0 =
* Traduction en un clic aussi sur iPhone, dans Safari et Firefox, grâce au moteur intégré (Bergamot, celui de Firefox).
* Indicateur de chargement dans la langue choisie, haut de page traduit en premier.
* Les langues choisies s'installent toutes seules sur l'hébergement.

= 1.1.0 =
* Safari, Firefox et autres navigateurs : un clic sur une langue montre où lancer la traduction du navigateur, au lieu de ne rien faire.
* Glossaire par langue (« La Carte = Menu »), dans Chrome et Edge.
* Edge 148+ et Chrome Android 161+ (appareils compatibles) pris en charge.
* Mises à jour visibles en 15 minutes, sans l'API GitHub.

= 1.0.4 =
* Termes protégés : un nom protégé (ex. une signature) ne s'affiche plus jamais sous forme de code (« __SIMPLETRAD_TERM_0__ ») quand le moteur du navigateur abîme le marqueur.
* Les termes protégés ne sont reconnus que comme mots entiers (« Concept » ne protège plus « conception »).

= 1.0.3 =
* Retour à la langue source mémorisé : la détection automatique ne rebascule plus en anglais à la page suivante.
* La langue source est prise en compte par la détection automatique du navigateur.
* Changer de langue pendant un chargement fonctionne : une traduction dépassée n'écrase plus le dernier choix.
* Mises à jour : « Vérifier à nouveau » interroge vraiment GitHub, un échec n'est plus mis en cache 6 h, et les mises à jour automatiques en arrière-plan fonctionnent.

= 1.0.2 =
* Pastille flottante optionnelle (sélecteur de langue + bouton « Retour en haut »).
* Les espaces autour des textes inline sont conservés après traduction.
* Changement de langue EN → ES retraduit depuis la source ; retour à la source fiable.
* Casse inventée par le moteur (MAJUSCULES, Title Case) corrigée.

= 1.0.1 =
* Éditeur CSS personnalisé pour le switcher, avec aperçu en direct dans l'administration.
* Termes protégés (marques, noms propres, expressions) jamais traduits.
* Meilleure conservation de la casse après traduction (majuscules, première lettre, phrases).
* Voir CHANGELOG.md pour le détail complet.

= 1.0.0 =
* Première version publique. Voir CHANGELOG.md pour le détail complet.
