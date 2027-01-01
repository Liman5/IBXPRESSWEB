# IBX AI — Recette du 1er janvier 2027

## Livraison réelle

- Projet ibxpressweb, environnement Production. Variables serveur IBX_MEMORY_URL, IBX_MEMORY_USERS et IBX_MEMORY_KEY (sensible). Une seule identité réelle, vérifiée dans les profils et dans Auth. Préférence de mémoire activée sur ce compte uniquement. Les deux anciennes identités ont reçu 403 après la bascule.
- [Worker](https://ibx-ai-memory.ibxpress.workers.dev), version b1ab1eca-d75c-496b-a559-9532f547cfee. Sur le domaine workers.dev créé après accord explicite, l’accès direct anonyme est refusé. Les autres domaines restent inchangés. Cron */15 * * * *, reprise observée à 21 h 15 min 20 s UTC. Un segment fictif en attente a été traité.
- Web 1dbcf2d4 et [premier déploiement vérifié](https://ibxpressweb-j60ndalws-liman5s-projects.vercel.app), identifiant dpl_2iZNKNTSWk9gSntKrr1kCEt4QJcv. Le domaine [Android et web](https://ibxpressweb.vercel.app/ai) a renvoyé 200 pour la page, 401 pour les API de mémoire et chat sans connexion. Le commit qui accompagne ce rapport regroupe également les requêtes D1 et restreint les commandes de correction aux souvenirs explicites.
- Mobile 3bf7c1e, [OTA Android Preview](https://expo.dev/accounts/ibravane5/projects/ibxpress-mobile/updates/13e862d7-62ec-4386-a8be-e1988b65aca8), runtime 1.5.0, mise à jour 01a2d320-0458-7208-8fc2-ac96a708d021. Aucun build natif ni publication en boutique.

## Contrôles

Serveur distant. Sans clé, mauvaise clé et compte inconnu ont reçu 403. Le lot D1 de contrôle avec collision a échoué sans ligne résiduelle. L’identifiant de fil non conforme a été rejeté. Une répétition du même lot de deux messages n’a pas créé de doublon. Les deux contenus R2 ont été vérifiés puis le fil de contrôle retiré. Aucun ancien fil supprimé. Le test sémantique distant a retrouvé le passage sur la voiture électrique par reformulation après propagation, sans résultat pour l’autre identité. Vérification de l’oubli et du remplacement sur une clé fictive unique du compte autorisé. File de suppression vide après contrôle et retour de l’index à zéro avant les essais personnels.

À 21 h 23 UTC, les compteurs applicatifs cumulaient 1 183 lignes D1 lues, 385 écrites, taille 118 784 octets, 13 tentatives d’écriture R2, 13 lectures, 4 suppressions comptées, 16 encodages, 7 tentatives d’écriture vectorielle et 9 requêtes vectorielles. Ces compteurs ne sont pas une facture. Le compteur d’octets écrits (263) ne représente pas le volume stocké. Les écritures répétées sur la même clé sont possibles lors de reprises concurrentes.

Cloudflare Analytics a relevé sur une première fenêtre 42 requêtes, zéro erreur d’exécution, CPU médian 4,201 ms et p99 23,404 ms. Après réduction du traitement par mutation et regroupement SQL, un échantillon de six requêtes indiquait 5,485 et 15,983 ms, zéro erreur. Échantillons courts et non comparables à un test de charge. Le p99 dépasse les [10 ms de référence du forfait gratuit](https://developers.cloudflare.com/workers/platform/limits/). Surveiller avant extension. Aucune offre payante souscrite.

Depuis 21 h 19, le premier relevé du compte autorisé a compté quatre messages dans deux fils, deux réponses et un crédit. Les champs de jetons des messages étaient absents. Ce relevé ne prouve ni la réponse affichée ni la fluidité Android.

Tests locaux. TypeScript web et mobile, 1 595 tests web, 61 tests mobiles, scénario SQLite à 70 messages et deux tests de périmètre R2 réussis. Les essais de panne, d’expiration, de pagination des contacts et de dépassement de quota ne constituent pas une recette en charge sur téléphone.

## Limites et suite

Pas de session navigateur pilotable ni d’ADB disponible pour vérifier l’interface authentifiée. À valider sur appareils : le rappel après changement de fil, la synchronisation, l’arrêt et la reprise du flux DeepSeek sous réseau dégradé, les six animations en thèmes clair et sombre, les cartes commerciales avec données représentatives, les permissions et le brouillon avant envoi. Aucun message externe envoyé. Les temps avant premier fragment et les coûts par opération ne sont pas établis. L’oubli d’une préférence ne supprime pas l’historique des échanges ordinaires.

Aucune migration Supabase, aucun import massif, aucun retrait de corps de messages. Économie vérifiable sur les originaux : 0 octet. Voir [le plan de transition](TRANSITION.md). Maintenir la liste fermée jusqu’à validation.
