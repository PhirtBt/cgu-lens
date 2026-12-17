# Tests automatisés

| Commande            | Ce qu'elle fait                                                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`     | Base de cookies (empreinte vérifiée), ESLint sans aucun avertissement, Prettier, TypeScript strict, tests unitaires, build. Doit finir sans erreur. |
| `npm run test:e2e`  | Tests de bout en bout dans Chrome, extension construite (`npm run build` avant).                                                                    |
| `npm run eval`      | Précision et rappel sur le corpus d'évaluation ([EVALUATION.md](EVALUATION.md)).                                                                    |
| `npm run test:real` | Essais sur sept sites réels, hors CI : vraie connexion, aucun clic dans les pages ([MANUAL_TESTS.md](MANUAL_TESTS.md)).                             |

La CI (`.github/workflows/ci.yml`) lance `npm run check`, construit l'archive de l'extension et
la publie comme artefact, puis lance les tests de bout en bout avec le Chromium de Playwright. Un
troisième travail refait `npm ci` puis `npm run check` sous Windows Server 2025.
Les actions sont épinglées par empreinte de commit.

Aucun test n'est désactivé : `tests/unit/meta/no-skipped-tests.test.ts` fait échouer la suite si
un test utilise `.skip`, `.only`, `.todo`, `.fixme`, `.skipIf`, `.runIf`, `xit`, `xdescribe`,
`xtest`, `fit` ou `fdescribe`.

## Tests unitaires (Vitest, jsdom)

26 fichiers, 308 tests (17/12/2026, 09 h 42 : 308 réussis, 0 échec).

