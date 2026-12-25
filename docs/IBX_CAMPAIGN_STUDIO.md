# IBXpress · Campaign Studio, IBX AI et affiliation

Version locale du 25 décembre 2026 · Administration → Campagnes et apparence

[Voir la démonstration sonore de 12 secondes](campaigns/IBXpress-demo.mp4) · [Tableau de bord](campaigns/dashboard.webp) · [Calendrier](campaigns/calendar.webp) · [Mode rapide](campaigns/studio.webp) · [Scènes et son](campaigns/sequence.webp) · [Interactions](campaigns/interactions.webp)

La vidéo montre l’écran de lancement « En orbite » puis le coffret cadeau. La capture provient du simulateur Chrome, à 720 × 1 600 pixels et 20 images par seconde. Le mixage des sept pistes a été ajouté au montage. Le catalogue et le panier de la démonstration sont fictifs. Elle ne mesure ni le son ni les performances d’un téléphone.

![Studio et aperçu du lancement sur le côté](campaigns/editor.webp)

## Créer et vérifier une campagne

1. Dans la vue d’ensemble, choisir la famille et le modèle. Le mode rapide permet de remplacer les textes, les couleurs et les médias. Le studio graphique ouvre les calques, la chronologie et les réglages détaillés.
2. Cliquer sur un élément, puis le déplacer. Les poignées servent à le redimensionner ou à le faire pivoter. Les repères aident à le centrer. La pile permet de réordonner, masquer, verrouiller, dupliquer et retirer les éléments. Les coordonnées sont proportionnelles au cadre. L’éditeur accepte jusqu’à 72 calques et 24 scènes. Un personnage doit disposer de son propre calque transparent pour passer devant un titre.
3. Dans **Animations et audio**, régler la durée, le déclenchement, les transitions et la visibilité des calques. Chaque scène peut recevoir son propre son. La piste musicale se règle séparément. La médiathèque accepte les MP3 et les WAV PCM simples de 16 bits, jusqu’à 4 Mo et 180 secondes. Activer le son dans le simulateur pour l’écouter.
4. Sélectionner les articles ou régler les filtres du catalogue. Vérifier les fiches avec options, les prix précédents et les quantités. Le pourcentage global utilise la somme des prix d’origine et le total de la sélection. Une remise absente ne crée pas d’économie fictive.
5. Choisir les pages et les emplacements compatibles, le fuseau, la période, les éventuelles répétitions et la priorité. Vérifier le calendrier à la date souhaitée. La disponibilité des articles affichés reste celle du catalogue consulté au moment du test.
6. Simuler une scène ou la séquence entière. Tester la pause, la reprise, le compte à rebours, la sortie anticipée, les sélections et l’expiration. Les erreurs identifiées ramènent au champ concerné. L’enregistrement du brouillon et la publication sont deux actions distinctes.

## Direction artistique

Le mot-symbole SVG reprend le lettrage gras de l’en-tête mobile, en l’absence d’un fichier maître officiel distinct identifié dans les dépôts. **IBX** utilise l’orange `#F97316` et **press** le noir `#000000`. Un fond blanc protège la lisibilité sur les visuels sombres. Le logo reste indépendant des images. Une affiche complète importée doit déjà porter sa signature si elle est souhaitée.

Les dix illustrations de lancement ont été conservées. Le studio ajoute les textes et les effets séparément. Les visuels de référence mesurent 1 080 × 2 400 pixels. Les titres utilisent des lettres SVG à plusieurs couches, avec dégradés, contours, relief, ombres et reflets. Le mobile anime ces éléments avec Reanimated. Ce choix conserve le moteur SVG existant sans ajouter Skia ni changer les dépendances natives.

![Dix compositions de lancement](campaigns/posters.webp)

Les deux premières rangées ci-dessous montrent les dix pop-up. Les cinq lignes suivantes associent chaque bannière commerciale à un aperçu de bandeau décoratif. Le produit de test des widgets est fourni par le catalogue simulé. Il peut être remplacé en modifiant la sélection.

![Dix pop-up, cinq widgets et cinq guirlandes](campaigns/details.webp)

Le coffret, la roue et la carte à gratter comportent une interaction et un accès direct aux articles. Le parcours type enchaîne l’introduction, la révélation, le produit, l’avantage, le choix des articles et la confirmation. Les boîtes et leurs couvercles sont des images séparées. Les motifs festifs se répètent selon la hauteur du bandeau.

## Studio et identité de campagne

