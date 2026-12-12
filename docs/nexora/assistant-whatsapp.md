# Activer l’assistant du WhatsApp central

Le service `nexora-openwa` écoute la seule session déjà liée. Conserver son identifiant et son volume `/data`. Il n’est pas nécessaire d’ajouter un domaine public ni de redéployer le worker.

1. Appliquer les migrations avec `npm run db:apply` depuis le dépôt.
2. Déployer le même commit sur `nexora-ai-engine` et `nexora-openwa`. Dans **Variables** de `nexora-ai-engine`, fixer `PORT=8788` et `HOST=::` si l’interface surcharge les valeurs Docker. Garder les deux clés OpenAI ainsi que `SUPABASE_URL`, `SUPABASE_ANON_KEY` et `NEXORA_INTERSERVICE_TOKEN`.
3. `nexora-openwa` utilise par défaut `http://nexora-ai-engine.railway.internal:8788` sur Railway. Si le service porte un autre nom, renseigner `NEXORA_AI_ENGINE_URL` avec son adresse privée et son port. Les deux services partagent le même `NEXORA_INTERSERVICE_TOKEN`. La licence et la clé service role restent dans les variables du conteneur OpenWA. `OPENWA_AI_CALLS_ENABLED=false` désactive le relais audio sans désactiver les messages.
4. Depuis **Admin → Assistant**, autoriser les réponses automatiques et enregistrer. Un plafond à zéro bloque l’assistant. Les conversations passées en mode humain restent manuelles.
5. Envoyer un nouveau message privé depuis un autre compte WhatsApp, puis appeler le numéro central. Vérifier la réponse sur ce téléphone. Le statut « Connecté » ne confirme que la liaison WhatsApp.

## Lire les logs de `nexora-openwa`

- **Démarrage** : `text-listener-ready` et `voice-listener-ready` annoncent les écouteurs. `assistant-storage-config-missing` indique une configuration Supabase incomplète ; `assistant-engine-config-missing` indique une URL interne ou un jeton manquant.
- **Connexion aux services** : `assistant-context enabled` confirme que le compte central autorise les réponses automatiques. Si le test de démarrage indique `/rest/v1/rpc/central_assistant_context HTTP 404`, vérifier le projet Supabase et la migration. `engine-status text=true voice=true catalog=true` confirme que le moteur est joignable et que ses variables sont présentes, pas que les clés OpenAI sont valides. Un `HTTP 401` sur `/whatsapp/status` indique un désaccord sur le jeton partagé ; un `HTTP 404` peut indiquer que le moteur n’a pas encore le nouveau commit. Si l’échec est réseau au démarrage, comparer avec les logs d’un nouvel essai après le démarrage des deux services.
- **Texte** : `text-received` confirme l’entrée d’un message privé. `text-accepted` confirme l’acceptation de la réponse par WhatsApp. `text-paused disabled-or-human` renvoie aux réglages de l’assistant, du compte ou de la conversation ; `daily-limit` indique que le plafond a été atteint. `text-workflow-failed` indique la route interne et le statut HTTP du blocage.
- **Appel audio** : `voice-incoming`, `voice-realtime-ready`, `voice-answer-requested`, puis `voice-active` distinguent la réception de l’appel, l’ouverture du relais OpenAI, la demande de décrochage et l’état réellement observé. `voice-accept-unavailable` donne le code OpenWA en cas de refus ; `license-status` aide à vérifier si la licence a été chargée. Tester l’audio sur le téléphone pour confirmer que le message d’accueil est audible.

Les réponses textuelles sont rendues à partir du registre actif et approuvé. Les prix proviennent des offres publiées de la fiche sélectionnée. L’assistant ne confirme ni ne crée de réservation ou de commande depuis ce canal. Le transport est marqué « accepté » si OpenWA renvoie un identifiant ; cela n’est pas une preuve de livraison. L’audio est transmis à OpenAI Realtime pendant l’appel et n’est pas enregistré par NEXORA.

## SDK et fonctions sous licence

NEXORA utilise le [SDK OpenWA](https://openwa.dev/docs/getting-started/custom-code) dans le conteneur de la session. Il reçoit le texte avec [`onMessage`](https://openwa.dev/docs/guides/receive-messages) et répond à `message.from` sans transformer un LID. Les [appels audio](https://openwa.dev/docs/guides/calls) utilisent `onIncomingCall` et les flux de `call.accept`. Le tableau de bord Neo fait partie d’[Easy API](https://openwa.dev/docs/getting-started/easy-api) et n’est pas requis pour ce déploiement.

Les liens ordinaires peuvent déjà être envoyés dans un texte. Les boutons (dont les liens présentés en CTA), les listes, les formulaires et les cartes sont des [messages interactifs](https://openwa.dev/docs/guides/interactive-messages) distincts, qui nécessitent [une licence active](https://openwa.dev/docs/licensing/licensed-features) pour le numéro central. Les ajouter et les tester après la validation du texte et de l’audio ; une sélection ou un formulaire ne doit jamais tenir lieu de confirmation de réservation.
