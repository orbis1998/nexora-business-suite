# Phase A — architecture OpenWA

OpenWA 5.15.1 reste le connecteur WhatsApp. Cette phase prépare les services et la base. Elle ne connecte pas encore un téléphone.

## Ce qui existe déjà et qui est conservé

L'application React (TanStack Start) reste le tableau de bord. Supabase reste la source des établissements, menus, chambres, logements, prestations et réservations. Les fonctions déjà en place (`create_table_reservation`, commandes, séjours, rendez-vous) exigent un membre connecté. Elles ne sont pas ouvertes aux clients WhatsApp.

## Services

Un processus OpenWA porte un seul numéro. Le navigateur ne lance pas WhatsApp.

- `services/nexora-openwa-service` — santé sur `/health`, QR seulement sur `/qr` avec le jeton interservices. Répond `QR non disponible` tant que `create()` n'est pas lancé.
- `services/nexora-ai-engine` — reçoit `/events` avec le même jeton. OpenAI n'est pas appelé.
- `services/nexora-worker` — reçoit `/jobs` avec le même jeton. Redis et BullMQ ne tournent pas.

Les fichiers `railway.toml` décrivent le démarrage et le health check. Le volume `/data` et Redis se créent dans Railway au moment du déploiement. Aucun déploiement n'a été lancé.

## Données

La migration `supabase/migrations/20261210143000_whatsapp.sql` ajoute les tables WhatsApp, conversations, journaux IA, messages interactifs et files de notification. Le QR n'est pas lisible par une colonne publique : seul un membre le reçoit, et seulement s'il n'est pas expiré. La clé de licence n'est pas stockée. Les écritures de réservation du canal WhatsApp sont des fonctions séparées, réservées au rôle `service_role`, et créent une demande `pending`.

## Vérifié le 10 décembre 2026

- Migration appliquée. Les 12 tables sont présentes. Le rôle `authenticated` n'a aucun droit sur `qr_text` ni sur une colonne de licence.
- `npx tsc --noEmit` se termine sans erreur.
- Vitest : 5 fichiers, 23 tests, tous réussis.
- `nexora-openwa` sur `127.0.0.1:8797` : `GET /health` répond 200 avec `openwa: 5.15.1` et sans QR. `GET /qr` sans jeton répond 401. Avec le jeton, la réponse est 404 « QR non disponible ».
- `nexora-ai-engine` : `/health` 200. `POST /events` sans jeton 401, avec jeton 501. OpenAI n'est pas appelé.
- `nexora-worker` : `/health` 200. Redis n'est pas démarré.
- `http://127.0.0.1:5173/dashboard/whatsapp` répond 200. Sans session, la page affiche « Ouverture du tableau de bord… ». Le formulaire connecté n'a pas été parcouru.

## Paquet installé

`@open-wa/wa-automate@5.15.1` et `@open-wa/integration-webhook@5.15.1` sont installés dans `services/nexora-openwa-service`. `create(options?)` est exporté. Les champs `sessionId`, `sessionDataPath`, `headless`, `qrLogSkip`, `deleteSessionDataOnLogout`, `skipSessionSave` et `licenseKey` existent dans le schéma 5.15.1. Les scripts d'installation ont été ignorés : le binaire ffmpeg n'a pas été téléchargé. Le typage complet du service échoue sur `typed-query-selector`, une déclaration que TypeScript 5.8 du projet ne peut pas analyser. Aucune session WhatsApp n'a été lancée.

## Pas encore fait

Aucun QR n'a été scanné. Aucun message WhatsApp n'a été envoyé ni reçu. La liste interactive, le carrousel, OpenAI et la recherche réelle du catalogue sur un téléphone ne sont pas testés. Ces étapes demandent le numéro d'essai, la clé de licence OpenWA de ce numéro (Insiders ou supérieur pour les messages interactifs), une clé OpenAI, et le volume Railway.
