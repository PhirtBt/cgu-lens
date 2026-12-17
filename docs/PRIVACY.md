# Confidentialité

CGU Lens ne collecte rien pour son auteur : aucune télémétrie, aucune mesure d'audience, aucun
compte, aucun serveur. Le code exécuté est entièrement contenu dans l'extension (politique de
sécurité `script-src 'self'`, pas de code distant, pas d'`eval`).

## Par défaut : analyse locale, seul le site ouvert est contacté

L'analyse d'une page ou d'un PDF est faite sur l'ordinateur, par le catalogue de règles local
(`docs/RULES.md`). Aucune donnée ne part vers un tiers.

Depuis la version qui regroupe tout le site dans une seule vue (17/12/2026), un clic sur l'icône
(ou l'ouverture automatique du pop-up, en mode automatique) fait lire aussi les documents
juridiques liés depuis la page : politique de confidentialité, politique cookies, CGU. C'est le
seul accès réseau par défaut, et il est borné :

- uniquement sur la **même origine** que la page ouverte (même protocole, même domaine, même
  port) : un lien vers un autre site n'est jamais lu, il est proposé à l'ouverture ;
- au plus **3 requêtes** (un document par type), en lecture (`GET`), **sans cookies** ni référent ;
- une redirection vers un autre site est refusée **avant toute requête vers cet autre site**
  (lecture en mode `same-origin`) ; le document est marqué « autre site, non lu ». Jusqu'au
  17/12/2026 après-midi, la redirection était suivie puis abandonnée : une requête, sans cookies,
  partait donc vers l'autre site (vu sur github.com, dont la politique liée redirige vers
  docs.github.com) ;
- un même document n'est lu qu'une fois par page, que le pop-up ou le panneau le demande ;
- le réglage « Lire aussi les documents liés du site » (page des réglages) le désactive.

Les tests de bout en bout le vérifient : Chrome est lancé derrière un mandataire qui refuse et note
toute connexion, et le serveur des pages de test note chaque requête reçue, avec l'hôte visé ;
après le clic sur l'icône, aucune connexion n'est tentée hors du site, le site ne reçoit que les
requêtes des documents liés attendus, et un lien qui redirige vers un autre site n'y envoie rien
(`tests/e2e/on-demand.spec.ts`).

Les autres accès au réseau possibles viennent d'une action de la personne :

| Action                                                          | Ce qui part, et vers où                                                                                                                                                                                       |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Analyser un PDF ouvert dans un onglet                           | Le PDF est relu à la même adresse, depuis le cache de Chrome quand il y est, sinon par une requête au même site, comme Chrome l'a fait pour l'afficher (mêmes cookies de ce site). Rien d'autre n'est envoyé. |
| Cliquer sur « Ouvrir » (document lié) ou un lien de révocation  | Navigation ordinaire dans un nouvel onglet, comme un clic sur un lien.                                                                                                                                        |
| Activer l'option IA « service avec votre clé » puis « Envoyer » | Le texte de l'extrait, la consigne et votre clé, vers l'adresse que vous avez choisie, après un aperçu exact de la requête (clé masquée dans l'aperçu). Rien ne part sans ce second clic.                     |
| Activer le modèle intégré à Chrome                              | Rien n'est envoyé par l'extension : le modèle tourne sur l'appareil. Au premier usage, Chrome télécharge lui-même le modèle (plusieurs Go).                                                                   |

La base de classement des cookies (Open Cookie Database) est téléchargée une fois, par les
développeurs, à l'installation des dépendances (`npm ci`) ; l'extension installée ne la télécharge
jamais.

## Ce qui est stocké, et où

Tout reste dans le profil Chrome, sur l'ordinateur :

