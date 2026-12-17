# IBXpress Livraison · GPS, réseau professionnel et tournées

État local du 17 décembre 2026. Bases web 30ad4fce et Expo fc1f7dc. Aucune action distante, aucun paiement, aucune migration de production, aucun build et aucune OTA. Les tests n’établissent pas l’état d’une base distante ni celui du binaire installé.

## Priorité téléphone

Le bouton Continuer attendait une position précise avant de naviguer. Une mesure imprécise pouvait aussi déclencher une déclaration d’indisponibilité. Les autorisations ne garantissent pas la précision effective. L’autre cause trouvée dans le code était la déclaration des destinations internes comme onglets masqués. Dans le routeur installé, TabsClient transforme href nul en hidden et useVisibleTabsWithRedirect renvoie les onglets masqués vers l’onglet initial. Cela explique le retour immédiat observé. La disparition du clignotement doit être vérifiée sur le téléphone.

La pile driver porte le fournisseur commun, le groupe (main) contient Accueil, Missions, Gains et Profil. Les pages de détail sont des écrans indépendants. Le bouton Continuer ouvre directement la mission. Le GPS, les réglages et la carte ne conditionnent plus l’ouverture. Les erreurs du suivi restent dans la mission. Le contrôle d’une étape déjà atteinte est idempotent après vérification de propriété. Le verrou optimiste existant protège la transition concurrente.

| Usage | Avant | Maintenant |
|---|---|---|
| Ouvrir la mission | Acquisition à 100 m | Aucun point requis |
| Acquisition de suivi native | Rejet au-delà de 100 m | Jusqu’à 250 m, précision réduite au-delà de 100 m |
| Départ et action sensible de positionnement | 100 m | 100 m, mesure fraîche de moins de 30 secondes côté mobile |
| Suivi mobile en mouvement et à l’arrêt | 8 et 45 secondes | 8 et 45 secondes entre envois, selon mouvement |

Un dernier relevé d’au plus 60 secondes peut fournir une heure indicative sans être transmis comme nouveau point. Les relevés simulés, périmés ou inutilisables sont écartés. Les demandes manuelles de précision ont trois essais au maximum sur environ 16 secondes. Une faible précision seule ne crée plus un incident. Une tâche Expo couvre les missions actives, avec une notification de service Android. Les transmissions et écritures restent par mission pour conserver le contrôle d’accès et les durées de conservation existants. Aucune nouvelle table de positions. Si le signal reste insuffisant, une vérification authentifiée des identifiants actifs peut prolonger le suivi sans envoyer de position. La validité locale est limitée à 120 secondes sans confirmation du serveur. Au prochain rappel après expiration, le service s’arrête par précaution. Une longue coupure peut donc nécessiter de rouvrir la mission. La fermeture forcée n’est pas prise en charge.

Pour Android, vérifier la position précise, le service de localisation du téléphone, l’autorisation permanente, le service de premier plan de type localisation et la visibilité des notifications. Pour iOS, vérifier la position précise, Toujours et le mode arrière-plan de localisation. Le projet déclare déjà les options Expo Location pour Android, le service au premier plan et iOS, avec TaskManager. Aucun module natif ajouté. Une OTA JavaScript est envisageable sur le runtime 1.5.0 si le binaire contient ces modules et permissions. Si ce n’est pas le cas, il faudra un build natif. Un navigateur ne garantit pas le suivi écran verrouillé.

## Vendeur et livreur

