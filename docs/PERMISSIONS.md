# Permissions de CGU Lens

CGU Lens demande le minimum à l'installation et ne demande le reste qu'au moment où une fonction
en a besoin, après un clic de la personne (Chrome l'exige pour `chrome.permissions.request`). Toute
autorisation facultative peut être retirée ensuite, depuis l'extension ou depuis
`chrome://extensions`.

Le test `tests/unit/manifest/manifest.test.ts` vérifie que les tableaux ci-dessous correspondent
**exactement** au manifeste (`src/manifest.json`) : une permission ajoutée au manifeste sans être
justifiée ici, ou l'inverse, fait échouer la suite. Le test de bout en bout
`tests/e2e/permissions.spec.ts` vérifie les avertissements affichés par Chrome.

## Demandées à l'installation (`permissions`)

| Permission  | Pourquoi                                                                                                                                                                       | Avertissement de Chrome |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------- |
| `activeTab` | Après un clic sur l'icône (ou Alt+Maj+L), accès temporaire à l'onglet affiché pour lire son texte. L'accès cesse quand l'onglet change de page ou se ferme.                    | aucun                   |
| `scripting` | Injecter le script de lecture dans l'onglet autorisé, et enregistrer le script du mode automatique quand la personne l'active.                                                 | aucun                   |
| `storage`   | Réglages et registre des autorisations (`chrome.storage.local`, sur l'ordinateur), état de l'analyse en cours (`chrome.storage.session`, effacé à la fermeture du navigateur). | aucun                   |
| `sidePanel` | Afficher l'analyse dans le panneau latéral.                                                                                                                                    | aucun                   |

## Accès aux sites à l'installation (`host_permissions`)

Aucun. L'extension ne lit aucune page sans un clic sur son icône, sauf en mode automatique (voir
ci-dessous), qui doit être activé explicitement.

## Facultatives (`optional_permissions`)

| Permission   | Pourquoi                                                                                                                                                                                            | Quand elle est demandée                                                                                     | Avertissement de Chrome                                                |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `cookies`    | Lire les cookies déposés pour les classer par catégorie dans le registre, et supprimer ceux d'un site quand la personne clique sur « Révoquer ». Ne fonctionne qu'avec l'accès aux sites concernés. | Assistant de premier lancement (« Classer mes cookies ») ou bouton « Révoquer » d'une entrée de cookies.    | aucun seul ; avec l'accès à tous les sites, celui de l'accès aux sites |
| `management` | Lister les extensions installées et leurs autorisations pour le registre, et désactiver une extension quand la personne clique sur « Révoquer » (Chrome peut alors demander confirmation).          | Assistant de premier lancement (« Lister mes extensions ») ou bouton « Révoquer » d'une entrée d'extension. | « Gérer vos applications, vos extensions et vos thèmes »               |

## Accès aux sites facultatifs (`optional_host_permissions`)

| Motif         | Pourquoi                                                                                                                                                                                                                                        | Quand il est demandé                                                                                                                          | Avertissement de Chrome                                                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `https://*/*` | Mode automatique (détection sur chaque page, cadres compris), lecture des cookies pour le registre, et accès au seul hôte du service d'IA choisi (par exemple `https://api.mistral.ai/*`). Chaque usage demande uniquement ce dont il a besoin. | Activation du mode automatique (Réglages), classement des cookies (assistant), activation d'un service d'IA (seulement l'hôte de ce service). | tous les sites : « Lire et modifier toutes vos données sur tous les sites Web » ; un hôte : « Lire et modifier vos données sur api.mistral.ai » |
| `http://*/*`  | Mêmes usages pour les sites encore servis sans chiffrement, et pour un modèle d'IA local (Ollama : `http://localhost/*`, tous ports).                                                                                                           | Mêmes moments que ci-dessus.                                                                                                                  | un hôte local : « Lire et modifier vos données sur localhost »                                                                                  |

L'accès à tous les sites accordé pour classer les cookies peut être retiré juste après, depuis
l'assistant (« Retirer maintenant l'accès à tous les sites »). Retirer l'accès aux sites arrête
aussi le mode automatique.

## Avertissements relevés dans Chrome

Textes renvoyés par `chrome.management.getPermissionWarningsByManifest` (API utilisable sans la
permission `management`) dans Chrome 158, le 16/12/2026, pour le manifeste de l'extension et pour
ses variantes où les permissions facultatives sont accordées :

| Cas                                     | Français                                                   | Anglais                                       |
| --------------------------------------- | ---------------------------------------------------------- | --------------------------------------------- |
| Installation                            | aucun avertissement                                        | none                                          |
| `cookies` seule                         | aucun avertissement                                        | none                                          |
| `management`                            | Gérer vos applications, vos extensions et vos thèmes       | Manage your apps, extensions, and themes      |
| `https://*/*` et `http://*/*`           | Lire et modifier toutes vos données sur tous les sites Web | Read and change all your data on all websites |
| `cookies` avec tous les sites           | Lire et modifier toutes vos données sur tous les sites Web | Read and change all your data on all websites |
| un hôte (`https://api.mistral.ai/*`)    | Lire et modifier vos données sur api.mistral.ai            | Read and change your data on api.mistral.ai   |
| ordinateur local (`http://localhost/*`) | Lire et modifier vos données sur localhost                 | Read and change your data on localhost        |

Ces avertissements sont ceux de Chrome : ils décrivent ce que l'accès permettrait techniquement.
CGU Lens ne modifie pas les pages, à deux exceptions visibles et annulables : décocher les cases
non essentielles d'un bandeau de consentement et afficher sa bannière ou ses marques.

## Non demandées, et pourquoi

| Permission                       | Raison de s'en passer                                                                                                      |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `tabs`                           | `activeTab` donne l'adresse et le titre de l'onglet autorisé ; `tabs` afficherait « Lire votre historique de navigation ». |
| `<all_urls>` à l'installation    | Remplacé par `activeTab` et par l'accès facultatif aux sites, demandé seulement pour le mode automatique.                  |
| `webRequest`, `webNavigation`    | Aucune requête n'est observée ni bloquée.                                                                                  |
| `downloads`                      | L'export du registre passe par un lien de téléchargement ordinaire.                                                        |
| `contentSettings`                | Cette API ne permet pas de lister les autorisations des sites : elle n'apporterait rien au registre.                       |
| `history`, `identity`, `privacy` | Sans usage.                                                                                                                |
| `unlimitedStorage`               | Le registre est borné (10 000 entrées).                                                                                    |
| `offscreen`                      | La lecture des PDF se fait dans le panneau et dans un worker.                                                              |

Sources : https://developer.chrome.com/docs/extensions/reference/permissions-list (mise à jour du
09/09/2026), https://developer.chrome.com/docs/extensions/develop/concepts/activeTab,
https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns (un motif sans port
couvre tous les ports), https://developer.chrome.com/docs/extensions/reference/api/permissions,
consultées le 16/12/2026.
