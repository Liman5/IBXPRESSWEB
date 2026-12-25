# IBXpress · IBX Campaign Engine

> **Mise à jour du 25 décembre 2026** — [Studio, démonstration et vérifications](IBX_CAMPAIGN_STUDIO.md). Les chiffres d’archive ci-dessous concernent la version du 22 décembre. Les liens vers les aperçus locaux montrent les compositions actuelles.

Livraison locale du 22 décembre 2026 · Next.js et Expo · 30 modèles intégrés.

La navigation mobile ouvre désormais le catalogue dans Accueil. Les quatre familles de campagnes se pilotent indépendamment dans **Administration → Campagnes et apparence**. La migration est prête et sa persistance a été testée sur PostgreSQL local. La seule écriture externe réalisée pour cette livraison est l’archivage privé de vingt objets Cloudflare R2. Aucune campagne n’a été activée sur la plateforme publique.

[Planche des dix affiches](campaigns/posters.webp) · [Studio](campaigns/studio.webp) · [Lancement](campaigns/launch.webp) · [Interactions et placements](campaigns/interactions.webp)

![Les dix compositions signées IBXpress](campaigns/posters.webp)

Ces captures proviennent du rendu du studio dans Chrome, avec des données de démonstration. Les liens du tableau ouvrent chaque affiche à 1 080 × 2 400 px.

## Expérience mobile

- Les cinq onglets visibles sont **Accueil, Live, Panier, Messages et Profil**. Accueil reprend la Boutique existante sur `/products`. La route historique `/` redirige vers elle. Le retour par défaut cible Accueil.
- Les accès à la zone desservie (`/catalog`) et à l’état du service (`/connection`) se trouvent dans Profil → Paramètres. La cloche réutilise le composant de notifications partagé. Les badges Messages et Panier restent disponibles.
- Le lancement publicitaire suit le démarrage natif. Un même écran de démarrage, avec bouton Passer et zone sûre, couvre l’accueil déjà préparé jusqu’à la décision (3,2 s maximum, ou moins si la réponse est connue). Les images et le composant sont préparés avant l’affichage ; après le délai, aucune réponse tardive ne peut ouvrir un lancement. Le cache AsyncStorage est limité au flux de lancement public d’une même API, validé, ancré dans l’heure serveur et vieux de 120 s maximum. Il peut servir après un échec transport ou à 2,2 s si la réponse fraîche n’est toujours pas arrivée. Une réponse fraîche vide ou un refus HTTP invalide le cache ; une réponse tardive révoque le lancement de secours si sa révision a changé ou s’il est devenu inactif. Le cache ne contient aucune offre produit. Hors connexion, une pause faite depuis le dernier flux ne peut être connue avant expiration du TTL ou rétablissement du réseau.
- La priorité détermine le premier candidat. Si sa rotation est activée, le moteur avance dans les lancements participants à partir du dernier identifiant enregistré. La fréquence des pop-up est locale à l’appareil, en heures. Le moteur évite la superposition avec les invites de mise à jour et la recherche active.
- Le premier plan conserve les proportions de l’image. Un arrière-plan flouté occupe le reste de l’écran. Le dégradé inférieur protège la lisibilité. En mode affiche complète, la composition importée inclut déjà ses propres textes et sa marque.

## Catalogue et direction artistique

Les dix scènes initiales ont été conservées. La signature **IBXpress**, avec son X orange, reste indépendante du titre de campagne. Le rendu vectoriel superpose relief, ombre, contour, biseau, dégradés et reflets. Le titre peut occuper jusqu’à trois lignes. Le studio règle le texte, la taille, la finition, les couleurs et le mouvement. Les dix styles configurables sont mandarine 3D, chrome, or, cuivre, nacre, néon, éditorial ivoire (serif léger), affiche impact (sans serif droit et ombre imprimée), contour givré (double tracé creux) et numérique mono (lettres monospace et relief décalé). Les versions web et mobile réutilisent le même rendu SVG et les mêmes clés de contrat ; le serveur valide l’ensemble des styles. Aucune police ou dépendance native supplémentaire. Le mouvement peut aussi être désactivé. Les transitions de scène comprennent le fondu, le zoom, le glissement et le mode immédiat.

