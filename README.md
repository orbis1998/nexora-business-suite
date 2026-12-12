# NEXORA

Plateforme de découverte, de réservation et de commande pour restaurants, hôtels, appartements meublés et salons. Le registre public ne contient que les établissements actifs et approuvés.

## Développement

```sh
npm install
cp .env.example .env.local
npm run db:apply
npm run dev
```

Renseigne `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` et `DATABASE_URL` dans `.env.local`. Ce fichier ne doit pas être commité.

`DATABASE_URL` sert uniquement à appliquer les migrations. L'application lit et écrit via la clé anon et les règles RLS.

## Vérification

```sh
npm test
```
