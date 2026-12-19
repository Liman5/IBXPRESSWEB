# IBXpress Trust & Safety : recette ciblée des 22 scénarios partiels

Point de reprise du 18 décembre 2026. Les preuves ci-dessous évitent de relancer les mêmes contrôles. Se reporter à [la matrice](TEST_MATRIX.md) pour les statuts officiels : 69 réussites locales et 22 partiels sur 91 au dernier décompte. Aucun statut n’est modifié par cette note.

## Ordre de passage

1. Rejouer un litige avec une commande fictive : ouvrir le dossier, demander un remboursement partiel, vérifier le net avant envoi, contrôler la séparation des rôles, puis constater le statut et le relevé de test. Comparer ce résultat aux preuves Edge et SQL existantes.
2. Dans l’environnement isolé confirmé, contrôler le prestataire de paiement, le stockage privé et les parcours web qui combinent plusieurs services.
3. Sur Android avec la version correspondant au code testé, vérifier les parcours avec notifications, GPS et transitions de livraison.

## 10 scénarios à vérifier avec les profils web de test

| ID | Preuve existante | Preuve encore à obtenir |
|---|---|---|
| 64-010 | Classement et échantillon de recommandation contrôlés localement. | Partir d’une mission fictive côté vendeur, vérifier les livreurs proposés et les critères qui correspondent à la mission. |
| 66-001 | Composants et données contrôlés localement. | Enchaîner recherche, fiche produit et panier avec un catalogue fictif. |
| 66-002 | Construction de commande multivendeur et ventilation validées en SQL. | Lire la même commande fictive côté acheteur et vendeurs, puis vérifier la cohérence des statuts. |
| 66-006 | Tests unitaires existants. | Sur compte vendeur fictif, contrôler activation, droits et échéance d’un abonnement de test. |
| 66-007 | Nettoyage des campagnes et autres contrôles unitaires. | Créer un brouillon fictif, prévisualiser puis vérifier les états du cycle en test sans publier d’annonce réelle. |
| 66-008 | Tests unitaires existants. | Effectuer une action autorisée sur un catalogue fictif dans IBX AI, puis vérifier l’affichage du résultat. Pas de service payant réel. |
| 66-009 | Médiation et reprise contrôlées localement, dont parcours Edge simulés. | Envoyer un message de test entre deux profils et vérifier l’historique, la réception et le contexte de la commande. |
| 66-011 | Dépôt, expiration, examen et recours contrôlés en SQL. | Déposer un document fictif, vérifier sa consultation par le profil habilité et la mise à jour du statut. |
| 66-015 | Accès et réseau de livreurs contrôlés localement. | Ajouter puis retirer un livreur de test et vérifier la visibilité dans l’annuaire et les offres directes. |
| 66-016 | Contrôles de rôles en SQL et composants admin en Edge simulé. | Exécuter le parcours admin avec des comptes distincts, constater les actions disponibles et vérifier qu’une approbation n’est pas une exécution. |

## 7 scénarios avec dépendances de test isolées

| ID | Preuve existante | Preuve encore à obtenir |
|---|---|---|
| 64-032 | Format des pièces et partage de médiation contrôlés localement. | Avec deux comptes et des documents fictifs, vérifier dépôt, analyse, consultation autorisée et fin d’accès après réaffectation sur R2 de test. |
| 64-036 | Calcul des frais simulé et net de remboursement affiché dans le formulaire admin. | Vérifier le traitement d’un frais autorisé et d’une exemption avec une règle approuvée pour les essais. Ne pas appliquer de frais réels. |
| 65-027 | Rapprochements fictifs réussis dans les deux variantes PostgreSQL. | Comparer les écritures à un relevé du prestataire en mode test. Identifier et expliquer chaque différence. |
| 65-028 | 530 contrôles comptables par variante, dont 85 après refus. | Rapprocher les écritures après les parcours intégrés qui ne figurent pas encore dans la suite locale. |
| 66-003 | Paiement mixte et refus d’une répétition incohérente testés en SQL. | Comparer commande, paiement de test confirmé et relevé du prestataire, sans argent réel. |
| 66-004 | Registre et montants testés en SQL. | Vérifier concordance du portefeuille, de l’historique et du relevé sur plusieurs profils et après remboursement fictif. |
| 66-005 | Concurrence SQL et reprise dans Edge simulé. | Retrait en mode test sur appareil, interruption, reprise et vérification d’une référence unique côté prestataire de test. |

## 5 scénarios qui demandent un appareil Android de test

| ID | Preuve existante | Preuve encore à obtenir |
|---|---|---|
| 64-043 | Avis internes contrôlés en SQL. | Recevoir une notification push de test, ouvrir le bon dossier et vérifier l’absence de doublon. |
| 66-010 | Tests de notification et de ciblage locaux. | Vérifier cloche et push sur les bons profils en premier plan, en arrière-plan et écran verrouillé. |
| 66-012 | Transitions, espèces et retours contrôlés en SQL. | Faire collecte, remise puis retour fictifs avec les profils de test, en comparant l’état affiché de chaque côté. |
| 66-013 | Politique de localisation couverte localement. | Vérifier sur une mission fictive que le suivi fonctionne écran verrouillé et cesse lorsque la mission est terminée. |
| 66-014 | Ventilation de colis et contrôles de parcours locaux. | Rejouer une tournée groupée fictive et vérifier l’ordre, les transitions et les statuts séparés de chaque colis. |

Les groupes indiquent la dépendance principale ; un parcours peut couvrir plusieurs lignes. Pour chaque résultat, noter la version testée, le profil, la donnée fictive, le résultat attendu et observé, et la preuve. Si un service de test manque, laisser le scénario partiel et indiquer lequel. Aucun push, déploiement, paiement, remboursement réel ni migration de production.


## Résultats de cette passe locale

- Suite Node complète rejouée avec succès après le correctif du formulaire.
- Edge : proposition à 500 FCFA, dépassement et montant non entier bloqués ; la proposition et l'approbation sont deux requêtes distinctes. L'option d'approbation n'apparaît pas pour le premier profil simulé. Le second profil reçoit l'option, fixe l'échéance de recours et envoie une approbation sans montant ni demande d'exécution.
- Ces assertions couvrent l'interface et les messages envoyés par les composants. Le navigateur intercepte toutes les requêtes et ne valide pas les sessions réelles, le stockage R2, les notifications push ni le prestataire.
- Le dernier APK Android interne listé dans Expo est la preview 1.5.0 du 16 décembre, antérieure aux derniers changements du centre. L'APK seul ne prouve pas que le téléphone exécute le code local du 18 décembre.