| N° | Écran et affiche | Sujet | Titre · finition · mouvement par défaut |
|---|---|---|---|
| 1 | [Shopping en ville](campaigns/posters/shopper.webp) | Cliente en veste orange, sacs de shopping | Le style en tête · mandarine · rebond |
| 2 | [Électronique](campaigns/posters/tech.webp) | Casque, smartphone et montre sur socles bleus | Futur immédiat · chrome · reflet |
| 3 | [Duo mode](campaigns/posters/fashion.webp) | Silhouettes féminine et masculine, fond ocre | Duo de style · or · ascension |
| 4 | [Objets en orbite](campaigns/posters/orbit.webp) | Basket, appareil photo et casque en suspension | En orbite · cuivre · rebond |
| 5 | [Beauté et accessoires](campaigns/posters/beauty.webp) | Flacons et bijoux, lumière rosée | Éclat nacré · nacre · reflet |
| 6 | [Maison et décoration](campaigns/posters/home.webp) | Fauteuil, végétation et rotin | Maison solaire · or · ascension |
| 7 | [Livraison](campaigns/posters/delivery.webp) | Livreur présentant le colis | En chemin · mandarine · glissement |
| 8 | [Grand événement](campaigns/posters/event.webp) | Coffret lumineux et rubans sur scène | Le grand rendez-vous · or · rebond |
| 9 | [Collection noir et or](campaigns/posters/gold.webp) | Montre sur satin noir | Édition prestige · or · reflet |
| 10 | [Shopping entre amis](campaigns/posters/mix.webp) | Personnages, sacs, casque et basket | À chacun son style · néon · glissement |

| N° | Pop-up | Interaction |
|---|---|---|
| 11 | Coffret cadeau | Ouverture du couvercle puis accès aux produits |
| 12 | Roue découverte | Rotation, ralentissement et mise en avant d’un produit de la sélection, sans attribution de gain |
| 13 | Vente flash | Décompte basé sur l’échéance et sélection des offres |
| 14 | Révélation progressive | Apparition successive des articles |
| 15 | Carte à gratter | Masque tactile, révélation après 24 cases et bouton accessible sans grattage |
| 16 | Carrousel | Défilement des offres et navigation manuelle |
| 17 | Coffret de fête | Ouverture festive avec confettis |
| 18 | Meilleures réductions | Classement par remise avec rangs |
| 19 | Petits prix | Prix d’entrée et articles par prix croissant |
| 20 | Offres groupées | Sélection multiple et recalcul de l’économie du lot |

| N° | Effet festif | Décor |
|---|---|---|
| 21 | Guirlande de Noël | Guirlande et ornements suspendus |
| 22 | Nouvel An | Éclats dorés |
| 23 | Neige légère | Descente de flocons |
| 24 | Lanternes du Ramadan | Lanternes suspendues |
| 25 | Festival commercial | Ballons et rubans |

| N° | Widget | Composition |
|---|---|---|
| 26 | Black Friday Premium | Podium contrasté, grandes cartes produits |
| 27 | Vente flash | Accents obliques, minuterie et défilement |
| 28 | Cyber Monday | Tracé électronique, chrome et contours lumineux |
| 29 | Déstockage exceptionnel | Tickets horizontaux aux bords perforés |
| 30 | Festival des bonnes affaires | Confettis et vignettes arrondies |

![Captures du studio avec produits de démonstration](campaigns/interactions.webp)

## Pilotage et diffusion

