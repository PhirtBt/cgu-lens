# CGU Lens

Extension Chrome (Manifest V3) qui repère les CGU, conditions d'utilisation et politiques de confidentialité d'un site, en résume les points dangereux avec des citations exactes, et tient un registre **local** de ce que vous avez autorisé.

> Aide à la lecture, pas un avis juridique.

État : en cours de développement. Voir `docs/` pour l'existant, la faisabilité et l'architecture.

## Principes

- Tout reste sur votre machine : aucune télémétrie, aucun envoi de données.
- L'analyse des CGU se fait en local, par règles et mots-clés.
- Le moteur ne valide jamais seul un consentement, une case « J'accepte » ou un achat.

## Développement

```bash
npm ci
npm run check   # lint, types, format, tests, build
```

Le build produit le dossier `dist/`, à charger via `chrome://extensions` (mode développeur, « Charger l'extension non empaquetée »).
