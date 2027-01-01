# IBX AI Memory & Agent Engine 2.0 — Pilote Cloudflare du 1er janvier 2027

> État historique avant activation. Voir [la transition](TRANSITION.md) pour les règles actuelles du pilote sur Vercel Production.

## Portée

Le compte unique authentifié par Wrangler correspond au compte R2 configuré sur le serveur IBXpress. Le code Worker existait dans le dépôt. Aucun script n’était déployé sur ce compte lors de l’inventaire. Le pilote réutilise ce code sous le nom ibx-ai-memory. Seuls deux UUID synthétiques sont autorisés. Aucune création de compte Supabase, aucune migration Supabase, aucune reprise de conversations réelles. DeepSeek reste le fournisseur conversationnel. Aucun abonnement souscrit.

| Ressource | Contrôle effectué |
|---|---|
| DB | ibx-ai-memory, ID d0362bec-5a17-4efe-8b4a-0cc5a9aa2473. Migrations 0001_memory.sql puis 0002_semantic.sql appliquées localement puis à distance. Ordre confirmé dans d1_migrations. |
| D1 | facts, threads, turns, passages FTS5, usage, trash, sources. Index expired, ranked, timeline, pending, fact_vectors. Déclencheurs index_turn, forget_turn, purge_source. Aucune fonction SQL personnalisée prévue dans les migrations. |
| VAULT | ibxpress-private, accès public r2.dev désactivé et aucun domaine personnalisé observé. Opérations applicatives limitées à ibx-ai-private/ et aux UUID validés. Le binding R2 lui-même porte sur le bucket entier. Le contrôle du préfixe est assuré par vault.mjs. |
| INDEX | ibx-ai-passages, 1 024 dimensions, cosinus. Un espace de noms par propriétaire. |
| AI | @cf/baai/bge-m3, vecteurs de 1 024 valeurs observés. |
| Secret | SERVER_KEY généré avec 48 octets aléatoires, enregistré dans Workers Secrets. Copie chiffrée par Windows DPAPI sous le profil local IBXpress, hors dépôt. |

## Résultats

- Tests locaux reproductibles depuis la racine avec `node --test scripts/verify-ibx-vault.mjs` et `node --import tsx scripts/verify-ibx-memory.mjs`. Traversée de dossiers, séparateurs, encodage, clé étrangère, pagination et file de suppression invalide contrôlés sans envoyer de requête hors périmètre. Simulation de 70 messages, panne, reprise, rejeu, oubli, quotas et indexation différée.
- Wrangler local, HTTP sur boucle locale. Sans clé, mauvaise clé et compte non autorisé ont renvoyé 403. Le compte pilote avec la bonne clé a reçu 200.
- Exécution du gestionnaire du Worker dans Node avec adaptateurs vers D1, R2, Workers AI et Vectorize distants. Les lots SQL de cet essai passent par des requêtes successives. Cet essai ne mesure ni l’atomicité des lots Cloudflare ni le temps CPU du Worker distant.
- Deux propriétaires fictifs, mêmes identifiants de fil et de message, souvenirs et contenus distincts. Lectures isolées, vérification croisée refusée, deux archives relues après retrait du corps de D1, recherche FTS5 avec IA indisponible, suppression vérifiée. Quota de requêtes abaissé à zéro pour une seule invocation, réponse 429. Aucun changement du plafond global.
- Vectorize a accepté deux vecteurs de contrôle. Après propagation, la requête « achat automobile à batterie » a retrouvé le passage sur une voiture électrique avec un score de 0,65246 dans chaque espace, uniquement pour son propriétaire. Une mutation acceptée ne garantit pas un résultat immédiat.
- Premier essai de rappel intégré trop tôt, sans résultat. Après attente de la mutation, le gestionnaire a rendu un passage au propriétaire A et zéro à B pour la même requête. Le test de recherche classique a aussi réussi. Le Worker ne conserve plus les résultats vides en cache.
- Déploiement sans vecteurs confirmé sur la version 4c8d008f-d4d4-47fd-964e-01bc6847a176. Après les tests, VECTORS activé sur la version bd7072a5-20d5-41b4-9c41-be09d91f93c2 du pilote isolé. Le modèle de configuration versionné reste fermé par défaut.
- Contrôle final D1 sans messages, fils, passages, faits, sources ni suppressions en attente. Les compteurs techniques restent en place. Les six préfixes R2 des scénarios sont vides. Vectorize confirme zéro vecteur après traitement de la suppression. L’API Cloudflare confirme que la dernière version est active à 100 %, avec SERVER_KEY de type secret, les deux seuls UUID attendus et les deux options de publication désactivées.

## Connexion et exploitation

Aucune route, URL de prévisualisation ni tâche planifiée active. Cloudflare a refusé la configuration du cron en l’absence de sous-domaine workers.dev (10063). La validation automatique a refusé la création de ibxpress.workers.dev, durable et partagée par le compte. Le second déploiement sans section triggers a réussi. Les écritures déclenchent le traitement immédiat de la file, mais une panne sans nouvelle écriture peut laisser des éléments en attente.

Les fichiers cloudflare/ibx-ai/wrangler.local.toml et cloudflare/ibx-ai/.env.vercel.preview sont exclus de Git. IBX_MEMORY_USERS reprend uniquement les deux UUID fictifs, IBX_MEMORY_URL et IBX_MEMORY_KEY restent vides. La clé n'est pas inscrite dans le fichier. Le serveur modifié localement ignore le joker et le Worker vérifie sa propre liste.

1. Aucun besoin de reconnecter Wrangler actuellement. Si la session expire, utiliser `npx wrangler login` puis `npx wrangler whoami` dans cloudflare/ibx-ai et vérifier le compte IBXpress.
2. Après décision explicite sur le sous-domaine, vérifier la disponibilité du nom dans Cloudflare, Workers & Pages, puis activer uniquement l’URL du Worker de test et le cron de reprise. Contrôler les réponses HTTP distantes sans clé, avec mauvaise clé, avec un UUID inconnu et avec chaque UUID autorisé. Vérifier les reprises et les quotas sous les limites du runtime distant.
3. Vercel reste inchangé. Pour une étape ultérieure autorisée, exécuter `npx vercel login` à la racine web, approuver dans le navigateur puis vérifier avec `npx vercel whoami`. Sélectionner exclusivement Preview pour les trois variables serveur et utiliser une injection sécurisée de la valeur de SERVER_KEY pour IBX_MEMORY_KEY. Android Preview appelle actuellement le domaine de production. Prévoir un client de test dirigé vers une URL Preview pour la recette, sans activer la mémoire en production.
