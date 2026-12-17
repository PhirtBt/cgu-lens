# CGU Lens

Extension Chrome (Manifest V3) qui repère les conditions d'utilisation, CGU, politiques de
confidentialité et bandeaux de cookies, et vous dit **en quelques mots, sur votre ordinateur**, ce
que vous acceptez : un verdict en quatre niveaux (Normal, À noter, Risqué, Abusif), chaque raison
appuyée sur une citation exacte du texte. Un bouton **Minimum** refuse pour vous le non-essentiel,
seulement quand vous cliquez. Un registre local garde ce que vous avez autorisé.

> **Aide à la lecture, pas un avis juridique.**

| Pop-up sur un site (Abusif)               | Après « Minimum »                                        | Risqué (GitHub)                                                        | Détails : explications et citations                                               |
| ----------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| ![Pop-up](docs/screenshots/popup-tf1.png) | ![Après Minimum](docs/screenshots/popup-tf1-minimum.png) | ![Pop-up sur les CGU de GitHub](docs/sites-reels/github-cgu-popup.png) | ![Vue d'ensemble, thème sombre](docs/screenshots/panneau-vue-ensemble-sombre.png) |

Captures produites par les tests dans Chrome : pages de test du dépôt (`tests/e2e`, maquette
TF1+ ; son titre vient des CGU de la maquette, voir [docs/MANUAL_TESTS.md](docs/MANUAL_TESTS.md)) et
CGU réelles de GitHub (`tests/real-sites`).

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

- **Clic sur l'icône** : un petit pop-up s'ouvre dans la page, en bas à droite. Il donne le
  verdict en quelques mots avec un pictogramme, 1 à 3 mots-clés (« Suivi inter-sites », « Transfert
  hors UE »…) et, si un bandeau de cookies est affiché, le bouton **Minimum**. Le bord et le reflet
  prennent la teinte du niveau : bleu calme (Normal), cyan (À noter), ambre (Risqué), rouge néon
  (Abusif). Quand tout est normal, une seule ligne discrète. Rien n'est lu avant ce clic. Pour lire
  le verdict, l'extension lit la page (cadres et Shadow DOM compris) et les documents juridiques
  liés du même site (politique de confidentialité, cookies, CGU ; au plus 3).
- **Niveaux** : **Normal** pour les pratiques courantes (cookies techniques, mesure d'audience,
  refus aussi simple qu'accepter) ; **À noter** pour ce qui est courant mais facultatif (publicité
  refusable, partenaires) ; **Risqué** pour le suivi entre sites, la revente, l'entraînement d'IA,
  un transfert hors UE sans garantie, un refus compliqué ou pénalisé ; **Abusif** seulement avec
  une citation à l'appui : refus impossible ou payant, cession large de vos contenus, renonciation
  aux recours, conservation sans limite, changements « sans préavis ». Critères détaillés dans
  [docs/RULES.md](docs/RULES.md).
- **Détails** (menu du pop-up) : « Explications et citations » ouvre le panneau latéral sur une
  vue d'ensemble du site (chaque raison, sa citation, le bandeau, chaque document) ; « Masquer le
  bandeau » ; « Registre et réglages ».
- **Détail d'un document** (un clic) : « Ce que vous acceptez sans le lire » (mots, temps de
  lecture, points par gravité), puis chaque point avec sa citation exacte, « Voir dans la page »
  (surlignage) et un lien vers le passage.
- **PDF** : un PDF ouvert dans Chrome est analysé après le clic (relu depuis le cache de Chrome ou,
  à défaut, une fois à la même adresse) ;
  un PDF de l'ordinateur peut être choisi dans le panneau. PDF chiffré, protégé contre la copie ou
  sans couche de texte (scanné) : le panneau le dit et ne résume rien (pas de reconnaissance de
  caractères).
- **Bandeau de consentement** (OneTrust, Didomi, Cookiebot, Axeptio, Usercentrics, TrustArc,
  Sourcepoint, tarteaucitron, IAB TCF, bandeaux maison) : à l'ouverture du panneau (Détails), les
  finalités non essentielles sont décochées et marquées en bleu (réglage « Choix protecteurs dans
  les Détails »), le bouton qui enregistre vos choix est marqué en vert, **vous seul validez**.
  Chaque case peut être rétablie, ou toutes d'un coup (« Tout annuler »). Un mur de cookies
  (« accepter ou payer ») est signalé, jamais contourné. Un bandeau affiché dans un cadre d'un
  autre site (Sourcepoint, par exemple) n'est accessible qu'en mode automatique : à la demande, le
  panneau le signale comme inaccessible.
- **Minimum** (pop-up, quand un bandeau est affiché) : en un clic de votre part, décoche toutes
  les finalités non essentielles et les inscriptions commerciales, puis active le bouton de refus
  du bandeau (« Tout refuser », « Continuer sans accepter »…, ou « Enregistrer » une fois toutes
  les cases décochées). Les cookies indispensables restent actifs ; « Annuler » efface le choix
  enregistré par le site et recharge la page. Jamais de clic sur « Accepter », sur la case des CGU,
  sur un achat, une création de compte ou un envoi de formulaire ; rien sur un mur de cookies.
- **Masquer le bandeau** (menu Détails, ou réglage du mode automatique) : cache le bandeau à
  l'affichage et rend le défilement, sans rien cliquer ni accepter. Le site peut le réafficher à
  la page suivante ; un mur de cookies reste bloquant.
- **Registre** (Registre et réglages) : cookies, permissions de sites, extensions, connexions via
  un compte (toujours « probables »), CGU acceptées. Recherche, tri, filtres, révocation ou lien
  vers la bonne page, export JSON (schéma versionné), import, « Tout effacer ».
- **Apparence** (Réglages) : thème sombre par défaut, clair ou celui du système ; animations
  selon le système ou réduites. Pop-up en verre dépoli bleu nuit (repli opaque si le navigateur ne
  sait pas flouter), contrastes vérifiés au pire cas. Micro-interactions légères (CSS, sans
  bibliothèque), coupées en mouvement réduit : bouton Minimum magnétique, menu « Détails » qui
  naît du point de clic, cartes qui s'inclinent selon la vitesse du pointeur, squelettes pendant la
  lecture, pastilles de filtre à indicateur glissant, menu « ⋯ » qui s'ouvre depuis son bouton,
  cœur qui se remplit sur les points favorables, interrupteurs qui s'écrasent à l'appui, champ de
  recherche qui s'élargit, appui long pour révoquer ou effacer.
- **Mode automatique** (facultatif, désactivé par défaut) : le pop-up s'ouvre seul quand un
  bandeau de cookies ou des conditions sont détectés, une fois par site, sans rien modifier dans la
  page ; il demande l'accès à tous les sites, que vous pouvez retirer à tout moment.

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
- **Ouverture** : Chrome n'ouvre le panneau latéral que sur un geste (clic sur l'icône, sur
  « Détails » ou raccourci). Le pop-up, lui, s'ouvre seul en mode automatique.
- **Niveaux** : les données sensibles (santé, opinions…) ne sont pas encore repérées ; un refus
  pénalisé (une partie du site devient payante) est « Risqué », pas « Abusif ». Résultats
  discutables relevés sur des sites réels : [docs/MANUAL_TESTS.md](docs/MANUAL_TESTS.md).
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
