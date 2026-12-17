# Fixtures de test

Toutes les fixtures proviennent de textes réels, récupérés le **16/12/2026**. Le code du projet est
sous licence MIT ; chaque fixture garde la licence de sa source, indiquée ci-dessous.

## Textes complets (`texts/`)

Conversion appliquée : syntaxe Markdown retirée (titres, liens, gras), un paragraphe par bloc
séparé par une ligne vide, tableaux ignorés. Aucun mot n'a été modifié.

| Fichier                      | Document                                    | Source                                                                                                        | Licence      |
| ---------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------ |
| `en-github-terms.txt`        | GitHub Terms of Service                     | https://raw.githubusercontent.com/github/site-policy/main/Policies/github-terms/github-terms-of-service.md    | CC0-1.0      |
| `en-automattic-privacy.txt`  | Automattic Privacy Policy                   | https://raw.githubusercontent.com/Automattic/legalmattic/master/Privacy-Policy.md                             | CC BY-SA 4.0 |
| `en-automattic-cookies.txt`  | Automattic Cookie Policy                    | https://raw.githubusercontent.com/Automattic/legalmattic/master/Cookie-Policy.md                              | CC BY-SA 4.0 |
| `fr-club1-cgu.txt`           | CLUB1, conditions générales d'utilisation   | https://raw.githubusercontent.com/club-1/docs/main/cgu.md                                                     | CC BY-SA 4.0 |
| `fr-nosgestesclimat-cgu.txt` | Nos Gestes Climat, conditions d'utilisation | https://raw.githubusercontent.com/incubateur-ademe/nosgestesclimat-site/master/source/locales/pages/fr/CGU.md | MIT          |

Écart avec la source : dans `en-github-terms.txt`, le sommaire et deux paragraphes de définitions
ont été omis, car ils citent des noms de produits tiers que la règle d'audit textuel du dépôt exclut.

Attributions : textes Automattic © Automattic Inc. ; texte CLUB1 © association CLUB1 ; texte Nos
Gestes Climat © Nosgestesclimat (ADEME). Les fichiers dérivés sous CC BY-SA 4.0 restent sous
CC BY-SA 4.0.

## Pages HTML (`html/`)

Pages de test construites autour de textes réels : la structure (en-tête, formulaire, modale,
bandeau cookies, Shadow DOM, cadre, application monopage) est écrite pour le test, le texte
juridique ou éditorial est repris sans modification de sa source. Les URL utilisées dans les tests
sont fictives (domaine réservé `.invalid`) mais gardent des chemins réalistes.

| Fichier                     | Rôle                                                 | Texte repris de                                                                                                                            | Licence      |
| --------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| `en-github-terms.html`      | CGU en anglais (positif)                             | GitHub Terms of Service (voir ci-dessus, mêmes omissions)                                                                                  | CC0-1.0      |
| `fr-ngc-privacy.html`       | Politique de confidentialité FR (positif)            | https://raw.githubusercontent.com/incubateur-ademe/nosgestesclimat-site/master/source/locales/pages/fr/privacy.md                          | MIT          |
| `fr-club1-modal.html`       | CGU dans une modale + case à cocher (positif)        | CGU CLUB1 (voir ci-dessus)                                                                                                                 | CC BY-SA 4.0 |
| `fr-ngc-cgu-shadow.html`    | CGU dans un Shadow DOM (positif)                     | CGU Nos Gestes Climat (voir ci-dessus)                                                                                                     | MIT          |
| `fr-ngc-cgu-frame.html`     | CGU dans un cadre (positif)                          | CGU Nos Gestes Climat                                                                                                                      | MIT          |
| `fr-iframe-host.html`       | Page hôte du cadre                                   | texte écrit pour le test (2 phrases)                                                                                                       | MIT (projet) |
| `fr-spa.html`, `spa.js`     | Application monopage (positif après navigation)      | CGU Nos Gestes Climat                                                                                                                      | MIT          |
| `en-go-telemetry-blog.html` | Article de blog sur la collecte de données (négatif) | https://raw.githubusercontent.com/golang/website/master/_content/blog/gotelemetry.md (« Telemetry in Go 1.23 and beyond », Robert Findley) | BSD-3-Clause |
| `fr-cookie-banner.html`     | Page de contenu + bandeau cookies (négatif)          | https://raw.githubusercontent.com/incubateur-ademe/nosgestesclimat-site/master/source/locales/pages/fr/diffuser.md                         | MIT          |
| `fr-login.html`             | Page de connexion (négatif)                          | texte écrit pour le test (libellés de formulaire)                                                                                          | MIT (projet) |