Les quatre familles réutilisent le moteur existant. Accueil conserve le catalogue, aux côtés de Live, Panier, Messages et Profil. Les accès à la zone desservie et à la connexion restent dans les paramètres du profil. Les campagnes utilisent les offres et le panier existants. Une activation dépend de la date, de la révision, de la page et de la disponibilité. Le sélecteur élimine les conflits de zone et masque les pop-up et widgets sans offre. La fréquence des pop-up reste locale à l’appareil.

**Logo IBXpress** · Ouvrir le studio graphique, sélectionner le calque Logo IBXpress, puis Personnaliser. Le mode texte permet de régler le nom, la séparation des deux couleurs, la police, le fond ou sa transparence, le dégradé, le contour et l’ombre. Le mode image utilise une ressource de la bibliothèque. Les poignées, la pile et la chronologie règlent sa taille, sa position, son angle, son opacité, son animation et ses scènes. On peut dupliquer, masquer ou supprimer le calque puis rétablir le modèle officiel. Si le calque a été supprimé, choisir Ajouter un calque → Logo IBXpress. Cette opération reste propre à la campagne. Un bandeau festif commence sans signature. Une affiche complète masque les calques automatiques pour éviter un doublon. Les emplacements compacts de sélection et de révélation des pop-up reprennent le premier logo visible dans un cadre adapté à l’interface.

[Exemple de logo personnalisé](campaigns/logo.webp) · [Planche des dix styles](campaigns/typography.webp)

### Les 30 modèles revus

| Famille | Compositions et interactions |
| --- | --- |
| Lancements | [Shopping en ville](campaigns/posters/shopper.webp), [Électronique](campaigns/posters/tech.webp), [Duo mode](campaigns/posters/fashion.webp), [Objets en orbite](campaigns/posters/orbit.webp), [Beauté et accessoires](campaigns/posters/beauty.webp), [Maison et décoration](campaigns/posters/home.webp), [Livraison](campaigns/posters/delivery.webp), [Grand événement](campaigns/posters/event.webp), [Collection noir et or](campaigns/posters/gold.webp), [Shopping entre amis](campaigns/posters/mix.webp). |
| Pop-up | Coffret cadeau, Roue découverte, Vente flash, Révélation progressive, Carte à gratter, Carrousel, Coffret de fête, Meilleures réductions, Petits prix, Offres groupées. |
| Guirlandes | Guirlande de Noël, Nouvel An, Neige légère, Lanternes du Ramadan, Festival commercial. Décor transparent, densité adaptée à la taille et à la qualité. |
| Widgets | Black Friday Premium, Vente flash, Cyber Monday, Déstockage exceptionnel, Festival des bonnes affaires. Article vedette, prix et échéance issus de la sélection. |

Le choix typographique inclut l’or, le chrome, l’orange lumineux, les ballons nacrés, le néon, le relief commercial, l’éditorial ivoire, l’explosion rouge et jaune, le noir et or et le festival électrique. La musique et les six effets peuvent être remplacés. Le son des lancements et pop-up est activé par l’utilisateur. Les widgets et guirlandes restent silencieux pendant le défilement.

## IBX AI et autorisations

Dans le chat web, demander par exemple « Reprends Noël 2026 pour le Nouvel An, propose une autre sélection en électronique et prépare le 31 décembre à 18 h, heure d’Abidjan ». L’outil `campaigns.prepare` recherche la campagne et prépare une copie inactive. Il accepte jusqu’à huit dates et signale les conflits. La sélection peut rester dynamique ou être figée. Les fonctions du serveur contrôlent les prix, le stock et les droits. L’enregistrement d’une sélection fixe recontrôle ses offres. L’outil ne crée aucune remise.

La carte propose la simulation, la modification, l’ouverture dans le studio, l’enregistrement en brouillon, la confirmation et le refus. L’action `campaigns.saveDraft` utilise la confirmation IBX AI, une empreinte du contenu, le propriétaire de la proposition, une durée de validité de 15 minutes et une transition d’état conditionnelle. La publication et la programmation effective demandent une confirmation supplémentaire dans le studio. Une révision concurrente oblige à recharger. La mise en pause collective et la suppression de médias demandent confirmation.

La mémoire structurée consulte à la demande les 12 dernières décisions de l’administrateur dans le journal des campagnes. Les préférences reprennent le modèle, la finition et le fuseau. La copie de campagne conserve les références aux médias, les produits et la chronologie sauf changements demandés. Aucune série fiable de performances publicitaires par campagne n’a été identifiée pour alimenter cette mémoire. Le système n’en invente pas.

