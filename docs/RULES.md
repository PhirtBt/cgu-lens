# Catalogue de règles (version 1.0.1)

Le moteur par défaut, entièrement local, applique ce catalogue versionné (`src/analyzer/rules.ts`,
constante `CATALOG_VERSION`). Chaque point affiché cite une phrase du texte analysé, telle quelle :
la citation est toujours `texte.slice(début, fin)`, jamais un texte reformulé, ce que vérifient les
tests (`tests/unit/analyzer`) et le panneau lui-même avant affichage.

Fonctionnement d'une règle :

- motifs en français et en anglais, regroupés par ensembles (tous les éléments requis d'un ensemble
  doivent apparaître dans la phrase) ;
- **négation** : « annulée si niée » signifie qu'une négation devant le motif (« nous ne vendons
  pas vos données ») annule le point, et peut produire le point vert correspondant ; « négation sans
  effet » signifie que la négation fait partie de la clause (« vous ne pourrez pas agir en
  groupe ») ;
- signaux contraires (une exception explicite dans la phrase ou la suivante annule le point),
  suppression par une règle plus précise sur la même phrase, et règles ignorées quand la phrase
  interdit quelque chose à l'utilisateur (« vous vous engagez à ne pas revendre… ») ;
- au plus 20 passages cités par règle ; les suivants ne sont pas affichés mais restent comptés
  dans « Ce que vous acceptez sans le lire » ;
- une citation trop longue (plus de 320 caractères) est réduite à la portion de phrase autour du
  motif, toujours recopiée telle quelle ;
- une phrase s'arrête sur `.`, `!`, `?` ou `;` suivis d'une majuscule, d'un chiffre ou d'une
  énumération en minuscule (« b. », « (c) », « iv) ») ; jamais après une abréviation courante ni
  d'un bloc à l'autre. Dans un texte brut (fichier `.txt` ou `.md` affiché par Chrome), chaque
  paragraphe, élément de liste et titre Markdown forme son propre bloc.

Mesure de la qualité (précision, rappel) : `docs/EVALUATION.md`. Sur le jeu test étiqueté à
l'aveugle, l'analyseur trouve environ un point sur deux : c'est une aide à la lecture, pas une
liste exhaustive. Le test `tests/unit/analyzer/rules-doc.test.ts` vérifie que ce document liste
exactement les règles du catalogue.

## Points à risque (rouge)

| Identifiant             | Libellé                               | Explication affichée                                                                                                                   | Négation                                     |
| ----------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `content-license-broad` | Licence très large sur vos contenus   | Vous accordez au service des droits étendus (mondiaux, perpétuels, cessibles ou sous-licenciables) sur ce que vous publiez ou envoyez. | annulée si niée                              |
| `data-sale-sharing`     | Revente ou partage de vos données     | Le texte prévoit de vendre vos données ou de les transmettre à des tiers pour leurs propres usages (publicité, marketing).             | annulée si niée (devient `no-data-sale`)     |
| `cross-site-tracking`   | Suivi publicitaire sur d’autres sites | Vos activités peuvent être suivies sur d’autres sites, applications ou appareils pour vous montrer de la publicité ciblée.             | annulée si niée (devient `no-ad-tracking`)   |
| `ai-training`           | Entraînement d’IA sur vos contenus    | Vos contenus ou données peuvent servir à entraîner ou améliorer des modèles d’intelligence artificielle.                               | annulée si niée (devient `no-ai-training`)   |
| `mandatory-arbitration` | Arbitrage obligatoire                 | Les litiges doivent passer par un arbitrage privé au lieu d’un tribunal, ce qui limite vos recours.                                    | négation sans effet                          |
| `class-action-waiver`   | Renonciation aux actions collectives  | Vous renoncez à agir en justice avec d’autres utilisateurs (action de groupe) : chacun doit agir seul.                                 | négation sans effet                          |
| `unilateral-change`     | Modification unilatérale sans préavis | Le service peut changer ces conditions quand il le veut, sans vous prévenir à l’avance.                                                | annulée si niée                              |
| `auto-renewal`          | Reconduction automatique              | L’abonnement ou le contrat se renouvelle tout seul et continue d’être facturé tant que vous ne le résiliez pas.                        | annulée si niée                              |
| `unlimited-retention`   | Conservation illimitée des données    | Vos données peuvent être gardées sans limite de durée, ou même après la suppression de votre compte.                                   | annulée si niée                              |
| `transfer-outside-eu`   | Transfert de données hors de l’UE     | Vos données peuvent être envoyées dans des pays hors de l’Union européenne, où la protection peut être moindre.                        | annulée si niée (devient `data-stays-in-eu`) |

