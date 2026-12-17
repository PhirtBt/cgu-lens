# Évaluation de l’analyseur (précision / rappel)

Catalogue de règles : 1.1.0. Fichier généré par `npm run eval` — ne pas éditer à la main.

Méthode : chaque phrase étiquetée (tests/fixtures/labeled) est analysée seule ; un point est un couple
(phrase, règle). Le jeu **dev** a servi à ajuster les règles ; le jeu **test** a été étiqueté avant
toute exécution des règles sur ces phrases et n’a pas servi à les ajuster. Les étiquettes sont le
jugement d’une seule personne : elles comportent une part de subjectivité.

## Lecture honnête des chiffres

- Les chiffres du jeu **dev** sont optimistes par construction : les règles ont été corrigées en
  regardant ses erreurs.
- Le jeu **test** est la seule estimation de la performance réelle. Les règles n’ont pas été
  ajustées sur ses erreurs, publiées ci-dessous uniquement par transparence. Toute correction
  future guidée par ces erreurs devra s’accompagner d’un nouveau jeu test étiqueté à l’aveugle.
- Mesure de départ (16/12/2026, avant tout réglage) : dev P 75,9 % / R 53,7 % ; test P 73,7 % /
  R 50,0 %. Après réglage sur dev, le score test est inchangé : les corrections ont visé des
  formulations précises qui ne se retrouvent pas dans le jeu test. En pratique, l’analyseur rate
  environ un point sur deux formulé autrement que dans le catalogue : c’est une aide à la lecture,
  pas une garantie d’exhaustivité.

## Résultats

| Jeu | Phrases | Points attendus | VP | FP | FN | Précision | Rappel | F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| dev | 145 | 40 | 39 | 2 | 1 | 95.1 % | 97.5 % | 96.3 % |
| test | 142 | 28 | 14 | 5 | 14 | 73.7 % | 50.0 % | 59.6 % |

## Détail par règle — jeu dev

| Règle | VP | FP | FN |
| --- | ---: | ---: | ---: |
| content-license-broad | 1 | 0 | 0 |
| data-sale-sharing | 1 | 0 | 0 |
| cross-site-tracking | 4 | 1 | 1 |
| ai-training | 2 | 0 | 0 |
| mandatory-arbitration | 4 | 0 | 0 |
| unilateral-change | 1 | 1 | 0 |
| auto-renewal | 3 | 0 | 0 |
| transfer-outside-eu | 5 | 0 | 0 |
| liability-limitation | 5 | 0 | 0 |
| termination-discretion | 3 | 0 | 0 |
| partner-sharing | 2 | 0 | 0 |
| foreign-law | 1 | 0 | 0 |
| no-data-sale | 3 | 0 | 0 |
| deletion-right | 3 | 0 | 0 |
| no-sharing | 1 | 0 | 0 |

### Erreurs (3)

- `dev-020` attendu [cross-site-tracking] / obtenu [] — « If you are visiting one of our sites from the EU, then we do not set, or allow our ad partners to set, cookies that are used to show you targeted ads before you click to accept. »
- `dev-022` attendu [] / obtenu [cross-site-tracking] — « For more details on your choices regarding use of your web browsing activity for interest-based advertising visit youronlinechoices.eu (EU based) or optout.aboutads.info (US based)… »
- `dev-051` attendu [] / obtenu [unilateral-change] — « We reserve the right, at our sole discretion, to amend these Terms of Service at any time and will update these Terms of Service in the event of any such amendments. »

## Détail par règle — jeu test

| Règle | VP | FP | FN |
| --- | ---: | ---: | ---: |
| content-license-broad | 0 | 0 | 2 |
| data-sale-sharing | 1 | 0 | 0 |
| cross-site-tracking | 3 | 0 | 1 |
| ai-training | 1 | 1 | 0 |
| mandatory-arbitration | 0 | 0 | 1 |
| class-action-waiver | 1 | 0 | 3 |
| unilateral-change | 0 | 1 | 0 |
| auto-renewal | 2 | 1 | 1 |
| transfer-outside-eu | 1 | 1 | 2 |
| liability-limitation | 2 | 1 | 1 |
| termination-discretion | 0 | 0 | 1 |
| partner-sharing | 2 | 0 | 0 |
| deletion-right | 1 | 0 | 2 |

