# Outils existants (phase 0)

Première vérification le 16/12/2026, complétée le 17/12/2026 (utilisateurs, licences, échanges
réseau, jeu de données ToS;DR). Les fiches du Chrome Web Store n'ont pas pu être ouvertes
directement (réseau de l'environnement de travail) : elles ont été lues dans des copies datées,
indiquées pour chaque outil. Aucune de ces extensions n'a été installée ni testée.

Grille : **A** = détection et résumé des CGU (y compris PDF) · **B** = gravité avec citations
exactes · **C** = choix protecteurs dans les consentements, sans validation automatique · **D** =
registre des autorisations · **E** = 100 % local.

## Comparaison

| Outil                                                 | A                                      | B                                                      | C                                                        | D   | E                                                     |
| ----------------------------------------------------- | -------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------- | --- | ----------------------------------------------------- |
| Terms of Service; Didn't Read                         | partiel (sites déjà notés, pas de PDF) | partiel (points notés, sans citation du texte affiché) | non                                                      | non | non (base de notes en ligne)                          |
| Consent-O-Matic                                       | non                                    | non                                                    | non : applique et valide les choix seul                  | non | oui, hors mise à jour des règles                      |
| I still don't care about cookies                      | non                                    | non                                                    | non : masque le bandeau ou accepte                       | non | non vérifié                                           |
| Ghostery                                              | non                                    | non                                                    | non : refuse en cliquant à votre place                   | non | non vérifié                                           |
| DuckDuckGo Search & Tracker Protection                | non                                    | non                                                    | non vérifié (bibliothèque de refus automatique présente) | non | non (recherche en ligne)                              |
| Privacy Badger                                        | non                                    | non                                                    | non (signaux d'opposition seulement)                     | non | oui pour l'apprentissage ; mises à jour non vérifiées |
| Safe Terms                                            | oui                                    | partiel                                                | non                                                      | non | oui par défaut (non vérifié)                          |
| Extensions de résumé par IA (T&C Risk Analyzer, etc.) | oui                                    | partiel                                                | non                                                      | non | non (texte envoyé à un service)                       |

## Détail par outil

**Terms of Service; Didn't Read** (ToS;DR)

- Ce qu'elle fait : affiche la note (classe A à E) donnée par la communauté ToS;DR au site visité,
  ses points clés au clic, et avertit à la première visite d'un site mal noté.
- Open source : oui, AGPL-3.0 ([tosdr/browser-extensions](https://github.com/tosdr/browser-extensions)).
- Dernière mise à jour : version 5.1.1 du 14/04/2025 (fiche, copie du 28/09/2026) ; dépôt
  modifié le 08/11/2026.
- Utilisateurs : 40 000 (fiche).
- Local ou serveur : les notes viennent de la base communautaire de ToS;DR, un service en ligne ;
  le texte de la page n'est pas analysé.
- Limites : seulement les sites déjà notés, notes rédigées à une date donnée, pas de citation du
  texte affiché, rien sur les consentements ni les autorisations.

**Consent-O-Matic** (université d'Aarhus)

- Ce qu'elle fait : reconnaît plus de 200 outils de consentement (CMP) et y applique
  automatiquement les préférences choisies à l'installation.
- Open source : oui, MIT ([cavi-au/Consent-O-Matic](https://github.com/cavi-au/Consent-O-Matic)).
- Dernière mise à jour : version 1.1.3 du 03/10/2024 (fiche, copie du 22/10/2026) ; dépôt
  modifié le 07/02/2026.
- Utilisateurs : 200 000 (fiche).
- Local ou serveur : local ; d'après son README, elle ne communique que pour télécharger ses
  listes de règles et pour un signalement volontaire de site.
- Limites : valide le bandeau à la place de la personne (CGU Lens s'interdit de le faire), CMP
  connues seulement, rien sur les CGU.

**I still don't care about cookies**

- Ce qu'elle fait : fait disparaître les bandeaux de cookies, le plus souvent en les masquant ;
  quand un site en a besoin, elle accepte la politique de cookies à la place de la personne
  (fiche). Version allégée de « I don't care about cookies ».
- Open source : oui, GPL-3.0
  ([OhMyGuus/I-Still-Dont-Care-About-Cookies](https://github.com/OhMyGuus/I-Still-Dont-Care-About-Cookies)).
- Dernière mise à jour : version 1.1.9 du 09/12/2025 (fiche, copie du 24/10/2026) ; dépôt
  modifié le 17/12/2026.
- Utilisateurs : 300 000 (fiche).
- Local ou serveur : non précisé sur la fiche.
- Limites : l'inverse d'un choix protecteur quand elle accepte ; rien sur les CGU ni les
  autorisations.

**Ghostery**

- Ce qu'elle fait : bloque publicités et traqueurs et, selon sa fiche, « Automatically remove
  intrusive cookie pop-ups and express dissent to online tracking ». Elle s'appuie sur la
  bibliothèque `@duckduckgo/autoconsent` (dépendance déclarée dans son `package.json`).
- Open source : oui, GPL-3.0 ([ghostery/ghostery-extension](https://github.com/ghostery/ghostery-extension)).
- Dernière mise à jour : version 10.6.9 du 21/10/2026 (fiche, copie du 25/10/2026) ; dépôt
  modifié le 16/12/2026.
- Utilisateurs : 2 000 000 (fiche).
- Local ou serveur : blocage dans le navigateur ; échanges avec ses serveurs non vérifiés.
- Limites : refuse en cliquant à la place de la personne, rien sur les CGU ni les autorisations.

**DuckDuckGo Search & Tracker Protection** (anciennement DuckDuckGo Privacy Essentials)

- Ce qu'elle fait : moteur de recherche DuckDuckGo par défaut, blocage des traqueurs, protection
  contre la plupart des cookies tiers, fonctions d'IA en option (fiche). La fiche ne parle pas des
  bandeaux de consentement, mais l'extension déclare `@duckduckgo/autoconsent` 19.0.0, la
  bibliothèque qui choisit automatiquement le refus dans les bandeaux connus ; son usage dans
  l'extension Chrome n'a pas été vérifié.
- Open source : oui, Apache-2.0
  ([duckduckgo/duckduckgo-privacy-extension](https://github.com/duckduckgo/duckduckgo-privacy-extension)).
- Dernière mise à jour : version 2026.10.6 du 08/10/2026 (fiche, copie du 24/10/2026).
- Utilisateurs : 4 000 000 (fiche).
- Local ou serveur : la recherche passe par DuckDuckGo ; le blocage se fait dans le navigateur.
- Limites : rien sur les CGU ni les autorisations.

**Privacy Badger** (EFF)

- Ce qu'elle fait : apprend à bloquer les traqueurs invisibles et envoie les signaux d'opposition
  Global Privacy Control et Do Not Track.
- Open source : oui, GPL-3.0 ou ultérieure, certaines parties sous double licence
  ([EFForg/privacybadger](https://github.com/EFForg/privacybadger)).
- Dernière mise à jour : version 2026.9.15.2 du 09/10/2026 (fiche lue le 17/12/2026).
- Utilisateurs : environ 1 000 000 (« 1M », fiche).
- Local ou serveur : l'apprentissage se fait dans le navigateur (fiche) ; ses téléchargements de
  mises à jour n'ont pas été vérifiés.
- Limites : ni CGU, ni bandeaux de consentement, ni registre.

**Safe Terms** et **extensions de résumé par IA** : relevés lors de la recherche du 16/12/2026
(Chrome Web Store et GitHub via la recherche web). Safe Terms détecte et note des CGU, avec une IA
externe en option ; licence et fonctionnement local non vérifiés. Les extensions de résumé par IA
(T&C Risk Analyzer, Privacy Policy Analyzer, Simpliterms…) envoient le texte à un service d'IA.

## Décision

Aucune extension vérifiée ne couvre A à E : on continue. CGU Lens apporte la combinaison de :

1. une analyse locale du texte affiché, PDF compris, avec des citations exactes vérifiables et un
   lien vers le passage (A, B, E) ;
2. des choix protecteurs pré-sélectionnés qui ne valident jamais seuls et restent annulables (C),
   là où Consent-O-Matic et Ghostery répondent au bandeau à votre place (DuckDuckGo embarque la
   même bibliothèque) et où I still don't care about cookies masque ou accepte ;
3. un registre local des autorisations accordées, avec export JSON (D).

## Jeu de données ToS;DR comme enrichissement facultatif

- Accès : API publique `https://api.tosdr.org` (par exemple `/search/v5`, `/service/v3`), avec
  des limites de débit par niveau ; aucune clé n'est mentionnée pour le niveau invité
  ([documentation](https://docs.tosdr.org/llms-full.txt), lue le 17/12/2026).
- Licence : la documentation ne fixe aucune licence pour la réutilisation des données de l'API.
  Les contributions sont publiées sous CC BY-SA 3.0 d'après les
  [conditions de contribution](https://docs.tosdr.org/site-policy/tosdr-terms/tosdr.org-terms-of-contribution) ;
  la page [À propos](https://edit.tosdr.org/about) dit seulement que les données sont « open to
  the public ».
- Décision : **non intégré**. CGU Lens n'appelle jamais ToS;DR. Une intégration future serait
  désactivée par défaut, activée explicitement par la personne, demanderait à ce moment-là la
  seule permission d'hôte `api.tosdr.org`, n'enverrait que le nom de domaine du site et
  citerait ToS;DR sous CC BY-SA 3.0, après confirmation écrite de la licence par l'équipe.

## Sources (consultées le 17/12/2026 sauf mention contraire)

- Fiches du Chrome Web Store (copies datées citées plus haut) :
  [ToS;DR](https://chromewebstore.google.com/detail/terms-of-service-didn%E2%80%99t-r/hjdoplcnndgiblooccencgcggcoihigg),
  [Consent-O-Matic](https://chromewebstore.google.com/detail/consent-o-matic/mdjildafknihdffpkfmmpnpoiajfjnjd),
  [I still don't care about cookies](https://chromewebstore.google.com/detail/i-still-dont-care-about-c/edibdbjcniadpccecjdfdjjppcpchdlm),
  [Ghostery](https://chromewebstore.google.com/detail/ghostery-adblocker-for-pr/mlomiejdfkolichcflejclcbmpeaniij),
  [DuckDuckGo](https://chromewebstore.google.com/detail/duckduckgo-search-tracker/bkdgflcldnnnapblkhphbgpggdiikppg),
  [Privacy Badger](https://chromewebstore.google.com/detail/privacy-badger/pkehgijcmpdhfbdbbnkijodmdjhbjlgp).
- Licences et activité : API de recherche GitHub (licence déclarée, date de dernier envoi) et
  fichiers `LICENSE`, `README.md` et `package.json` des dépôts cités.
- Bibliothèque [duckduckgo/autoconsent](https://github.com/duckduckgo/autoconsent) (MPL-2.0) :
  sélection automatique du refus ou de l'acceptation dans les bandeaux connus.
