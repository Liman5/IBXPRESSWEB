# IBX AI · Activer la mémoire privée par étapes

La conversation habituelle, la sélection de clients, les archives et les simulations utilisent le serveur existant. Aucun abonnement Cloudflare supplémentaire n'est nécessaire pour conserver ce fonctionnement. Ne pas inscrire de compte tant que les ressources privées et les contrôles ci-dessous ne sont pas validés.

## 1 · Inventaire et sauvegarde

1. Dans Cloudflare, sélectionner le compte propriétaire de la marketplace. Inventorier D1, R2, Workers et Vectorize. Le pilote utilise les ressources existantes du compte IBXpress. Ne modifier aucun bucket produit. Utiliser un compte ou espace de test isolé pour la première validation.
2. Dans Supabase, sauvegarder les tables ibx_ai_conversations, ibx_ai_messages, ibx_ai_preferences, ibx_ai_actions, les autorisations et les crédits avec les politiques et fonctions. Contrôler une restauration sur clone. Les objets utilisés par cette version ont répondu en lecture seule, notamment les colonnes des migrations 119 et 143. Les objets smart_versions, ibx_preview_flags et smart_testers sont aussi visibles. Cela ne certifie pas le numéro de dernière migration. Aucune nouvelle migration Supabase dans cette livraison. Ne relancer aucune migration commerciale.
3. Pour la configuration ponctuelle, utiliser un jeton de déploiement limité au compte de test avec édition D1, Workers Scripts et R2 Storage selon les ressources à créer. Ajouter Vectorize et Workers AI uniquement pour la variante sémantique. Préférer la création depuis le tableau de bord pour retirer les droits de création ensuite. Le Worker utilise les bindings Cloudflare. Aucune clé R2, Supabase ou DeepSeek ne doit être copiée dans le Worker. Ne jamais ajouter de jeton à Git. Les secrets de déploiement sont CLOUDFLARE_API_TOKEN (jeton dédié dans Mon profil / API Tokens) et CLOUDFLARE_ACCOUNT_ID (identifiant du compte). Ne pas réutiliser une clé S3 ni élargir les droits du jeton R2 existant.

## 2 · Base et bucket

Depuis cloudflare/ibx-ai, utiliser Wrangler et une copie privée de wrangler.toml. Placer la copie dans ce dossier sous le nom wrangler.local.toml et l'exclure de Git. Si les ressources existent, vérifier leur propriétaire, leur contenu et leur confidentialité avant toute réutilisation.

```sh
npx wrangler whoami
npx wrangler d1 list
npx wrangler r2 bucket info ibxpress-private
```

Copier le database_id renvoyé par D1 dans la copie locale. Le binding DB pointe sur ibx-ai-memory et VAULT sur ibxpress-private. Le binding est au niveau du bucket partagé. Toutes les opérations passent par vault.mjs et se limitent à ibx-ai-private/<propriétaire>/<fil>/<message>.txt avec trois UUID canoniques. Une clé historique ou invalide est refusée. Ne jamais donner au client un accès direct au binding. Vérifier que le bucket est privé, sans domaine personnalisé, sans r2.dev public et sans règle de suppression automatique. Ne pas réutiliser le bucket CDN. Ne pas confirmer une demande de souscription. Si R2 est indisponible, laisser le pilote fermé.

```sh
npx wrangler d1 migrations list ibx-ai-memory --config wrangler.local.toml
npx wrangler d1 migrations apply ibx-ai-memory --local --config wrangler.local.toml
npx wrangler d1 migrations apply ibx-ai-memory --remote --config wrangler.local.toml
npx wrangler d1 execute ibx-ai-memory --remote --config wrangler.local.toml --command "SELECT name FROM sqlite_master WHERE type='table'"
```

Appliquer dans cet ordre [0001_memory.sql](../../cloudflare/ibx-ai/migrations/0001_memory.sql) puis [0002_semantic.sql](../../cloudflare/ibx-ai/migrations/0002_semantic.sql), même lorsque VECTORS est désactivé. Contrôler facts, threads, turns, passages, trash et usage. Les tables techniques FTS5 sont attendues. Vérifier les plafonds dans le fichier de configuration. Chaque mutation déclenche un traitement de la file. La reprise périodique nécessite un cron configuré séparément. Le pilote actif utilise workers_dev et le cron */15 * * * * dans wrangler.local.toml.

## 3 · Recherche sémantique optionnelle

Commencer avec VECTORS = "off". La recherche classique utilise alors la base applicative et FTS5. Pour le pilote sémantique, vérifier les quotas restants de tout le compte et la disponibilité de @cf/baai/bge-m3. Tester une phrase fictive et vérifier une sortie de 1 024 composantes avant activation.

```sh
npx wrangler vectorize get ibx-ai-passages --json
```

Vérifier les bindings [ai] et [[vectorize]] dans la copie locale. AI est le binding Workers AI, INDEX celui de Vectorize. Mettre VECTORS à "on" seulement après validation. Un changement de dimension nécessiterait un autre index. Les souvenirs explicites et au plus un passage utilisateur marqué important ou lié à une décision par lot de synchronisation sont vectorisés. Les archives sont recherchées par mots et groupes de synonymes. Sans index, les souvenirs restent lisibles. Conserver le binding de l'index pendant les suppressions, même après désactivation des nouvelles recherches.

