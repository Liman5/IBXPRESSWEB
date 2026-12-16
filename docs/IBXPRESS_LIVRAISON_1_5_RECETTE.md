# IBXpress Livraison · recette de la version 1.5.0

## Périmètre

Cette note actualise le rapport réseau. La base mobile observée pour les corrections graphiques est 1aea96b, runtime 1.5.0, avec Expo Location et TaskManager. Le dépôt web observé est b5fb7292. Les migrations présentées ici sont des fichiers locaux. Aucun état de production n’a été vérifié.

## Mesures et méthode

Avant les corrections graphiques, exécution instrumentée du hook de chargement de 1aea96b et du minuteur de Missions avec des fonctions API simulées. Après correction, rendu des composants DriverSpace et Compact et du véritable fournisseur de données dans Edge, avec React Native Web, API et canal Supabase simulés. Le test fait avancer le temps logique de 600 secondes. Il compte les appels au niveau des fonctions API du livreur. Ni le trafic HTTP sur le fil, ni les connexions physiques, ni les octets transférés par le téléphone ne sont mesurés.

| Scénario | Avant | Après |
|---|---:|---:|
| Ouverture sur Accueil | 3 | 3 |
| Accueil vers Missions | 2 | 0 |
| Missions vers Gains | 2 | 0 |
| Gains vers Profil | 1 | 0 |
| Retour Accueil, puis Missions | 3 puis 2 | 0 puis 0 |
| 10 minutes disponibles sur Missions, canal fonctionnel, sans nouvelle mission | 12 | 0 |
| Abonnement dédié aux changements de mission dans l’espace ouvert | 0 | 1 |
| Nouvelle offre répétée avec la même révision | Pas de réception immédiate | 1 lecture ciblée |
| Retrait de la même offre avant acceptation | Attente du prochain chargement | 0 appel |
| Reconnexion simulée | Non mesuré | 1 synchronisation des missions |

Sur la dernière exécution, les retours Accueil et Missions ont pris 27 et 23 ms jusqu’à deux trames de navigateur. La mesure inclut le pilote de test qui affiche les pages déjà montées. Elle n’inclut ni les transitions natives ni les temps réseau. Pas de chronométrage comparable avant correction. Le client Supabase est partagé avec l’application. Les autres abonnements de l’application, la cloche, FCM et les transmissions GPS sont exclus de ce tableau.

Le chargement global venait du hook créé par écran, du chargement au montage puis au retour au premier plan de l’écran, de la relance du profil commun et du minuteur de 90 secondes. Le layout Expo garde quatre onglets et un fournisseur par compte. Les données sont en mémoire, les requêtes simultanées de liste, profil, historique et gains sont regroupées. Le catalogue géographique est réutilisé pendant 30 minutes. Les documents lisent le même dossier. L’historique des missions utilise des pages de 30. Les gains sont affichés par 20 dans la limite de la réponse existante. Les cartes se chargent sur demande.

## Réception des missions

La migration 158 utilise les candidats autorisés par le serveur. Chaque signal contient la mission, le compte destinataire, la révision, le type et les dates. La politique RLS limite la lecture au destinataire. Une offre nécessite une lecture ciblée authentifiée car le signal ne contient ni les coordonnées ni les détails du colis. Le serveur contrôle encore l’acceptation. Le cache écarte les révisions anciennes et les doublons. Un retrait de carte disponible est local. La fin d’une mission attribuée entraîne une lecture de son état. L’échéance d’une proposition est contrôlée localement et côté serveur.

Le canal est fermé en arrière-plan. Les notifications existantes restent le chemin de réveil. Après une interruption ou un retour avec une liste ancienne, une resynchronisation des missions est permise. En cas d’indisponibilité du canal, le secours est espacé à trois minutes. Le radar lui-même ne communique jamais avec le réseau. Les permissions de publication Supabase et la distribution FCM sont à vérifier en recette. La migration ajoute la table à supabase_realtime si la publication existe. Le coût des écritures par destinataire et la rétention des signaux restent à mesurer à grande échelle.

## Interface et fonctions