Les propositions nécessitent les droits IBX AI et un rôle administratif actif avec `platform.manage`. La qualité de vendeur ou d’affilié seule ne donne aucun accès. Les vérifications sont répétées à l’exécution et lors de l’ouverture dans le studio. L’API filtre les historiques et la migration 199 restreint la lecture directe des messages et actions de campagne. Le journal des actions conserve les décisions.

## Affiliation IBXpress

**Le programme est désactivé à l’installation.** Dans Administration → Affiliation, renseigner les conditions, l’admission manuelle ou automatique, les dates, les exclusions, les plafonds et le partage avant toute ouverture. La modification du texte impose une nouvelle acceptation. Un affilié suspendu ne peut plus créer de liens. Les règles et décisions sont journalisées.

- Sur le web et dans l’application, ouvrir l’espace affilié depuis le profil. Une fiche éligible propose la copie du lien et l’enregistrement dans la bibliothèque. La consultation recharge prix, stock et commission potentielle. Un article sorti du catalogue garde son dernier titre et son image. Le retrait de la bibliothèque conserve l’historique.
- Le lien HTTPS ouvre une fiche publique. Elle peut transmettre le produit et le code à l’application par le schéma `ibxpress://`. Le reçu anonyme est conservé localement jusqu’à la connexion et rattaché côté serveur. La perte du stockage, les navigateurs intégrés, un changement d’appareil ou une installation intermédiaire peuvent couper ce parcours.
- **Attribution** · Dernier clic distinct et admissible sur le même produit, enregistré et rattaché au client avant la création de la commande. Le même visiteur sur le même lien compte une seule fois par jour UTC. Un nouveau passage identique ce jour-là ne rafraîchit pas la date. La fenêtre vaut 7 jours par défaut, réglable de 1 à 90 jours. Le reçu expire. L’API limite la cadence et vérifie les identifiants. Les visites ne sont pas une preuve de vente. Les compteurs peuvent inclure des robots ou plusieurs navigateurs d’une même personne.
- Le tableau présente les 7, 30, 90 ou 365 derniers jours, le rapport commandes/clics, les visiteurs mesurés, les meilleures ventes, les montants en attente, approuvés, annulés et versés, ainsi que le solde global du portefeuille. Les montants de la période suivent la date des commandes attribuées. Le solde et les retraits peuvent inclure d’autres revenus.
- Les décisions d’adhésion demandent `partners.manage`. La configuration demande aussi `platform.manage`. La lecture des retraits administratifs et les versements demandent aussi `payouts.manage`. Les listes sont bornées à 500 membres ou liens enregistrés, 250 ventes récentes, 80 événements administratifs et 80 retraits parmi les 100 premiers membres affichés. Le détail personnel inclut jusqu’à 100 retraits. Les agrégats SQL portent sur toute la période.

[Tableau de bord affilié](campaigns/affiliation.webp) · [Configuration administrative](campaigns/affiliation-admin.webp) · Données de démonstration

### Calcul et protections

Le taux vendeur provient du circuit de paiement existant. `IBX_WALLET_PLATFORM_FEE_PERCENT` vaut 0 en l’absence de configuration. La part de l’affilié est fixée par défaut à 50 % de la commission partageable, plafonnée à l’équivalent de 10 % du prix net éligible. Le reste revient à IBXpress. Ces limites sont modifiables. Le taux de partage ne relève jamais le prélèvement vendeur. Le plafond par ligne est facultatif. Le montant affilié est arrondi à l’entier inférieur.

| Achat éligible de 20 000 FCFA | Commission réelle | Affilié | IBXpress | Vendeur avant autres opérations |
| --- | ---: | ---: | ---: | ---: |
| Taux nul | 0 | 0 | 0 | 20 000 |
| 6 % | 1 200 | 600 | 600 | 18 800 |
| 10 % | 2 000 | 1 000 | 1 000 | 18 000 |

La capture concerne les achats protégés payés en XOF par le portefeuille dont le grand livre et les lignes de livraison permettent de retrouver le prélèvement. Le calcul exclut le transport et tient compte des remises imputées. Les espèces et autres flux sans ventilation vérifiable sont exclus. Les taux, la version des règles, les limites et le délai sont figés au paiement. La ligne de commande d’origine reste unique même quand elle est répartie entre plusieurs colis.

La validation attend la livraison, la fin de la protection, le délai supplémentaire configuré à partir de la livraison (7 jours par défaut) et le dénouement des fonds. Les litiges bloquent le versement. Les remboursements diminuent l’assiette et la commission. Une annulation complète l’annule. Le rapprochement signale un ajustement survenu après crédit pour traitement contrôlé, sans reprise automatique sur le portefeuille.

