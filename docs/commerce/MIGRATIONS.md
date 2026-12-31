# IBXpress · Procédure Supabase manuelle

Preview et production utilisent le même domaine Vercel et le même projet Supabase dans eas.json. Le canal Expo ne constitue pas une base isolée. Aucun script de publication n'exécute ces migrations. Ne pas tester des paiements ou des commandes fictives sur la base partagée.

## Avant de commencer

1. Faire un instantané restaurable de la base et du schéma, fonctions, droits, RLS, déclencheurs et tâches inclus. Vérifier la restauration sur un clone. Conserver la définition de create_order et des gardes renvoyée par le [contrôle préalable](preflight.sql). Vérifier les historiques SQL du projet en plus des objets, car leur présence seule ne prouve pas la version installée.
2. La lecture REST a retrouvé les règles d'affiliation 198 et l'autorité Coins 200 avec approved=false. smart_versions, smart_interest et smart_refresh répondaient PGRST205. En cas d'objet partiel ou de divergence, arrêter et comparer au dépôt. Ne jamais relancer 200 ou 201 sur la seule foi d'un code HTTP. Le fichier 201 d'origine est inchangé.
3. Les dépendances sont le catalogue public 130, les commandes 112, notifications et préférences 31/99/101/106, portefeuille, protection et remboursements, les migrations de campagne 196–199 et les avantages 200. Le contrôle préalable doit retrouver les colonnes de date des produits et commandes. Prévoir du temps pour les index et la construction de smart_pool. Mesurer d'abord sur clone. Le planificateur pg_cron, s'il existe, doit être autorisé à enregistrer le contrôle tous les quarts d'heure. Sinon vérifier le cron de maintenance existant.

## Ordre d'exécution

Utiliser SQL Editor, un fichier entier à la fois. Vérifier chaque COMMIT et arrêter à la première erreur. Exécuter seulement les versions manquantes après validation du clone.

1. [201 · moteur initial](../../prisma/sql/201_smart_engine.sql) crée les données Smart et la vue matérialisée. La construction initiale précède les optimisations de 203. Analyser les statistiques du catalogue avant cette étape sur une base récemment importée.
2. [202 · calendrier Coins](../../prisma/sql/202_coin_cycle.sql) reprend le registre de 200. Fuseau UTC conservé. Une collecte historique sans cycle est traitée comme le premier jour. Aucun montant passé recalculé. Ne pas changer de fuseau en cours de journée. L'autorisation de financement n'est pas ouverte par le script.
3. [203 · statistiques et recherche](../../prisma/sql/203_smart_resources.sql) remplace la maintenance de 201. Après passage du planificateur, les événements hors rétention sont supprimés. Conserver la sauvegarde. Les données agrégées n'en permettent pas la reconstruction. Les règles déjà publiées gardent leur durée.
4. [204 · commande et remises](../../prisma/sql/204_commerce.sql) vérifie et adapte uniquement le calcul de remise dans create_order. CHECKOUT_INCONNU impose une comparaison manuelle de la fonction installée. Ne pas forcer la substitution. Les fonctions avancées restent fermées par défaut. La fenêtre d'attribution passe à 30 jours uniquement sur une configuration initiale inactive et sans clic.
5. [205 · appareils Preview](../../prisma/sql/205_preview_notifications.sql) nécessite 201, 203, 204 et les tables de notifications. Aucun téléphone n'est inscrit automatiquement. Les déclencheurs restent sans effet tant que pushes est faux.
6. [206 · suivi commercial](../../prisma/sql/206_commercial_reports.sql) s'appuie sur 198 et 202. Les récompenses réelles sont accessibles uniquement sur un budget déjà approuvé et avec permissions financières et de gestion.

Exécuter [le contrôle après migration](postflight.sql). Vérifier les index, l'absence d'accès direct des clients aux fonctions sensibles, les indicateurs et les drapeaux désactivés. En cas de cache PostgREST obsolète, demander une actualisation du schéma à Supabase. Transmettre la confirmation de migration avant activation. Ne transmettre aucun jeton, clé ni donnée personnelle du registre.

## Activation séparée et retour arrière

Après confirmation uniquement, sélectionner le couple compte et identifiant push_tokens.id de l'appareil autorisé dans smart_testers. Ne pas inscrire son jeton en clair. Vérifier la session active du compte. L'activation des recommandations implique le consentement individuel, le canal global, un brouillon simulé et publié et le drapeau pushes. automatic reste faux pour les essais manuels. Le cron automatique requiert aussi l'autorisation de maintenance. La fréquence effective dépend de son horaire. Ne pas ouvrir la catégorie globale sur la base partagée sans examiner tous ses autres usages.

Le drapeau checkout n'est pas limité à un téléphone. Le tester sur un clone avec financement vendeur approuvé, avant toute décision sur le projet partagé. Aucun financement plateforme ne doit être imputé au vendeur. Les Coupons administrateur financés par la plateforme restent des brouillons.

En cas d'incident, arrêter la diffusion depuis le centre, remettre checkout et pushes à false, suspendre les nouvelles collectes et les offres, contrôler les réservations en attente. Si pg_cron est présent, suspendre uniquement ibx-smart-refresh et vérifier aussi la maintenance applicative. Conserver le registre, les droits, les remboursements et les engagements existants. Restaurer les fonctions précédentes ensemble depuis la sauvegarde uniquement après rapprochement des commandes déjà créées et expiration des bons en cours. Une restauration à un instant antérieur affecterait toutes les commandes postérieures. Ne pas supprimer les tables de soldes pour annuler une version.