1. Ouvrir la famille voulue, créer un brouillon à partir d’un modèle ou dupliquer une campagne. Les formulaires, l’aperçu, l’enregistrement et l’activation sont propres à chaque famille.
2. Régler l’habillage, les médias, la durée de lancement (250 à 6 000 ms), l’intensité et la vitesse selon le composant. Vérifier les titres longs dans l’aperçu. Une affiche complète doit être préparée avec sa signature IBXpress.
3. Choisir les pages et les emplacements compatibles. Le studio permet de déplacer le widget ou de sélectionner sa zone. Accueil propose huit positions sous la recherche, avant et après les catégories, entre les catégories et les produits, sous la bannière, dans l’espace promotionnel, entre deux sections ou au-dessus de la navigation. Recherche et Catégories proposent la recherche et le bas d’écran.
4. Les décors peuvent occuper le bord de la zone système, l’en-tête, la recherche, la bannière, les cartes produits ou la zone commerciale selon la page. Ils laissent passer les gestes. Le bord de la zone système reste dans l’application.
5. Définir les produits, l’action, les dates et la priorité. Vérifier l’aperçu puis enregistrer, publier et activer. Le serveur retient les campagnes publiées et actives dès le début inclus et avant la fin exclue. Une campagne peut être arrêtée seule ou avec toute sa famille. Le bouton de pause collective désactive les campagnes actuellement actives de cette famille. Il ne bloque pas les publications ultérieures.
6. Consulter les 100 dernières révisions dans le studio. Une modification concurrente produit un conflit de version. Recharger avant de reprendre l’édition.

Le flux comporte au maximum douze lancements candidats, trois pop-up candidats, deux effets et deux widgets sur Accueil (un ailleurs), avec un seul widget par emplacement. L’affichage des fenêtres est séquentiel. Le cache mémoire dure 12 secondes, les requêtes simultanées sont mutualisées et l’écran actif se rafraîchit toutes les 60 secondes. Une désactivation peut donc prendre un cycle de rafraîchissement. Le client tient compte de l’heure serveur et surveille les échéances localement. Une offre expirée ou sans produits éligibles cesse d’être proposée.

## Offres et panier

La vue `ibx_offers` exploite le catalogue public et les promotions vendeurs. Le moteur filtre les produits disponibles avec image, prix en XOF et vendeur admissible. Les modes sont remise, prix croissant, promotion, vente flash, nouveauté, popularité, fin prochaine, sélection manuelle et stock. Les critères complémentaires portent sur catégorie, vendeurs, produits, bornes de prix, remise minimale, dates de promotion, quantité disponible et nombre de résultats.

Les ventes flash doivent correspondre aux prix constatés et être valides dans leur périmètre. Une promotion conditionnelle, à code, réservée au Live ou soumise à un minimum ne devient pas automatiquement une remise publique. Aucune remise supplémentaire n’est appliquée au panier.

**Économie du lot** = somme des anciens prix − somme des prix actuels. Le pourcentage vaut 100 × économie / somme des anciens prix, tronqué à deux décimales, ou zéro si le dénominateur est nul. Ainsi 90 000 F ramenés à 60 000 F donnent 30 000 F et 33,33 %.

Avant ajout, le serveur revalide la campagne, sa révision, les articles, les deux prix, les dates et le stock en tenant compte de la quantité déjà au panier. Une erreur laisse le panier intact. Les articles simples sont ajoutés ensemble dans le panier existant. Ceux qui demandent un choix passent par la fiche produit. La validation finale de commande reste celle d’IBXpress. L’ajout local ne réserve aucun stock.

## Ressources, accès et données

**Archives privées réelles.** Les dix PNG générés ont été réutilisés sans nouvelle génération. Les dix affiches WebP ont été composées avec le moteur de titres du studio sur un canevas de 360 × 800 à densité 3. La définition finale est celle de l’affiche composée. L’illustration sous-jacente a sa propre définition. Les clés dérivent du contenu avec les 20 premiers caractères de SHA-256. L’écriture est exclusive. Un contrôle HEAD a confirmé la taille et le type MIME de chaque objet dans R2. Il ne constitue pas une relecture intégrale des pixels distants.

| Ressource | Nombre | Octets cumulés | Utilisation |
|---|---:|---:|---|
| PNG originaux | 10 | 21 319 749 | Archive R2 privée et copie locale ignorée dans `dist/ibx-originals` |
| WebP sans lettrage | 10 | 1 305 062 | Fonds web de référence, servis à la demande par le domaine de l’API après déploiement |
| WebP signés | 10 | 2 066 162 | Affiches de référence de 158 182 à 344 324 octets, dossier de preuves et archive R2 privée |