Un administrateur distinct de l’affilié, du client et du vendeur confirme le montant. La procédure verrouille les lignes, vérifie la disponibilité du compte de commissions et l’état du portefeuille, puis utilise le grand livre existant. Le débit de la plateforme doit correspondre au crédit du client. Une clé unique par ligne empêche le double versement. Les retraits restent dans le portefeuille IBXpress.

## Médias et archives

Les 24 nouveaux WebP et 7 MP3 de `public/campaigns/studio/` pèsent ensemble 1 950 970 octets. Les ressources intégrées sont servies par le site. Les imports de l’administration suivent le circuit R2 de la médiathèque.

Le contrôle de l’archive privée Cloudflare R2 a confirmé 49 objets pour cette version. Les affiches antérieures sont conservées séparément.

| Dossier privé dans `campaigns/` | Objets | Octets |
| --- | ---: | ---: |
| `launch/originals/` | 10 PNG d’origine | 21 319 749 |
| `launch/posters/` | 10 compositions corrigées | 2 041 506 |
| `studio/originals/` | 5 planches PNG | 10 946 442 |
| `studio/webp/` | 24 éléments optimisés | 1 557 974 |

Le serveur vérifie l’identifiant autorisé, la taille, le type et l’empreinte SHA-256 de l’archive. Les 49 fichiers totalisent **35 865 671 octets**. L’administration peut rechercher et prévisualiser les sources privées puis confirmer la création d’une copie optimisée accessible aux clients. Cette copie a un nouveau nom et peut être publique dès son import. Le fichier privé reste intact. Le remplacement conserve un lien avec la version précédente. La suppression vérifie les dépendances.

Les images entrantes sont limitées à 4 Mo et 16 millions de pixels, avec vérification du contenu. La conversion WebP tient dans 1 600 × 2 400 sans agrandissement. À l’activation, l’API contrôle l’origine de l’URL, le type renvoyé en HTTPS et la taille de l’objet côté R2. Un test de publication intégrée reste nécessaire pour confirmer le comportement du domaine réellement configuré.

## Installation et dépendances

Appliquer uniquement après vérification du schéma cible et autorisation, dans l’ordre des migrations du dépôt.

| Script | Rôle |
| --- | --- |
| [196](../prisma/sql/196_campaign_engine.sql) | Socle existant des campagnes, offres, médias et révisions. |
| [197](../prisma/sql/197_campaign_studio.sql) | Composition, médias imbriqués et enregistrement de l’outil IBX AI. |
| [198](../prisma/sql/198_affiliation.sql) | Programme désactivé par défaut, tables privées, droits, attribution, calcul, contrôles de versement et statistiques. Nécessite les migrations de commandes, portefeuille et protection. |
| [199](../prisma/sql/199_campaign_memory.sql) | Vue des décisions, isolation des messages et actions administratifs, version précédente et provenance des médias. |

Aucune dépendance applicative ajoutée. Le panneau web utilise React, les gestes du pointeur, SVG et les animations du navigateur. Expo utilise les bibliothèques déjà intégrées, dont Reanimated, Gesture Handler, SVG, Expo Image et Expo Audio. Les modèles de données, validations et fonctions de dessin existent dans chaque dépôt. Maintenir les deux versions synchronisées. Les graphismes et les pistes restent servis à la demande. Les fichiers de démonstration et l’éditeur web ne sont pas embarqués dans le client.

## Vérifications du 25 décembre 2026