- Les expéditions s’ouvrent sur En cours avec compteurs, À traiter, Historique, Incidents et Retours. L’annuaire est un écran modal dédié sur mobile et une vue distincte dans le panneau web. Le chargement de l’historique est différé, de même que les prix côté mobile et la carte de mission. Un signal Supabase par compte vendeur permet de relire les expéditions après une transition. Les coordonnées ne figurent pas dans ce signal.
- Les anciens événements techniques portaient le même statut avant et après, puis l’interface répétait le libellé de ce statut. Le serveur écarte ces événements de la liste vendeur. Le déclencheur préserve le statut observé en métadonnées et sérialise les rappels par livraison. Les écrans affichent les étapes métier et leurs dates connues. Les journaux historiques restent intacts.
- Découvrir, Partenaires et Invitations réutilisent les profils approuvés, les zones et les relations existantes. Recherche différée, filtres et pages de 16. Le classement gratuit utilise proximité, disponibilité, collaborations, réussite, évaluation et historique avec rotation des nouveaux profils. Sans point de collecte local renseigné, les recommandations peuvent être vides. Les calculs de l’annuaire existant précèdent la pagination et restent à mesurer sur un grand réseau.
- Ajouter crée un favori. Inviter sollicite le livreur. Seul un partenariat accepté autorise une nouvelle proposition privée. Le chat général est réutilisé, y compris avant partenariat. Le serveur marque les fils ouverts par ce parcours pour masquer le numéro de compte du livreur et le repli sur son courriel. La protection s’applique aussi au fil existant lorsqu’il est réutilisé. L’appel utilise le numéro professionnel uniquement après consentement et acceptation. Un numéro déjà partagé ne peut pas être effacé du téléphone de son destinataire.
- Disponibilité indépendante de la présence dans l’application. Durées de 2, 4, 8, 12, 24 heures ou mode manuel. Planning hebdomadaire, plusieurs plages, copie en semaine, jours spéciaux, congés, fuseau horaire. Les créneaux de nuit se décomposent à minuit. Une durée explicite supplante temporairement le planning, la pause et les congés restent prioritaires. L’éligibilité est recalculée en base à la consultation ou à la proposition. Pas de processus permanent par livreur ni de GPS continu pour le radar.
- Les sollicitations urgentes sont réservées aux partenaires avec accord hors horaires. Elles ne modifient pas le planning. Les alertes utilisent le catalogue et les canaux intégrés, sous réserve de jeton, permission, connectivité et configuration du fournisseur. Un clic ouvre les partenaires ou les missions. L’application doit encore relire les droits et l’état courant. L’expiration ne déclenche pas à elle seule une nouvelle campagne de notifications.
- Choix de prudence à valider avant diffusion — capacité par défaut d’un colis, plafond de 50 pour la préférence personnelle sous réserve des plafonds métier, quatre colis par tournée par défaut, réglage administrateur de deux à huit. Une invitation par paire par 24 heures et vingt par vendeur par heure, une urgence par paire par demi-heure. La limite s’applique aux sollicitations côté serveur. Après consentement au partage, l’application ne maîtrise pas le nombre d’appels passés via le composeur du téléphone.

## Tournée mono-vendeur

Dans À traiter, préparer chaque colis du réseau sans publier, en précisant le poids réel. À partir de deux expéditions, ouvrir Créer une tournée. Sélectionner les colis, contrôler les destinations, choisir éventuellement un partenaire puis vérifier le trajet et confirmer. Pour des missions déjà publiées, leurs notifications antérieures ne peuvent pas être rappelées.

Les suggestions regroupent par adresse et coordonnées du départ et ville de destination. Le serveur contrôle le vendeur, les statuts, les montants disponibles, la devise, le départ commun et la présence des coordonnées. Il recalcule le plan à la confirmation. L’ordre minimise la somme des distances à vol d’oiseau par recherche exhaustive bornée à huit arrêts, départ commun et sans retour imposé. Les estimations routières utilisent getRoute, son cache et son quota, par tronçon avec OpenRouteService en mode OSM. OpenFreeMap reste un fond de carte. L’adaptateur observé expose des trajets entre deux points. Aucune matrice ni optimisation distante utilisée. Si le service manque, aucune durée ou distance fictive n’est affichée. Aucun recalcul par point GPS.

La transaction verrouille les missions dans un ordre déterministe. Les brouillons sont confirmés avec la transition existante dans la réservation. L’éligibilité exige l’accord pour les tournées, aucune autre mission active au départ, un véhicule pouvant porter le cumul connu et le respect du niveau. Le livreur reçoit une proposition groupée avec les villes, poids, nombre de colis, fragilité, estimation et rémunération totale. Le détail avant acceptation exclut les identités, coordonnées, numéros, codes et preuves des clients. Acceptation de tout le lot ou annulation de toute la transaction. Le refus d’une offre privée et son expiration ne la publient pas dans le réseau. La proposition générale est temporaire, les expéditions peuvent redevenir individuellement éligibles après expiration. Les étapes suivantes renvoient vers les missions existantes, avec clôture par colis. Le réseau et les partenaires indépendants restent rémunérés via IBXpress. Aucun paiement direct du vendeur ni portefeuille distinct. L’équipe personnelle et la livraison par le vendeur gardent leur traitement.

