# CGU Lens

Extension Chrome (Manifest V3) qui repère les conditions d'utilisation, CGU et politiques de
confidentialité, résume **sur votre ordinateur** leurs points dangereux en français avec des
citations exactes, montre ce que vous acceptez sans le lire, décoche les cases non essentielles des
bandeaux de consentement sans jamais valider à votre place (sauf si vous cliquez sur **Minimum**,
qui refuse pour vous le non-essentiel), et tient un registre local de ce que vous avez autorisé.

> **Aide à la lecture, pas un avis juridique.**

| Vue d'ensemble d'un site                                      | Après « Minimum »                                            | Détail des CGU                                           | Thème sombre                                                                      |
| ------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------- | --------------------------------------------------------------------------------- |
| ![Vue d'ensemble](docs/screenshots/panneau-minimum-avant.png) | ![Avant / après](docs/screenshots/panneau-minimum-apres.png) | ![Panneau sur des CGU](docs/screenshots/panneau-cgu.png) | ![Vue d'ensemble, thème sombre](docs/screenshots/panneau-vue-ensemble-sombre.png) |

Captures produites par les tests de bout en bout dans Chrome (`tests/e2e`), sur les pages de test du
dépôt.

## Installer (Chrome 116 ou plus récent)

1. `git clone https://github.com/PhirtBt/cgu-lens.git`, puis `cd cgu-lens`
2. `npm ci`, puis `npm run build` (Node 22.13 ou plus récent ; crée le dossier `dist/`). Une
   commande par ligne : Windows PowerShell 5 ne connaît pas `&&`.
3. Ouvrir `chrome://extensions` et activer le **Mode développeur**.
4. Cliquer sur **Charger l'extension non empaquetée** et choisir le dossier `dist/`.
5. Épingler l'icône CGU Lens, puis cliquer dessus (ou Alt+Maj+L) sur une page de conditions.

L'archive prête à charger (`cgu-lens-<version>.zip`) est aussi produite par `npm run package`
(dossier `artifacts/`) et par chaque exécution de l'intégration continue.

## Utiliser

- **Clic sur l'icône** : le panneau latéral s'ouvre sur une seule vue d'ensemble du site : niveau
  de risque global, bandeau de consentement, document affiché et documents juridiques liés depuis la
  page (politique de confidentialité, politique cookies, CGU), lus d'emblée sur le même site, avec
  les points les plus graves de chacun. Cadres et Shadow DOM compris. Rien n'est lu avant ce clic.
- **Détail d'un document** (un clic) : « Ce que vous acceptez sans le lire » (mots, temps de
  lecture, points par gravité), puis chaque point avec sa citation exacte, « Voir dans la page »
  (surlignage) et un lien vers le passage.
- **PDF** : un PDF ouvert dans Chrome est analysé après le clic (relu depuis le cache de Chrome ou,
  à défaut, une fois à la même adresse) ;
  un PDF de l'ordinateur peut être choisi dans le panneau. PDF chiffré, protégé contre la copie ou
  sans couche de texte (scanné) : le panneau le dit et ne résume rien (pas de reconnaissance de
  caractères).
- **Bandeau de consentement** (OneTrust, Didomi, Cookiebot, Axeptio, Usercentrics, TrustArc,
  Sourcepoint, tarteaucitron, IAB TCF, bandeaux maison) : les finalités non essentielles sont
  décochées et marquées en bleu, le bouton qui enregistre vos choix est marqué en vert, **vous seul
  validez**. Chaque case peut être rétablie, ou toutes d'un coup (« Tout annuler »). Un mur de
  cookies (« accepter ou payer ») est signalé, jamais contourné. Un bandeau affiché dans un cadre
  d'un autre site (Sourcepoint, par exemple) n'est accessible qu'en mode automatique : à la demande,
  le panneau le signale comme inaccessible.