**Bibliothèque administrée.** Le studio charge les nouveaux fichiers vers le serveur. Il accepte PNG, JPEG, WebP et un sous-ensemble de SVG géométriques sans liens, scripts ou styles externes. Le serveur vérifie le type déclaré et détecté, la limite de 4 Mo, les dimensions de 8 à 6 000 px et le plafond de 16 mégapixels. Sharp réoriente, redimensionne dans un cadre de 1 600 × 2 400 sans agrandir et produit un WebP qualité 84 limité à 2,5 Mo. Les imports SVG sont rasterisés. La bibliothèque publique conserve la version optimisée des nouveaux imports. L’archivage des PNG sources décrit ci-dessus concerne les dix créations de cette livraison.

Les objets publics destinés à la diffusion ont une clé unique sous `campaigns/{launch,popups,festive,widgets,shared}/`. Supabase contient les références et métadonnées. Le studio permet de rechercher, filtrer, prévisualiser, réutiliser et remplacer un visuel. Un remplacement change la référence de la campagne et conserve les autres utilisations. Une clé étrangère interdit de supprimer un visuel encore référencé. La suppression physique d’un fichier inutilisé peut rendre une ancienne révision impossible à reconstituer sans sauvegarde. Les archives privées sont séparées de cette bibliothèque. Aucun secret R2 n’est transmis au client.

**Contrôle des accès.** `/api/admin/appearance` impose la permission active `platform.manage` pour la lecture comme pour les écritures. `/api/appearance` expose la sélection publique par page et la revalidation des articles. Les règles de sélection internes sont retirées du flux. La migration [196](../prisma/sql/196_campaign_engine.sql) crée les tables `ibx_assets`, `ibx_campaigns`, `ibx_campaign_log`, les index de calendrier et de références, la fonction `ibx_campaign_audit`, son déclencheur et la vue `ibx_offers`. RLS et révocation des droits directs aux rôles clients protègent les données. Les opérations passent par le service serveur.

### Sauvegarde, application et retour arrière

Procédure à exécuter uniquement sur l’environnement désigné et autorisé. Les commandes ci-dessous illustrent une répétition sur un clone isolé dont le service PostgreSQL est déjà configuré.

1. Vérifier les rôles Supabase, le catalogue public de la migration 130 et les tables de promotions vendeurs (96/97). Vérifier la cible de connexion. Créer un export daté et tester sa restauration sur une base jetable. Conserver une copie des objets R2 référencés, leurs clés et leurs métadonnées.
2. Sur le clone uniquement, utiliser une session dédiée avec les identifiants gérés hors du dépôt.

```powershell
$env:PGSERVICE = 'ibx_campaign_clone'
$backup = 'ibx-avant-196-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.dump'
pg_dump --format=custom --file=$backup
if ($LASTEXITCODE -ne 0) { throw 'Sauvegarde interrompue' }
pg_restore --list $backup
if ($LASTEXITCODE -ne 0) { throw 'Archive illisible' }
psql -X -v ON_ERROR_STOP=1 -f prisma/sql/196_campaign_engine.sql
```

3. Rejouer les contrôles d’accès, un brouillon de chaque famille, une révision concurrente, la publication puis la pause, et un remplacement avec un objet de test. Valider le flux sur une application de recette avant activation.
4. Si un retour est nécessaire, suspendre les quatre familles, rétablir les versions compatibles du client et du serveur, conserver les tables additives et les objets. Pour un retrait physique autorisé après sauvegarde et contrôle des dépendances, retirer la vue, le journal, la table des campagnes avec son déclencheur, la table des médias puis la fonction d’audit, sans suppression en cascade. Restaurer d’abord sur un clone en cas d’incident de données. Aucune de ces opérations n’a été faite sur la production.

## Poids et compatibilité

Le projet cible Expo SDK 58, React Native 0.88.1 et le runtime 1.5.0. Le moteur réutilise Reanimated 4.7.1, Gesture Handler ~3.3.0, React Native SVG 15.16.0, Expo Image, Expo Linear Gradient, Expo Device et AsyncStorage. **Aucune dépendance ajoutée.** La version de Skia associée au SDK est 2.14.0. Le choix de SVG et Reanimated pour cette livraison évite d’introduire une bibliothèque graphique native supplémentaire. Les cartes MapLibre et React Native Maps ainsi que les fonctions LiveKit et WebRTC ont des usages existants et sont conservées.