| Contrôle | Résultat et portée |
| --- | --- |
| Suites automatisées | 1 564 tests web et 46 tests mobiles réussis. TypeScript web et mobile sans erreur. Compilation Next.js locale réussie avec paramètres Supabase fictifs, 64 pages statiques. Avertissement sur l’ancienneté de la base Browserslist. |
| Éditeur Chrome | Calendrier, déplacement, calques, annuler et rétablir, transparence, restauration et suppression du logo, chronologie, compte à rebours de dix secondes, pause, saut, erreurs localisées, interactions, modes sombre et animé, 360 px. Les dix finitions ont été sélectionnées et rendues. Transport simulé. |
| React Native Web | Les 30 modèles ont rendu leur première scène avec un logo texte personnalisé puis une image. Les dix pop-up ont parcouru la sélection et le panier. Le scénario groupé couvre un échec et une nouvelle tentative. Contrôle du logo texte transparent, remplacé et supprimé en sélection. Modules natifs, catalogue et panier simulés. |
| Données de campagne | PGlite local avec 130, puis 196 et 197 rejouées deux fois. 30 modèles, 40 révisions, 8 exclusions des ventes flash, visibilité, stock, droits et références médias. |
| IBX AI | Tests des fonctions réelles avec transport Supabase simulé. Historique limité, copie sans écrasement, empreinte incorrecte, refus, approbation unique, rejeu, perte de permission. Aucun appel à un modèle distant ni dialogue en session administrative réelle. |
| Stockage | Lecture privée réelle des 49 objets, contrôle des empreintes et réencodage. Test du point d’import avec Supabase et transport S3 simulés, refus sans permission, type incorrect, copie non confirmée et deux clés exclusives différentes. Aucun nouvel envoi public. |
| Affiliation web | Chrome avec API simulée. Adhésion, sauvegarde, duplication évitée côté base, copie, partage, clic et rattachement, retrait de la bibliothèque, recherche, page d’administration, largeur de 360 px. |
| PostgreSQL local | 195 scripts exécutés sur 197, aucune erreur. Le laboratoire exclut 73 (suppression facultative) et 78 (embeddings). Accès anonyme, auto-affiliation, suspension, doublons, non-rétroactivité, zéro, 6 et 10 %, annulation, solde, deux validations concurrentes donnant un seul crédit et écritures équilibrées. Données et soldes fictifs. Serveur de test arrêté. |
| Retours et colis | Scénario PostgreSQL de quatre unités avec remise, plusieurs vendeurs et trois colis. Commission de 180 FCFA sur 3 600, puis 155 après remboursement partiel de 500, puis 110 après remboursement intégral de 900 pour une autre unité. |

Les scripts reproductibles incluent `verify-campaign-studio.mjs` (modes normal, `--edit`, `--perf`, `--render`, `--video`), `verify-campaign-mobile.mjs`, `verify-campaign-typography.mjs`, `verify-campaign-db.mjs`, `verify-affiliate-ui.mjs` et `trust-lab.mjs` dans le répertoire `scripts`. Le contrôle distant en lecture utilise `check-campaign-archives.mjs`. Les démonstrations graphiques ne prouvent pas la persistance sur un serveur hébergé.

### Performances mesurées et limites

- Sur un lancement local du studio dans Chrome sans interface visible, 868 ms entre l’injection du script et la disponibilité du bouton Mode rapide. Quatre ressources de campagne distinctes, 296 610 octets de fichiers locaux au premier tableau de bord. Le tas JavaScript indiqué par Chrome était de 12 619 791 octets. Ces mesures excluent le chargement de Next.js et la latence d’un réseau réel.
- Une autre exécution a compté 150 rappels d’animation en 2,50 s pendant le défilement du simulateur, soit environ 60 par seconde, avec un 95e centile à 16,8 ms et un tas JavaScript estimé à 15 319 966 octets. Il s’agit d’un échantillon court, sans mesure du rendu GPU, de la mémoire native ni du nombre d’images réellement présentées sur écran.
- Le client filtre les lancements et limite l’attente à 3,2 s. Le cache de secours est limité au flux de lancement, pendant 120 secondes, avec recours possible après 2,2 s. Ce sont des paramètres du code. Les tests couvrent la réponse vide, le retard, l’image défaillante et le repli hors ligne. Une mise en pause distante peut rester inconnue hors ligne jusqu’à expiration du cache. Le mode économique réduit les mouvements. Les particules, les animations hors écran et le son en arrière-plan devront aussi être vérifiés physiquement.
- Les exports Expo hors ligne Android et iOS ont abouti. Les fichiers Hermes mesurent **11 342 226 octets** sur Android et **11 126 188 octets** sur iOS, soit respectivement +26 413 et +15 604 octets depuis les exports du 23 décembre. Aucun APK ni AAB n’a été produit. L’objectif ARM64 de 85 à 90 Mo reste à mesurer. Le projet ne fournit pas ici de dossier Android compilable et Java et ADB n’étaient pas disponibles sur le chemin système.
- La configuration Expo locale indique la version et le runtime `1.5.0`. Aucun nouveau module natif n’impose à lui seul une reconstruction. Avant toute OTA, comparer avec le runtime et les modules réellement inclus dans les versions installées. Une incompatibilité nécessiterait un nouveau binaire.

### Ce qui reste avant mise en service