- **Minimum** (bouton principal de la vue d'ensemble, quand un bandeau est lu) : en un clic de
  votre part, décoche toutes les finalités non essentielles et les inscriptions commerciales, puis
  active le bouton de refus du bandeau (« Tout refuser », « Continuer sans accepter »…, ou
  « Enregistrer » une fois toutes les cases décochées). Les cookies indispensables restent actifs.
  « Avant / après » montre ce qui a changé et pourquoi ; « Annuler le Minimum » efface le choix
  enregistré par le site et recharge la page. Jamais de clic sur « Accepter », sur la case des CGU,
  sur un achat, une création de compte ou un envoi de formulaire ; rien sur un mur de cookies.
- **Registre** (Registre et réglages) : cookies, permissions de sites, extensions, connexions via
  un compte (toujours « probables »), CGU acceptées. Recherche, tri, filtres, révocation ou lien
  vers la bonne page, export JSON (schéma versionné), import, « Tout effacer ».
- **Apparence** (Réglages) : thème du système, clair ou sombre ; animations selon le système ou
  réduites. Micro-interactions légères (CSS, sans bibliothèque), coupées en mouvement réduit : bouton
  Minimum magnétique, cartes qui s'inclinent selon la vitesse du pointeur, squelettes pendant la
  lecture, pastilles de filtre à indicateur glissant, menu « ⋯ » qui s'ouvre depuis son bouton,
  cœur qui se remplit sur les points favorables, interrupteurs qui s'écrasent à l'appui, champ de
  recherche qui s'élargit, appui long pour révoquer ou effacer.
- **Mode automatique** (facultatif, désactivé par défaut) : détection sur chaque page, badge et
  bannière discrète ; il demande l'accès à tous les sites, que vous pouvez retirer à tout moment.

## Confidentialité

Aucune télémétrie, aucun compte, aucun envoi vers un tiers : l'analyse est faite par un catalogue
de règles local et versionné. Seule exception par défaut, désactivable : les documents juridiques
liés depuis la page (politique de confidentialité, cookies, CGU) sont relus sur le même site, au
plus 3 requêtes sans cookies. Détails dans [docs/PRIVACY.md](docs/PRIVACY.md) et
justification de chaque permission dans [docs/PERMISSIONS.md](docs/PERMISSIONS.md).

Option IA, désactivée par défaut : modèle intégré à Chrome (sur l'appareil) ou service de votre
choix avec votre clé, après un aperçu exact de ce qui sera envoyé. Les points d'IA sont étiquetés
« généré par IA » et toute citation qui n'est pas une sous-chaîne exacte du texte est rejetée. Voir
[docs/LLM.md](docs/LLM.md).

## Limites connues

- **Rappel limité** : sur le jeu de test étiqueté à l'aveugle, l'analyseur trouve la moitié des
  points attendus (rappel 50 %, précision 73,7 %, [docs/EVALUATION.md](docs/EVALUATION.md)). Une
  clause formulée autrement que dans le catalogue peut passer inaperçue.
- **Documents visés** : CGU et politiques de confidentialité destinées au public. Sur un contrat
  entre entreprises (accord de confidentialité essayé sur un site réel), des obligations du
  signataire sont lues comme des pratiques du service ([docs/MANUAL_TESTS.md](docs/MANUAL_TESTS.md)).
- **Langues** : français et anglais. Autre langue : « langue non prise en charge », aucun résumé.
- **PDF** chiffré, protégé contre la copie ou scanné : aucun résumé (pas de reconnaissance de
  caractères). Au-delà de 400 pages, lecture partielle signalée ; au-delà de 40 Mio, le PDF n'est
  pas lu et le panneau le dit.
- **Ouverture** : Chrome n'ouvre le panneau latéral que sur un geste (clic sur l'icône ou
  raccourci) ; il ne peut pas s'ouvrir tout seul.
- **Cadres d'un autre site** (certains bandeaux, CGU dans un cadre tiers) : lisibles seulement en
  mode automatique. Pages internes de Chrome et Chrome Web Store : inaccessibles aux extensions.
- **Fichiers de l'ordinateur** (`file://`) : il faut activer « Autoriser l'accès aux URL de
  fichiers » dans `chrome://extensions`, ou choisir le fichier dans le panneau.
- **Option IA** : la clé d'API est stockée dans `chrome.storage.local`, **sans chiffrement** ; elle
  est effacée quand on revient aux règles locales.
- **Registre** : les connexions via un compte sont déduites (« probables ») ; le lien de révocation
  LinkedIn n'a pas pu être vérifié ([docs/REGISTRY.md](docs/REGISTRY.md)).
- **Non essayé en conditions réelles** : bandeaux des CMP du marché sur leur vrai code, mode
  automatique, option IA avec un vrai service ou le modèle intégré à Chrome. Procédures manuelles
  dans [docs/MANUAL_TESTS.md](docs/MANUAL_TESTS.md).

## Développement

```bash
npm ci                 # dépendances (télécharge aussi la base de cookies, voir Crédits)
npm run check          # lint (0 avertissement), format, types, tests unitaires, build
npm run test:e2e       # Chrome réel avec l'extension (après npm run build)
npm run package        # build + archive zip dans artifacts/
npm run eval           # régénère docs/EVALUATION.md (précision et rappel des règles)
```

Les tests de bout en bout utilisent le Chromium de Playwright (`npx playwright install chromium`)
ou le navigateur indiqué par la variable `CHROME_PATH`.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) : modules, flux de données, schéma du registre.
- [docs/FEASIBILITY.md](docs/FEASIBILITY.md) : ce qui est faisable, partiel ou impossible, avec
  les sources officielles.
- [docs/RULES.md](docs/RULES.md) et [docs/EVALUATION.md](docs/EVALUATION.md) : catalogue de
  règles et sa mesure (précision, rappel).
- [docs/REGISTRY.md](docs/REGISTRY.md) : registre des autorisations, grille d'intrusivité, pages de
  révocation vérifiées.
- [docs/TESTS.md](docs/TESTS.md) : tests automatisés, ce qu'ils prouvent, banc de test.
- [docs/MANUAL_TESTS.md](docs/MANUAL_TESTS.md) : essais sur des sites réels.
- [docs/EXISTING_TOOLS.md](docs/EXISTING_TOOLS.md) : outils existants comparés.
- [docs/SOURCES.md](docs/SOURCES.md) : documentation officielle consultée, avec les dates.

## Crédits et licences

Code sous licence [MIT](LICENSE).

- [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`, Apache-2.0) : lecture des PDF, livré
  dans l'extension avec sa licence.
- [Open Cookie Database](https://github.com/jkwakman/Open-Cookie-Database) (Apache-2.0) :
  classement des cookies. Le fichier est téléchargé à l'installation des dépendances depuis un
  commit épinglé (empreinte SHA-256 vérifiée), il n'est pas copié dans ce dépôt ; l'extension
  construite contient sa licence et une notice des modifications.
- Pages et textes de test : sources et licences dans
  [tests/fixtures/README.md](tests/fixtures/README.md).
