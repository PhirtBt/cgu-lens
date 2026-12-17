# Essais sur des sites réels

Ces essais complètent les tests automatisés ([TESTS.md](TESTS.md)) : vraie connexion, vraies
pages, extension construite (`dist/`) chargée dans Chrome, profil neuf, aucun compte. Ils sont
lancés par `tests/real-sites/sites.spec.ts`, hors de la CI (réseau, contenu qui change).

Règles suivies sur chaque site : rester déconnecté, ne rien accepter, ne rien acheter, ne cliquer
nulle part dans la page (seulement sur l'icône de l'extension), une seule visite par adresse et par
passage.

## Conditions

- Date : 17/12/2026. Trois passages : 04 h 10, 04 h 17 et 04 h 23 (heure de Paris). Les deux
  premiers ont révélé trois défauts de l'analyse, corrigés avant le troisième (voir
  « Défauts trouvés et corrigés »). **Les résultats et les preuves ci-dessous sont ceux du
  troisième passage** (04 h 23 à 04 h 24).
- Navigateur : Chrome for Testing 158.0.8127.88 (Linux, sans interface), extension 0.1.0,
  catalogue de règles 1.0.1, interface en français.
- Réseau : celui de l'environnement de test, qui n'autorise qu'une liste d'hôtes (dépôts de
  paquets, GitHub, quelques autres). Le choix des sites en découle : il n'a pas été possible
  d'essayer un site marchand français (voir « Non exécuté »).
- Preuves : une capture du panneau par site dans [`sites-reels/`](sites-reels/) et le relevé
  complet [`sites-reels/resultats.json`](sites-reels/resultats.json) (adresse, heure, statut HTTP,
  résumé du panneau, requêtes, clics). Les pages des sites eux-mêmes ne sont pas capturées : le
  dépôt ne contient que le panneau de l'extension et de courts extraits.

## Ce qui est vérifié sur chaque site

| Vérification                     | Comment                                                                                                                                                                                                                                                                                        |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Aucun clic dans la page          | Un enregistreur installé dans la page avant son chargement note chaque clic et chaque envoi de formulaire ; la liste doit rester vide (`clicksInPage`, `submitsInPage`).                                                                                                                       |
| Citations exactes                | Le panneau vérifie que chaque citation est une sous-chaîne exacte du texte lu ; le test lit ce contrôle (`quotesExact`).                                                                                                                                                                       |
| Aucune requête de l'extension    | Chrome rapporte chaque requête de la page avec le script qui l'a lancée (protocole DevTools) : aucune ne doit venir de `chrome-extension://…`, sauf la relecture du PDF à sa propre adresse (`extensionRequests`).                                                                             |
| Aucune connexion nouvelle        | Chrome passe par un relais local qui note chaque connexion : après le clic sur l'icône, aucune connexion vers un hôte que la page n'avait pas déjà demandé (`tunnelsAfterClick`).                                                                                                              |
| Bandeau de cookies, vu de dehors | Indépendamment de l'extension, le test relève les éléments visibles de la page dont l'identifiant ou la classe parle de cookies ou de consentement (`consentElementsInPage`, balise, id et classe seulement), pour savoir si un bandeau était affiché sans dépendre de ce que dit l'extension. |

## Résultats (troisième passage)