Le chargement des composants est différé. Les boucles d’animation tiennent compte de la visibilité et de l’état actif. Les minuteries sont isolées. L’économie d’animations du système, une mémoire inconnue ou inférieure à 4 Gio ou une année antérieure à 2019 conduisent au niveau économique. Le niveau premium exige au moins 7 Gio et une année à partir de 2022. Les autres appareils utilisent le niveau standard. Les décors sont plafonnés à 5, 11 ou 20 éléments selon le niveau, et à 4 éléments statiques sur une carte produit. Ces seuils sont des choix de conception à confirmer par profilage.

| Export Expo local | Hermes, octets | Hermes gzip, octets |
|---|---:|---:|
| Android avant | 11 192 885 | 4 919 256 |
| Android après | 11 250 633 | 4 949 927 |
| Écart Android | +57 748 (+0,52 %) | +30 671 |
| iOS après | 11 034 283 | 4 852 525 |

Les exports Android contiennent tous deux 45 ressources pour 2 134 160 octets. Les supports de campagne restent hors de l’application installée. Gzip donne un ordre de grandeur du volume compressé. Ces mesures ne permettent pas de déduire le poids de l’APK. Les valeurs de départ de 70 Mo par architecture et plus de 200 Mo pour l’universel sont celles communiquées dans le brief. L’objectif ARM64 sous 85 à 90 Mo et la cible de 60 images/s restent à mesurer.

### Prochain build natif

L’introspection Expo locale a confirmé ARM64, la minification R8 et la réduction de ressources pour la configuration testée. Les règles de conservation LiveKit et WebRTC existantes sont maintenues. Un nouvel APK est nécessaire pour bénéficier des changements Gradle. Aucune nouvelle liaison native n’est requise par le code graphique. Avant toute OTA, comparer les modules réellement inclus dans les binaires installés et leur runtime. En cas d’écart, préparer un runtime distinct et distribuer d’abord un nouveau binaire compatible.

Depuis `C:\IBXpressMobile`, après autorisation de build, utiliser le profil adapté. Ces commandes EAS n’ont pas été lancées.

```powershell
eas build --platform android --profile preview
eas build --platform android --profile preview-armv7
eas build --platform android --profile preview-x64
eas build --platform android --profile preview-universal
eas build --platform android --profile production
```

Les profils correspondent respectivement à ARM64, ARMv7, x86_64, APK universel à quatre architectures et AAB Google Play. Comparer des APK signés de même profil à paramètres identiques. Vérifier en release le démarrage à froid avec et sans réseau, la mémoire, les images perdues, les gestes et les parcours sensibles après R8, notamment Live, appels, cartes, recherche, notifications, déconnexion, profil, panier de recommandations et invite de mise à jour.

## Recette et limites

Complément d’audit : 46 tests mobiles (dont 7 nouveaux) et 38 tests web ciblés réussis, TypeScript mobile/web sans erreur. Le studio réel a proposé les dix styles et les a rendus dans Chrome avec sélection/sauvegarde simulée. Planche locale : `dist/campaign-typography/studio-sheet.webp`, reproductible avec `node --import tsx scripts/verify-campaign-typography.mjs`. Les tests de démarrage simulent notamment une réponse de 900 ms, l’expiration/désactivation, le cache récent sur réseau lent et l’absence de lancement tardif. Le contrôle sur appareil natif reste distinct.


| Contrôle | Résultat constaté | Périmètre |
|---|---|---|
| Tests web Node | 1 521 réussis, 141 suites, 0 échec | Dont 36 tests ciblés sur les campagnes, les contrôles d’accès, les calculs, les conflits, les dates et les médias |
| Tests mobile Node | 39 réussis, 0 échec | Dont 6 tests de campagne et les tests existants du panier |
| TypeScript | Web et mobile sans erreur | Vérification sans émission |
| Next.js webpack | Succès, 63/63 pages statiques | Compilation locale avec paramètres de connexion de test. Avertissement de fraîcheur de Browserslist |
| PostgreSQL local PGlite | 130 exécutée, 196 rejouée deux fois, 30 modèles persistés et relus, 40 révisions | Dépendances du catalogue reproduites localement. Visibilité, stock, médias, droits, références et huit exclusions flash contrôlés |
| Chrome et React | 10 rendus de lancement, 10 pop-up, 5 décors, 5 widgets | Studio réel avec session, API et catalogue de test. Création, duplication, sélection, placement par clic, réduction des mouvements, bascule sombre, présence d’animations, largeur de 360 px |
| React Native Web | Dix parcours de pop-up réussis en 360 × 740 | Composant mobile réel en mode économique avec adaptateurs natifs, transport, panier et routeur simulés. Désélection, quantité existante, ajout, refus du lot puis nouvelle tentative et ouverture du panier |
| Expo | Exports Hermes Android et iOS réussis | Introspection des paramètres Android et comparaison des exports. Aucun APK produit |
| Cloudflare R2 | 20 objets privés vérifiés | Archivage réel des sources et affiches. Les imports publics par l’interface et les suppressions en environnement connecté restent à tester |

