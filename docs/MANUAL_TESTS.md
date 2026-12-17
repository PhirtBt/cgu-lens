# Essais sur des sites réels

Ces essais complètent les tests automatisés ([TESTS.md](TESTS.md)) : vraie connexion, vraies
pages, extension construite (`dist/`) chargée dans Chrome, profil neuf, aucun compte. Ils sont
lancés par `tests/real-sites/sites.spec.ts`, hors de la CI (réseau, contenu qui change).

Règles suivies sur chaque site : rester déconnecté, ne rien accepter, ne rien acheter, une seule
visite par adresse et par passage. Le test ne clique jamais dans la page : seulement sur l'icône de
l'extension, puis, quand le panneau le propose, sur « Minimum » et « Annuler le Minimum ». Ce sont
alors les clics de l'extension dans le bandeau (refus ou enregistrement d'un choix sans case
cochée) ; le test vérifie qu'aucun n'accepte quoi que ce soit.

## Conditions

- Date : 17/12/2026, de 09 h 36 à 09 h 37 (heure de Paris) pour les 8 sites, puis 09 h 39 pour
  pub.dev et ubuntu.com, revisités après la correction d'un libellé (voir « Défauts trouvés et
  corrigés »). Les passages précédents (04 h 10 à 04 h 24) portaient sur la version d'avant la vue
  d'ensemble et « Minimum » ; leurs résultats restent dans l'historique Git.
- Navigateur : Chrome for Testing 158.0.8127.88 (Linux, sans interface), extension 0.1.0,
  catalogue de règles 1.0.1, interface en français, réglages par défaut (lecture des documents
  liés active).
- Réseau : celui de l'environnement de test, qui n'autorise qu'une liste d'hôtes (dépôts de
  paquets, GitHub, quelques autres). Le choix des sites en découle : **tf1.fr n'est pas joignable
  d'ici** (ni par ce relais, ni par le navigateur distant), pas plus qu'un autre site marchand
  français (voir « Non exécuté »).
- Preuves : une capture du panneau par site dans [`sites-reels/`](sites-reels/) (et une après
  « Minimum » quand il a été utilisé) et le relevé complet
  [`sites-reels/resultats.json`](sites-reels/resultats.json) (adresse, heure, statut HTTP, résumé
  du panneau, requêtes, cookies envoyés, clics). Les pages des sites eux-mêmes ne sont pas
  capturées : le dépôt ne contient que le panneau de l'extension et de courts extraits.

## Ce qui est vérifié sur chaque site

| Vérification                     | Comment                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Aucun clic dans la page          | Un enregistreur installé dans la page avant son chargement note chaque clic et chaque envoi de formulaire ; avant « Minimum », la liste doit rester vide (`clicksInPage`, `submitsInPage`).                                                                                                                                                             |
| Citations exactes                | Le panneau vérifie que chaque citation est une sous-chaîne exacte du texte lu, pour chaque document ; le test lit ce contrôle (`quotesExact`, par document dans `summary.docs`).                                                                                                                                                                        |
| Requêtes de l'extension          | Chrome rapporte chaque requête de la page avec le script qui l'a lancée (protocole DevTools). Venant de `chrome-extension://…`, seules sont admises la relecture d'un PDF à sa propre adresse et au plus 3 documents liés **du même site** ; les cookies réellement envoyés avec elles doivent être nuls (`extensionRequests`, `extensionCookiesSent`). |
| Aucune connexion nouvelle        | Chrome passe par un relais local qui note chaque connexion : après le clic sur l'icône, aucune connexion vers un hôte que la page n'avait pas déjà demandé (`tunnelsAfterClick`).                                                                                                                                                                       |
| Bandeau de cookies, vu de dehors | Indépendamment de l'extension, le test relève les éléments visibles de la page dont l'identifiant ou la classe parle de cookies ou de consentement (`consentElementsInPage`, balise, id et classe seulement), pour savoir si un bandeau était affiché sans dépendre de ce que dit l'extension.                                                          |
| « Minimum », s'il est proposé    | Résultat publié par le panneau, clics de l'extension dans la page (aucun libellé qui accepte), aucun envoi de formulaire, adresse inchangée, bandeau encore visible ou non, défilement bloqué ou non ; puis « Annuler le Minimum » : rechargement et retour du bandeau (`minimum`).                                                                     |

## Résultats (17/12/2026, 09 h 36 à 09 h 39)

