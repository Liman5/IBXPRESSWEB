# IBX AI · Mémoire et actions 2.0

## Périmètre de cette livraison

Le chat conserve Supabase comme source de référence. L'extension Cloudflare est livrée sous forme de code à déployer séparément. Le compte Cloudflare, le Worker et les services de stockage réels ne sont pas validés. Ne pas considérer le pilote comme ouvert.

[Web f257c658](https://github.com/Liman5/IBXPRESSWEB/commit/f257c65845b980c1b061a8ab6ce7c8c2fc251ec0) et [mobile 8d0eed9](https://github.com/Liman5/IBXpressMobile/commit/8d0eed9b966446ee392e552b1badaec841970f6c) poussés sur main. [OTA Android](https://expo.dev/accounts/ibravane5/projects/ibxpress-mobile/updates/f274b58a-96dd-4a55-90c4-85ee66f92c41) publiée sur preview, runtime 1.5.0. Groupe f274b58a-96dd-4a55-90c4-85ee66f92c41. Identifiant Android 01a2d103-4038-7558-8cb0-a42cf257867d. L'export de 2 982 modules a duré environ 184 secondes. Les routes Vercel de mémoire et d'historique ont refusé les lectures anonymes avec 401, le panneau administrateur avec 403.

Le [correctif catalogue et recherche sélective 8856e142](https://github.com/Liman5/IBXPRESSWEB/commit/8856e1422ec7d7f401c635612ecf679a321b8210) est poussé sur main et son déploiement web a réussi. Le canal Preview pointe sur le groupe ci-dessus. Aucun nouvel APK.

## Audit

Le chat était déjà un orchestrateur avec catalogue d'outils, prix, contrôles de rôle, permissions personnelles, actions préparées, pièces jointes et flux NDJSON. Le serveur chargeait 20 messages et la classification en utilisait 8 sur un budget de 5 000 caractères. Les suggestions de contacts redevenaient du texte. Un nom ou un ordinal ambigu pouvait changer de cible. La formulation finale recevait surtout une ébauche, sans le contexte complet de classification. L'historique visible se limitait aux 40 titres récents et aux 60 derniers messages. Les réessais renouvelaient la clé de requête. L'utilisateur et la réponse étaient stockés à la fin de la génération. Une interruption pouvait donc perdre le contenu.

Le routeur local sélectionne deepseek-flash avec streaming. La liste de modèles renvoyée par le compte comprend Flash et Pro. Flash est compatible vision selon la documentation et l'adaptateur. Le parcours existant limite les images analysées à deux et vérifie format et taille. Le texte de fichiers simples est borné. Aucun décodage universel de PDF ou vidéo ni génération d'image n'a été ajouté. Les images produit restent sur leur chemin existant. Les brouillons gardent les photos locales jusqu'à confirmation. Les comptes administrateur n'ont pas d'accès global aux fils dans ce moteur.

## Ce qui a changé

- Le serveur persiste la demande avant génération. Le second appel utilise le contexte. Selon la demande, jusqu'à 12 ou 28 messages parmi 40 sont retenus. Le résumé optionnel conserve des extraits de demandes, sans créer de faits déduits. Le rappel cherche les fils du propriétaire par mots et synonymes, même en cas d'indisponibilité du Worker pour les comptes ayant activé la mémoire. Les préférences restent indépendantes de l'historique. La conversation temporaire reste visible dans l'historique et ne nourrit pas la mémoire étendue.
- Le vendeur choisit un fil récent par identifiant ou ordinal. Le serveur vérifie la dernière liste, le vendeur, la formule et les droits. L'état de rédaction est conservé dans la conversation. Un brouillon peut être modifié avant confirmation. L'envoi reste soumis aux droits, à l'empreinte du contenu, à la prise en charge unique de l'action et au service de messagerie. Aucun nouveau pouvoir de paiement ou publication automatique.
- Les sélections et simulations ne déclenchent aucun débit. Les messages facturables ont un identifiant stable dérivé de la clé d'opération et du compte. Le garde de débit horaire reste présent. La sélection, la rédaction facturable et l'envoi confirmé sont distincts. Après une interruption incertaine, consulter l'historique avant de demander volontairement une nouvelle génération. Le stockage, le registre de crédits et les services externes ne partagent pas une transaction distribuée.
- Historique par titre et contenu, pagination, archivage, restauration, renommage et suppression. Six états SVG avec réduction des mouvements, logo configurable, cartes de contacts et d'avantages et messages éditables. « Simule ma marge commerciale » ouvre un calcul en FCFA. Une remise réduit les ventes, la commission est prélevée sur les ventes nettes, la part affiliée est comprise dans la commission. Le graphique de ventes permet de basculer vers les commandes.
- Le Worker stocke les souvenirs explicitement saisis, un résumé et des segments texte par compte, conversation et identifiant. Les copies sont d'abord en D1 puis en R2, avec suppression différée et reprise. Après 30 jours les corps archivés peuvent quitter D1. Une portion reste dans FTS5. Les vecteurs de souvenirs sont recherchés par espace utilisateur puis revérifiés dans D1. Aucun document ni secret professionnel ne doit être saisi comme souvenir.
- Le panneau de statut ajoute le nombre de conversations et les mesures disponibles d'appels fournisseur sur 24 h, limitées à 500 événements. La télémétrie du Worker est agrégée. L'absence de données ne permet pas de conclure à une consommation nulle.

## Tests et mesures

| Essai | Résultat et portée |
|---|---|
| Next.js et TypeScript | Compilation web avec configuration locale de test et contrôle mobile réussis |
| Régression | 1 593 tests web et 61 mobiles réussis, dont 3 tests ciblés de continuité et de périmètre catalogue |
| DeepSeek direct | HTTP 200, 17 fragments, 38 tokens annoncés, premier fragment à 1 229 ms, durée 1 340 ms. Un seul échantillon |
| Interruption de l'adaptateur | Flux réel arrêté après 2 fragments. Premier à 1 153 ms, retour à 1 275 ms |
| SQLite local et FTS5 | 70 messages, répétition d'import, panne puis reprise, lecture après archivage, correction, oubli, refus intercompte, plafond et suppression. R2, Workers AI et Vectorize simulés |
| Parcours vendeur simulé | Route chat, moteur d'actions et validations réels avec session, base, modèle et crédits simulés. Sélection interdite refusée, reprise après changement de session, destinataire conservé malgré l'identifiant erroné du modèle, révocation, correction, rejeu et double clic. Une écriture et un débit de confirmation |
| Chrome | Six SVG animés puis arrêt en mouvement réduit, édition avant confirmation simulée, graphique et calcul du bénéfice de 57 000 FCFA dans l'exemple. Captures des composants sur données fictives |
| Supabase distant | Contrôle des objets sans lire le contenu des conversations, aucune migration ni écriture de test |

[Composants web à 930 px](studio-930.webp) · [Format étroit à 375 px](studio-375.webp). Les deux captures sont issues de Chrome. Le format étroit ne prouve pas le rendu Android.

Le contrôle du catalogue distant a fourni deux produits publics, deux prix concordants et deux illustrations. La recherche et la comparaison ont été restreintes à la vue public_products avec le stock des variantes. Un test local vérifie que les identifiants hors catalogue ne sont pas transmis à la lecture des notes.

## Limites et suite

Il reste à valider le déploiement privé, l'import sur clone, la suppression effective des objets et vecteurs, la synchronisation réelle entre appareils et la consommation mesurée. La recherche vectorielle couvre les souvenirs explicites et une sélection de passages par indices linguistiques, avec un cache court des identifiants revérifiés. La fusion de faits exprimés autrement, les contradictions complexes, la recherche temporelle précise et un cache interrequêtes invalidé sur tous les appareils restent partiels. La recherche de contenu standard limite les candidats aux 150 messages correspondants les plus récents. Le blocage des secrets repose sur des motifs et ne garantit pas une détection universelle.

Les fils ouverts sont paginés sans virtualisation intégrale. Le choix de contact porte sur les cinq conversations récentes de la boutique. La tâche de rédaction est liée au dernier état du fil. Une reprise après changement de sujet peut nécessiter une nouvelle sélection. Les graphiques avancés, les commandes vocales, le contrôle administrateur exhaustif des animations et le temps au premier token en production ne sont pas tous instrumentés. Le mode sombre de l'ensemble de l'application, les interruptions réseau Android et le fonctionnement sur appareil modeste restent à vérifier.

Aucun test réel de vente privée, débit client, envoi de message, publication de produit, import d'historique, paiement ou livraison. Aucun build natif ni publication publique. Vérifier sur Android Preview le démarrage, la reprise d'un fil, l'arrêt du flux, le choix d'un client et la restauration d'une archive avant ouverture à davantage de comptes.

[Guide de configuration et de reprise](INSTALLATION.md) · [Quotas et estimation des coûts](COUTS.md)

## Fichiers livrés

### Web, Worker, tests et documentation

- `app/api/ibx-ai/memory/route.ts`
- `app/components/ibx-ai/Agent.jsx`
- `app/lib/ibx-ai/continuity.ts`
- `cloudflare/ibx-ai/.gitignore`
- `cloudflare/ibx-ai/migrations/0001_memory.sql`
- `cloudflare/ibx-ai/worker.mjs`
- `cloudflare/ibx-ai/wrangler.toml`
- `docs/ibx-ai/COUTS.md`
- `docs/ibx-ai/INSTALLATION.md`
- `docs/ibx-ai/studio-375.webp`
- `docs/ibx-ai/studio-930.webp`
- `scripts/ibx-ai-import.mjs`
- `scripts/verify-ibx-agent-ui.mjs`
- `scripts/verify-ibx-dialog.mjs`
- `scripts/verify-ibx-memory.mjs`
- `app/api/admin/ibx-ai/settings/route.ts`
- `app/api/ibx-ai/chat/route.ts`
- `app/api/ibx-ai/conversations/[conversationId]/route.ts`
- `app/api/ibx-ai/conversations/route.ts`
- `app/api/ibx-ai/preferences/route.ts`
- `app/components/admin/AdminIbxAiStatusPanel.jsx`
- `app/components/ibx-ai/IbxAiActionCard.jsx`
- `app/components/ibx-ai/IbxAiWorkspace.jsx`
- `app/components/ibx-ai/LiaMemory.jsx`
- `app/lib/ibx-ai/actions/actionsService.ts`
- `app/lib/ibx-ai/conversations.ts`
- `app/lib/ibx-ai/orchestrator.ts`
- `app/lib/ibx-ai/tools/context.ts`
- `app/lib/ibx-ai/tools/guards.ts`
- `cloudflare/ibx-ai/migrations/0002_semantic.sql`
- `tests/ibx-ai/agent-continuity.test.ts`
- `app/lib/ibx-ai/tools/marketplace.ts`
- `docs/ibx-ai/README.md`

### Android

- `src/app/ibx-ai.tsx`
- `src/components/ibx-ai/LiaMemory.tsx`
- `src/components/ibx-ai/IbxAiMessageBubble.tsx`
- `src/features/ibx-ai/useIbxAi.ts`
- `src/api/ibxAi.ts`
- `src/components/ibx-ai/Agent.tsx`
- `src/components/ibx-ai/IbxAiActionCard.tsx`
- `src/features/ibx-ai/types.ts`

## Reproduire les contrôles locaux

```sh
node --import tsx --test tests/ibx-ai/agent-continuity.test.ts
node --import tsx scripts/verify-ibx-memory.mjs
node scripts/verify-ibx-dialog.mjs
node scripts/verify-ibx-agent-ui.mjs
```

Le test SQLite utilise Node 24. Pour le dernier script, fournir IBX_PLAYWRIGHT (chemin d'import de playwright-core) et CHROME_PATH si les chemins locaux diffèrent. Les requêtes DeepSeek et le contrôle de catalogue distant ne sont pas lancés par les tests locaux.
