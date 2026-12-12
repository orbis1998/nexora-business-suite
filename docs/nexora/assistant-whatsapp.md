# Activer l’assistant du WhatsApp central

Le service `nexora-openwa` écoute la seule session déjà liée. Conserver son identifiant et son volume `/data`. Il n’est pas nécessaire d’ajouter un domaine public ni de redéployer le worker.

1. Appliquer les migrations avec `npm run db:apply` depuis le dépôt.
2. Déployer le même commit sur `nexora-ai-engine` et `nexora-openwa`. Dans **Variables** de `nexora-ai-engine`, fixer `PORT=8788` et `HOST=::` si l’interface surcharge les valeurs Docker. Garder les deux clés OpenAI ainsi que `SUPABASE_URL`, `SUPABASE_ANON_KEY` et `NEXORA_INTERSERVICE_TOKEN`.
3. `nexora-openwa` utilise par défaut `http://nexora-ai-engine.railway.internal:8788` sur Railway. Si le service porte un autre nom, renseigner `NEXORA_AI_ENGINE_URL` avec son adresse privée et son port. Les deux services partagent le même `NEXORA_INTERSERVICE_TOKEN`. La licence et la clé service role restent dans les variables du conteneur OpenWA. `OPENWA_AI_CALLS_ENABLED=false` désactive le relais audio sans désactiver les messages.
4. Depuis **Admin → Assistant**, autoriser les réponses automatiques et enregistrer. Un plafond à zéro bloque l’assistant. Les conversations passées en mode humain restent manuelles.
5. Envoyer un nouveau message privé depuis un autre compte WhatsApp, puis appeler le numéro central. Vérifier la réponse sur ce téléphone. Le statut « Connecté » ne confirme que la liaison WhatsApp.

Les logs `openwa:text-listener-ready` et `openwa:voice-listener-ready` signalent la présence des écouteurs, pas la réception d’un message ou d’un appel. `openwa:voice-capability-unavailable` indique que le contrôle ou l’audio ne sont pas disponibles sur la session ; vérifier les capacités de la licence et du compte avant de modifier le réseau. `openwa:assistant-config-missing` indique qu’une variable est absente.

Les réponses textuelles sont rendues à partir du registre actif et approuvé. Les prix proviennent des offres publiées de la fiche sélectionnée. L’assistant ne confirme ni ne crée de réservation ou de commande depuis ce canal. Le transport est marqué « accepté » si OpenWA renvoie un identifiant ; cela n’est pas une preuve de livraison. L’audio est transmis à OpenAI Realtime pendant l’appel et n’est pas enregistré par NEXORA.
