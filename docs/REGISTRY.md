# Registre des autorisations

Le registre est la liste, tenue sur l'ordinateur, de ce que la personne a accepté ou accordé :
cookies, autorisations de site, connexions avec un compte tiers, partages de données annoncés,
CGU acceptées, extensions. Il ne quitte jamais l'ordinateur, sauf export explicite. Il se coupe
dans Réglages (« Tenir le registre des autorisations ») et s'efface avec « Tout effacer ».

## Ce qui est relevé, et avec quelle confiance

Trois niveaux de confiance : **certain** (constaté par une API de Chrome), **probable** (déduit
d'indices), **déclaré** (saisi par la personne). Une connexion OAuth n'est **jamais** « certaine » :
le registre plafonne ce niveau à « probable » (`capConfidence`), car voir une page d'autorisation
ne prouve pas que la personne a accepté.

| Type               | Relevé par                                                                                                                               | Quand                                                                                                                | Confiance |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------- |
| `cookies`          | API `cookies`, classement par l'Open Cookie Database (essentiel, préférences, mesure d'audience, publicité, inconnu)                     | Assistant (« Classer mes cookies »), après une analyse, puis à chaque cookie déposé une fois l'autorisation accordée | certain   |
| `site-permission`  | API Permissions de la page : seules les autorisations que Chrome demande avant de les accorder (caméra, micro, position, notifications…) | Après une analyse et en mode automatique                                                                             | certain   |
| `oauth`            | Page d'autorisation d'un des 9 fournisseurs reconnus, ou clic de la personne sur « Se connecter avec… »                                  | Mode automatique                                                                                                     | probable  |
| `data-sharing`     | Règles `data-sale-sharing`, `partner-sharing`, `cross-site-tracking` trouvées dans un document analysé                                   | Après une analyse                                                                                                    | probable  |
| `terms-acceptance` | La personne coche elle-même la case des CGU d'un formulaire (l'envoi du formulaire n'est pas vérifié)                                    | Mode automatique                                                                                                     | probable  |
| `extension`        | API `management` : extensions installées et leurs autorisations                                                                          | Assistant (« Lister mes extensions »)                                                                                | certain   |
| tout type          | Saisie à la main dans le tableau de bord                                                                                                 | À la demande                                                                                                         | déclaré   |

Les autorisations qu'un profil neuf de Chrome 158 accorde d'office sans rien demander (capteurs de
mouvement, écriture dans le presse-papiers, gestionnaire de paiement, synchronisation et
téléchargement en arrière-plan, maintien de l'écran allumé, accès au stockage, verrouillage du
clavier et du pointeur) ne sont pas relevées : elles ne traduisent aucun consentement. Le test
`tests/e2e/permissions.spec.ts` vérifie que chaque autorisation relevée vaut « prompt » d'office.

## Grille d'intrusivité

| Niveau | Sens                                                                                                       |
| ------ | ---------------------------------------------------------------------------------------------------------- |
| 1      | Nécessaire au service, sans suivi ni donnée sensible.                                                      |
| 2      | Suivi ou données limités au site ou au compte, ou nature inconnue.                                         |
| 3      | Suivi entre sites, partage avec des tiers, position, accès large.                                          |
| 4      | Accès à des contenus privés ou à des capteurs (caméra, micro), ou accès large combiné à des API sensibles. |

| Type               | Règle (`src/registry/grid.ts`)                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cookies`          | essentiel ou préférences : 1 ; mesure d'audience ou inconnu : 2 ; publicité : 3.                                                                                                |
| `site-permission`  | caméra, micro : 4 ; position, lecture du presse-papiers : 3 ; notifications, détection d'inactivité, gestion des fenêtres, polices locales, MIDI : 2.                           |
| `extension`        | accès à tous les sites et API sensible (cookies, historique, onglets, requêtes réseau…) : 4 ; l'un des deux : 3 ; autre autorisation : 2 ; seulement `storage` ou `alarms` : 1. |
| `oauth`            | identité seule (`openid`, `profile`, `email`…) : 2 ; portées absentes ou inconnues, ou `offline_access` : 3 ; courrier, fichiers, agenda, contacts, dépôts, écriture… : 4.      |
| `data-sharing`     | vente ou partage de données (`data-sale-sharing`) : 4 ; sinon 3.                                                                                                                |
| `terms-acceptance` | 2.                                                                                                                                                                              |

## Révoquer

L'action proposée est toujours recalculée à partir du type de l'entrée, jamais reprise d'un
fichier importé.

| Type                               | Action                                                                                                                                         |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `cookies`                          | Suppression des cookies du site et de la catégorie (permission `cookies` et accès au site demandés au clic si besoin).                         |
| `extension`                        | Désactivation après confirmation, dans le geste du clic (permission `management`).                                                             |
| `site-permission`                  | Ouverture de `chrome://settings/content/siteDetails?site=…`, où la personne retire l'autorisation (vérifié dans Chrome 158 : la page s'ouvre). |
| `oauth`                            | Ouverture de la page de révocation officielle du fournisseur (tableau ci-dessous).                                                             |
| `data-sharing`, `terms-acceptance` | Aucune action possible depuis le navigateur : le panneau conseille de contacter le site.                                                       |