1. Sur un environnement d’intégration autorisé, comparer le schéma existant aux migrations. Tester les politiques RLS avec plusieurs comptes, le chat complet avec une vraie session administrateur, un vendeur sans droit, les confirmations et les révocations. Vérifier le domaine public R2, le CDN, les imports administratifs et le retour à une version antérieure.
2. Sur Android et iOS, comparer les cadrages, les zones sûres et les polices aux aperçus, vérifier les gestes, le son en mode silencieux, la fermeture, le passage en arrière-plan, le réseau lent et le redémarrage hors connexion. Contrôler le retour au catalogue, le live, la recherche, le panier, les messages et le profil. Mesurer démarrage, mémoire et défilement sur un appareil modeste et un appareil récent.
3. Tester le partage depuis une messagerie, le navigateur intégré, l’ouverture de l’application et la connexion différée. Refaire le parcours commande, litige et remboursement sur des comptes de test hébergés, en isolant les paiements. Vérifier la cohérence des taux, la surveillance des abus et le traitement des ajustements tardifs.
4. Avant l’ouverture de l’affiliation, faire valider les conditions commerciales, le taux applicable, le plafond, la répartition, la fenêtre d’attribution, le délai de retour et les habilitations. Aucune transaction réelle n’a été déclenchée.

Aucune section supplémentaire du cahier des charges n’est attendue. Aucun commit, push, déploiement, changement de schéma en production, envoi OTA, build payant ni activation de campagne n’a été réalisé.

## Fichiers créés ou modifiés

Inventaire local des deux dépôts pour le studio et sa suite. Le changement indépendant du panneau des dossiers de livraison est exclu.

### IBXPRESSWEB · 116 fichiers

```text
app/admin/page.jsx
app/api/admin/appearance/route.ts
app/api/ibx-ai/conversations/[conversationId]/route.ts
app/components/admin/appearance/Preview.tsx
app/components/admin/appearance/Studio.tsx
app/components/admin/appearance/studio.module.css
app/components/ibx-ai/IbxAiWorkspace.jsx
app/components/marketplace/Sidebar.jsx
app/components/marketplace/TopNavbar.jsx
app/lib/appearance/art.ts
app/lib/appearance/model.ts
app/lib/appearance/service.ts
app/lib/appearance/validation.ts
app/lib/ibx-ai/actions/actionsService.ts
app/lib/ibx-ai/context/session.ts
app/lib/ibx-ai/conversations.ts
app/lib/ibx-ai/orchestrator.ts
app/lib/ibx-ai/permissions/toolCapabilities.ts
app/lib/ibx-ai/tools/context.ts
app/lib/ibx-ai/tools/registry.ts
app/lib/ibx-ai/tools/types.ts
app/lib/ibx-ai/tools/writes.ts
app/marketplace/product/[id]/page.jsx
app/providers.jsx
docs/IBX_CAMPAIGN_ENGINE.md
docs/campaigns/interactions.webp
docs/campaigns/posters.webp
docs/campaigns/posters/beauty.webp
docs/campaigns/posters/delivery.webp
docs/campaigns/posters/event.webp
docs/campaigns/posters/fashion.webp
docs/campaigns/posters/gold.webp
docs/campaigns/posters/home.webp
docs/campaigns/posters/mix.webp
docs/campaigns/posters/orbit.webp
docs/campaigns/posters/shopper.webp
docs/campaigns/posters/tech.webp
docs/campaigns/studio.webp
scripts/archive-campaigns.mjs
scripts/trust-decision-cases.mjs
scripts/trust-lab.mjs
scripts/trust-rights-cases.mjs
scripts/verify-campaign-db.mjs
scripts/verify-campaign-mobile.mjs
scripts/verify-campaign-studio.mjs
scripts/verify-campaign-typography.mjs
tests/appearance/access.test.ts
app/affiliation/page.jsx
app/api/affiliation/route.ts
app/components/admin/appearance/Agenda.tsx
app/components/admin/appearance/Archive.tsx
app/components/admin/appearance/Canvas.tsx
app/components/admin/appearance/Editor.tsx
app/components/admin/appearance/stage.module.css
app/components/admin/appearance/work.module.css
app/components/affiliate/Board.jsx
app/components/affiliate/Links.jsx
app/components/affiliate/board.module.css
app/lib/affiliate.ts
app/lib/appearance/archive.json
app/lib/appearance/archive.ts
app/lib/appearance/audio.ts
app/lib/appearance/checks.ts
app/lib/appearance/score.ts
app/lib/ibx-ai/tools/campaignApproval.ts
app/lib/ibx-ai/tools/campaigns.ts
docs/IBX_CAMPAIGN_STUDIO.md
docs/campaigns/IBXpress-demo.mp4
docs/campaigns/affiliation-admin.webp
docs/campaigns/affiliation.webp
docs/campaigns/calendar.webp
docs/campaigns/dashboard.webp
docs/campaigns/details.webp
docs/campaigns/editor.webp
docs/campaigns/logo.webp
docs/campaigns/sequence.webp
docs/campaigns/typography.webp
prisma/sql/197_campaign_studio.sql
prisma/sql/198_affiliation.sql
prisma/sql/199_campaign_memory.sql
public/campaigns/studio/confetti-box.webp
public/campaigns/studio/confetti-lid.webp
public/campaigns/studio/deal.mp3
public/campaigns/studio/done.mp3
public/campaigns/studio/festive-christmas.webp
public/campaigns/studio/festive-lantern.webp
public/campaigns/studio/festive-newyear.webp
public/campaigns/studio/festive-party.webp
public/campaigns/studio/festive-snow.webp
public/campaigns/studio/gift-box.webp
public/campaigns/studio/gift-lid.webp
public/campaigns/studio/intro.mp3
public/campaigns/studio/open.mp3
public/campaigns/studio/popup-best.webp
public/campaigns/studio/popup-bundle.webp
public/campaigns/studio/popup-carousel.webp
public/campaigns/studio/popup-confetti.webp
public/campaigns/studio/popup-flash.webp
public/campaigns/studio/popup-gift.webp
public/campaigns/studio/popup-low.webp
public/campaigns/studio/popup-reveal.webp
public/campaigns/studio/popup-scratch.webp
public/campaigns/studio/popup-wheel.webp
public/campaigns/studio/product.mp3
public/campaigns/studio/select.mp3
public/campaigns/studio/velours.mp3
public/campaigns/studio/widget-black.webp
public/campaigns/studio/widget-cyber.webp
public/campaigns/studio/widget-festival.webp
public/campaigns/studio/widget-flash.webp
public/campaigns/studio/widget-outlet.webp
scripts/check-campaign-archives.mjs
scripts/verify-affiliate-ui.mjs
scripts/verify-affiliation.mjs
tests/appearance/continuation.test.ts
tests/appearance/studio.test.ts
```