- L’accueil comporte identité, disponibilité, message GPS si nécessaire, carrousel, Wallet IBX, missions actives, indicateurs et trois raccourcis. Les trois WebP pèsent ensemble 77 850 octets et se trouvent dans le projet mobile sous assets/livraison/route1.webp à route3.webp. Ils servent de ressources locales de secours. La rotation de six secondes s’arrête hors écran. L’administration peut envoyer un WebP à R2, modifier le titre, déplacer ou masquer un visuel. Aucun transfert externe réalisé.
- L’accès au portefeuille ouvre /wallet avec le contexte courier dans le Wallet IBX commun. L’espace Gains conserve les statistiques par devise et les références de mission. Les recommandations et bannières sont gratuites. Aucune intégration publicitaire.
- Le compte permet la galerie, la caméra, la modification du nom affiché et des données autorisées. Les contrôles de disponibilité et de candidature aux missions exigent un avatar. Le dossier légal reste distinct. L’accès au véhicule réutilise le dossier existant. Vérifier la modification d’un véhicule déjà approuvé avec les rôles réels.
- Les partenaires affichent les propositions encore ouvertes et les cinq dernières livraisons présentes dans les cent plus récentes du livreur. Une mission peut ouvrir le fil existant avec une carte de contexte vérifiée côté livreur. Les codes, incidents, preuves et versements restent propres à chaque mission.
- Les performances proposent jour, semaine, mois UTC et total. Réussite et annulations sont rapportées aux missions clôturées. Les réponses acceptées sont rapportées aux réponses acceptées ou refusées. Pour les échecs et retours, la date de mise à jour sert de repère en l’absence d’une date de clôture spécialisée. Aucune ponctualité calculée sans échéance fiable.
- Les six textes pour le Togo sont des projets sans publication automatique. Le panneau web permet l’édition en nouvelle version, la prévisualisation, la publication datée et l’archivage. Le reçu est rattaché à une version précise avec date serveur. Le profil signale les nouvelles acceptations nécessaires. Les textes publiés sont réutilisés tant que l’index de versions reste identique. Faire vérifier les projets par l’administration et un juriste togolais avant publication. Référence de contexte pour la confidentialité — [IPDCP du Togo](https://ipdcp.tg/ipdcp/cadre-juridique/).

## GPS et sécurité

Le blocage de la base 1.4.0 venait de l’absence de configuration et de tâche natives, ainsi que de l’arrêt explicite des relevés au changement d’état de l’application. Le projet 1.5.0 contient déjà ces éléments. L’introspection Expo confirme ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION, ACCESS_BACKGROUND_LOCATION, FOREGROUND_SERVICE_LOCATION et le mode iOS location. Vérifier aussi FOREGROUND_SERVICE, POST_NOTIFICATIONS, la visibilité de la notification de service et l’autorisation iOS Toujours dans le binaire installé. Voir [Expo Location](https://docs.expo.dev/versions/latest/sdk/location/) et [TaskManager](https://docs.expo.dev/versions/latest/sdk/task-manager/).

La demande native, la résolution du fournisseur Android lorsque possible, le retour des réglages et la vérification d’un point récent sont enchaînés. Une seule tâche est partagée entre missions. La disponibilité commerciale est indépendante. Les envois sont espacés de huit secondes en mouvement et de 45 secondes en cas d’immobilité ou de très faible déplacement. Le contrôle de fraîcheur rejette les points de 30 secondes ou plus, les précisions supérieures à 100 m et les points déclarés simulés. Le dernier point utilisé pour la déduplication reste en mémoire.

La libération ou livraison locale retire immédiatement l’identifiant. Une clôture distante est détectée à la synchronisation ou au prochain refus du serveur. Sans renouvellement de la session de suivi pendant deux minutes, la tâche s’arrête au prochain contrôle. Ce choix de confidentialité peut exiger une reprise après une panne réseau prolongée. Aucune poursuite garantie après arrêt forcé du processus. Tester le stockage de session iOS écran verrouillé, les modes économie de batterie et les restrictions constructeur. Le web reste limité aux capacités du navigateur.

## Validations isolées

- scripts/test-delivery-wallet.mjs utilise PostgreSQL en mémoire avec les fonctions de rémunération, les comptes, le registre et les déclencheurs réels sur un schéma réduit. Acceptation réseau et directe, codes de collecte et de livraison, tentative de rejeu, libération à zéro heure et délai non nul, annulation, événement d’incident suivi d’un échec, équipe vendeur, conflit de montant et deux types de retenues. Sept transactions équilibrées. Trois gains de 100 unités fictives, dont 100 disponibles et 200 retenues après exercice des deux retenues. Aucun débit de compte vendeur. La plateforme finance le compte livreur. Pas de paiement réel ni de test du prestataire. L’incident est représenté par un événement SQL et ne valide pas tout le circuit d’assistance.
- scripts/test-delivery-dispatch.mjs vérifie le ciblage, la visibilité par compte, les retraits, le contrôle photo, le poids cumulé, deux missions simultanées, les périodes, les brouillons, l’archivage et la distinction des reçus. Le schéma réduit ne reproduit pas toutes les fonctions de charge ni la concurrence de production.
- scripts/test-delivery-gps.mjs simule les modules natifs, le refus et retour de réglages, le service Android, les points invalides, l’immobilité, les clôtures, le changement de compte et l’expiration.
- scripts/test-delivery-mobile.cjs vérifie les appels, le canal simulé, les révisions, la pause et la reprise, la reconnexion et la destination Wallet. Les captures du corps des quatre pages ont été examinées à 370 × 745. En-têtes natifs, icônes, boutons secondaires, routeur, photo et services externes sont simulés ou absents de ce banc. Aucun essai matériel.
- TypeScript sans émission sur les deux projets. Les tests sont exécutables avec Node depuis le dépôt web. Les tests isolés utilisent les outils locaux de dist/livraison-tools, PGlite et Playwright Core avec Edge. Les scripts mobiles prennent en argument facultatif le chemin du projet Expo.

## Migrations et diffusion

Vérifier la présence de 156_delivery_network.sql et des migrations historiques du Wallet, notamment 20, 65, 72 et 116. Les nouveaux fichiers dans prisma/sql sont à valider dans l’ordre suivant sur un environnement de recette isolé.

1. 157_delivery_wallet_integrity.sql protège les rejouements, les rôles d’exécution, les références de livraison et la retenue sur le compte de la bonne mission. Aucun recalcul des anciennes écritures.
2. 158_delivery_dispatch.sql ajoute le canal ciblé, le contrôle photo, le contrôle du poids cumulé et les statistiques. Vérifier la publication et la capacité de diffusion avant activation.
3. 159_delivery_publications.sql ajoute les paramètres du carrousel, les textes et reçus. Aucun texte n’est publié.

Aucune nouvelle dépendance native sur la base 1.5.0. Une OTA est envisageable pour un binaire 1.5.0 contenant les modules et permissions inspectés après validation du serveur, du canal et du binaire. Le runtime 1.4.0 nécessiterait un nouveau build pour le suivi en arrière-plan. Aucun build, envoi R2, commit, push, déploiement, OTA ou changement de production effectué pendant ces corrections.

## Essais restant à réaliser

1. Sur Android modeste et téléphone récent, vérifier la barre blanche, les zones de sécurité, les textes agrandis, les quatre onglets, les retours, la rotation manuelle et automatique, l’usage en plein soleil et les images R2. Contrôler la progression et la reprise des transferts. Les preuves permettent de réessayer dans l’écran. Pas de reprise multipart persistante ou de progression chiffrée générale.
2. Avec deux livreurs, un vendeur et un client fictifs, mesurer dix minutes au repos, publier, annuler, proposer en direct, accepter en concurrence et vérifier le retrait immédiat. Comparer les octets, la batterie, les trames Realtime, FCM et les appels HTTP séparément. Tester FCM simultané, écran verrouillé, perte de réseau et démarrage à froid.
3. Refuser puis autoriser le GPS, désactiver le fournisseur, revenir des réglages. Accepter deux courses, mettre la recherche en pause, ouvrir une autre application, verrouiller, clôturer successivement et contrôler les positions accessibles à chaque partie. Vérifier l’arrêt de la notification et des relevés après la dernière mission. Tester le dépassement du niveau et les limites véhicule. Faute de volume de colis ou d’échéance contractuelle exploitable, aucun algorithme complet de faisabilité par volume, distance et délai n’a été ajouté.
4. Contrôler les codes et compteurs avec expiration, rejouement et perte de connexion, les preuves privées, les droits de consultation et la contestation. Contrôler les états Wallet sur une pile de recette avec paiements désactivés.
5. Vérifier les textes et l’administration avec des rôles réels. Les fonctions avancées non achevées de la première phase comprennent le guidage virage par virage, l’orientation et l’animation continue des marqueurs, la file persistante hors ligne, l’annulation systématique des requêtes, les contrôles administratifs étendus des anomalies et le paramétrage détaillé du classement. Les opérations sensibles restent soumises au serveur.