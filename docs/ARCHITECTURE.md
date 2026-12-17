# Architecture

Extension Manifest V3, TypeScript strict, construite par esbuild (`scripts/build.mjs`) dans
`dist/`. Une seule dépendance d'exécution : `pdfjs-dist` (version exacte). Aucun code distant,
aucun `eval` (le build échoue s'il en trouve dans `dist/`).

## Contextes d'exécution

| Contexte                       | Fichier construit        | Rôle                                                                                                                                                                                                                                                                                                                              |
| ------------------------------ | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Service worker                 | `background.js`          | Clic sur l'icône (injecte le script de contenu et ouvre le pop-up ; trois essais à 200 ms si l'accès activeTab arrive en retard, puis le panneau en secours), « Détails » (ouvre le panneau latéral), analyse des documents envoyés par le pop-up, badge, mode automatique (enregistrement du script), seul écrivain du registre. |
| Panneau latéral                | `panel.html`, `panel.js` | Pilote l'analyse d'un onglet ou d'un PDF, affiche le résultat, le consentement et l'option IA. Repli en fenêtre de l'icône si le panneau latéral manque.                                                                                                                                                                          |
| Worker d'analyse               | `analysis-worker.js`     | Exécute le catalogue de règles hors du fil principal du panneau, avec progression.                                                                                                                                                                                                                                                |
| Worker PDF                     | `pdf.worker.min.mjs`     | Worker de pdf.js, livré dans l'extension.                                                                                                                                                                                                                                                                                         |
| Script de contenu à la demande | `content.js`             | Injecté après un clic (activeTab) dans tous les cadres accessibles ; installe une API de page (`__cguLens`) dans le monde isolé.                                                                                                                                                                                                  |
| Script de contenu automatique  | `content-auto.js`        | Enregistré seulement si le mode automatique est activé et l'accès aux sites accordé ; détection, pop-up une fois par site (sans rien modifier dans la page), masquage du bandeau si réglé, relevés pour le registre.                                                                                                              |
| Tableau de bord                | `dashboard.html`         | Registre, assistant de premier lancement, réglages, à propos.                                                                                                                                                                                                                                                                     |

## Modules (`src/`)

| Module        | Contenu                                                                                                                                                                                                                                                                           |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `detector/`   | Détection pondérée d'un document juridique (titre, intitulés, adresse, densité de vocabulaire, longueur), lecture du DOM (cadres, Shadow DOM ouverts et fermés via `chrome.dom`), liens vers des documents, observation des applications monopages.                               |
| `analyzer/`   | Construction du document (blocs normalisés), langue (FR/EN, sinon « langue non prise en charge »), lisibilité, phrases, catalogue de règles versionné, négation, statistiques.                                                                                                    |
| `verdict/`    | Verdict en quatre niveaux (normal, à noter, risqué, abusif) à partir des points du catalogue et du bandeau : critères en tête de `verdict.ts`, « abusif » seulement avec une citation exacte, titre court, au plus 3 mots-clés, pictogramme par niveau. Fonctions pures.          |
| `consent/`    | Reconnaissance des CMP et du cadre IAB TCF, cases et interrupteurs, choix protecteurs, annulation, asymétries, mur de cookies, catégories expliquées. Seul « Minimum », sur clic de la personne, active un bouton de refus revérifié.                                             |
| `pdf/`        | Extraction du texte avec pdf.js : pages, intitulés, PDF chiffré, protégé contre la copie, sans couche texte, corrompu.                                                                                                                                                            |
| `registry/`   | Registre local : schéma, validation, migrations, grille d'intrusivité, cookies (Open Cookie Database), fournisseurs OAuth, révocation.                                                                                                                                            |
| `llm/`        | Option IA : interface `Summarizer`, moteur intégré à Chrome, service distant, découpage, consigne, garde-fou des citations.                                                                                                                                                       |
| `content/`    | API de page, pop-up (Shadow DOM fermé, `popup.ts`, `popup-style.ts`, `popup-controller.ts`), lecture des documents liés du même site (`fetch-doc.ts`, mode `same-origin`, une lecture par adresse et par page), surlignage (CSS Custom Highlight API), marques, mode automatique. |
| `background/` | Service worker.                                                                                                                                                                                                                                                                   |
| `ui/`         | Panneau, tableau de bord, construction du DOM sans `innerHTML` (`ui/dom.ts`), liens vers les passages, lecture PDF côté panneau.                                                                                                                                                  |
| `shared/`     | Types communs, messages vérifiés, réglages, traductions (`chrome.i18n`, FR/EN).                                                                                                                                                                                                   |

## Flux d'une analyse à la demande