Les tests de navigateur ne mesurent ni le rendu des polices natives ni la fluidité. Le thème général de l’application reste réglé sur clair. La prévisualisation sombre du studio et la prise en compte du thème dans les composants ne démontrent pas un parcours mobile entièrement sombre. La lecture du code des onglets, redirections, badges et paramètres doit encore être complétée par une navigation réelle, y compris liens profonds, retour Android et lancement après une notification.

Aucun appareil, émulateur Android exploitable ou simulateur iOS n’a permis de vérifier l’interface native. Il reste à contrôler les encoches, les très petits écrans, les grands réglages d’accessibilité, le grattage tactile, le passage en arrière-plan, l’expiration et le redémarrage hors ligne sur téléphone. Le filtrage sur catalogue hébergé, les droits d’une session Supabase réelle, les sauvegardes croisées studio → API → téléphone et les achats sur données réelles n’ont pas été exercés. Aucun paiement n’a été initié.

### Reproduire les contrôles locaux

Les scripts de recette réutilisent PGlite et Playwright Core du laboratoire local ignoré `dist/livraison-tools`. Sur un poste vierge, indiquer les chemins de modules ESM avec `IBX_PGLITE` et `IBX_PLAYWRIGHT`, l’exécutable Chrome avec `CHROME_PATH` et le chemin du projet mobile avec `IBX_MOBILE`. Le mode `--render` régénère les affiches locales. Les résultats peuvent varier selon les polices du poste. Le script d’archive sans option d’envoi ne modifie aucun objet distant.

```powershell
Set-Location C:\IBXPRESSWEB
node --import tsx --test --test-concurrency=3 "tests/**/*.test.ts"
node node_modules/typescript/bin/tsc --noEmit --pretty false
node --import tsx scripts/verify-campaign-db.mjs
node --import tsx scripts/verify-campaign-studio.mjs
node --import tsx scripts/verify-campaign-mobile.mjs
node --import tsx scripts/archive-campaigns.mjs dist/ibx-originals
# Utiliser les variables de recette locales pour Next.js
node node_modules/next/dist/bin/next build --webpack

Set-Location C:\IBXpressMobile
node --import file:///C:/IBXPRESSWEB/node_modules/tsx/dist/loader.mjs --test "tests/**/*.test.ts"
node node_modules/typescript/bin/tsc --noEmit --pretty false
$env:EXPO_OFFLINE='1'
$env:EXPO_NO_TELEMETRY='1'
$env:EXPO_NO_DOTENV='1'
node node_modules/expo/bin/cli export --platform android --output-dir C:\IBXPRESSWEB\dist\ibx-retest-android --max-workers 2
node node_modules/expo/bin/cli export --platform ios --output-dir C:\IBXPRESSWEB\dist\ibx-retest-ios --max-workers 2
```

## Fichiers livrés

### C:\IBXPRESSWEB

La section administrative est chargée à la demande. La génération d’identifiant dans les chemins de stockage utilise désormais `globalThis.crypto.randomUUID()` pour permettre la compilation du composant de messagerie côté navigateur. La modification préexistante de `app/components/delivery/AdminCasesPanel.tsx` est extérieure à cette mission et a été laissée intacte.