## Vérifications locales

- TypeScript sans émission sur les deux projets, vérification des différences Git et scripts ciblés listés ci-dessous.
- GPS simulé avec le vrai module, refus, retour des réglages, reprise sans deuxième démarrage, position simulée, mesure ancienne, 600 m ignorée, 180 m transmise, signal dégradé prolongé, indisponibilité réseau et retour, deux missions, fin partielle, changement de compte et expiration.
- PostgreSQL en mémoire avec schéma réduit. Ancienne signature OUT, droits et dépendances, disponibilité, chevauchement, pause, expiration, congé, exceptions, consentement, urgence, invitations répétées, rappels successifs, filtres, refus, poids cumulé, préparation de deux brouillons sans offre individuelle, expiration privée, rejet d’une attribution isolée, annulation avant acceptation, second essai et clôture partielle puis totale. Les essais séquentiels ne démontrent pas une course entre deux connexions physiques.
- Wallet en mémoire, sept transactions équilibrées. Réseau, attribution directe, collecte, livraison, annulation, incident, retenues, équipe personnelle, contrôles d’accès et rejeux. Le test Wallet et celui des tournées sont séparés. Aucun flux bancaire réel ni paiement de bout en bout d’une tournée.
- Rendu Edge via React Native Web avec données, routeur, capteurs et services simulés. Inspection de l’accueil, du profil, des missions, du planning, de l’annuaire et de la proposition à 370 × 745. Vérification des quatre destinations avec GPS désactivé et du Wallet. Le test des fichiers de routes et des liens profonds complète celui des pressions. Pas de rendu natif ni de validation visuelle de l’ensemble du site Next connecté.
- Ordre déterministe et chronologie commune vérifiés avec cent événements GPS et une transition réelle simulée.

| Comptage du scénario mobile simulé | Avant cette phase | Après |
|---|---:|---:|
| Fonctions API à l’ouverture | 3 | 3 |
| Appels en changeant les quatre onglets | 0 | 0 |
| Appels supplémentaires en 600 secondes logiques de radar connecté | 0 | 0 |
| Offre puis doublon | 1 | 1 |
| Retrait | 0 | 0 |
| Canaux livreur | 1 | 1 |

Le scénario de base comprend une mission et aucune préférence de tournée. Les tournées activées ajoutent une lecture lors de l’ouverture de Missions et de certaines modifications de la liste. Les transitions des composants ont pris 30 à 80 ms sur le dernier passage instrumenté. Ce ne sont pas des mesures Android. À l’ouverture du panneau vendeur mobile, la lecture du code donne deux appels principaux au lieu de quatre plus les devis des commandes. Les octets, la consommation batterie, les performances SQL à grande échelle et la latence de notification restent inconnus.

## Migrations et essais restants

Sur une copie isolée à jour des migrations 156 à 159, prévoir **160_delivery_hours.sql**, puis **161_delivery_runs.sql**. Le nouveau contrat d’API nécessite les deux migrations. La correction historique de 42P13 relève de 158_delivery_dispatch.sql. Ne pas supprimer manuellement la fonction en production. Aucune des deux nouvelles migrations ne change ses colonnes OUT. L’état des migrations du serveur n’a pas été lu.