### Pages de révocation des fournisseurs de connexion

Vérifiées le 16/12/2026 dans un navigateur sans compte, sans se connecter : chaque adresse mène à
la page de connexion du fournisseur, qui renvoie ensuite vers la page indiquée.

| Fournisseur                  | Page ouverte                                                                            | Constat (déconnecté)                                             | Aide officielle                                                                                                                                       |
| ---------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google                       | https://myaccount.google.com/linkedapps                                                 | Connexion à accounts.google.com, retour vers `/linkedapps`       | https://support.google.com/accounts/answer/3466521                                                                                                    |
| Microsoft (compte personnel) | https://account.live.com/consent/Manage                                                 | Connexion à login.live.com                                       | Aucune page d'aide officielle trouvée                                                                                                                 |
| Microsoft (travail ou école) | https://myapplications.microsoft.com/                                                   | Connexion à login.microsoftonline.com                            | https://support.microsoft.com/en-us/account-billing/edit-or-revoke-application-permissions-in-the-my-apps-portal-169be2b4-ee26-4338-aea8-d19bb2f329ee |
| Facebook (Meta)              | https://www.facebook.com/settings?tab=applications                                      | Connexion, retour vers les réglages des applications             | https://www.facebook.com/help/170585223002660                                                                                                         |
| Apple                        | https://account.apple.com/ (Connexion et sécurité › Se connecter avec Apple)            | « Sign in to manage your account »                               | https://support.apple.com/en-us/102571                                                                                                                |
| GitHub                       | https://github.com/settings/applications                                                | Connexion, retour vers `/settings/applications`                  | https://docs.github.com/en/apps/oauth-apps/using-oauth-apps/reviewing-your-authorized-oauth-apps                                                      |
| X (Twitter)                  | https://x.com/settings/applications                                                     | Connexion, retour vers `/settings/applications`                  | https://help.x.com/en/managing-your-account/connect-or-revoke-access-to-third-party-apps                                                              |
| Slack                        | https://my.slack.com/apps/manage                                                        | Connexion, retour vers `/apps/manage`                            | https://slack.com/help/articles/360003125231-Remove-apps-and-custom-integrations-from-your-workspace                                                  |
| Discord                      | https://discord.com/app (Paramètres utilisateur › Applications autorisées)              | Connexion                                                        | https://docs.discord.com/developers/discord-social-sdk/development-guides/unlinking-accounts                                                          |
| LinkedIn                     | https://www.linkedin.com/help/linkedin/answer/a519947/third-party-applications-data-use | **Non vérifié** : site bloqué dans le navigateur de vérification | Même page ; l'assistant affiche « lien non vérifié »                                                                                                  |

## Stockage, validation et migrations

- Clé `registry` de `chrome.storage.local`. Au plus 10 000 entrées ; longueurs bornées (site,
  libellé, note, détails) ; une seule entrée par `type|site|clé`, mise à jour quand elle revient.
- Validation à chaque lecture et à chaque import (`src/registry/validate.ts`). Des données
  illisibles ne sont jamais effacées en silence : elles sont mises de côté sous
  `registryQuarantine` et l'interface le signale.
- Version de schéma : **1**. Des données d'une version plus récente ne sont jamais écrasées : le
  registre passe en lecture seule. Les migrations s'enchaînent (`src/registry/migrate.ts`) ; aucune
  n'existe encore, le mécanisme est testé avec des versions fictives.
- Seul le service worker écrit le registre, dans une file d'attente : pas d'écritures concurrentes.

## Export et import

Format `cgu-lens-registry`, `schemaVersion` 1, décrit par le schéma JSON
[`schemas/registry-export.schema.json`](../schemas/registry-export.schema.json) (draft 2020-12).
Les tests unitaires valident l'export avec ce schéma et avec le validateur de l'extension ; le
test de bout en bout `tests/e2e/dashboard.spec.ts` télécharge l'export réel, le valide avec Ajv
en mode strict, efface tout, puis le réimporte. L'import fusionne : nouvelles entrées ajoutées,
entrées existantes mises à jour, résultat affiché (« 2 entrée(s) ajoutée(s), 0 mise(s) à jour. »).