- Modifié — `app/admin/page.jsx`
- Modifié — `app/lib/storage/paths.ts`
- Créé — `app/api/admin/appearance/route.ts`
- Créé — `app/api/appearance/route.ts`
- Créé — `app/components/admin/appearance/Preview.tsx`
- Créé — `app/components/admin/appearance/Studio.tsx`
- Créé — `app/components/admin/appearance/studio.module.css`
- Créé — `app/lib/appearance/art.ts`
- Créé — `app/lib/appearance/media.ts`
- Créé — `app/lib/appearance/model.ts`
- Créé — `app/lib/appearance/service.ts`
- Créé — `app/lib/appearance/validation.ts`
- Créé — `docs/campaigns/interactions.webp`
- Créé — `docs/campaigns/launch.webp`
- Créé — `docs/campaigns/posters.webp`
- Créé — `docs/campaigns/posters/beauty.webp`
- Créé — `docs/campaigns/posters/delivery.webp`
- Créé — `docs/campaigns/posters/event.webp`
- Créé — `docs/campaigns/posters/fashion.webp`
- Créé — `docs/campaigns/posters/gold.webp`
- Créé — `docs/campaigns/posters/home.webp`
- Créé — `docs/campaigns/posters/mix.webp`
- Créé — `docs/campaigns/posters/orbit.webp`
- Créé — `docs/campaigns/posters/shopper.webp`
- Créé — `docs/campaigns/posters/tech.webp`
- Créé — `docs/campaigns/studio.webp`
- Créé — `prisma/sql/196_campaign_engine.sql`
- Créé — `public/campaigns/beauty.webp`
- Créé — `public/campaigns/delivery.webp`
- Créé — `public/campaigns/event.webp`
- Créé — `public/campaigns/fashion.webp`
- Créé — `public/campaigns/gold.webp`
- Créé — `public/campaigns/home.webp`
- Créé — `public/campaigns/mix.webp`
- Créé — `public/campaigns/orbit.webp`
- Créé — `public/campaigns/shopper.webp`
- Créé — `public/campaigns/tech.webp`
- Créé — `scripts/archive-campaigns.mjs`
- Créé — `scripts/verify-campaign-db.mjs`
- Créé — `scripts/verify-campaign-mobile.mjs`
- Créé — `scripts/verify-campaign-studio.mjs`
- Créé — `tests/appearance/access.test.ts`
- Créé — `tests/appearance/engine.test.ts`
- Créé — `docs/IBX_CAMPAIGN_ENGINE.md` (ce rapport)

### C:\IBXpressMobile

Les fichiers `model.ts` et `art.ts` portent le même contrat que le web. Lors d’une évolution, conserver les deux versions synchronisées et déployer la compatibilité avant de publier un nouveau type de campagne.

- Modifié — `eas.json`
- Modifié — `plugins/withAndroidArchs.js`
- Modifié — `src/app/(tabs)/_layout.tsx`
- Modifié — `src/app/(tabs)/account.tsx`
- Modifié — `src/app/(tabs)/index.tsx`
- Modifié — `src/app/(tabs)/products.tsx`
- Modifié — `src/app/_layout.tsx`
- Modifié — `src/app/categories.tsx`
- Modifié — `src/app/search.tsx`
- Modifié — `src/components/ai/AiSearchBar.tsx`
- Modifié — `src/components/explorer/ExplorerTabs.tsx`
- Modifié — `src/components/layout/AppHeader.tsx`
- Modifié — `src/components/marketplace/ShowcaseProductCard.tsx`
- Modifié — `src/components/updates/UpdatePrompt.tsx`
- Modifié — `src/features/cart/CartProvider.tsx`
- Créé — `src/features/campaigns/art.ts`
- Créé — `src/features/campaigns/discovery.tsx`
- Créé — `src/features/campaigns/garland.tsx`
- Créé — `src/features/campaigns/launch.tsx`
- Créé — `src/features/campaigns/lettering.tsx`
- Créé — `src/features/campaigns/model.ts`
- Créé — `src/features/campaigns/motion.tsx`
- Créé — `src/features/campaigns/policy.ts`
- Créé — `src/features/campaigns/popup.tsx`
- Créé — `src/features/campaigns/surface.tsx`
- Créé — `src/features/campaigns/widget.tsx`
- Créé — `tests/mobile/campaigns.test.ts`