### Site TF1+ (`html/site-tf1/`)

Cas de test demandé par le propriétaire du dépôt le 17/12/2026 : texte du bandeau de consentement
de TF1+ (tel qu'il l'a copié depuis le site), repris sans modification dans une page écrite pour le
test. La structure reprend les identifiants publics de Didomi (`#didomi-host`,
`#didomi-notice-agree-button`…) ; aucun code de Didomi ni de TF1 n'est copié. Le texte du bandeau
reste la propriété du Groupe TF1 et n'est cité que comme cas de test.

| Fichier                  | Rôle                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------ |
| `index.html`             | Accueil : bandeau Didomi (texte TF1+), page bloquée tant qu'aucun choix n'est fait         |
| `didomi-mock.js`         | Refus, acceptation et second niveau simulés ; refus enregistré en cookie et stockage local |
| `politique-cookies.html` | Politique cookies écrite pour le test (catégories et conséquences d'un refus)              |

Les liens « Politique de Protection des Données » et « Conditions générales d'utilisation » de
`index.html` pointent vers `fr-ngc-privacy.html` et `fr-ngc-cgu-frame.html`.

### Maquettes de consentement (`html/consent/`)

Maquettes structurelles écrites pour les tests du module de consentement. Elles reprennent les
identifiants publics que chaque plateforme de consentement (CMP) expose dans les pages qui
l'utilisent (par exemple `#onetrust-consent-sdk`, `#didomi-host`, `#CybotCookiebotDialog`,
`#axeptio_overlay`, `#usercentrics-root`, `#truste-consent-track`, `sp_message_container_…`,
`#tarteaucitronRoot`) et l'organisation habituelle de leurs bandeaux (premier niveau à boutons,
centre de préférences à cases ou interrupteurs, Shadow DOM ouvert ou fermé, cadre tiers). Aucun
code ni texte de ces CMP n'est copié : les libellés sont écrits pour le projet. Ce sont des
maquettes, pas des captures de sites réels ; le comportement sur de vrais sites est vérifié à part
(voir `docs/MANUAL_TESTS.md`).

`cmp-mock.js` simule le script d'une CMP : il crée les Shadow DOM décrits par
`<template data-shadow-mode>`, fait basculer les interrupteurs `[role=switch]` au clic et simule
des cases contrôlées par un framework (`data-controlled="click"` : l'état interne suit le clic,
comme React ; `data-controlled="refuse"` : la page recoche la case).

| Fichier                  | Cas couvert                                                                              |
| ------------------------ | ---------------------------------------------------------------------------------------- |
| `onetrust.html`          | Bandeau + centre de préférences, intérêt légitime pré-coché, cadre TCF `__tcfapiLocator` |
| `didomi.html`            | Interrupteurs `button[role=switch]`, « Continuer sans accepter » en petit lien           |
| `cookiebot.html`         | Cases avec `<label for>`, « Allow selection »                                            |
| `axeptio.html`           | Shadow DOM ouvert, noms de services inconnus                                             |
| `usercentrics.html`      | Shadow DOM fermé, interrupteur essentiel `aria-disabled`                                 |
| `trustarc.html`          | Premier niveau sans case : rien à décocher, « Required Only » mis en évidence            |
| `sourcepoint.html`       | Page hôte : CMP reconnue, interface dans un cadre tiers                                  |
| `sourcepoint-frame.html` | Contenu du cadre (`privacy-mgmt.com`), interrupteurs `div[role=switch]`                  |
| `tarteaucitron.html`     | Boutons par service (jamais cliqués), « Tout refuser » mis en évidence                   |
| `generic-banner.html`    | Bandeau maison : finalités reconnues décochées, finalité inconnue laissée                |
| `cookie-wall.html`       | « Accepter ou s'abonner » : mur signalé, aucun contournement                             |
| `signup-form.html`       | Inscription : case des CGU jamais touchée, newsletter et partage décochés                |
| `account-settings.html`  | Réglages du compte et formulaire de lettre d'information : rien n'est modifié            |
| `controlled-form.html`   | Cases contrôlées par un framework, dont une que la page recoche                          |