| Fichier                            | Tests | Ce qu'ils vérifient                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `analyzer/analyze.test.ts`         | 22    | Négation et contexte (exceptions, « ne … que », autre proposition) ; citations sous-chaînes exactes sur les documents réels complets et sur toutes les phrases étiquetées ; texte illisible, mal décodé ou trop court : aucune synthèse ; langue non prise en charge ; document trop long signalé partiel ; au plus 20 passages par règle ; aucune exception sur des entrées arbitraires. |
| `analyzer/rules.test.ts`           | 26    | Version sémantique du catalogue, 10 points rouges, 4 orange, 7 verts ; chaque règle se déclenche sur un cas réel ; cas réels ciblés au résultat exact.                                                                                                                                                                                                                                    |
| `analyzer/text.test.ts`            | 12    | Normalisation sans altérer le texte, positions des blocs, troncature à une frontière de bloc, phrases (y compris avant une énumération « b. »), durée de lecture, langue, lisibilité.                                                                                                                                                                                                     |
| `analyzer/regex.test.ts`           | 4     | Expressions régulières Unicode : `\w` et `\b` reconnaissent les lettres accentuées.                                                                                                                                                                                                                                                                                                       |
| `analyzer/evaluation.test.ts`      | 2     | Jeu de développement : précision ≥ 0,85, rappel ≥ 0,75 ; jeu de test aveugle : précision ≥ 0,70, rappel ≥ 0,50 ([EVALUATION.md](EVALUATION.md)).                                                                                                                                                                                                                                          |
| `analyzer/rules-doc.test.ts`       | 2     | [RULES.md](RULES.md) liste chaque règle du catalogue, avec sa version.                                                                                                                                                                                                                                                                                                                    |
| `detector/detect.test.ts`          | 19    | Type de document (texte, adresse), liens ; pages juridiques (fenêtre modale, Shadow DOM ouvert et fermé, cadre, application monopage) ; pages qui n'en sont pas (articles, page de connexion, bandeau seul) ; citations exactes depuis le DOM, éléments masqués ignorés, texte brut découpé en paragraphes.                                                                               |
| `detector/linked.test.ts`          | 5     | Lecture d'un document lié : autre origine ou adresse non web refusées sans requête, requête sans cookies ni référent, redirection vers un autre site refusée, PDF et HTML.                                                                                                                                                                                                                |
| `consent/consent.test.ts`          | 29    | Choix protecteurs sur une maquette de chaque CMP, sans clic sur aucun bouton, puis annulation ; bandeau déjà réglé laissé tel quel ; cases gérées par un framework ; garde qui refuse boutons, liens, contrôles d'envoi, case des CGU, « Tout accepter » déguisé ; l'enregistreur de clics voit bien un clic dans un Shadow DOM fermé et un envoi de formulaire.                          |
| `consent/labels.test.ts`           | 43    | Classement des finalités (essentiel, non essentiel, CGU, prospection) et des boutons (tout accepter, tout refuser, enregistrer, achat…), en français et en anglais ; mur de cookies.                                                                                                                                                                                                      |
| `consent/categories.test.ts`       | 10    | Catégories de cookies du bandeau TF1 : liste, citations sous-chaînes exactes, ce qui est collecté, ce que ça permet, ce qui se passe en cas de refus ; « non précisé » quand la page ne le dit pas ; complément par la politique cookies ; anglais.                                                                                                                                       |
| `consent/minimum.test.ts`          | 9     | « Minimum » : TF1 (un seul clic sur « TOUT REFUSER », bandeau fermé, ce que le site a écrit puis effacé), OneTrust, TrustArc, refus au second niveau, mur de cookies (aucun clic), inscription (aucun envoi) ; garde : jamais un bouton qui accepte, un achat, une création de compte, la case des CGU, un lien qui quitte la page ou un bouton hors du bandeau.                          |
| `pdf/extract.test.ts`              | 8     | Paragraphes, PDF texte et PDF français (citations exactes), chiffré, copie interdite, scanné (pas d'OCR), corrompu, document long (lecture partielle signalée).                                                                                                                                                                                                                           |
| `registry/registry.test.ts`        | 23    | Dédoublonnage, OAuth jamais « certaine », recherche, filtres, tri stable, export conforme au schéma JSON, accord du validateur et du schéma, réimport sans perte, refus d'un fichier invalide, migrations, écritures concurrentes, quarantaine, version plus récente jamais écrasée, « Tout effacer ».                                                                                    |
| `registry/sources.test.ts`         | 17    | Open Cookie Database (commit épinglé, noms exacts, motifs), grille d'intrusivité, fournisseurs OAuth (pages de révocation vérifiées, pages d'autorisation, boutons « Se connecter avec… »), relevés sans paramètre d'adresse, permissions accordées après demande seulement.                                                                                                              |
| `registry/revoke.test.ts`          | 5     | Action selon le type, réglages du site sans adresse forgée, suppression des seuls cookies visés, désactivation d'une extension, échec signalé sans exception.                                                                                                                                                                                                                             |
| `llm/llm.test.ts`                  | 29    | Garde-fou des citations, découpage, moteurs simulés, formes exactes des requêtes ([LLM.md](LLM.md)).                                                                                                                                                                                                                                                                                      |
| `manifest/manifest.test.ts`        | 7     | Le manifeste correspond exactement à [PERMISSIONS.md](PERMISSIONS.md) ; CSP stricte ; ni script de contenu déclaré, ni ressource exposée.                                                                                                                                                                                                                                                 |
| `shared/i18n.test.ts`              | 4     | Mêmes clés et mêmes paramètres en français et en anglais ; chaque clé utilisée existe.                                                                                                                                                                                                                                                                                                    |
| `shared/settings-messages.test.ts` | 8     | Réglages par défaut (à la demande, règles locales, aucune IA, thème et animations du système), valeurs mal typées, messages entre contextes acceptés ou refusés.                                                                                                                                                                                                                          |
| `ui/design.test.ts`                | 5     | Contraste AA (texte 4,5:1, éléments d'interface 3:1) dans les thèmes clair et sombre ; thème sombre identique par le système ou le réglage ; mouvement réduit (système et réglage) ; propriétés animées limitées à transform, opacity et couleurs.                                                                                                                                        |
| `ui/disclaimer.test.ts`            | 2     | « Pas un avis juridique » : une mention par écran (pied du panneau et des réglages), nulle part ailleurs.                                                                                                                                                                                                                                                                                 |
| `ui/highlight.test.ts`             | 3     | Surlignage d'une citation malgré balises et retours à la ligne, dans un Shadow DOM, jamais dans un script.                                                                                                                                                                                                                                                                                |
| `ui/links.test.ts`                 | 5     | Fragments de texte (caractères réservés, citation longue par ses premiers et derniers mots), page d'un PDF, adresses refusées.                                                                                                                                                                                                                                                            |
| `ui/overview.test.ts`              | 7     | Vue d'ensemble : documents liés à lire (un par type, même site, au plus 3), niveau de risque global, points les plus graves par document.                                                                                                                                                                                                                                                 |
| `meta/no-skipped-tests.test.ts`    | 2     | Aucun test désactivé.                                                                                                                                                                                                                                                                                                                                                                     |

## Tests de bout en bout (Playwright, Chrome réel)

31 tests dans 6 fichiers (17/12/2026, 09 h 42 : 31 réussis, 0 échec). Chrome est lancé avec l'extension construite (`dist/`), sur un profil
neuf, en français.

| Fichier               | Tests | Ce qu'ils prouvent                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `on-demand.spec.ts`   | 9     | Un clic sur l'icône ouvre le panneau et résume la page ; documents liés lus sur le même site seulement (TF1 : bandeau, confidentialité, cookies et CGU dans une seule vue, exactement 3 requêtes) ; citations exactes ; menu « ⋯ » ; passage surligné identique à la citation ; aucun résumé inventé (article, page sans document), lien vers un autre site marqué « non lu » ; Shadow DOM, cadre de même origine, application monopage ; refus sur `chrome://` ; thème sombre.                         |
| `consent.spec.ts`     | 8     | OneTrust, Usercentrics (Shadow DOM fermé), Didomi : états exacts après les choix protecteurs, « Tout annuler » ; **aucun clic sur un bouton, un lien ou un contrôle d'envoi** sans « Minimum » ; case des CGU jamais touchée ; mur de cookies signalé ; CMP d'une autre origine signalée ; TF1 : catégories expliquées ; **Minimum sur TF1** : un seul clic, sur « TOUT REFUSER », plus de voile, défilement rendu, lien cliquable, aucune navigation, puis annulation (cookie effacé, bandeau revenu). |
| `pdf.spec.ts`         | 6     | PDF dans un onglet (au plus une requête de plus vers le même serveur), PDF local, chiffré, copie interdite, scanné, corrompu.                                                                                                                                                                                                                                                                                                                                                                           |
| `dashboard.spec.ts`   | 4     | Assistant ouvert à l'installation ; registre : ajout, recherche, export validé par le schéma (Ajv strict), « Tout effacer » par appui long (un clic bref n'efface rien), réimport ; revenir aux règles locales efface la clé d'API ; thème sombre, animations réduites, interrupteurs.                                                                                                                                                                                                                  |
| `permissions.spec.ts` | 2     | Chaque autorisation relevée vaut « prompt » sur un profil neuf ; avertissements de Chrome : aucun à l'installation, ceux de [PERMISSIONS.md](PERMISSIONS.md) ensuite.                                                                                                                                                                                                                                                                                                                                   |
| `environment.spec.ts` | 2     | Le banc de test lui-même (voir ci-dessous).                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

