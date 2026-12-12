# Ligne WhatsApp centrale

Un seul numéro NEXORA est prévu pour OpenWA 5.15.1. Le téléphone d'un établissement reste une coordonnée dans `business_contacts`. Il n'ouvre pas de session et ne consomme pas de licence.

## Fait

- Migration `supabase/migrations/20261210190000_central_line.sql` appliquée : un compte `scope = central`, les anciens comptes par établissement passent en `retired`, centre de conversations, clients, réglages de l'assistant, réponses rapides, bac à sable. Sans session admin, `central_whatsapp_status` répond « Accès refusé ». Les nouvelles tables ne sont pas lisibles par `anon` ni `authenticated`, et la colonne du QR non plus.
- Le bac à sable cherche uniquement les établissements actifs et approuvés. La réponse commence par `TEST / SANDBOX`. `transport_state` reste vide, donc l'écran affiche « Non transmis ».
- Les pages `/admin`, `/admin/conversations`, `/admin/clients`, `/admin/assistant`, `/admin/whatsapp` et `/dashboard/whatsapp`.
- Le contrat `pendingWhatsappProvider` refuse l'envoi et ne fournit pas de QR. `GET /session` du service OpenWA renvoie « Non connecté » ou « En attente de configuration ».
- Le moteur `services/nexora-ai-engine` appelle le SDK OpenAI seulement si `OPENAI_API_KEY` est présente dans le processus. Sans clé, la réponse est « L'intégration IA est en attente de configuration. »

## Vérifié

- `npx tsc --noEmit` termine sans erreur.
- 26 tests passent, dont le refus d'envoi tant qu'OpenWA n'est pas démarré et l'attente de clé OpenAI.
- `GET /health` des services ne contient pas de QR. `GET /qr` authentifié répond 404. `GET /session` répond « En attente de configuration » avec `qr` vide.
- `POST /events` sans clé répond « L'intégration IA est en attente de configuration. » Aucun appel OpenAI n'est parti.
- Les routes `/admin`, `/admin/conversations`, `/admin/clients`, `/admin/assistant`, `/admin/whatsapp` et `/dashboard/whatsapp` répondent HTTP 200. Sans session, l'écran affiche l'ouverture du tableau de bord.

## Pas encore fait

- Aucun QR scanné, aucun message WhatsApp envoyé ou reçu, aucune liste interactive, aucun carrousel.
- Aucun appel OpenAI réel tant que la clé n'est pas posée sur le serveur.
- Redis, le worker et Railway ne sont pas démarrés.
- Le binaire ffmpeg n'a pas été installé. La compilation du service OpenWA échoue encore sur `typed-query-selector`, dans ses propres déclarations.
- Une réservation n'est confirmée qu'après validation SQL. Le statut par défaut reste en attente.