1. Tester le binaire Android réel avec comptes vendeur, livreur et clients distincts. Vérifier les retours et ouvertures à froid de chaque écran, les réglages, GPS faible et désactivé, les permissions refusées ou approximatives, la veille, les restrictions d’économie d’énergie et le retour depuis une autre application. Mesurer les données mobiles et la batterie sur un trajet comparable avec et sans suivi.
2. Vérifier les notifications application fermée, l’expiration et les liens, la reprise après coupure, le canal vendeur et le chat réel, notamment le blocage et les signalements. Aucun mécanisme global de blocage entre utilisateurs n’a été validé dans la messagerie. Les numéros et le courriel doivent rester absents avant consentement. Tester les droits avec plusieurs sessions réelles.
3. Proposer deux à quatre colis, faire répondre deux livreurs simultanément, contrôler codes, compteurs de génération, preuves, collecte, indisponibilité d’un client, incident et annulation partielle. Vérifier l’isolation des cartes vendeur et acheteur et le rapprochement du Wallet par colis. Refaire écran verrouillé puis clôturer le dernier colis.
4. Restent partiels ou absents — prise en compte du volume et des créneaux contractuels par colis, limite de détour routier, réoptimisation après incident, carte unique de tournée avec arrêts numérotés, gestion groupée complète côté vendeur après proposition, présence en ligne fiable, prochain créneau public détaillé, statistiques de ponctualité et administration avancée des restrictions. Le partage de la mesure GPS conserve une écriture par mission. Pour plusieurs vendeurs, il faudra modéliser les dépendances collecte et remise, isoler chaque départ, gérer les autorisations de chaque vendeur, la capacité variable et les annulations indépendantes avant d’ouvrir cette possibilité.


## Fichiers de la phase

Web et scripts, base 30ad4fce

~~~text
 M app/api/delivery/driver/missions/[missionId]/progress/route.ts
 M app/api/delivery/driver/missions/route.ts
 M app/api/delivery/drivers/me/route.ts
 M app/api/delivery/missions/route.ts
 M app/api/delivery/network/route.ts
 M app/components/delivery/DeliveryHub.tsx
 M app/components/delivery/DriverLocationTracker.tsx
 M app/components/delivery/DriverMissionsPanel.tsx
 M app/components/delivery/SellerShipmentsPanel.tsx
 M app/driver-dashboard/page.tsx
 M app/lib/chat/service.ts
 M app/lib/delivery/apiTypes.ts
 M app/lib/delivery/driverMissionService.ts
 M app/lib/delivery/locationReminders.ts
 M app/lib/delivery/missionService.ts
 M app/lib/delivery/networkView.ts
 M app/lib/notifications/catalog.ts
 M app/lib/notifications/render.ts
 M scripts/test-delivery-gps.mjs
 M scripts/test-delivery-mobile.cjs
?? app/api/delivery/runs/route.ts
?? app/components/delivery/Plan.tsx
?? app/components/delivery/Runs.tsx
?? app/driver-dashboard/disponibilites/page.tsx
?? app/lib/delivery/runPlan.ts
?? app/lib/delivery/runView.ts
?? app/lib/delivery/steps.ts
?? app/lib/delivery/workPlan.ts
?? prisma/sql/160_delivery_hours.sql
?? prisma/sql/161_delivery_runs.sql
?? scripts/test-delivery-hours.mjs
?? scripts/test-delivery-planning.cjs
?? scripts/test-delivery-stops.mjs
~~~

Expo, base fc1f7dc. Les anciennes pages figurant en D ont été déplacées dans (main).

~~~text
 M src/api/driver.ts
 M src/app/driver/_layout.tsx
 D src/app/driver/gains.tsx
 D src/app/driver/index.tsx
 D src/app/driver/missions.tsx
 M src/app/driver/missions/[missionId].tsx
 D src/app/driver/profil.tsx
 M src/components/DriverSpace.tsx
 M src/components/driver/Compact.tsx
 M src/components/driver/Network.tsx
 M src/components/seller/SellerShipmentsPanel.tsx
 M src/features/driver/networkView.ts
 M src/features/driver/tracking.ts
 M src/features/driver/tracking.web.ts
 M src/features/driver/useDriverSpace.ts
 M src/features/notifications/deepLink.ts
?? src/app/driver/(main)/_layout.tsx
?? src/app/driver/(main)/gains.tsx
?? src/app/driver/(main)/index.tsx
?? src/app/driver/(main)/missions.tsx
?? src/app/driver/(main)/profil.tsx
?? src/app/driver/disponibilites.tsx
?? src/components/driver/DriverHeader.tsx
?? src/components/driver/Runs.tsx
?? src/features/driver/runView.ts
?? src/features/driver/steps.ts
?? src/features/driver/workPlan.ts
~~~
