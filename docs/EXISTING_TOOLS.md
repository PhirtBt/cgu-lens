# Outils existants (vérifiés le 2026-12-16)

Grille : A = détection et résumé des CGU (y compris PDF) · B = gravité avec citations exactes · C = choix protecteurs dans les consentements, sans validation automatique · D = registre des autorisations · E = 100 % local.

| Outil                                                                                       | Ce qu'il fait                                                                         | Open source | Dernière mise à jour connue | A                               | B       | C                     | D   | E                                         |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ----------- | --------------------------- | ------------------------------- | ------- | --------------------- | --- | ----------------------------------------- |
| Terms of Service; Didn't Read                                                               | Affiche la note (A à E) de sites déjà évalués par la communauté, avec les points clés | Oui         | v5.1.1, avril 2025          | partiel (sites notés seulement) | partiel | non                   | non | oui côté extension, base de notes externe |
| Consent-O-Matic                                                                             | Répond automatiquement aux fenêtres de consentement selon des préférences             | Oui         | v1.1.3, octobre 2024        | non                             | non     | oui, mais clique seul | non | oui                                       |
| Safe Terms                                                                                  | Détecte et analyse des CGU, score de risque, IA externe optionnelle                   | non vérifié | non vérifié                 | oui                             | partiel | non                   | non | oui par défaut                            |
| Extensions de résumé par IA (T&C Risk Analyzer, Privacy Policy Analyzer, Simpliterms, etc.) | Envoient le texte à un service d'IA                                                   | variable    | variable                    | oui                             | partiel | non                   | non | non                                       |

## Conclusion

Aucune extension vérifiée ne couvre A à E. Le projet apporte la combinaison de :

1. une analyse locale avec citations exactes vérifiables et lien vers le passage ;
2. des choix protecteurs pré-sélectionnés qui ne valident jamais seuls et restent annulables ;
3. un registre local des autorisations accordées, avec export JSON.

Limites de cette vérification : fiches du Chrome Web Store et de GitHub lues via recherche web, sans installer ni tester les extensions concurrentes. Les chiffres d'utilisateurs et dates peuvent avoir changé.