Les sauvegardes locales des fichiers mobile et les journaux de vérification se trouvent dans les dossiers et fichiers ignorés `dist/campaign-*` du dépôt web. Aucun commit, push, déploiement, envoi OTA, build payant ou changement de schéma de production n’a été effectué.

## Inventaire privé R2

Chaque ligne indique la clé de l’objet et son poids en octets. Les URL d’accès et les identifiants de stockage ne figurent pas dans ce rapport.

```text
campaigns/launch/originals/shopper-c8e89735a806cca7a74c.png 2065322
campaigns/launch/posters/shopper-7a1efd1064f29446c805.webp 158182
campaigns/launch/originals/tech-123ef190b0135e441dac.png 1932865
campaigns/launch/posters/tech-855821cae3bfd506c0d4.webp 165416
campaigns/launch/originals/fashion-d4cb58943d1eec73d5f1.png 2164816
campaigns/launch/posters/fashion-0bde0590bd5c1e8e9406.webp 192524
campaigns/launch/originals/orbit-5e4abc916ccab1794b70.png 1995391
campaigns/launch/posters/orbit-1de086cee40a783415a9.webp 160492
campaigns/launch/originals/beauty-d09c2196951a81eaf50e.png 2140785
campaigns/launch/posters/beauty-ce687ad3024ee1739d96.webp 176948
campaigns/launch/originals/home-6c6445ef6bd08b7a6d83.png 2667104
campaigns/launch/posters/home-25951db2712cdcfd2895.webp 344324
campaigns/launch/originals/delivery-85cb8caab04fd13f73e9.png 2174180
campaigns/launch/posters/delivery-8ec7b2952dc3e493d1ba.webp 214562
campaigns/launch/originals/event-5952ea6450c4e9d2f691.png 2022142
campaigns/launch/posters/event-6db43521daf692b8a9f2.webp 215182
campaigns/launch/originals/gold-cdf9e7b45bd1a218420b.png 2033259
campaigns/launch/posters/gold-6ba38bbe7438bb6849c0.webp 204848
campaigns/launch/originals/mix-2964e32c05db5f21b6c3.png 2123885
campaigns/launch/posters/mix-59e68c8f53f1be8f4400.webp 233684
```

## Provenance des illustrations

Les dix illustrations ImageGen existantes ont servi à la composition. Les titres et la signature sont ajoutés ensuite par le moteur graphique. Pour retrouver les instructions originales, joindre le préambule anglais suivant à la description de chaque scène, avec une espace entre les deux.

> Vertical 9:16 edge-to-edge premium marketplace launch artwork. Editorial advertising photography, luxurious material detail, striking composition with focus entirely in central 65% of width and upper 65% of height, quiet lower third for later type. No text, logos, branding, numbers, watermark or borders.

- `shopper` — Joyful young adult West African woman with rich dark skin, braided high bun, tailored tangerine jacket, arms full of orange and white shopping bags, ivory studio, candid energy.
- `tech` — A graphite smartphone, brushed aluminum headphones and smart watch staged on stacked dark metallic plinths, electric blue rim light, low angle.
- `fashion` — Two adult West African editorial models walking together, woman in flowing saffron dress, man in cropped black jacket and cream trousers, minimalist sand architecture, sunlit.
- `orbit` — Photoreal 3D still life: floating orange and cream sneaker, silver wireless headphones, compact camera and tiny orange parcels in orbit around a sculptural white torus in a peach studio.
- `beauty` — Rose quartz vanity still life with frosted peach cosmetics, gold hoop earrings and silk on pink onyx, water caustics.
- `home` — A sunlit elegant living room with curved linen sofa, sculptural side table, terracotta ceramics and woven pendants, dappled palm shadows.
- `delivery` — A smiling adult Black male motorbike courier wearing a plain orange helmet handing a neat kraft parcel towards camera, scooter and modern West African street softly behind.
- `event` — Grand shopping event, gigantic open orange gift box with metallic gold ribbons exploding into satin streamers and tiny shopping bags on a red-orange theatrical stage.
- `gold` — Black and gold luxury watch on folded black silk with a narrow arc of gold light, exquisite macro detail, cinematic.
- `mix` — Dynamic wide lens campaign of two smiling adult Black friends with shopping bags, a sneaker and headphones floating in foreground with wide orange graphic swoosh against sky blue.
