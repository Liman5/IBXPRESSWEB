# IBXpress · IBX Smart Engine

## Livraison du 31 décembre 2026

Les branches main distantes ont confirmé [le code web cca0391b](https://github.com/Liman5/IBXPRESSWEB/commit/cca0391b04d791383ba78dd4d543555a7f0e87e6) et [le code mobile de8e7b7](https://github.com/Liman5/IBXpressMobile/commit/de8e7b7a880e83b99fb82c7493f7fa09cc1595b0). Le changement local indépendant du panneau de litiges de livraison est exclu.

## Périmètre et architecture

L'audit des parcours a identifié les listes du catalogue public, les cartes produits, les tris manuels, les favoris, les commandes payées, les avis vérifiés, le tableau vendeur, les API d'avantages et d'affiliation, les permissions administratives et le système de notifications existants. Le moteur conserve ces sources et ces composants. Il utilise TypeScript, les routes Next, Supabase et une migration SQL dans le répertoire Prisma. Aucune API générative, file de messages externe ou dépendance native supplémentaire.

1. Le client lit les règles applicables puis demande des identifiants classés. Sans version active, il conserve le classement de secours. Le pourcentage de déploiement est stable par compte. Les invités partagent une seule cohorte et leurs préférences restent en mémoire.
2. PostgreSQL agrège ventes, exposition, qualité et prix médians dans smart_pool. Le serveur combine jusqu'à 180 produits peu exposés, 140 à ventes récentes, 100 nouveautés et 300 références du catalogue et de l'historique. Il élimine les doublons. La sélection est bornée, elle ne parcourt pas le catalogue entier à chaque demande.
3. Le profil est recalculé à la demande à partir de 200 événements et 50 achats au plus, après consentement. Les intérêts portent sur catégorie, sous-catégorie, vendeur, tranche logarithmique de prix, marque disponible, promotion et livraison offerte. Une interaction de poids w et d jours d'âge contribue pour w × 2^(-d/21). La catégorie compte pleinement, les autres attributs à 45 %. Vue +1, recherche +3, favori +5, panier +8, achat +10, retrait du panier −3. Le moteur sait aussi exclure un refus et les articles récemment achetés.
4. La découverte retourne au plus 144 références. Le client récupère les produits manquants par groupes de 24 en utilisant les filtres de visibilité existants. La graine de session et le curseur sur le dernier identifiant stabilisent le défilement. Une nouvelle requête peut modifier l'ordre au retour sur la page. Les tris manuels restent disponibles. Le cache de classement par compte et surface expire après 24 h dans sessionStorage ou AsyncStorage. Hors ligne, seuls les articles déjà disponibles peuvent être restitués. Aucun achat différé.
5. La recherche locale privilégie le nom, les préfixes, puis les synonymes français et anglais et les corrections à une lettre. Elle tient compte des champs disponibles dont marque et tags. Une requête explicite prime sur le profil. La recherche ne couvre pas encore toutes les langues ou tout le catalogue distant.

## Classement initial

Tous les facteurs sont bornés entre 0 et 1. Score sur 100 = 25 × affinité + 20 × qualité + 15 × popularité + 15 × équité + 10 × valeur + 10 × nouveauté + 5 × promotion.

- Affinité = 0,5 + 0,5 × tanh(somme des intérêts / 12).
- Qualité = 65 % de la note vérifiée lissée par cinq avis neutres, 25 % de la réputation moyenne du vendeur et 10 % du facteur de livraison.
- Popularité = 45 % de ventes sur 90 jours avec saturation à V/(V+20), 5 % d'intention d'acheteurs connus, 30 % de ventes sur sept jours avec saturation à V7/(V7+5), 20 % du rapport lissé et borné 5 × (V+1)/(impressions+20). Ce dernier signal est un indicateur, pas un taux de conversion observé sur une cohorte.
- Équité = 0,65/(1+impressions sur 30 jours/20) + 0,35 × fraction de semaine sans exposition, plafonnée à 1.
- Valeur = 70 % de médiane/(prix+médiane) et 30 % de qualité. Nouveauté = 2^(-âge/14). Promotion = trois fois la remise relative positive plafonnée à 1. L'ancienneté tient compte de la première publication encore visible de même nom chez ce vendeur. Les changements de nom et les suppressions peuvent contourner cette heuristique.
- Cibles configurables de 40 % d'affinité, 20 % de popularité, 15 % de rotation à partir de 45 jours et 0,45 de qualité, 15 % de nouveautés ou nouveaux vendeurs et 10 % de découvertes. Chaque file bonifie son critère. Les places vont en priorité aux files en retard, avec diversité de catégorie et cible de trois produits par vendeur sur dix. Ces contraintes se relâchent si le choix est insuffisant. Ruptures, prix invalides et produits identifiés comme sponsorisés sont exclus du score naturel.

## Données et interfaces

- Migration [201](../prisma/sql/201_smart_engine.sql). Tables smart_versions, smart_consent, smart_events, smart_anomalies, vue smart_paid et vue matérialisée smart_pool. Index smart_live, smart_once, smart_product, smart_history, smart_clicks, smart_terms, smart_period, smart_lookup, smart_rotation, smart_sales, smart_new, smart_category et smart_search (GIN). Accès au service serveur. Fonctions smart_choice, smart_ingest, smart_save, smart_maintain, smart_report et smart_notifications.
- GET /api/smart lit l'état. Les vues admin et seller exigent respectivement platform.manage et une boutique liée au compte. Le vendeur est filtré côté serveur. POST accepte feed, events, choice, draft, simulate, live, restore et stop. Le serveur vérifie la version de départ et la confirmation. La simulation préalable est imposée par l'interface. Les API benefits et affiliation réordonnent les articles éligibles sans changer les prix, les commissions ou les règles d'éligibilité. Pour les coupons, seul le premier produit ciblé sert de signal.
- Signaux raccordés selon le parcours et le support après initialisation du moteur et consentement. Ils comprennent les impressions, clics, vues, recherche ou absence de résultat sur vocabulaire autorisé, favoris, panier, retraits, partage, accès Coins et coupons. Les achats proviennent de commandes payées hors annulations, remboursements et retours. Les types catégorie, refus, publicité et ouverture ne sont pas instrumentés sur toutes les surfaces. Les données brutes de recherche hors vocabulaire sont écartées.
- Lots de 40 maximum, contrôle du propriétaire, limitation de débit, exclusion des actions sur sa propre boutique, dédoublonnage sur tranches de 30 minutes ou d'un jour. Un rejet peut être un doublon légitime. Aucune sanction automatique. Désactivation ou effacement supprime les signaux personnels, sans supprimer les commandes. Purge à 90 jours par défaut, plafond de 180. Rafraîchissement horaire par défaut, contrôlé par pg_cron si disponible ou par la maintenance existante.
- Administration sur périodes comparées jusqu'à 93 jours, 100 groupes par axe, jours et heures UTC. Les recherches exigent trois acheteurs distincts. Attribution au dernier clic sur le produit dans les 24 h et rapprochement avec une recherche dans les 30 minutes. Les regroupements par libellé peuvent fusionner les homonymes. Les tendances et recherches infructueuses orientent l'analyse des opportunités, sans prédiction de ventes.

## Validation locale et mesures

Les [captures du centre](smart/centre.webp), [réglages](smart/regles.webp), [notifications](smart/simulation.webp) et [vue 360 px](smart/compact.webp) utilisent des données fictives isolées. Les scripts verify-smart-ui.mjs et verify-smart-cache.mjs testent les vrais composants avec API et catalogue simulés dans Chrome. Brouillon enregistré, activation verrouillée avant simulation puis accessible, deux lots de 24 stables, rechargement sans serveur et cache isolé entre deux comptes. Aucun test physique du mode avion ni de réception FCM.

Suite web de 1 590 tests et suite mobile de 61 tests réussies. Compilation Next webpack et contrôle TypeScript mobile réussis. Après ajustement de la pagination et du contrôle horaire, sept tests Smart, les tests mobiles, TypeScript mobile et la simulation du cache ont été vérifiés. Laboratoire trust-lab --benefits --smart sur base isolée, 197 migrations réussies, 73 et 78 exclues (suppression historique et embeddings). Tests de consentement, doublons, purge, rôles, agrégation et conflits de configuration. Aucune migration de production exécutée.

Mesures de scripts/smart-load.mjs pendant la compilation, 30 classements de 60 résultats sur 600 candidats échantillonnés par passage, sans historique.

| Catalogue simulé | Préparation | Médiane | P95 | Mémoire RSS |
| ---: | ---: | ---: | ---: | ---: |
| 10 000 | 13 ms | 10,28 ms | 25,12 ms | 70 Mio |
| 100 000 | 30 ms | 7,37 ms | 12,25 ms | 71 Mio |
| 1 000 000 | 332 ms | 7,96 ms | 12,29 ms | 88 Mio |

Le test génère les références à la volée et ne conserve que l'échantillon. Il ne mesure ni la reconstruction SQL de la vue, ni la latence réseau, ni la concurrence en production. Les écarts tiennent aussi à la chauffe du moteur JavaScript. Aucun produit fictif envoyé en production.

## Coût et limites

Pas de licence ou d'appel IA supplémentaire. À titre de dimensionnement, 1 000 comptes actifs par jour × 20 événements retenus × 90 jours = 1,8 million de lignes. À 0,5 à 1 Ko par ligne indexée, prévoir environ 0,9 à 1,8 Go hors sauvegardes et vue matérialisée. Avec deux chargements par compte et un lot d'événements par jour, environ 5 000 requêtes Smart par jour, hors pages supplémentaires et administration. Ces hypothèses ne sont pas des mesures de trafic. Coût marginal estimé nul si les quotas existants suffisent. Dépassements, calcul PostgreSQL et trafic restent à chiffrer avec la facturation réelle.

Les notifications restent en simulation. Réutilisation du modèle recommendation.digest, du lien produit, des quotas marketing et des statistiques existantes. La simulation utilise un profil synthétique et relit prix et stock. Elle contrôle consentement, pertinence, répétition, repos de 22 h à 8 h, intervalle de 600 minutes, deux par jour et dix par semaine avec priorité au quota existant plus strict (une par jour). Le test isolé accepte le produit de score 80 à 10 h avec accord et rejette les cas sans accord, en rupture, sous le seuil, à 23 h ou 6 h, déjà présenté ou après un envoi 12 h plus tôt. L'heure et l'historique sont simulés. Aucun envoi FCM Smart. Les scénarios de baisse de prix, retour en stock, favoris, offres Coins, coupons, live et boutique suivie nécessitent encore leurs déclencheurs et une validation spécifique avant tout envoi.

Avant activation, vérifier la migration sur un clone récent et le coût du rafraîchissement, appliquer 201 après validation, contrôler le planificateur et les droits, simuler sur le catalogue réel puis ouvrir une faible proportion depuis le centre. L'arrêt remet le classement de secours. Restent à valider les parcours réels et à étendre les recommandations aux boutiques, au live, à l'international, aux campagnes et aux accessoires dont la compatibilité est documentée. Compléter les suggestions multilingues, la recherche serveur et les mesures d'impact. Aucune promesse de hausse des ventes.

## État de la publication

Le domaine de l’application https://ibxpressweb.vercel.app a servi la nouvelle route publique /api/smart avec HTTP 200, installed=false, enabled=false, version=0. Les deux vues réservées admin et seller ont répondu HTTP 401 sans authentification. La migration reste nécessaire pour les agrégats, les préférences et le centre en conditions réelles. La présence du code serveur est confirmée, l'accès aux données Smart ne l'est pas.

EAS a publié le [groupe 5bf2bc1b-0ef8-41b8-9430-11c9e5f13033](https://expo.dev/accounts/ibravane5/projects/ibxpress-mobile/updates/5bf2bc1b-0ef8-41b8-9430-11c9e5f13033) sur preview, runtime 1.5.0, Android uniquement. Identifiant Android 01a2cc5f-2796-7b1f-ac5d-d48ab0e31212. Le paquet correspond au commit mobile de8e7b7. Aucune reconstruction native. La publication ne prouve pas le téléchargement ou l'installation sur un téléphone particulier.