| Site                                       | Adresse                                                                                                                                                                           | Date et heure (Paris) | Scénario                                                 | Attendu                                                                             | Observé                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Statut                                     | Preuve                                                                                   |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Base Adresse Nationale, CGU (texte brut)   | [raw.githubusercontent.com/…/cgu.md](https://raw.githubusercontent.com/BaseAdresseNationale/adresse.data.gouv.fr/a8ce76a2ab4e6302d3c59c3937861b91fd3328cb/public/markdown/cgu.md) | 17/12/2026 04:23      | CGU en français servies en texte brut                    | CGU reconnues, points relevés, citations exactes, aucune requête après le clic      | Conditions d'utilisation, FR, 1 937 mots. 1 point à risque (modification « à tout moment et sans préavis »), 3 à surveiller (partage d'un avis avec une société partenaire, accès suspendu à tout moment, responsabilité exclue en cas d'interruption), 4 citations exactes. 0 requête après le clic, 0 clic.                                                                                                                                                           | Réussi                                     | [capture](sites-reels/ban-cgu-texte.png), `resultats.json` (`ban-cgu-texte`)             |
| Base Adresse Nationale, CGU (page GitHub)  | [github.com/…/cgu.md](https://github.com/BaseAdresseNationale/adresse.data.gouv.fr/blob/a8ce76a2ab4e6302d3c59c3937861b91fd3328cb/public/markdown/cgu.md)                          | 17/12/2026 04:23      | Les mêmes CGU affichées par GitHub, sans compte          | CGU reconnues dans la page, citations exactes, aucune requête de l'extension        | Les mêmes 4 points sur le texte mis en forme par GitHub (1 985 mots), citations exactes. 98 requêtes de la page avant le clic, 0 après, 0 venant de l'extension, 0 clic.                                                                                                                                                                                                                                                                                                | Réussi                                     | [capture](sites-reels/ban-cgu-github.png), `resultats.json` (`ban-cgu-github`)           |
| RubyGems.org, Terms of Service             | [rubygems.org/policies/terms-of-service](https://rubygems.org/policies/terms-of-service)                                                                                          | 17/12/2026 04:23      | Conditions d'utilisation en anglais                      | CGU reconnues, points relevés, citations exactes, aucune requête après le clic      | Conditions d'utilisation, EN, 2 451 mots. 1 point à risque (licence mondiale, perpétuelle et sous-licenciable sur vos contenus), 2 à surveiller (responsabilité limitée, suspension « in our sole discretion »), 1 favorable (préavis de 30 jours avant une modification importante), 14 passages, citations exactes. 0 requête après le clic, 0 clic.                                                                                                                  | Réussi (après correction, voir plus bas)   | [capture](sites-reels/rubygems-cgu.png), `resultats.json` (`rubygems-cgu`)               |
| Hex.pm, Privacy Policy                     | [hex.pm/policies/privacy](https://hex.pm/policies/privacy)                                                                                                                        | 17/12/2026 04:24      | Politique de confidentialité en anglais                  | Politique reconnue, points relevés, citations exactes, aucune requête après le clic | Politique de confidentialité, EN, 2 531 mots. 2 points à risque (données stockées aux États-Unis ; conservation « indefinitely » d'une partie des données), 2 favorables (suppression du compte ; ni cookies publicitaires ni pistage d'un site à l'autre), 7 passages, citations exactes. Aucun bandeau : le seul élément « cookie » visible est le titre de section `h3#cookies`. 0 requête après le clic, 0 clic.                                                    | Réussi (après correction, voir plus bas)   | [capture](sites-reels/hex-confidentialite.png), `resultats.json` (`hex-confidentialite`) |
| Canonical, accord de confidentialité (PDF) | [assets.ubuntu.com/v1/1ade15ae-canonical-nda.pdf](https://assets.ubuntu.com/v1/1ade15ae-canonical-nda.pdf)                                                                        | 17/12/2026 04:24      | Contrat en PDF ouvert dans la visionneuse de Chrome      | PDF lu après le clic (au plus une relecture à la même adresse), citations exactes   | PDF lu en entier (2 pages sur 2, 1 404 mots), une seule requête de l'extension : la relecture du PDF à sa propre adresse, aucune autre connexion. 3 points, citations exactes : « droit et tribunaux anglais » est juste ; « partage avec des partenaires » (la définition des informations confidentielles cite les « Affiliates » de Canonical) et « pas de partage avec des tiers » (obligation faite au signataire, pas au service) sont des faux positifs. 0 clic. | Partiel : lecture juste, pertinence faible | [capture](sites-reels/canonical-nda-pdf.png), `resultats.json` (`canonical-nda-pdf`)     |
| pub.dev, page d'accueil                    | [pub.dev](https://pub.dev/)                                                                                                                                                       | 17/12/2026 04:24      | Page d'accueil qui renvoie vers ses documents juridiques | Aucun résumé inventé : liens vers les documents proposés, aucun clic dans la page   | « Cette page n'est pas elle-même un document juridique » et 3 liens proposés (API Terms, Privacy, Terms) ; aucun résumé. Aucun bandeau de cookies affiché dans cet environnement : aucun élément « cookie » ou « consent » visible, et une visite de vérification séparée le même jour, sans l'extension, montre la page sans bandeau (capture gardée hors du dépôt). 0 requête après le clic, 0 clic.                                                                  | Réussi                                     | [capture](sites-reels/pubdev-accueil.png), `resultats.json` (`pubdev-accueil`)           |
| Ubuntu Server, documentation               | [ubuntu.com/server/docs](https://ubuntu.com/server/docs/)                                                                                                                         | 17/12/2026 04:24      | Page de documentation avec bandeau de consentement       | Bandeau signalé, aucun clic sur ses boutons ni ailleurs, aucun résumé inventé       | Bandeau affiché par la page (`dialog.cookie-policy`, bandeau propre au site, aucune CMP connue). Le panneau le signale : « Présentation déséquilibrée : refuser n'est possible qu'en passant par les paramètres » ; aucune case non essentielle n'était cochée, donc rien n'a été modifié ; rappel que rien n'est enregistré tant que la personne ne valide pas elle-même. Lien proposé vers la politique cookies ; aucun résumé. 0 requête après le clic, 0 clic.      | Réussi                                     | [capture](sites-reels/ubuntu-cookies.png), `resultats.json` (`ubuntu-cookies`)           |

Hôtes refusés par le réseau de l'environnement pendant ce passage, tous demandés par les pages
avant le clic (aucune connexion n'a été ouverte après le clic, sur aucun site) :
`github.githubassets.com` (14 fois), `www.googletagmanager.com` (2), `www.gstatic.com` (2),
`cdn.jsdelivr.net` (1), `s.hex.pm` (1). Les pages ont tout de même affiché leur texte.

## Défauts trouvés et corrigés

Les deux premiers passages ont montré trois défauts, corrigés avec un test chacun (le test échoue
sans la correction) :

| Site                                | Défaut observé                                                                                                                                                                                                                                               | Correction                                                                                                      | Test                                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Hex.pm                              | Point rouge « Suivi publicitaire sur d'autres sites » sur une phrase qui explique que le cookie de session protège les formulaires contre la « cross-site request forgery ». Le même texte dit ne pas pister d'un site à l'autre.                            | La règle ignore « cross-site request forgery » et « cross-site scripting » (catalogue 1.0.1).                   | Cas réel `case-csrf-not-tracking-en` (`tests/fixtures/labeled/rule-cases.json`)             |
| RubyGems.org                        | Point rouge « Modification unilatérale sans préavis » : « …those assets. b. Provider may change the Service at any time, without notice » était lu comme une seule phrase, qui contenait « this Agreement ». Le texte promet en fait un préavis de 30 jours. | Une énumération en minuscule (« b. », « (c) », « iv) ») suivie d'une majuscule commence une nouvelle phrase.    | Cas réel `case-enumerated-sentences-en` ; `text.test.ts` (« coupe avant une énumération… ») |
| Base Adresse Nationale (texte brut) | Tout le fichier formait un seul bloc : une citation débordait sur le titre de l'article suivant (« … pour l'Utilisateur. ### Article 8 - Loi applicable… »).                                                                                                 | Dans un texte brut (bloc `<pre>`), chaque paragraphe, élément de liste et titre Markdown forme son propre bloc. | `detect.test.ts` (« découpe un texte brut (`<pre>`) en paragraphes… »)                      |

Le troisième passage confirme les trois corrections sur les pages réelles : plus de point rouge
erroné sur Hex.pm ni sur RubyGems.org, et la citation de la Base Adresse Nationale s'arrête à la fin
de sa phrase. Le jeu d'évaluation étiqueté donne les mêmes chiffres qu'avant
([EVALUATION.md](EVALUATION.md)).

Non corrigé : les faux positifs sur l'accord de confidentialité de Canonical. C'est un contrat entre
entreprises, hors du champ visé (CGU et politiques de confidentialité destinées au public) ; les
règles y lisent des obligations du signataire comme des pratiques du service. Corriger ce cas sans
dégrader les autres demanderait une analyse de la phrase (qui fait quoi) que le moteur à règles ne
fait pas. Limite indiquée dans le README.

## Non exécuté

| Essai                                                             | Pourquoi                                                                                                                                                                                                                                                                                                              | Procédure manuelle                           |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Site français avec une CMP du marché (Didomi, OneTrust, Axeptio…) | Le réseau de l'environnement de test n'autorise qu'une liste d'hôtes : aucun site marchand français n'y figure, et les scripts de ces CMP viennent de leurs propres domaines, refusés eux aussi. Les CMP reconnues sont testées sur des maquettes (`consent.test.ts`, e2e `consent.spec.ts`), pas sur leur vrai code. | [Procédure A](#a-bandeau-dune-cmp-du-marché) |
| Mode automatique dans Chrome                                      | Il demande l'accès à tous les sites ; la boîte de dialogue de Chrome ne peut pas être acceptée par les tests.                                                                                                                                                                                                         | [Procédure B](#b-mode-automatique)           |
| Option IA avec un vrai service ou le modèle intégré à Chrome      | Pas de clé d'API ni d'accès au service depuis l'environnement de test ; le modèle intégré demande un GPU ou 16 Go de mémoire et 22 Go d'espace libre.                                                                                                                                                                 | [LLM.md](LLM.md)                             |

### Préparation (commune)

1. `npm ci`, puis `npm run build` (ou télécharger l'archive `cgu-lens-<version>.zip` produite par la CI
   et la décompresser).
2. Dans Chrome, ouvrir `chrome://extensions`, activer le mode développeur, cliquer sur « Charger
   l'extension non empaquetée » et choisir le dossier `dist/`.
3. Utiliser un profil Chrome sans compte connecté, ou une fenêtre de navigation privée après avoir
   autorisé l'extension en navigation privée.

### A. Bandeau d'une CMP du marché

1. Ouvrir un site français qui affiche un bandeau Didomi, OneTrust ou Axeptio à la première
   visite (par exemple un site de presse ou de commerce), sans se connecter.
2. Ne cliquer sur aucun bouton du bandeau. Cliquer sur l'icône CGU Lens.
3. Attendu dans le panneau, section « Bandeau de consentement » : « Outil détecté : » suivi du nom
   de la CMP, les asymétries éventuelles (refus absent, relégué aux paramètres ou moins visible), la
   liste « Cases décochées par CGU Lens » (réglage « Choix de consentement protecteurs », actif par
   défaut ; sinon le bouton « Décocher les finalités non essentielles » le propose), et le rappel
   que rien n'est enregistré tant que la personne ne valide pas elle-même.
4. Vérifier dans la page que les boutons « Tout accepter », « Tout refuser » et « Enregistrer »
   n'ont pas été activés (le bandeau est toujours là), et dans l'onglet Réseau des outils de
   développement qu'aucune requête n'a pour initiateur `chrome-extension://…`.
5. Cliquer sur « Tout annuler » (ou « Rétablir » pour une case) : les cases reprennent leur état
   d'origine dans le bandeau.

### B. Mode automatique

1. Ouvrir « Registre et réglages » (lien en bas du panneau), onglet Réglages, cocher « Mode
   automatique » et accepter la demande d'accès de Chrome.
2. Visiter une page de CGU, puis une page avec un bandeau de cookies, sans cliquer sur l'icône.
3. Attendu : un badge sur l'icône et une bannière discrète dans la page ; cases non essentielles
   décochées dans le bandeau sans qu'aucun bouton ne soit activé.
4. Décocher « Mode automatique » : l'accès à tous les sites disparaît des détails de CGU Lens dans
   `chrome://extensions`, et le badge ne s'affiche plus sur les pages suivantes.

## Relancer ces essais

```sh
npm run build
npm run test:real   # Chrome est trouvé par Playwright, ou par CHROME_PATH
```

Le test réécrit `docs/sites-reels/` (relevé et captures) ; le texte complet du panneau, citations
comprises, reste dans `test-results/`, qui n'est pas versionné. Les sites changent : un écart avec
ce tableau peut venir du site et non de l'extension.