## PDF (`pdf/`)

Générés le 16/12/2026 à partir des pages HTML ci-dessus, avec les outils indiqués.

| Fichier                   | Cas testé                                | Fabrication                                                                                              | Licence du texte |
| ------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------- |
| `en-github-terms.pdf`     | PDF texte multipage (cas nominal)        | Impression PDF par Chrome 158 sans interface (`--print-to-pdf`) de `html/en-github-terms.html`           | CC0-1.0          |
| `fr-ngc-cgu.pdf`          | PDF texte en français                    | Impression PDF par Chrome de `html/fr-ngc-cgu-frame.html`                                                | MIT              |
| `fr-ngc-cgu-password.pdf` | PDF chiffré (mot de passe utilisateur)   | `fr-ngc-cgu.pdf` chiffré AES-256 avec pypdf ; mot de passe de test : `cgu-lens-test`                     | MIT              |
| `fr-ngc-cgu-nocopy.pdf`   | PDF ouvert mais copie du texte interdite | `fr-ngc-cgu.pdf` chiffré avec pypdf, mot de passe propriétaire seul, droits limités à l'impression       | MIT              |
| `fr-ngc-cgu-scanned.pdf`  | PDF scanné, sans couche texte            | Pages de `fr-ngc-cgu.pdf` converties en images (pdftoppm, 110 ppp) puis assemblées en PDF image (Pillow) | MIT              |
| `invalid.pdf`             | Fichier corrompu                         | En-tête PDF suivi d'octets sans structure                                                                | —                |

Le PDF « réel » publié par un site tiers est testé dans les essais sur sites réels
(`docs/MANUAL_TESTS.md`), pas stocké ici : son texte n'est pas sous licence ouverte.

## Entrées hostiles (`inputs/`)

- `hostile-urls.json` : adresses hostiles (URL de script, URL `data:`) que le registre doit
  refuser comme site, origine ou adresse de page. Ce sont des données d'entrée écrites pour les
  tests ; elles ne proviennent d'aucun site.

## Phrases étiquetées (`labeled/`)

- `dev.json` (145 phrases) : jeu de mise au point, ses erreurs ont servi à corriger les règles.
- `test.json` (142 phrases) : jeu aveugle, étiqueté avant toute exécution des règles sur ces
  phrases ; il n'a pas servi à les régler.
- `rule-cases.json` : cas réels ciblés pour les règles absentes des deux jeux (chaque entrée porte
  son URL et sa date de récupération).

Chaque phrase porte sa source (`source`). Origines :

| Préfixe        | Jeu de données                                            | Licence (base de données) | Attribution requise                                                                                                |
| -------------- | --------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `ota-france`   | https://github.com/OpenTermsArchive/france-versions       | ODC-BY 1.0                | Open Terms Archive with contributions from UFC-Que Choisir and Office of the French Ambassador for Digital Affairs |
| `ota-pga`      | https://github.com/OpenTermsArchive/pga-versions (PGA v2) | ODC-BY 1.0                | Platform Governance Archive (PGMT, ZeMKI, Université de Brême)                                                     |
| `ota-contrib`  | https://github.com/OpenTermsArchive/contrib-versions      | ODC-BY 1.0                | Open Terms Archive contributors                                                                                    |
| `en-*`, `fr-*` | fichiers de `texts/` ci-dessus                            | voir ci-dessus            | voir ci-dessus                                                                                                     |
| `site:`        | page publique consultée directement                       | —                         | courte citation                                                                                                    |

La licence ODC-BY couvre la base de données ; les textes des conditions restent la propriété de
leurs auteurs. Seules des phrases isolées sont reprises, avec leur source, à des fins de test et
d'évaluation (courte citation, article L122-5 du Code de la propriété intellectuelle).

Les étiquettes sont le jugement d'une seule personne ; voir `docs/EVALUATION.md` pour la méthode
et les limites.