## Points à surveiller (orange)

| Identifiant              | Libellé                                | Explication affichée                                                                                                           | Négation                               |
| ------------------------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| `liability-limitation`   | Responsabilité limitée ou exclue       | Le service limite ou exclut sa responsabilité en cas de problème, de perte de données ou de dommage.                           | négation sans effet                    |
| `termination-discretion` | Résiliation à la discrétion du service | Le service peut suspendre ou fermer votre compte quand il le décide, parfois sans motif ni préavis.                            | négation sans effet                    |
| `partner-sharing`        | Partage avec des « partenaires »       | Vos données peuvent être partagées avec des partenaires, filiales ou tiers dont la liste n’est pas toujours précisée.          | annulée si niée (devient `no-sharing`) |
| `foreign-law`            | Droit ou tribunal étranger             | En cas de litige, c’est un droit étranger ou un tribunal à l’étranger qui s’applique, ce qui rend vos recours plus difficiles. | négation sans effet                    |

## Points favorables (vert)

| Identifiant            | Libellé                                  | Explication affichée                                                                                | Négation            |
| ---------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------- |
| `no-data-sale`         | Engagement à ne pas vendre vos données   | Le texte affirme explicitement que vos données ne sont pas vendues.                                 | négation sans effet |
| `deletion-right`       | Droit de suppression de vos données      | Le texte indique que vous pouvez demander la suppression de vos données ou de votre compte.         | annulée si niée     |
| `notice-before-change` | Préavis avant modification               | Le texte s’engage à vous prévenir à l’avance avant de modifier les conditions.                      | annulée si niée     |
| `no-ai-training`       | Pas d’entraînement d’IA sur vos contenus | Le texte affirme explicitement que vos contenus ne servent pas à entraîner des IA.                  | négation sans effet |
| `no-sharing`           | Pas de partage avec des tiers            | Le texte affirme explicitement que vos données ne sont pas partagées avec des tiers ou partenaires. | négation sans effet |
| `no-ad-tracking`       | Pas de traceurs publicitaires            | Le texte affirme explicitement ne pas utiliser de traceurs ou cookies publicitaires.                | négation sans effet |
| `data-stays-in-eu`     | Données conservées dans l’UE             | Le texte affirme explicitement que vos données restent dans l’Union européenne.                     | annulée si niée     |

## Historique

| Version | Date       | Changement                                                                                                                                                                                                                                                                |
| ------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.0.1   | 17/12/2026 | `cross-site-tracking` ne se déclenche plus sur « cross-site request forgery » ni « cross-site scripting » (attaques dont le texte explique se protéger). Faux positif vu sur la politique de confidentialité de hex.pm lors des essais sur sites réels ; cas réel ajouté. |
| 1.0.0   | 16/12/2026 | Première version : 10 points rouges, 4 orange, 7 verts.                                                                                                                                                                                                                   |

## Changer le catalogue

Toute modification de règle doit : incrémenter `CATALOG_VERSION`, ajouter des cas réels sourcés
(`tests/fixtures/labeled/rule-cases.json`), régénérer `docs/EVALUATION.md` (`npm run eval`) et
mettre à jour ce tableau.