| Emplacement              | Clé                                   | Contenu                                                                                                                                                                                                                           |
| ------------------------ | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chrome.storage.local`   | `settings`                            | Réglages, dont la configuration de l'option IA. **La clé d'API éventuelle y est stockée sans chiffrement** : toute personne ou tout programme ayant accès à votre profil Chrome peut la lire. Utilisez une clé dédiée, révocable. |
| `chrome.storage.local`   | `registry`                            | Registre des autorisations (site, type, libellé, dates, niveau d'intrusivité, source). Aucun texte de page, aucun contenu de cookie (seulement son nom et son domaine).                                                           |
| `chrome.storage.local`   | `registryQuarantine`                  | Copie d'un registre illisible (corrompu ou d'une version future), gardée pour ne rien perdre.                                                                                                                                     |
| `chrome.storage.session` | `pendingAnalysis`, `summary:<onglet>` | Demande d'analyse en attente et résumé de la dernière analyse (identifiants de règles, nombres) ; effacés à la fermeture du navigateur.                                                                                           |

Le texte analysé n'est jamais stocké : il reste en mémoire dans le panneau, le temps de
l'affichage.

## Ce qui est inscrit au registre

- Après une analyse : partage de données annoncé par le document (règles de partage), permissions
  du site que **Chrome vous a demandées** et que vous avez accordées (caméra, micro, position,
  notifications…). Celles que Chrome accorde d'office (capteurs de mouvement, synchronisation en
  arrière-plan…) ne sont pas des consentements et ne sont pas inscrites.
- Avec l'autorisation facultative « cookies » : noms et domaines des cookies, classés par catégorie.
- Avec l'autorisation facultative « management » (assistant) : extensions installées et leurs
  autorisations.
- En mode automatique : case de CGU cochée par vous (acceptation « probable », l'envoi du
  formulaire n'étant pas vérifié), clic sur « Se connecter avec… » et pages d'autorisation OAuth
  (connexion « probable », jamais « certaine » : vous avez pu refuser).
- Ce que vous ajoutez ou importez vous-même.

L'inscription se coupe dans Réglages (« Tenir le registre des autorisations »).

## Effacer

- Une entrée : « Retirer de la liste » dans le registre.
- Tout le registre : « Tout effacer ».
- La clé d'API : « Revenir aux règles locales » (Réglages › Option IA), qui retire aussi l'accès
  au service.
- Tout ce que l'extension a stocké : la désinstaller (Chrome efface son stockage).
- Les autorisations facultatives : depuis l'extension (assistant, réglages) ou
  `chrome://extensions` › CGU Lens › Détails.

## Ce que l'extension modifie dans les pages

Seulement ce qui est visible et annulable :

- le **pop-up** de l'extension, dans un Shadow DOM fermé, en bas à droite de la page ; il ignore les
  clics simulés par la page (seuls les clics réels de la personne comptent) ;
- à l'ouverture du panneau (Détails) et si le réglage « Choix protecteurs dans les Détails » est
  actif, les cases non essentielles d'un bandeau de consentement (décochées, marquées, rétablies
  une par une ou toutes ensemble) et les marques autour des éléments ;
- « **Masquer le bandeau** », sur votre clic ou, si vous l'avez activé, en mode automatique : le
  bandeau est caché à l'affichage et le défilement rendu ; rien n'est cliqué ni enregistré, et
  « Réafficher le bandeau » rétablit les styles d'origine.

D'elle-même, l'extension ne clique jamais sur un bouton : ni « J'accepte », ni un bouton de
validation ou d'enregistrement du consentement, ni un achat, et n'envoie aucun formulaire.

Une seule exception, à votre demande : le bouton **Minimum** du pop-up. Quand vous cliquez dessus,
et seulement alors, l'extension active le bouton de **refus** du bandeau (« Tout refuser »,
« Continuer sans accepter », « Nécessaires uniquement »…), ou « Enregistrer mes choix » une fois
toutes les cases non essentielles décochées, et au besoin « Paramétrer » pour l'atteindre. Le
libellé est revérifié juste avant le clic : jamais « Accepter », jamais la case des CGU, jamais un
achat, un abonnement ou une création de compte, jamais un bouton hors du bandeau, un lien qui quitte
la page ou un envoi de formulaire ; rien sur un mur de cookies. Le site enregistre alors votre refus
(cookie ou stockage local) : l'extension note le nom de ce qu'il a écrit, jamais la valeur, pour
que « Annuler » puisse l'effacer et recharger la page. Vérifié par les tests unitaires
(`tests/unit/consent/minimum.test.ts`) et de bout en bout (cas TF1+ / Didomi). Aucun texte de page
n'est inséré avec `innerHTML`.
