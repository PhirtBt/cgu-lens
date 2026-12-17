# Option IA

L'option IA est **désactivée par défaut**. Sans elle, CGU Lens n'utilise que son catalogue de
règles local ([RULES.md](RULES.md)), qui ne fait aucun appel réseau. Activée, elle complète
l'analyse à la demande : un moteur d'IA propose des points supplémentaires, chacun marqué
« généré par IA » et soumis au même garde-fou que les règles, la citation exacte.

## Moteurs proposés

| Moteur                                       | Où tourne le modèle                            | Ce qui sort de l'ordinateur                                                   | Autorisation demandée                                                |
| -------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Modèle intégré à Chrome (API Prompt)         | Sur l'appareil                                 | Rien ; Chrome télécharge le modèle au premier usage (plusieurs Go, une fois). | Aucune                                                               |
| Mistral AI (API, avec la clé de la personne) | Serveurs de Mistral AI                         | Les morceaux de texte montrés dans l'aperçu, avec la clé d'API.               | Accès à `https://api.mistral.ai/*` seulement, demandé à l'activation |
| Ollama (sur l'ordinateur de la personne)     | Sur l'ordinateur, via `http://localhost:11434` | Rien : la requête reste sur la machine.                                       | Accès à `http://localhost/*` (tous ports), demandé à l'activation    |

Tout autre service compatible « chat/completions » peut être saisi à la main ; l'accès est alors
demandé pour son seul hôte.

### Modèle intégré à Chrome

Source : [Prompt API pour les extensions](https://developer.chrome.com/docs/extensions/ai/prompt-api),
consultée le 16/12/2026.

- Disponible dans les extensions à partir de **Chrome 138**.
- Matériel exigé par Chrome : Windows 10 ou 11, macOS 13 ou plus, Linux ; au moins **22 Go
  libres** sur le volume du profil ; soit un GPU avec **plus de 4 Go de mémoire vidéo**, soit
  **16 Go de RAM et 4 cœurs** ; une connexion non limitée pour le téléchargement.
- Langues acceptées : `en`, `ja`, `es`, `de`, `fr`. CGU Lens demande une entrée en français ou en
  anglais et une sortie en français.
- Le téléchargement du modèle exige une action de la personne : le panneau affiche « Télécharger
  le modèle et lancer l'analyse ». Ce téléchargement est fait par Chrome, pas par l'extension.
- Les réponses sont contraintes par un schéma JSON (`responseConstraint`). Le texte est découpé en
  morceaux de 6 000 caractères, 12 au plus.

**Non vérifié sur un vrai modèle** : l'environnement de développement n'a ni le matériel ni le
modèle. Le moteur est testé avec une doublure de `LanguageModel` (disponibilité, sessions
détruites, contrainte de réponse, indisponibilité).

### Service distant (Mistral AI, Ollama ou compatible)

Sources : [sorties structurées de Mistral AI](https://docs.mistral.ai/inference/conversations/structured-output/custom),
[sorties structurées d'Ollama](https://docs.ollama.com/capabilities/structured-outputs),
[FAQ d'Ollama](https://docs.ollama.com/faq), consultées le 16/12/2026.

- Format `chat/completions` (Mistral AI) : `response_format` de type `json_schema`, schéma strict.
- Format natif d'Ollama (`/api/chat`) : champ `format` avec le même schéma JSON.
- Ollama refuse par défaut les requêtes d'une extension : il faut autoriser son origine avec la
  variable `OLLAMA_ORIGINS` (par exemple `chrome-extension://<identifiant de l'extension>`), comme
  l'explique sa FAQ.
- Requêtes envoyées avec `credentials: 'omit'`, `cache: 'no-store'` et
  `referrerPolicy: 'no-referrer'` : ni cookie, ni cache, ni adresse de la page analysée.
- Texte découpé en morceaux de 30 000 caractères, 6 au plus ; une requête par morceau.
- Le lien vers la page du service sur l'usage des données (par exemple
  [celle de Mistral AI](https://help.mistral.ai/en/articles/347617-do-you-use-my-user-data-to-train-your-artificial-intelligence-models))
  est affiché dans les réglages et dans l'aperçu.

## Ce que voit la personne avant tout envoi

1. Elle active l'option dans les réglages et choisit un moteur ; pour un service distant, Chrome
   lui demande l'accès à l'hôte du service, et à lui seul.
2. Dans le panneau, « Lancer l'analyse par IA » affiche d'abord **l'aperçu exact** : destination,
   nombre de requêtes, texte complet de la première requête, clé masquée (`Bearer ••••••••`).
3. Rien ne part avant un clic sur « Envoyer ».

## Clé d'API

La clé est enregistrée dans `chrome.storage.local`, sur l'ordinateur, **sans chiffrement** :
Chrome le rappelle lui-même, « extension storage is not encrypted »
([Protect user privacy](https://developer.chrome.com/docs/extensions/develop/security-privacy/user-privacy)).
Toute personne ou tout logiciel qui accède au profil Chrome peut la lire. Le réglage le dit à
côté du champ. « Revenir aux règles locales » efface la clé et retire l'accès au service (test
e2e `dashboard.spec.ts`) ; la désinstallation de l'extension efface tout son stockage.

## Garde-fou des citations

Un point proposé par l'IA n'est retenu que si :

- sa catégorie fait partie du catalogue de règles (le schéma de réponse n'accepte que leurs
  identifiants) ;
- sa citation est une **sous-chaîne exacte** du morceau envoyé, d'au moins 20 et d'au plus
  600 caractères (« vos données » ne prouve rien) ;
- la réponse est un JSON conforme au schéma.

La citation affichée est toujours reprise du document analysé (`texte.slice(début, fin)`), jamais
du texte renvoyé par le modèle. Les points rejetés et les réponses illisibles sont comptés et
signalés dans le panneau. L'explication du modèle est tronquée à 400 caractères et affichée comme
du texte, jamais comme du HTML.

Une langue autre que le français ou l'anglais arrête l'analyse avant toute requête.

## Écarté : modèle exécuté dans l'extension

WebLLM et transformers.js font tourner un modèle dans la page. Ils ne sont pas intégrés :

- il faudrait ajouter `'wasm-unsafe-eval'` à la politique de sécurité du contenu de l'extension
  ([CSP du manifeste](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy)),
  aujourd'hui limitée à `script-src 'self'` ;
- les modèles sont téléchargés depuis un serveur tiers : WebLLM charge des modèles « compiled
  ahead-of-time and hosted online », de 1 à 8 milliards de paramètres en 4 bits
  ([article WebLLM](https://arxiv.org/html/2412.15803v2)), soit de l'ordre de 0,5 à 4 Go.

Le modèle intégré à Chrome et Ollama couvrent le même besoin (un modèle qui tourne sur
l'appareil) sans affaiblir la CSP ni télécharger de code.

## Tests

`tests/unit/llm/llm.test.ts` (29 tests) : garde-fou (citation exacte, variantes refusées :
majuscules, mot changé, paraphrase, citation trop courte, catégorie inconnue, citation hors du
morceau, JSON invalide), découpage, analyse complète ou partielle, échec au premier morceau ou à
un suivant, langue non prise en charge sans requête, doublure de `LanguageModel`, formes exactes
des requêtes Mistral AI et Ollama, aperçu qui masque la clé, options de `fetch`, refus d'une
adresse non sûre, et le moteur de règles qui n'appelle jamais `fetch`.

Pas de test de bout en bout avec un vrai service : la boîte de dialogue d'autorisation de Chrome
ne peut pas être acceptée par les tests, et les tests n'utilisent ni clé ni réseau
([FEASIBILITY.md](FEASIBILITY.md)).