### Erreurs (18)

- `test-012` attendu [cross-site-tracking, data-sale-sharing, deletion-right] / obtenu [data-sale-sharing] — « In your settings, select 'Delete your data and account' and follow the instructions. * Opt out of ‘targeted advertising’, ‘sharing’ or ‘sale’: As explained above some of our activi… »
- `test-020` attendu [transfer-outside-eu] / obtenu [] — « Just as you use X to seamlessly participate in global conversations with people in countries all over the world, X must move information across borders and to different countries a… »
- `test-025` attendu [] / obtenu [ai-training] — « Here are some ways in which Pinterest uses your information in order to improve its products and services, including to offer new features: * As part of improving the existing sear… »
- `test-031` attendu [class-action-waiver] / obtenu [] — « The arbitrator shall have no authority to consolidate claims or to preside over any form of class, collective, or representative proceeding. »
- `test-033` attendu [mandatory-arbitration] / obtenu [] — « Except as required by law, the arbitration shall be confidential and neither a party nor the arbitrator may disclose the existence, content, or results of any arbitration hereunder… »
- `test-038` attendu [class-action-waiver] / obtenu [] — « The parties agree that any arbitration shall be conducted on an individual basis only, and not as a class, collective, or representative action. »
- `test-045` attendu [] / obtenu [unilateral-change] — « To the fullest extent permitted by applicable law, Twitch reserves the right to remove, screen, or otherwise moderate any User Content posted or stored on the Twitch Services at an… »
- `test-049` attendu [] / obtenu [auto-renewal] — « To allow you to make a payment or send money using X features or services, including through an intermediary, we may receive information about your transaction such as when it was … »
- `test-052` attendu [auto-renewal] / obtenu [] — « To avoid future charges, cancel before the renewal date. »
- `test-057` attendu [content-license-broad] / obtenu [] — « You retain ownership and rights to any of your Content you post or share, and you provide us with a broad, royalty-free license to make your Content available to the rest of the wo… »
- `test-065` attendu [transfer-outside-eu] / obtenu [] — « Tumblr's servers and operations are, however, located in the United States, and Tumblr's policies and procedures are based on United States law. »
- `test-073` attendu [] / obtenu [liability-limitation] — « Some jurisdictions may not allow the exclusion of certain warranties or the exclusion/limitation of liability as set forth in Section 13 and 15, so the limitations above may not ap… »
- `test-075` attendu [liability-limitation] / obtenu [] — « Reddit isn’t liable for damages that result from a non-material breach of any other applicable duty of care. »
- `test-083` attendu [termination-discretion] / obtenu [] — « Either party may terminate this Agreement at any time by notifying the other party. »
- `test-090` attendu [class-action-waiver] / obtenu [] — « TO THE EXTENT PERMITTED BY LAW, YOU ALSO WAIVE THE RIGHT TO PARTICIPATE AS A PLAINTIFF OR CLASS MEMBER IN ANY PURPORTED CLASS ACTION, COLLECTIVE ACTION, OR REPRESENTATIVE ACTION PR… »
- `test-108` attendu [deletion-right] / obtenu [] — « Users in the EEA, Switzerland, and UK have the right to request access to, rectification of, or erasure of their personal data; to data portability in certain circumstances; to req… »
- `test-109` attendu [content-license-broad] / obtenu [] — « Note also that this license to your User Content continues even if you stop using the Services, primarily because of the social nature of Content shared through Tumblr’s Services -… »
- `test-133` attendu [] / obtenu [transfer-outside-eu] — « International Data Transfers ---------------------------- »
