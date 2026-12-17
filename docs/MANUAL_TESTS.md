# Essais sur des sites réels

Ces essais complètent les tests automatisés ([TESTS.md](TESTS.md)) : vraie connexion, vraies
pages, extension construite (`dist/`) chargée dans Chrome, profil neuf, aucun compte. Ils sont
lancés par `tests/real-sites/sites.spec.ts`, hors de la CI (réseau, contenu qui change).

Règles suivies sur chaque site : rester déconnecté, ne rien accepter, ne rien acheter, une seule
visite par adresse et par passage. Le test ne clique jamais dans la page : seulement sur l'icône de
l'extension, dans le pop-up (« Minimum » et « Annuler » quand il les propose, « Détails ») et
dans le panneau. Les seuls clics de l'extension dans un bandeau sont ceux de « Minimum » (refus,
ou enregistrement d'un choix sans case cochée) ; le test vérifie qu'aucun n'accepte quoi que ce
soit.

## Conditions

- Date : 17/12/2026, de 14 h 52 à 14 h 55 (heure de Paris) pour les 14 sites, puis 14 h 59 pour
  github.com, revisité après une correction (voir « Défauts trouvés et corrigés »). Deux passages
  plus tôt dans l'après-midi ont servi au calibrage des niveaux (voir plus bas) ; ceux de la
  matinée (version d'avant le pop-up) restent dans l'historique Git.
- Navigateur : Chrome for Testing 158.0.8127.88 (Linux, sans interface), extension 0.1.0,
  catalogue de règles 1.1.0, interface en français, réglages par défaut (lecture des documents
  liés active).
- Réseau : celui de l'environnement de test, qui n'autorise qu'une liste d'hôtes (dépôts de
  paquets, GitHub, quelques autres). **tf1.fr n'est pas joignable d'ici**, pas plus qu'un site
  marchand français avec une CMP du marché (voir « Non exécuté »). Pour essayer de vraies CGU de
  grands services, cinq pages viennent des copies d'[Open Terms Archive](https://opentermsarchive.org/)
  (Doctolib : CGU et confidentialité ; Deezer ; Temu ; X), affichées par github.com : le texte est
  réel et daté, mais ce n'est pas le site du service (ni son bandeau).
- Hôte refusé par le réseau pendant ce passage : `github.githubassets.com` (styles et scripts de
  GitHub, demandés par les pages github.com elles-mêmes) ; les pages GitHub s'affichent donc sans
  leur mise en forme. Aucune connexion n'a été ouverte après le clic vers un hôte que la page
  n'avait pas déjà demandé.
- Preuves dans [`sites-reels/`](sites-reels/) : capture du pop-up (`<site>-popup.png`), du panneau
  (`<site>.png`), après « Minimum » quand il a servi, et le relevé complet
  [`resultats.json`](sites-reels/resultats.json) (adresse, heure, statut HTTP, verdict du pop-up et
  du panneau, requêtes, cookies envoyés, clics). Le dépôt ne contient que l'interface de
  l'extension et de courts extraits, pas les pages des sites.

## Ce qui est vérifié sur chaque site

| Vérification                     | Comment                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Aucun clic dans la page          | Un enregistreur installé dans la page avant son chargement note chaque clic et chaque envoi de formulaire ; avant « Minimum », la liste doit rester vide (`clicksInPage`, `submitsInPage`).                                                                                                                                                             |
| Niveau et preuve                 | Le niveau du pop-up est celui du panneau ; aucun motif « Abusif » sans citation exacte (`popup`, `verdict`, `summary.verdict`).                                                                                                                                                                                                                         |
| Citations exactes                | Le panneau vérifie que chaque citation est une sous-chaîne exacte du texte lu, pour chaque document ; le test lit ce contrôle (`quotesExact`, par document dans `summary.docs`).                                                                                                                                                                        |
| Requêtes de l'extension          | Chrome rapporte chaque requête de la page avec le script qui l'a lancée (protocole DevTools). Venant de `chrome-extension://…`, seules sont admises la relecture d'un PDF à sa propre adresse et au plus 3 documents liés **du même site** ; les cookies réellement envoyés avec elles doivent être nuls (`extensionRequests`, `extensionCookiesSent`). |
| Aucune connexion nouvelle        | Chrome passe par un relais local qui note chaque connexion : après le clic sur l'icône, aucune connexion vers un hôte que la page n'avait pas déjà demandé (`tunnelsAfterClick`).                                                                                                                                                                       |
| Bandeau de cookies, vu de dehors | Indépendamment de l'extension, le test relève les éléments visibles de la page dont l'identifiant ou la classe parle de cookies ou de consentement (`consentElementsInPage`, balise, id et classe seulement), pour savoir si un bandeau était affiché sans dépendre de ce que dit l'extension.                                                          |
| « Minimum », s'il est proposé    | Clic sur « Minimum » dans le pop-up : clics de l'extension dans la page (aucun libellé qui accepte), aucun envoi de formulaire, adresse inchangée, bandeau encore visible ou non, défilement bloqué ou non ; puis « Annuler » : rechargement et retour du bandeau (`minimum`).                                                                          |

## Résultats (17/12/2026, 14 h 52 à 14 h 59)

14 sites sur 14 réussis : aucun clic dans la page avant « Minimum », aucun cookie envoyé par
l'extension, citations exactes partout, aucun « Abusif » sans citation. Teintes : bleu calme
(Normal), cyan (À noter), ambre (Risqué), rouge néon (Abusif) ; pictogramme à côté du titre.

| Site                                                                                                                                                                                    | Niveau (pop-up)                              | Raison, en une phrase                                                                                                                                                                                                                                                      | Preuves                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Ubuntu Server, documentation](https://ubuntu.com/server/docs/)                                                                                                                         | Risqué : « Refus compliqué »                 | Le bandeau du site n'offre pas de refus au premier niveau : il faut passer par « Manage your tracker settings ». « Minimum » l'a fait puis a cliqué « Save preferences » (aucune case cochée) : « Refus enregistré » ; « Annuler » recharge et le bandeau revient.         | [pop-up](sites-reels/ubuntu-cookies-popup.png), [après Minimum](sites-reels/ubuntu-cookies-popup-minimum.png), [panneau](sites-reels/ubuntu-cookies.png) |
| [Bitbucket, page produit](https://bitbucket.org/product)                                                                                                                                | Normal : « Rien d'anormal » (une ligne)      | OneTrust est chargé mais aucun bandeau ne s'affiche ici ; les documents juridiques sont sur atlassian.com, autre site, non lus.                                                                                                                                            | [pop-up](sites-reels/bitbucket-produit-popup.png), [panneau](sites-reels/bitbucket-produit.png)                                                          |
| [PyPI, accueil](https://pypi.org/)                                                                                                                                                      | Normal (une ligne)                           | Pas de bandeau ni de document juridique sur la page ; les 2 liens juridiques mènent à un autre site, non lus.                                                                                                                                                              | [pop-up](sites-reels/pypi-accueil-popup.png), [panneau](sites-reels/pypi-accueil.png)                                                                    |
| [pub.dev, accueil](https://pub.dev/)                                                                                                                                                    | Normal (une ligne)                           | Pas de bandeau ici ; les 3 documents liés sont sur un autre site (Google), non lus.                                                                                                                                                                                        | [pop-up](sites-reels/pubdev-accueil-popup.png), [panneau](sites-reels/pubdev-accueil.png)                                                                |
| [RubyGems.org, Terms of Service](https://rubygems.org/policies/terms-of-service)                                                                                                        | À noter : « Licence d'hébergement »          | Licence perpétuelle avec droit de sous-licence, mais limitée à faire fonctionner et promouvoir le service ; préavis de 30 jours promis (point favorable). Politique de confidentialité liée lue, sans cookie.                                                              | [pop-up](sites-reels/rubygems-cgu-popup.png), [panneau](sites-reels/rubygems-cgu.png)                                                                    |
| [Hex.pm, Privacy Policy](https://hex.pm/policies/privacy)                                                                                                                               | Abusif : « conservation illimitée »          | « We keep audit log entries indefinitely, because their purpose is to be a permanent record… » ; mots-clés « Hors UE, encadré » et « Licence d'hébergement » (CGU liées, lues sans cookie).                                                                                | [pop-up](sites-reels/hex-confidentialite-popup.png), [panneau](sites-reels/hex-confidentialite.png)                                                      |
| [Base Adresse Nationale, CGU (texte brut)](https://raw.githubusercontent.com/BaseAdresseNationale/adresse.data.gouv.fr/a8ce76a2ab4e6302d3c59c3937861b91fd3328cb/public/markdown/cgu.md) | Abusif : « changements sans préavis »        | « L'IGN et l'ANCT se réservent également la faculté de modifier à tout moment et sans préavis les présentes conditions d'utilisation. » ; mot-clé « Partage partenaires » (faux positif, voir plus bas).                                                                   | [pop-up](sites-reels/ban-cgu-texte-popup.png), [panneau](sites-reels/ban-cgu-texte.png)                                                                  |
| [Canonical, accord de confidentialité (PDF)](https://assets.ubuntu.com/v1/1ade15ae-canonical-nda.pdf)                                                                                   | À noter (panneau ; pas de pop-up sur un PDF) | « Partage partenaires » lu dans la définition des « Affiliates » d'un contrat entre entreprises : faux positif connu, hors du champ visé.                                                                                                                                  | [panneau](sites-reels/canonical-nda-pdf.png)                                                                                                             |
| [GitHub, Terms of Service](https://github.com/github/site-policy/blob/main/Policies/github-terms/github-terms-of-service.md)                                                            | Risqué : « Entraînement d'IA »               | Vos contenus peuvent servir à entraîner les modèles d'IA de GitHub et de ses sociétés affiliées (citation de la licence D.4) ; mot-clé « Licence d'hébergement » (dépôt public). La politique de confidentialité liée redirige vers docs.github.com : autre site, non lue. | [pop-up](sites-reels/github-cgu-popup.png), [panneau](sites-reels/github-cgu.png)                                                                        |
| [Doctolib, CGU (Open Terms Archive)](https://github.com/OpenTermsArchive/france-versions/blob/main/Doctolib/Terms%20of%20Service.md)                                                    | Normal : « Rien d'anormal »                  | Modification possible mais annoncée à l'avance (point favorable) ; responsabilité limitée et résiliation restent dans les Détails, sans alerte.                                                                                                                            | [pop-up](sites-reels/ota-doctolib-cgu-popup.png), [panneau](sites-reels/ota-doctolib-cgu.png)                                                            |
| [Doctolib, confidentialité (Open Terms Archive)](https://github.com/OpenTermsArchive/france-versions/blob/main/Doctolib/Privacy%20Policy.md)                                            | À noter : « Hors UE, encadré »               | Des prestataires hors de l'Union européenne, avec des garanties citées par le texte.                                                                                                                                                                                       | [pop-up](sites-reels/ota-doctolib-confidentialite-popup.png), [panneau](sites-reels/ota-doctolib-confidentialite.png)                                    |
| [Deezer, CGU (Open Terms Archive)](https://github.com/OpenTermsArchive/france-versions/blob/main/Deezer/Terms%20of%20Service.md)                                                        | À noter : « Partage partenaires »            | Renouvellement automatique de l'abonnement (réel) ; « Partage partenaires » vient d'une phrase de responsabilité qui cite « ses partenaires » (faux positif). Préavis d'un mois promis : pas d'alerte sur les modifications.                                               | [pop-up](sites-reels/ota-deezer-cgu-popup.png), [panneau](sites-reels/ota-deezer-cgu.png)                                                                |
| [Temu (États-Unis), CGU (Open Terms Archive)](https://github.com/OpenTermsArchive/vlopses-us-versions/blob/main/Temu/Terms%20of%20Service.md)                                           | Abusif : « recours supprimés »               | « SECTION 19 ALSO CONTAINS A CLASS ACTION AND JURY TRIAL WAIVER. » ; mots-clés « Cession de vos contenus » (licence perpétuelle, irrévocable, cessible, sous-licenciable) et « Partage partenaires ».                                                                      | [pop-up](sites-reels/ota-temu-us-cgu-popup.png), [panneau](sites-reels/ota-temu-us-cgu.png)                                                              |
| [X (États-Unis), CGU (Open Terms Archive)](https://github.com/OpenTermsArchive/vlopses-us-versions/blob/main/X/Terms%20of%20Service.md)                                                 | Abusif : « recours supprimés »               | Renonciation aux actions de groupe citée ; mots-clés « Transfert hors UE », « Entraînement d'IA », « Licence large » (mondiale, sous-licenciable, toutes fins, mais ni perpétuelle ni irrévocable).                                                                        | [pop-up](sites-reels/ota-x-us-cgu-popup.png), [panneau](sites-reels/ota-x-us-cgu.png)                                                                    |

En plus des sites réels, la maquette TF1+ (bandeau Didomi avec le texte réel fourni par le
propriétaire du dépôt) donne « Abusif : changements sans préavis » : voir les points discutables.
Captures : [pop-up](screenshots/popup-tf1.png), [ouvert seul en mode automatique](screenshots/popup-auto-tf1.png),
[après Minimum](screenshots/popup-tf1-minimum.png).

## Points discutables

Signalés plutôt que masqués :

1. **Maquette TF1+** : le titre « Abusif : changements sans préavis » vient des CGU utilisées par
   la maquette (celles de Nos Gestes Climat, `fr-ngc-cgu-frame.html`), pas des vraies CGU de TF1.
   Le bandeau seul donne « Risqué » (suivi publicitaire, refus pénalisé).
2. **Refus pénalisé = « Risqué »**, alors que la consigne le classe « Abusif ». Phrase de TF1+ :
   « En cas de refus, l'accès à certains contenus ne sera plus possible gratuitement dans certains
   environnements. » Le site reste utilisable sans accepter ; seul un refus impossible ou payant
   pour tout le site (mur de cookies) est « Abusif ». Choix réversible en une ligne
   (`banner-penalized-refusal` dans `src/verdict/verdict.ts`).
3. **Hex.pm, « Abusif : conservation illimitée »** : il s'agit d'un journal d'audit de sécurité,
   gardé sans limite avec une raison donnée. Le texte dit bien « indefinitely » pour des données
   liées à votre compte, d'où « Abusif » selon la consigne ; un juriste pourrait le juger légitime.
4. **Base Adresse Nationale, « Abusif »** : un service public gratuit, mais le texte écrit en
   toutes lettres « à tout moment et sans préavis ».
5. **« Partage partenaires » à tort** (niveau « À noter ») sur trois textes : la BAN (un retour
   d'expérience que l'utilisateur peut partager avec une société partenaire), Deezer (une phrase de
   responsabilité qui cite « ses partenaires ») et l'accord de Canonical (définition des
   « Affiliates »).
6. **X, « Licence large » (Risqué)** : licence mondiale, sous-licenciable, « for any purpose »,
   mais ni perpétuelle ni irrévocable ; « Abusif » exige trois marques d'étendue dans la citation.
   On peut la juger plus grave.
7. **RubyGems.org, citation coupée** : la phrase dépasse 320 caractères ; la fenêtre citée
   s'arrête juste avant « purpose of operating, promoting, and improving the Service », qui fait
   descendre la licence à « À noter ». La preuve affichée ne montre donc pas la limite qui a
   compté.
8. **Données sensibles** : aucune règle ne les repère encore ; la politique de Doctolib (données de
   santé) n'a donc que « Hors UE, encadré ».
9. **Bandeaux conformes** : aucun site réel joignable d'ici n'affiche un bandeau avec « Tout
   refuser » au même niveau que « Tout accepter ». Le cas est prouvé sur des maquettes (OneTrust :
   « À noter » ; Usercentrics : « Normal » ; tests `verdict.test.ts` et e2e), pas sur un vrai site.
10. **Copies Open Terms Archive** : textes réels, mais affichés par github.com ; les bandeaux de
    Doctolib, Deezer, Temu et X ne sont pas essayés.

## Défauts trouvés et corrigés

Défauts trouvés sur les sites réels, corrigés avec un test chacun (le test échoue sans la
correction). Ceux du 17/12 après-midi :

| Site                       | Défaut observé                                                                                                                                                                                                                                      | Correction                                                                                                                                                                                                                                                                                       | Test                                                                                                          |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| 14 sites (premier passage) | Échelle mal calibrée : 9 sites sur 14 en « Abusif » (toute licence avec « worldwide » ou « perpetual », « à tout moment » sans plus, archives anonymisées).                                                                                         | Licence : « Abusif » à partir de trois marques d'étendue (perpétuelle, irrévocable, cessible, sous-licenciable, toutes fins), une finalité limitée au service en retire une ; « Abusif » pour un changement seulement si « sans préavis » est écrit ; données anonymisées gardées : « À noter ». | `verdict.test.ts` (« calibrage sur des textes réels », phrases réelles de Temu, GitHub, RubyGems, BAN, Hex)   |
| Doctolib (CGU)             | « Changements à tout moment » alors que la promesse d'informer avant l'entrée en vigueur était à la ligne suivante : le fichier coupe ses phrases en fin de ligne.                                                                                  | Une phrase coupée en fin de ligne et reprise par une minuscule est lue d'un seul tenant ; chaque citation reste dans une seule ligne de la page.                                                                                                                                                 | `text.test.ts`, `analyze.test.ts` (lignes réelles de Doctolib)                                                |
| Deezer (CGU)               | Préavis écrit à la troisième personne (« Deezer informera chaque membre… un (1) mois avant ») non reconnu ; « liens hypertextes » lus comme du suivi publicitaire.                                                                                  | Catalogue 1.1.0 : contre-signaux et point favorable à la troisième personne, délai en lettres ; liens hypertextes exclus du suivi.                                                                                                                                                               | Cas réels `case-notice-third-person-fr`, `case-hyperlinks-not-tracking-fr`                                    |
| GitHub (CGU)               | « Entraînement d'IA » citait la cellule du sommaire « J. AI Features, Training, and Your Data » au lieu d'une clause.                                                                                                                               | Une entrée de sommaire qui répète mot pour mot un titre du document n'est pas une clause.                                                                                                                                                                                                        | `analyze.test.ts` (« une entrée de sommaire qui répète un titre… »)                                           |
| GitHub (CGU)               | « Abusif : cession de vos contenus » tiré de la licence sur les suggestions des utilisateurs des versions bêta (« Feedback »), pas sur leurs contenus.                                                                                              | `content-license-broad` (anglais) écarte une licence dont l'objet est « the Feedback » ou qui définit « (collectively, “Feedback”) » ; phrase `dev-007` réétiquetée.                                                                                                                             | `analyze.test.ts` (phrase réelle et contre-exemple)                                                           |
| X (CGU)                    | « Licence d'hébergement » : la citation, fenêtre de 320 caractères, s'arrêtait avant « in any and all media… for any purpose ».                                                                                                                     | L'étendue d'une licence se juge sur toute la phrase ; « Abusif » exige toujours les marques dans la citation affichée.                                                                                                                                                                           | `verdict.test.ts` (phrase réelle de X) ; cas réel `case-license-long-sentence-en`                             |
| github.com                 | La politique de confidentialité liée (`github.com/site/privacy`) redirige vers docs.github.com : la lecture suivait la redirection, et une requête partait vers cet autre site (sans cookies ; refusée ici par le réseau), avant d'être abandonnée. | Lecture en mode `same-origin` : Chrome refuse la redirection avant toute requête vers l'autre site ; le document est marqué « autre site, non lu ». Revu sur github.com à 14 h 59 : aucune connexion vers docs.github.com.                                                                       | `linked.test.ts` ; e2e `on-demand.spec.ts` (« document lié redirigé… » : le serveur d'arrivée ne reçoit rien) |

Trouvés par les tests de bout en bout pendant ce travail, corrigés de même : le pop-up n'apparaissait
pas toujours après le clic sur l'icône (l'accès à l'onglet arrive parfois un peu après le clic :
trois essais à 200 ms d'intervalle, puis le panneau en secours, avec la raison notée) ; le menu
« Détails » se refermait quand le verdict arrivait pendant qu'il était ouvert (il reste ouvert,
même entrée active).

Défauts des passages du matin (version précédente) :

| Site                                | Défaut observé                                                                                                                                                                                                                                               | Correction                                                                                                                                               | Test                                                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Bitbucket, pub.dev (17/12, 09 h 37) | Sans document juridique lisible sur le site, le panneau affichait « Aucun document juridique trouvé sur cette page ni dans ses liens », puis listait les documents liés (sur un autre site).                                                                 | « Pas de document juridique sur cette page. Ceux qu'elle cite sont listés plus bas » ; chaque lien vers un autre site est marqué « autre site, non lu ». | e2e `on-demand.spec.ts` (« article qui parle de données… ») ; revu sur pub.dev et ubuntu.com à 09 h 39 |
| Hex.pm                              | Point rouge « Suivi publicitaire sur d'autres sites » sur une phrase qui explique que le cookie de session protège les formulaires contre la « cross-site request forgery ». Le même texte dit ne pas pister d'un site à l'autre.                            | La règle ignore « cross-site request forgery » et « cross-site scripting » (catalogue 1.0.1).                                                            | Cas réel `case-csrf-not-tracking-en` (`tests/fixtures/labeled/rule-cases.json`)                        |
| RubyGems.org                        | Point rouge « Modification unilatérale sans préavis » : « …those assets. b. Provider may change the Service at any time, without notice » était lu comme une seule phrase, qui contenait « this Agreement ». Le texte promet en fait un préavis de 30 jours. | Une énumération en minuscule (« b. », « (c) », « iv) ») suivie d'une majuscule commence une nouvelle phrase.                                             | Cas réel `case-enumerated-sentences-en` ; `text.test.ts` (« coupe avant une énumération… »)            |
| Base Adresse Nationale (texte brut) | Tout le fichier formait un seul bloc : une citation débordait sur le titre de l'article suivant (« … pour l'Utilisateur. ### Article 8 - Loi applicable… »).                                                                                                 | Dans un texte brut (bloc `<pre>`), chaque paragraphe, élément de liste et titre Markdown forme son propre bloc.                                          | `detect.test.ts` (« découpe un texte brut (`<pre>`) en paragraphes… »)                                 |

Non corrigé : les faux positifs sur l'accord de confidentialité de Canonical. C'est un contrat entre
entreprises, hors du champ visé (CGU et politiques de confidentialité destinées au public) ; les
règles y lisent des obligations du signataire comme des pratiques du service. Corriger ce cas sans
dégrader les autres demanderait une analyse de la phrase (qui fait quoi) que le moteur à règles ne
fait pas. Limite indiquée dans le README.

## Non exécuté

| Essai                                                             | Pourquoi                                                                                                                                                                                                                                                                                                                                                      | Procédure manuelle                           |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| tf1.fr (bandeau Didomi, pop-up, « Minimum »)                      | tf1.fr est refusé par le réseau de l'environnement, et aussi par le navigateur distant disponible ici. Le cas est couvert par une maquette du bandeau avec le texte réel fourni par le propriétaire du dépôt (`tests/fixtures/html/site-tf1/`) : tests unitaires et e2e (`popup.spec.ts`, `consent.spec.ts`, `auto.spec.ts`), pas par le vrai code de Didomi. | [Procédure C](#c-tf1--pop-up-et--minimum-)   |
| Site français avec une CMP du marché (Didomi, OneTrust, Axeptio…) | Le réseau de l'environnement de test n'autorise qu'une liste d'hôtes : aucun site marchand français n'y figure, et les scripts de ces CMP viennent de leurs propres domaines, refusés eux aussi. Les CMP reconnues sont testées sur des maquettes (`consent.test.ts`, e2e `consent.spec.ts`), pas sur leur vrai code.                                         | [Procédure A](#a-bandeau-dune-cmp-du-marché) |
| Demande d'accès du mode automatique                               | Chrome demande l'accès à tous les sites ; sa boîte de dialogue ne peut pas être acceptée par les tests. Le mode lui-même est essayé dans Chrome (`auto.spec.ts`) avec une copie de l'extension qui a déjà l'accès aux pages de test.                                                                                                                          | [Procédure B](#b-mode-automatique)           |
| Option IA avec un vrai service ou le modèle intégré à Chrome      | Pas de clé d'API ni d'accès au service depuis l'environnement de test ; le modèle intégré demande un GPU ou 16 Go de mémoire et 22 Go d'espace libre.                                                                                                                                                                                                         | [LLM.md](LLM.md)                             |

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
3. Attendu dans la page, en bas à droite : le pop-up, avec un titre court, son
   pictogramme et sa teinte (bleu calme : Normal ; cyan : À noter ; ambre : Risqué ; rouge : Abusif),
   1 à 3 mots-clés et le bouton « Minimum ». Un bandeau où « Tout refuser » est aussi visible que
   « Tout accepter » ne doit jamais être rouge.
4. « Détails » › « Explications et citations » ouvre le panneau : chaque raison avec sa citation ;
   section « Bandeau de consentement » avec l'outil détecté et les asymétries éventuelles.
5. Vérifier dans la page que les boutons « Tout accepter », « Tout refuser » et « Enregistrer »
   n'ont pas été activés (le bandeau est toujours là), et dans l'onglet Réseau des outils de
   développement qu'aucune requête n'a pour initiateur `chrome-extension://…`, hors documents
   liés du même site (au plus 3).

### B. Mode automatique

1. Ouvrir « Détails » › « Registre et réglages », onglet Réglages, cocher « Mode
   automatique » et accepter la demande d'accès de Chrome.
2. Visiter une page avec un bandeau de cookies, puis une page de CGU d'un autre site, sans
   cliquer sur l'icône.
3. Attendu : le pop-up s'ouvre seul, une fois par site ; rien n'est coché, décoché ni cliqué dans
   le bandeau tant que vous ne cliquez pas sur « Minimum ».
4. Option « Masquer les bandeaux sans rien accepter » : le bandeau disparaît à l'affichage et la
   page défile ; le pop-up dit « Bandeau masqué, rien n'est accepté » et propose de le réafficher.
   Un mur de cookies reste bloquant ; le site peut réafficher son bandeau à la page suivante.
5. Décocher « Mode automatique » : l'accès à tous les sites disparaît des détails de CGU Lens dans
   `chrome://extensions`, et le pop-up ne s'ouvre plus seul.

### C. TF1 : pop-up et « Minimum »

1. Avec la version construite à partir de `main`, ouvrir https://www.tf1.fr/ dans un profil sans
   compte TF1 connecté (ou après avoir effacé les cookies de tf1.fr), sans cliquer sur le bandeau.
2. Cliquer sur l'icône CGU Lens. Attendu sans autre clic : le pop-up, avec le niveau lu sur les
   vraies pages de tf1.fr (bandeau et documents liés du même site, au plus 3), 1 à 3 mots-clés et
   « Minimum ». Noter le titre et la teinte : la maquette des tests donne « Risqué » pour le
   bandeau seul.
3. « Détails » › « Explications et citations » : chaque raison avec sa citation exacte ; « Voir le
   détail » du bandeau : chaque catégorie (publicité ciblée, partenaires, mesure d'audience…) avec
   « Collecté », « Ce que ça permet sur vous », « Si vous refusez ».
4. Cliquer sur « Minimum » dans le pop-up. Attendu : « Refus enregistré », le bandeau disparaît, la
   page défile et le lien « Regarder le direct » répond ; dans les outils de développement
   (Application › Cookies), un cookie Didomi enregistré.
5. Cliquer sur « Annuler » : la page se recharge et le bandeau revient.
6. Envoyer une capture du pop-up aux étapes 2 et 4, et signaler tout écart (bouton cliqué autre
   que « TOUT REFUSER », page bloquée, bandeau qui ne revient pas, niveau qui semble faux).

## Relancer ces essais

```sh
npm run build
npm run test:real   # Chrome est trouvé par Playwright, ou par CHROME_PATH
```

Le test réécrit `docs/sites-reels/` (relevé et captures ; un passage partiel avec `-g` ne
remplace que les sites qu'il visite) ; le texte complet du panneau, citations
comprises, reste dans `test-results/`, qui n'est pas versionné. Les sites changent : un écart avec
ce tableau peut venir du site et non de l'extension.