```
clic sur l'icône (ou Alt+Maj+L)
  └─ Chrome accorde activeTab pour l'onglet
     └─ service worker : scripting.executeScript(content.js, cadre principal) puis showPopup()
        └─ pop-up (Shadow DOM fermé) : affiché tout de suite, teinte « en cours »
           ├─ page : __cguLens.read() et scanConsent() ; documents liés du même site
           │    (fetchLinkedDocument, au plus 3, sans cookies, mode same-origin)
           ├─ chaque document → service worker (message `analyze`) → catalogue → DocFacts
           └─ computeVerdict(bandeau, documents) → niveau, titre, mots-clés ; `popup-verdict`
              publie le verdict dans storage.session
« Détails » › « Explications et citations »
  └─ service worker : sidePanel.open() (geste transmis) + storage.session[pendingAnalysis]
     └─ panneau : scripting.executeScript(content.js, tous les cadres accessibles)
        ├─ chaque cadre : __cguLens.read() → texte en blocs, détection, cadres d'autres origines
        ├─ consentement : scanConsent() puis applyDefaults() dans chaque cadre concerné
        ├─ meilleur cadre juridique → worker d'analyse → résultat (citations = texte.slice)
        │    sinon : liens vers les documents, ou « aucun document juridique »
        └─ PDF (type application/pdf) : le clic sur l'icône ouvre directement le panneau ;
             fetchSelf() dans la page (cache de Chrome), sinon relecture par le panneau à la même
             adresse → pdf.js → même analyse
```

Le panneau vérifie avant affichage que chaque citation est identique à `texte.slice(début, fin)`
et publie un résumé de l'analyse dans `chrome.storage.session` (identifiants de règles, nombres),
que les tests de bout en bout lisent.

## Mode automatique

Activé dans Réglages : `chrome.permissions.request({ origins: ['https://*/*', 'http://*/*'] })`
dans le clic, puis `scripting.registerContentScripts` (`content-auto.js`, tous les cadres,
`document_idle`). Chrome n'autorise pas l'ouverture du panneau sans geste : le script affiche un
badge et, si le réglage « Pop-up automatique » est actif, ouvre le pop-up une fois par site et par
session (message `popup-once`), sans rien modifier dans la page ; « Masquer les bandeaux » cache
en plus le bandeau à l'affichage. Retirer l'accès aux sites désenregistre le script et coupe le
mode.

## Messages

Toutes les structures sont sérialisables en JSON et vérifiées à la réception
(`shared/messages.ts`) : `detected`, `record`, `open-panel`, `open-dashboard`, `analyze`,
`popup-once`, `minimum-frames`, `popup-verdict`, `sync-auto-mode`, `registry-remove`,
`registry-import`, `registry-clear`. Le panneau parle aux pages par
`chrome.scripting.executeScript` avec des fonctions autonomes qui appellent l'API de page
(`content/types.ts`, version `PAGE_API_VERSION`).

## Registre : schéma de données (version 1)

Stocké dans `chrome.storage.local` sous la clé `registry` :
`{ schemaVersion: 1, entries: RegistryEntry[] }`, 10 000 entrées au plus.

| Champ                   | Type                                                                                   | Sens                                                                    |
| ----------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `id`                    | `type\|site\|key`                                                                      | Une seule entrée par autorisation.                                      |
| `type`                  | `cookies`, `site-permission`, `oauth`, `data-sharing`, `terms-acceptance`, `extension` | Nature de l'autorisation.                                               |
| `site`                  | nom d'hôte sans `www.` (identifiant pour une extension)                                | Qui a reçu l'autorisation.                                              |
| `key`                   | texte court                                                                            | Catégorie de cookies, nom de permission, fournisseur OAuth…             |
| `label`                 | texte court                                                                            | Description neutre.                                                     |
| `firstSeen`, `lastSeen` | date ISO 8601 UTC                                                                      | Première et dernière observation.                                       |
| `source`                | `auto`, `imported`, `manual`                                                           | Origine de l'entrée.                                                    |
| `confidence`            | `certain`, `probable`, `declared`                                                      | `oauth` jamais plus que `probable`.                                     |
| `intrusiveness`         | 1 à 4                                                                                  | Grille de `docs/REGISTRY.md`.                                           |
| `details`               | objet (20 clés au plus, valeurs bornées)                                               | Origine, noms de cookies, autorisations d'une extension, portées OAuth… |
| `note`                  | texte (facultatif)                                                                     | Note saisie par la personne.                                            |

Export : `{ format: 'cgu-lens-registry', schemaVersion, exportedAt, entries }`, décrit par le
schéma JSON `schemas/registry-export.schema.json`. Les tests valident l'export avec ce schéma
(Ajv, mode strict) et avec le validateur du code ; un registre illisible est mis en quarantaine
(`registryQuarantine`) au lieu d'être écrasé, et les migrations de version sont testées.

## Sécurité

- CSP des pages de l'extension : `script-src 'self'; object-src 'none'; base-uri 'none';
form-action 'none'; frame-src 'none'; worker-src 'self'; style-src 'self'…`.
- Aucun texte de page dans `innerHTML` (règle ESLint `no-restricted-syntax`, sans exception).
- Interface injectée dans les pages : Shadow DOM fermé, styles propres, aucune donnée de page
  interprétée comme du HTML.
- Adresses externes vérifiées (http/https seulement pour les liens, https ou ordinateur local pour
  l'option IA, aucune adresse `javascript:` ou `data:` acceptée dans le registre).