### Réseau bloqué

- Les pages de test sont servies par un serveur local sur `127.0.0.1`, qui note chaque chemin
  demandé.
- Tout le reste passe par un **mandataire qui refuse et journalise chaque tentative**. Les tests
  exigent une liste vide.
- Chrome contacte aussi ses propres services. Playwright en coupe déjà plusieurs au démarrage. En
  CI, deux tests ont pourtant échoué : sur une page avec formulaire de connexion, Chrome interroge
  son service de saisie automatique (`CONNECT content-autofill.googleapis.com:443`, de 6 à
  14 tentatives). Essai sans l'extension, avec les seuls réglages de Playwright : 4 puis
  5 tentatives en 4 secondes ; avec la fonction `AutofillServerCommunication` coupée : 0. Ce trafic
  vient donc de Chrome, pas de l'extension. Le banc coupe cette fonction en plus de celles de
  Playwright (Chrome n'obéit qu'au dernier `--disable-features`, la liste de Playwright 1.66 est
  donc reprise en entier).
- `environment.spec.ts` vérifie, dans `chrome://version`, que toutes les fonctions coupées par
  Playwright le restent et que `AutofillServerCommunication` l'est aussi, puis qu'une page avec
  formulaire de connexion, analysée par l'extension, ne provoque aucune tentative. Essais de
  contrôle : sans `AutofillServerCommunication`, les deux tests échouent ; avec une fonction de
  Playwright retirée de la liste, le premier échoue.

### Clic sur l'icône

Le clic passe par la commande CDP `Extensions.triggerAction` sur la cible de l'onglet, avec
`--enable-unsafe-extension-debugging` et une connexion par tube : Chrome exécute l'action de
l'extension comme pour un vrai clic, avec l'accès activeTab réel. Rien n'est ajouté au manifeste
pour les tests. L'onglet est d'abord activé, car l'action vise l'onglet actif de la fenêtre.

À l'installation, l'extension ouvre son assistant dans un nouvel onglet. Il pouvait devenir actif
juste après l'onglet du test et recevoir le clic à sa place (deux échecs sur quatre passages dans
un essai local) : le banc attend son ouverture avant de rendre la main. Après ce correctif :
3 passages complets sans échec, puis 20 premiers clics de suite sans échec.

### Aucun clic interdit

Un script, installé avant celui de la page, écoute chaque clic, changement et envoi de
formulaire, y compris dans les Shadow DOM (ouverts ou fermés), et note l'élément visé. Les tests de
consentement exigent qu'aucun élément de la liste interdite (`tests/shared/forbidden.ts` :
boutons, liens, contrôles d'envoi, `role="button"`, `summary`) n'ait reçu de clic, et que les
seuls changements soient ceux des cases et interrupteurs attendus.

### Captures

Les captures de [`docs/screenshots/`](screenshots/) sont produites par ces tests.

## Ce qui n'est pas testé automatiquement

| Point                                    | Raison                                                                                                        | Où c'est couvert                                     |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Mode automatique dans Chrome             | Il demande l'accès à tous les sites ; la boîte de dialogue de Chrome ne peut pas être acceptée par les tests. | Tests unitaires ; [MANUAL_TESTS.md](MANUAL_TESTS.md) |
| Option IA avec un vrai service ou modèle | Même boîte de dialogue ; ni clé ni réseau dans les tests ; pas de modèle intégré sur la machine de test.      | Tests unitaires simulés ; [LLM.md](LLM.md)           |
| Sites réels                              | Hors de la CI (réseau, contenu changeant).                                                                    | [MANUAL_TESTS.md](MANUAL_TESTS.md)                   |