### IBXpressMobile · 19 fichiers

```text
src/app/(tabs)/account.tsx
src/app/_layout.tsx
src/app/product/[productId].tsx
src/features/campaigns/art.ts
src/features/campaigns/discovery.tsx
src/features/campaigns/garland.tsx
src/features/campaigns/launch.tsx
src/features/campaigns/lettering.tsx
src/features/campaigns/model.ts
src/features/campaigns/popup.tsx
src/features/campaigns/startup.ts
src/features/campaigns/surface.tsx
src/features/campaigns/widget.tsx
src/features/cart/CartProvider.tsx
src/app/affiliation.tsx
src/features/affiliate.tsx
src/features/campaigns/checks.ts
src/features/campaigns/film.tsx
src/features/campaigns/score.ts
```

## Sources graphiques supplémentaires

Les cinq planches PNG ont été produites avec ImageGen puis découpées et encodées en WebP. Les noms ci-dessous renvoient au dossier local `dist/ibx-studio-originals/`. Les instructions de génération sont conservées pour les futures déclinaisons.

<details>
<summary>garlands.png</summary>

```text
Generate a transparent RGBA game UI texture atlas, square, FIVE SEPARATE evenly spaced horizontal cutout garlands for a high-end seasonal store. EXACTLY 5 stacked horizontal rows, same height, centered on y=10%,30%,50%,70%,90% respectively. Each a long thin ultra-wide lush photorealistic strand, width 98%, height at most 14% of canvas, all five FLOAT INDEPENDENTLY with generous transparent gutters; no backing, no frames, no typography, no numbers, no logo, no shadows on the transparent ground, no checkerboard. From top to bottom: 1. lush realistic green pine Christmas branches with red glossy baubles, gold bows, sparkling warm micro lights. 2. Metallic curly golden streamer ribbons with gold confetti and stars on thin gilded filaments. 3. Delicate crystalline blue and white six-point snowflakes of assorted sizes and tiny icy diamonds suspended on silvery twine. 4. Ornate illuminated warm Moroccan brass Ramadan lanterns with pierced filigree, small stars and crescent moons hanging from golden chains. 5. Vibrant cluster of glossy 3D balloons, curled ribbons and confetti in many bright colors. Beautiful crisp specular highlights, professional 3D product rendering.
```

</details>

<details>
<summary>sets.png</summary>