## 4 · Worker et Vercel

Générer un secret aléatoire unique dans le gestionnaire de secrets. Le Worker refuse les requêtes sans SERVER_KEY. Déployer d'abord en environnement isolé et vérifier qu'une requête non authentifiée renvoie 403.

```sh
npx wrangler deploy --config wrangler.local.toml
npx wrangler secret put SERVER_KEY --config wrangler.local.toml
```

Utiliser le projet existant ibxpressweb et uniquement Vercel Production, domaine auquel se connecte Android Preview. Injecter IBX_MEMORY_KEY comme variable sensible côté serveur. La liste des UUID doit être identique dans Wrangler et Vercel. Le fichier de préparation Preview est historique et ne doit pas être importé.

| Variable | Origine et usage |
|---|---|
| IBX_MEMORY_URL | URL HTTPS du Worker déployé, dans Workers / Domains & Routes |
| IBX_MEMORY_KEY | Même valeur confidentielle que SERVER_KEY. Serveur uniquement |
| IBX_MEMORY_USERS | UUID Supabase des comptes pilotes consentants, séparés par des virgules sans espace. Laisser vide pour fermer les nouvelles synchronisations |
| IBX_AI_DEEPSEEK_MODEL, DEEPSEEK_API_KEY | Conserver le modèle et le secret existants du serveur |
| NEXT_PUBLIC_IBX_AI_LOGO, EXPO_PUBLIC_IBX_AI_LOGO | Facultatif. URL HTTPS publique et approuvée du futur logo, sans jeton ni paramètre privé. Expo nécessite une nouvelle OTA pour cette valeur |

Les variables de plafond du Worker sont REQUEST_DAILY, EMBED_DAILY, VECTOR_MONTHLY et THRESHOLDS. ROW_READS, ROW_WRITES et SIZE_BYTES proposent 3 500 000 lignes lues et 75 000 écrites par jour et 400 000 000 octets. Les compteurs D1 sont alimentés par les métadonnées disponibles du Worker et excluent leurs propres écritures de suivi. Une opération ou des appels concurrents peuvent franchir le seuil avant la prochaine lecture. Les valeurs initiales sont 5 000 appels comptés par jour, 100 encodages par jour, 10 000 recherches vectorielles par mois et 70,85,95,100 %. Les seuils de requêtes réduisent le nombre de passages, suspendent les écritures vectorielles puis les recherches vectorielles et bloquent les traitements ordinaires. Les suppressions et contrôles restent possibles. Les métriques du Worker sont des compteurs applicatifs, à rapprocher de la facturation Cloudflare.

## 5 · Reprise et contrôles

1. Vérifier que le mobile de test vise bien le serveur configuré. Le canal Expo Preview actuel utilise le même domaine web que la production. Une variable définie uniquement sur les déploiements Vercel Preview ne s'y appliquera pas. Ne pas ouvrir le pilote sur le domaine partagé sans validation.
2. Sur deux comptes fictifs, activer les préférences et ouvrir « Mes souvenirs ». Ajouter, remplacer puis supprimer un sujet. Vérifier les recherches croisées et le mode temporaire. Contrôler les compteurs dans le panneau de statut administrateur. Aucun texte de conversation ne doit y figurer.
3. Pour reprendre l'historique, travailler sur clone, pendant une période sans nouvelles écritures pour le compte concerné. Depuis la racine web, fournir par gestionnaire de secrets NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, les trois variables IBX_MEMORY et IBX_IMPORT_USER (UUID du seul compte). Les commandes sans --sync n'importent rien. IBX_IMPORT_AFTER est facultatif et reprend après le dernier UUID de conversation terminé. Conserver ce point de reprise hors Git. Le script n'efface jamais les originaux.

```sh
node --import tsx scripts/ibx-ai-import.mjs
node --import tsx scripts/ibx-ai-import.mjs --sync
node --import tsx scripts/ibx-ai-import.mjs --verify
```

Comparer les nombres de conversations, de messages source et de messages admissibles. Les conversations temporaires et les préparations de campagnes sont exclues du transfert. La vérification compare propriétaire, fil, identifiant, date et contenu texte relu dans R2. Attendre que la file soit vide avant vérification. En cas de rupture, relancer depuis le dernier point terminé. Les identifiants sont uniques et les doublons sont ignorés. Pour le bilan complet, refaire la vérification sans curseur. Les objets enrichis et pièces jointes restent dans leur stockage d'origine.

4. Pour revenir en arrière, vider IBX_MEMORY_USERS et redéployer. Conserver l'URL, la clé et les bindings le temps de traiter les suppressions. Vérifier trash et les segments en attente. Conserver Supabase comme référence. En cas de besoin, restaurer le Worker précédent avec la même base et le même bucket. Ne pas restaurer une ancienne mémoire sans réappliquer les suppressions validées. Ne supprimer aucune base ni aucun bucket pour revenir à l'interface précédente.

Références officielles · [Commandes D1](https://developers.cloudflare.com/workers/wrangler/commands/d1/) · [Vectorize](https://developers.cloudflare.com/vectorize/) · [Workers AI](https://developers.cloudflare.com/workers-ai/models/bge-m3/) · [R2](https://developers.cloudflare.com/r2/)
