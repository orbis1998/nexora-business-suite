# NEXORA

- Ne jamais committer de secret. Les clés restent dans `.env.local` ou dans le coffre de l'hébergeur.
- Le schéma vit dans `supabase/migrations/` et s'applique avec `npm run db:apply`.
- `src/routeTree.gen.ts` est généré. Ne pas l'éditer à la main.
- L'assistant et la recherche ne lisent que les établissements actifs et approuvés enregistrés dans NEXORA.
- Les prix, menus, prestations et disponibilités viennent de la base. Aucune recherche web de repli.
- Les réservations et les totaux de commande sont validés par des fonctions SQL.
- Un paiement ne pourra être marqué payé qu'après une confirmation serveur du prestataire.
- La clé service et `DATABASE_URL` ne vont jamais dans le code navigateur.