| Site                                       | Adresse                                                                                                                                                                           | Heure (Paris) | Scénario                                                  | Observé                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Statut                                     | Preuve                                                                                                               |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Base Adresse Nationale, CGU (texte brut)   | [raw.githubusercontent.com/…/cgu.md](https://raw.githubusercontent.com/BaseAdresseNationale/adresse.data.gouv.fr/a8ce76a2ab4e6302d3c59c3937861b91fd3328cb/public/markdown/cgu.md) | 09:36         | CGU en français servies en texte brut                     | Risque moyen : 1 grave (modification sans préavis), 3 à surveiller (partenaires, suspension, responsabilité), citations exactes. 0 requête de l'extension, 0 clic.                                                                                                                                                                                                                                                                                                                                                                                                                                 | Réussi                                     | [capture](sites-reels/ban-cgu-texte.png), `resultats.json`                                                           |
| Base Adresse Nationale, CGU (page GitHub)  | [github.com/…/cgu.md](https://github.com/BaseAdresseNationale/adresse.data.gouv.fr/blob/a8ce76a2ab4e6302d3c59c3937861b91fd3328cb/public/markdown/cgu.md)                          | 09:36         | Les mêmes CGU affichées par GitHub, sans compte           | Les mêmes 4 points, citations exactes. Les CGU de GitHub liées depuis la page sont sur un autre site : non lues. 98 requêtes de la page avant le clic, 0 après, 0 de l'extension, 0 clic.                                                                                                                                                                                                                                                                                                                                                                                                          | Réussi                                     | [capture](sites-reels/ban-cgu-github.png), `resultats.json`                                                          |
| RubyGems.org, Terms of Service             | [rubygems.org/policies/terms-of-service](https://rubygems.org/policies/terms-of-service)                                                                                          | 09:36         | CGU en anglais, avec politique de confidentialité liée    | Vue d'ensemble de 2 documents. CGU : 1 grave (licence très large), 2 à surveiller, 1 favorable (préavis de 30 jours). Politique de confidentialité liée (`/policies/privacy`) lue d'emblée : 1 requête de l'extension, même site, **aucun cookie envoyé** ; aucun point relevé dedans. Citations exactes dans les deux. 0 clic.                                                                                                                                                                                                                                                                    | Réussi                                     | [capture](sites-reels/rubygems-cgu.png), `resultats.json`                                                            |
| Hex.pm, Privacy Policy                     | [hex.pm/policies/privacy](https://hex.pm/policies/privacy)                                                                                                                        | 09:36         | Politique de confidentialité, avec CGU liées              | Risque élevé, 2 documents. Politique : 2 graves (données aux États-Unis, conservation illimitée), 2 favorables. CGU liées (`/policies/termsofservice`) lues d'emblée : 1 grave (licence très large), 1 à surveiller ; 1 requête de l'extension, même site, aucun cookie envoyé. Citations exactes. 0 clic.                                                                                                                                                                                                                                                                                         | Réussi                                     | [capture](sites-reels/hex-confidentialite.png), `resultats.json`                                                     |
| Canonical, accord de confidentialité (PDF) | [assets.ubuntu.com/v1/1ade15ae-canonical-nda.pdf](https://assets.ubuntu.com/v1/1ade15ae-canonical-nda.pdf)                                                                        | 09:37         | Contrat en PDF ouvert dans la visionneuse de Chrome       | PDF lu après le clic, une seule requête de l'extension (relecture à sa propre adresse). 2 à surveiller, 1 favorable, citations exactes ; comme au passage précédent, « partage avec des partenaires » et « pas de partage avec des tiers » sont des faux positifs (contrat entre entreprises, hors du champ visé). 0 clic.                                                                                                                                                                                                                                                                         | Partiel : lecture juste, pertinence faible | [capture](sites-reels/canonical-nda-pdf.png), `resultats.json`                                                       |
| pub.dev, page d'accueil                    | [pub.dev](https://pub.dev/)                                                                                                                                                       | 09:39         | Page d'accueil qui renvoie vers ses documents juridiques  | « Pas de document juridique sur cette page » et 3 liens (API Terms, Privacy, Terms), tous marqués « autre site, non lu » : aucune requête vers Google. Aucun bandeau affiché dans cet environnement. 0 requête de l'extension, 0 clic.                                                                                                                                                                                                                                                                                                                                                             | Réussi (après correction du libellé)       | [capture](sites-reels/pubdev-accueil.png), `resultats.json`                                                          |
| Bitbucket, page produit                    | [bitbucket.org/product](https://bitbucket.org/product)                                                                                                                            | 09:37         | Page produit qui charge un outil de consentement OneTrust | Aucun bandeau visible ici (aucun élément « cookie » ou « consent » affiché ; une partie des ressources de la page est refusée par le réseau de l'environnement) : pas de « Minimum » proposé. 4 documents liés (confidentialité, conditions…) sur atlassian.com, donc non lus. Le panneau disait alors « Aucun document juridique trouvé sur cette page ni dans ses liens » puis listait ces liens : contradictoire, corrigé (voir plus bas). 0 requête de l'extension, 0 clic.                                                                                                                    | Partiel : libellé corrigé, bandeau non vu  | [capture](sites-reels/bitbucket-produit.png), `resultats.json`                                                       |
| Ubuntu Server, documentation               | [ubuntu.com/server/docs](https://ubuntu.com/server/docs/)                                                                                                                         | 09:39         | Bandeau propre au site, puis « Minimum » et annulation    | Bandeau affiché (`dialog.cookie-policy`). Panneau : « Le bandeau pousse à accepter », bouton Minimum proposé, 0 clic avant. **Minimum** : l'extension a ouvert « Manage your tracker settings » puis cliqué « Save preferences » (aucune case non essentielle n'était cochée), aucun libellé qui accepte, aucun envoi de formulaire. Bandeau fermé, page non bloquée, adresse inchangée ; le site a écrit le cookie `_cookies_accepted` (nom seulement relevé). **Annuler le Minimum** : cookie effacé, page rechargée, bandeau revenu. La politique cookies liée est sur un autre site : non lue. | Réussi                                     | [capture](sites-reels/ubuntu-cookies.png), [après Minimum](sites-reels/ubuntu-cookies-minimum.png), `resultats.json` |

Hôtes refusés par le réseau de l'environnement pendant ces passages, tous demandés par les pages
elles-mêmes : `www.googletagmanager.com`, `cdn.jsdelivr.net`, `www.gstatic.com`,
`wac-web.prod-east.frontend.public.atl-paas.net` et `dam-cdn.atl.orangelogic.com` (Bitbucket).
Aucune connexion n'a été ouverte après le clic vers un hôte que la page n'avait pas déjà demandé.

## Défauts trouvés et corrigés

Défauts trouvés sur les sites réels, corrigés avec un test chacun (le test échoue sans la
correction). Les trois derniers datent des passages de 04 h (version précédente) :

| Site                                | Défaut observé                                                                                                                                                                                                                                               | Correction                                                                                                                                               | Test                                                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Bitbucket, pub.dev (17/12, 09 h 37) | Sans document juridique lisible sur le site, le panneau affichait « Aucun document juridique trouvé sur cette page ni dans ses liens », puis listait les documents liés (sur un autre site).                                                                 | « Pas de document juridique sur cette page. Ceux qu'elle cite sont listés plus bas » ; chaque lien vers un autre site est marqué « autre site, non lu ». | e2e `on-demand.spec.ts` (« article qui parle de données… ») ; revu sur pub.dev et ubuntu.com à 09 h 39 |
| Hex.pm                              | Point rouge « Suivi publicitaire sur d'autres sites » sur une phrase qui explique que le cookie de session protège les formulaires contre la « cross-site request forgery ». Le même texte dit ne pas pister d'un site à l'autre.                            | La règle ignore « cross-site request forgery » et « cross-site scripting » (catalogue 1.0.1).                                                            | Cas réel `case-csrf-not-tracking-en` (`tests/fixtures/labeled/rule-cases.json`)                        |
| RubyGems.org                        | Point rouge « Modification unilatérale sans préavis » : « …those assets. b. Provider may change the Service at any time, without notice » était lu comme une seule phrase, qui contenait « this Agreement ». Le texte promet en fait un préavis de 30 jours. | Une énumération en minuscule (« b. », « (c) », « iv) ») suivie d'une majuscule commence une nouvelle phrase.                                             | Cas réel `case-enumerated-sentences-en` ; `text.test.ts` (« coupe avant une énumération… »)            |
| Base Adresse Nationale (texte brut) | Tout le fichier formait un seul bloc : une citation débordait sur le titre de l'article suivant (« … pour l'Utilisateur. ### Article 8 - Loi applicable… »).                                                                                                 | Dans un texte brut (bloc `<pre>`), chaque paragraphe, élément de liste et titre Markdown forme son propre bloc.                                          | `detect.test.ts` (« découpe un texte brut (`<pre>`) en paragraphes… »)                                 |

Le troisième passage de 04 h avait confirmé les trois corrections sur les pages réelles : plus de point rouge
erroné sur Hex.pm ni sur RubyGems.org, et la citation de la Base Adresse Nationale s'arrête à la fin
de sa phrase. Le jeu d'évaluation étiqueté donne les mêmes chiffres qu'avant
([EVALUATION.md](EVALUATION.md)).

Non corrigé : les faux positifs sur l'accord de confidentialité de Canonical. C'est un contrat entre
entreprises, hors du champ visé (CGU et politiques de confidentialité destinées au public) ; les
règles y lisent des obligations du signataire comme des pratiques du service. Corriger ce cas sans
dégrader les autres demanderait une analyse de la phrase (qui fait quoi) que le moteur à règles ne
fait pas. Limite indiquée dans le README.

## Non exécuté

| Essai                                                             | Pourquoi                                                                                                                                                                                                                                                                                                                                          | Procédure manuelle                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| tf1.fr (bandeau Didomi, vue d'ensemble, « Minimum »)              | tf1.fr est refusé par le réseau de l'environnement, et aussi par le navigateur distant disponible ici. Le cas est couvert par une maquette du bandeau avec le texte réel fourni par le propriétaire du dépôt (`tests/fixtures/html/site-tf1/`) : tests unitaires et e2e (`consent.spec.ts`, `on-demand.spec.ts`), pas par le vrai code de Didomi. | [Procédure C](#c-tf1--vue-densemble-et--minimum-) |
| Site français avec une CMP du marché (Didomi, OneTrust, Axeptio…) | Le réseau de l'environnement de test n'autorise qu'une liste d'hôtes : aucun site marchand français n'y figure, et les scripts de ces CMP viennent de leurs propres domaines, refusés eux aussi. Les CMP reconnues sont testées sur des maquettes (`consent.test.ts`, e2e `consent.spec.ts`), pas sur leur vrai code.                             | [Procédure A](#a-bandeau-dune-cmp-du-marché)      |
| Mode automatique dans Chrome                                      | Il demande l'accès à tous les sites ; la boîte de dialogue de Chrome ne peut pas être acceptée par les tests.                                                                                                                                                                                                                                     | [Procédure B](#b-mode-automatique)                |
| Option IA avec un vrai service ou le modèle intégré à Chrome      | Pas de clé d'API ni d'accès au service depuis l'environnement de test ; le modèle intégré demande un GPU ou 16 Go de mémoire et 22 Go d'espace libre.                                                                                                                                                                                             | [LLM.md](LLM.md)                                  |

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

### C. TF1 : vue d'ensemble et « Minimum »

1. Avec la version construite à partir de `main`, ouvrir https://www.tf1.fr/ dans un profil sans
   compte TF1 connecté (ou après avoir effacé les cookies de tf1.fr), sans cliquer sur le bandeau.
2. Cliquer sur l'icône CGU Lens. Attendu sans autre clic : une vue d'ensemble avec le niveau de
   risque, la carte « Bandeau de consentement » (Didomi, nombre d'usages, « 50 sociétés
   annoncées » si le texte est le même), les documents liés de tf1.fr lus d'emblée (politique de
   confidentialité, politique cookies, CGU, au plus 3) et le bouton « Minimum ».
3. « Voir le détail » du bandeau : chaque catégorie (publicité ciblée, partenaires, mesure
   d'audience…) avec « Collecté », « Ce que ça permet sur vous », « Si vous refusez », marqués
   « dit par la page » ou « non précisé par la page ».
4. Revenir à la vue d'ensemble, cliquer sur « Minimum ». Attendu : « Minimum appliqué : le site a
   enregistré votre refus. », le bandeau disparaît, la page défile et la vidéo ou le lien
   « Regarder le direct » répond ; dans les outils de développement (Application › Cookies), un
   cookie Didomi enregistré. « Avant / après » montre « refus (« TOUT REFUSER ») » et « Cookies
   indispensables : actifs ».
5. Cliquer sur « Annuler le Minimum » : la page se recharge et le bandeau revient.
6. Envoyer une capture du panneau aux étapes 2 et 4, et signaler tout écart (bouton cliqué autre
   que « TOUT REFUSER », page bloquée, bandeau qui ne revient pas).

## Relancer ces essais

```sh
npm run build
npm run test:real   # Chrome est trouvé par Playwright, ou par CHROME_PATH
```

Le test réécrit `docs/sites-reels/` (relevé et captures ; un passage partiel avec `-g` ne
remplace que les sites qu'il visite) ; le texte complet du panneau, citations
comprises, reste dans `test-results/`, qui n'est pas versionné. Les sites changent : un écart avec
ce tableau peut venir du site et non de l'extension.