```text
A portrait 2:3 texture atlas for an advertising campaign. EXACTLY FIVE full bleed very wide horizontal photographic backgrounds stacked vertically touching, NO GUTTERS OR BORDERS. Each strip EXACTLY one fifth height. Boundary lines at 20%,40%,60%,80% canvas height. No typography, labels, logos, numbers or people. Designer CGI, volumetric light, crisp depth, luxurious intricate details. All strips have clean darker negative space for headline on LEFT half, small empty podium for merchandise toward RIGHT. From top to bottom: 1. ultra luxury matte black studio with dramatic gold ribbon spiralling around black and gold gift boxes on right, gold satin bows, shimmering gold sparkles. 2. Flash sale sunburst of intense golden yellow rays on orange, electric red lightning bolts and tangerine glossy speed trails, small plinth. 3. vibrant purple cyber neon tunnel in perspective, glowing cyan and hot pink circuit lines and neon rings around holographic pedestal. 4. Crimson velvet theater curtain, gold confetti and golden balloons, golden round podium and gleaming spotlights. 5. Aqua turquoise and fuchsia summer fiesta, colorful 3D balloons, streamers, candy-striped pink arch, floating glossy geometry. Stunning high budget marketplace advertising artwork.
```

</details>

<details>
<summary>stories.png</summary>

```text
Portrait advertising background atlas for mobile promotions, ratio 2:3. Fill edge to edge, STRICTLY 2 columns and 3 rows of identical square panels. Each panel a separate ultra polished 3D rendered product display set, NO borders, no gaps, NO text, NO logos, NO numbers, no lettering. All scenes have calm space across the top third for title overlay and strong focus lower center. Dramatic cinematic lighting, vivid, premium tactile materials, crisp specular highlights. Upper left: closed luxurious orange gift cube with oversized specular champagne gold ribbon bow on halo lit gold circular pedestal, floating gold stars, dark burnt orange velvet backdrop. Upper right: a circular ornate front facing glowing carnival prize wheel with alternating purple pink gold blank segments and bright marquee bulbs, on deep violet velvet stage. Middle left: brilliant electric zigzag lightning bolts of gold and white over cherry red warp speed rays, scarlet reflective steps at bottom. Middle right: jade green theater curtains opening onto a glowing illuminated mint product pedestal, shafts of light and swirling gold dust. Bottom left: glossy silver iridescent holographic foil ticket with perforated corners floating before midnight indigo glitter lights. Bottom right: Art deco rotating plinths on icy-blue glass concentric rings and pearl arches with elegant iridescent spheres, soft blue light. Perfectly even grid.
```

</details>

<details>
<summary>extra.png</summary>

```text
Square asset atlas. Fill edge to edge, STRICT 2 by 2 identical square quadrants, no frames, no gaps. Four separate luxurious 3D advertising backdrops for mobile, exceptionally detailed glossy commercial photoreal CGI with atmospheric highlights, clean dark negative space at TOP for overlay, stunning central scene in LOWER half. NO letters, logos, words, numbers, labels. Upper left: open metallic magenta gift box with lid flying off in a shower of rainbow curls and luminous gold stars, sparkling fuchsia stage. Upper right: three metallic gold winners podiums of varying height with laurels on a black and gold gala stage under warm spotlights, cascade of tiny golden particles. Bottom left: glossy orange shopping bags with blank price tags on lemon podiums on vibrant cobalt blue background, whimsical blue striped awning. Bottom right: stacked lavender, teal and purple glossy gift parcels wrapped together with satin ribbon, on turquoise plinth, rich deep teal stage with lilac ribbons swooping through the air.
```

</details>

<details>
<summary>lids.png</summary>

```text
Transparent RGBA sprite atlas for high-end retail interactive product animation. A square of four EXCLUSIVELY isolated cutouts on transparent background using a strict 2 by 2 grid, ample transparent padding in each quadrant. Luxurious photoreal CGI materials, frontal camera just above horizontal, studio reflections, high detail, warm light, no text or logos, no floor. Each column contains two disassembled gift box parts: top row ONLY two detached shallow lids with spectacular oversized satin bows, no boxes below them in their cells. Left lid orange with gold ribbon, right lid fuchsia with pearly pink ribbon. Bottom row ONLY matching two open lidless empty box bases wrapped with a single vertical ribbon, no bows on lower pieces. Bottom left tangerine with metallic gold ribbon and bottom right fuchsia with pearl pink ribbon. Exactly matching widths and camera between corresponding lid and base. All 4 parts centered at 25%/75% in both axes. Neither overlap nor touch. Do not add any other objects or decoration.
```

</details>
