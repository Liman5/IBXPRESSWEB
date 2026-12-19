# IBXpress • Centre de confiance et de sécurité

**Bilan de livraison locale au 18 décembre 2026**
Base web 92c69617 et application Expo voisine. Travaux en cours, sans publication ni validation du propriétaire.

## 1. Résumé exécutif

Les contrôles locaux couvrent désormais le paiement réparti entre plusieurs vendeurs, le gel d’une seule unité, la sortie des fonds sur décision indépendante, les commissions en espèces et les reprises concurrentes. Deux variantes de l’historique SQL passent sur PostgreSQL isolé. Le dernier passage de la suite Node compte 1 472 succès. Les deux clients passent TypeScript.

**Décision recommandée — maintenir les opérations sensibles fermées.** Il reste 22 scénarios partiels, des parcours applicatifs incomplets et des dépendances contractuelles. Un montant équilibré en base ne démontre ni la réception de fonds externes ni le droit d’en disposer. Aucune opération réelle, publication, migration distante, modification d’environnement, livraison web, OTA, compilation native, lecture des secrets de production, validation Git ou envoi au dépôt distant.

## 2. État des 14 phases

|Phase|Objet|Total|Existant vérifié|Implémenté|Testé|En cours|Bloqué|Résultat et limite|
|---:|---|---:|---:|---:|---:|---:|---:|---|
|0|Inventaire|99|25|40|0|34|0|Références et écarts versionnés. Schéma installé inconnu.|
|1|Règlements|368|0|12|14|336|6|36 projets. Revue juridique, identité et acceptations à finaliser.|
|2|KYC et confiance|96|0|0|14|76|6|Justificatifs, capacité et progression en SQL. Quatre niveaux conservés.|
|3|Sécurité financière|69|0|0|0|65|4|Réservation et rejeu concurrents. Rapprochement chez le prestataire en attente.|
|4|Espèces|70|0|0|2|66|2|Dette et reprise simulées. Encaissement global ambigu refusé.|
|5|Calendrier|94|0|0|3|91|0|Échéances et reprise testées sur dates simulées. Horloge réelle à qualifier.|
|6|Litiges|104|0|1|7|96|0|Gel à la quantité et attribution. Parcours complet entre acteurs à vérifier.|
|7|Médiation|65|0|0|2|63|0|Droits SQL et confidentialité testés. Stockage et révocation distante en attente.|
|8|Décisions|117|0|15|8|94|0|Exécution et retour en laboratoire. Moyens externes fermés.|
|9|Incidents|89|0|0|5|83|1|Sanctions, levée et indicateurs. Aucune provision financée.|
|10|Administration|88|0|0|1|87|0|Configuration versionnée. Recette des profils et permissions à compléter.|
|11|Web et Expo|106|0|0|0|106|0|Composants et reprise ciblés. Essais complets sur téléphone en attente.|
|12|Recette|91|0|0|69|22|0|22 résultats partiels. Les réussites locales ne valent pas acceptation.|
|13|Revue finale|78|17|0|0|61|0|Rapport de livraison locale. Clôture réservée au propriétaire.|
|**Total**||**1 534**|**42**|**68**|**125**|**1 280**|**19**||

Les phases suivent les dépendances du [plan](MASTER_PLAN.md). Les fiches de phase et la chronologie des corrections se trouvent dans [PROGRESS](PROGRESS.md).

## 3. État des 1 534 exigences

La lecture des [70 sections](MISSION.md) et de la [consigne finale](FINALISATION.md) a été rapprochée de la [matrice des exigences](REQUIREMENTS_MATRIX.md). Les deux sources correspondent aux pièces fournies après normalisation des fins de ligne. Le générateur contrôle les identifiants et descriptions. Les fichiers cités incluent des cibles de développement. La colonne de preuve et la limite précisent le périmètre. Certaines preuves couvrent un groupe d’exigences et ne démontrent pas chaque interaction de bout en bout.

Les **19 blocages** concernent six questions d’application des textes (§6), six lignes du barème à cinq niveaux (§11), six opérations et capacités de paiement (§18–19) et la comptabilisation d’une réserve sans dotation approuvée (§50). Les 1 280 lignes en cours incluent aussi du développement local et des essais manquants. Couverture officielle selon la règle du registre, **0 / 1 534 = 0,00 %**. Le propriétaire n’a attribué aucun visa.

## 4. Résultats des 91 scénarios de recette

|Groupe|Total|Réussites locales|Partiels|
|---|---:|---:|---:|
|§64 Fonctions|44|40|4|
|§65 Finance et sécurité|29|27|2|
|§66 Non-régression et consignes|18|2|16|
|Total|91|69|22|

La [matrice de recette](TEST_MATRIX.md) restitue les 91 libellés, les résultats et leurs preuves. Elle comprend aussi des consignes. Les lignes partielles sont V-TS-64-010 (recommandation), 032 (preuves), 036 (frais), 043 (notifications), V-TS-65-027 (rapprochement), 028 (invariants après chaque scénario) et V-TS-66-001 à 016 (parcours transversaux). Aucun résultat partiel n’est compté parmi les réussites. Le succès d’une simulation porte exclusivement sur les assertions indiquées.

## 5. Fonctionnalités réellement opérationnelles

- **Exécuté en base isolée** — contrôles concurrentiels du registre, vérification du montant et de la clé de rejeu, plafonds et extinction des dettes, suivi des colis, réclamation tardive, affectation du dossier, décisions et écritures, renouvellement et recours KYC.
- **Exécuté dans le navigateur** — lecture d’un article, saisie de deux unités sur trois, constitution de colis, contrôle d’un état vide et d’un accès refusé, reprise IndexedDB. Les réponses applicatives sont simulées.
- **Exécuté hors appareil** — vérification TypeScript et action de retrait Expo avec stockage et transport simulés. Les opérations externes, la livraison physique et les publications restent hors du périmètre démontré.

## 6. Fonctionnalités existantes réutilisées

Réemploi des portefeuilles et du registre à partie double, des commandes, lignes, promotions et missions, des codes et retours de livraison, des profils de vendeur et de livreur, des comptes administrateurs, des conversations et messages, de la cloche, de la maintenance, du stockage privé et des parcours Next et Expo. Aucune deuxième messagerie, aucun solde parallèle d’utilisateur. Les créances sur espèces sont séparées du disponible numérique.

## 7. Fonctionnalités nouvellement implémentées

Ajouts principaux dans les deux passages locaux. Le manifeste associe les unités à une expédition avant paiement. Les conditions de protection sont figées. Les droits sont ventilés par vendeur et mission. Les demandes de remboursement suivent des transitions contrôlées. La supervision comporte priorité, affectation, consultation des justificatifs, échéances, audit et conservation sur demande. Les propositions de progression et de paramètres nécessitent un second contrôle.

<details>
<summary>Inventaire du travail local • 146 chemins dans le dépôt web et 9 fichiers Expo concernés</summary>

Le premier inventaire provient de l’état Git, fichiers non suivis compris. Il couvre le travail local cumulé. Le second suit les modifications du projet voisin. Les bases et journaux temporaires de dist sont exclus.

```text
C:\IBXPRESSWEB
app/admin/layout.jsx
app/admin/page.jsx
app/admin/trust/overview/page.tsx
app/admin/trust/page.tsx
app/admin/trust/review/page.tsx
app/admin/trust/settings/page.tsx
app/api/admin/team/route.ts
app/api/admin/wallet/withdrawals/[withdrawalId]/route.ts
app/api/cron/maintenance/route.ts
app/api/delivery/admin/cases/route.ts
app/api/delivery/admin/drivers/[driverId]/documents/route.ts
app/api/delivery/admin/drivers/[driverId]/route.ts
app/api/delivery/admin/drivers/route.ts
app/api/delivery/driver/missions/[missionId]/delivery-code/route.ts
app/api/delivery/drivers/apply/route.ts
app/api/delivery/network/route.ts
app/api/delivery/publications/route.ts
app/api/trust/access/route.ts
app/api/trust/business/route.ts
app/api/trust/legal/route.ts
app/api/trust/mediation/route.ts
app/api/trust/overview/route.ts
app/api/trust/packing/route.ts
app/api/trust/protection/route.ts
app/api/trust/review/route.ts
app/api/trust/settings/route.ts
app/api/wallet/dashboard/route.ts
app/api/wallet/webhooks/[provider]/route.ts
app/cart/page.jsx
app/components/delivery/AdminCasesPanel.tsx
app/components/delivery/AdminTeamPanel.tsx
app/components/delivery/DeliveryHub.tsx
app/components/delivery/DriverApplicationForm.tsx
app/components/delivery/SellerShipmentsPanel.tsx
app/components/layout/AppFooter.jsx
app/components/trust/TrustCenter.tsx
app/driver-dashboard/page.tsx
app/lib/admin/adminService.ts
app/lib/delivery/adminPolicy.ts
app/lib/delivery/casePolicy.ts
app/lib/delivery/caseService.ts
app/lib/delivery/driverDocuments.ts
app/lib/delivery/driverQueries.ts
app/lib/delivery/missionMappers.ts
app/lib/delivery/missionService.ts
app/lib/delivery/networkView.ts
app/lib/delivery/payoutService.ts
app/lib/delivery/pricing.ts
app/lib/delivery/types.ts
app/lib/delivery/validation.ts
app/lib/notifications/catalog.ts
app/lib/notifications/render.ts
app/lib/ops/deliveryMaintenance.ts
app/lib/orders/codService.ts
app/lib/storage/validation.ts
app/lib/supabaseServer.ts
app/lib/trust/drafts.json
app/lib/trust/evidence.ts
app/lib/trust/execution.ts
app/lib/trust/legal.ts
app/lib/trust/policy.ts
app/lib/trust/scores.ts
app/lib/trust/settings.ts
app/lib/trust/templates.ts
app/lib/wallet/adjustmentService.ts
app/lib/wallet/orderWalletService.ts
app/lib/wallet/paymentWebhookService.ts
app/lib/wallet/settingsService.ts
app/lib/wallet/webhook.ts
app/lib/wallet/withdrawalAttempt.ts
app/lib/wallet/withdrawalService.ts
app/lib/wallet/withdrawalSettlement.ts
app/messages/page.jsx
app/my-orders/page.jsx
app/profile/page.jsx
app/register/page.jsx
app/seller-dashboard/page.jsx
app/trust/business/page.tsx
app/trust/mediation/page.tsx
app/trust/packing/page.tsx
app/trust/page.tsx
app/trust/protection/page.tsx
app/wallet/page.jsx
docs/trust-safety/DECISIONS.md
docs/trust-safety/DRAFTS_REVIEW.md
docs/trust-safety/FINALISATION.md
docs/trust-safety/FINANCIAL_SECURITY.md
docs/trust-safety/HANDOFF.md
docs/trust-safety/LEGAL_POLICIES.md
docs/trust-safety/MASTER_PLAN.md
docs/trust-safety/MISSION.md
docs/trust-safety/PROGRESS.md
docs/trust-safety/RAPPORT_FINAL.md
docs/trust-safety/REQUIREMENTS_MATRIX.md
docs/trust-safety/TEST_MATRIX.md
prisma/sql/10_seller_applications.sql
prisma/sql/144_chat_wallet_and_delivery.sql
prisma/sql/163_trust_legal.sql
prisma/sql/164_trust_ledger.sql
prisma/sql/165_trust_cash.sql
prisma/sql/166_trust_mediation.sql
prisma/sql/167_trust_protection.sql
prisma/sql/168_trust_review.sql
prisma/sql/169_trust_overview.sql
prisma/sql/170_trust_driver_clock.sql
prisma/sql/171_trust_legacy_outcomes.sql
prisma/sql/172_trust_atomic_finance.sql
prisma/sql/173_trust_settings_cash.sql
prisma/sql/174_trust_shipments.sql
prisma/sql/175_trust_execution.sql
prisma/sql/176_trust_eligibility.sql
prisma/sql/177_trust_cases_notifications.sql
prisma/sql/178_trust_recommendations.sql
prisma/sql/179_trust_order_integrity.sql
prisma/sql/180_trust_private_records.sql
prisma/sql/181_trust_preservation.sql
prisma/sql/182_trust_progression.sql
prisma/sql/183_trust_business_documents.sql
prisma/sql/184_trust_triage.sql
prisma/sql/185_trust_admin_access.sql
scripts/test-delivery-wallet.mjs
scripts/test-trust-mediation.mjs
scripts/test-trust-money.mjs
scripts/test-trust-sql.mjs
scripts/test-trust-vector.mjs
scripts/trust-browser.mjs
scripts/trust-decision-cases.mjs
scripts/trust-extended.mjs
scripts/trust-lab-cases.mjs
scripts/trust-lab-dependencies/package-lock.json
scripts/trust-lab-dependencies/package.json
scripts/trust-lab.mjs
scripts/trust-matrix.mjs
scripts/trust-mobile-retry.mjs
scripts/trust-policy-review.mjs
scripts/trust-rights-cases.mjs
tests/ai/robotSound.test.ts
tests/client/polling.test.ts
tests/delivery/driverDocuments.test.ts
tests/delivery/pricing.test.ts
tests/security/no-plaintext-password.test.ts
tests/trust/evidence.test.ts
tests/trust/policy.test.ts
tests/trust/safety.test.ts
tests/trust/scores.test.ts
tests/wallet/sandbox.test.ts

C:\IBXpressMobile
src/app/trust.tsx
src/app/(tabs)/account.tsx
src/components/layout/AppFooter.tsx
src/app/driver/reglements.tsx
src/app/orders/[orderId].tsx
src/app/trust-safety.tsx
src/app/trust-business.tsx
src/app/wallet.tsx
src/api/wallet.ts
```

</details>

## 8. Corrections de sécurité

- Fermeture des droits excessifs des documents livreur et des écritures sensibles. Restrictions sur les modifications de rôle, de statut vendeur, de vérification et de compteurs. Les politiques historiques peuvent réécrire une valeur avant contrôle. Les tests relisent la valeur finale ou exigent une erreur explicite selon le cas.
- Contrôle serveur et SQL des administrateurs actifs. Suppression du repli général par rôle du profil ou e-mail dans les chemins corrigés. Aucun déploiement avant vérification de la ligne active du propriétaire, de ses permissions et du compte de contrôle indépendant.
- Réservation du retrait sous verrou, PIN vérifié, empreinte du bénéficiaire, délai de sûreté et contrôle des plafonds. Signature et contenu des événements vérifiés, vérification prestataire conditionnelle. Les réglages de destination et les justificatifs authentiques restent à provisionner séparément.
- Contrôle de participation à la médiation, exclusion des acteurs en conflit pour les décisions, notes internes séparées, consultation de pièce journalisée et accès limité dans le temps. Un accès journalisé ne prouve pas une lecture humaine.

## 9. Migrations SQL et dépendances

Rejeu en ordre numérique avec PostgreSQL embarqué Windows 19 bêta, deux connexions et des rôles et fonctions Auth de substitution. Premier passage, **181 fichiers sur 183**, sans erreur. La suppression optionnelle 73 et l’extension vectorielle 78 sont écartées. Second passage sur une base neuve, **182 sur 183**, sans erreur. La directive non SQL de 73 est retirée uniquement en mémoire. La migration 78 a été éprouvée séparément dans PGlite. Aucun passage ne reproduit la totalité d’une instance hébergée. Le laboratoire est arrêté.

|Fichiers|Fonction et dépendance à contrôler|
|---|---|
|10, 144|Correction de syntaxe historique et traitement XOF. Examiner les différences sur une installation existante. Une modification du fichier historique ne corrige pas une base déjà migrée.|
|163 à 166|Versions, audit, garde du registre, commissions et extension des conversations. Vérifier les politiques cumulées de lecture et écriture.|
|167 à 171|Protection, décisions, indicateurs, calendrier des gains et contrôle des anciennes sorties. Dépendent notamment des ventes, remboursements et du pont de livraison 157.|
|172 à 175|Écritures sensibles, paramètres et espèces, ventilation des expéditions, exécution des décisions. Installer dans cet ordre sur un clone autorisé avant tout essai intégré.|
|176 à 179|Éligibilité, dossiers et avis, échantillonnage des missions, paiement historique atomique.|
|180 à 185|Droits des pièces, préservation, progression, KYC commercial et signaux de risque, tri, accès administratifs.|

Les déclencheurs s’appliquent dès installation. Les options serveur seules ne permettent pas le retour arrière. Dépendances de laboratoire et commandes dans [HANDOFF](HANDOFF.md).

## 10. Interfaces web réalisées

|Accès web|Opérations prévues sur données autorisées|
|---|---|
|`/trust`|Index, catégories, recherche, navigation par article et version, consentement selon disponibilité.|
|`/trust/protection`|Lignes et quantités, montants, réclamations, reçus de paiement physique, situation de commission.|
|`/trust/packing`, `/trust/business`|Contenu de l’expédition, justificatifs de boutique et d’équipe, dépôt et instruction.|
|`/trust/mediation`|Messages, membres, pièces, demandes, notes selon rôle, décisions et contestations.|
|`/admin/trust`, `/admin/trust/overview`|Textes, indicateurs, file de dossiers, priorité, attribution, progression.|
|`/admin/trust/review`, `/admin/trust/settings`|Décisions et actions autorisées, contrôle des réglages et historique.|

Des points d’accès relient notamment inscription, panier, profil, commandes, messages, tableaux de bord et portefeuille. Le retrait indique la disponibilité et le PIN nécessaire. Les anciennes interfaces et la navigation complète de chaque rôle demandent encore une recette.

## 11. Interfaces mobiles réalisées

Expo propose les écrans trust, trust-safety et trust-business. Les accès depuis le compte, le pied de page, les règlements livreur, la commande et le portefeuille relient la consultation, les pièces, les recours, les messages et les colis. Le rafraîchissement du dossier actif est limité. L’administration avancée reste principalement web. Les opérations indisponibles doivent rester signalées. La reprise de retrait utilise SecureStore, avec un essai de la fonction réelle sur dépendances simulées. Aucune validation du rendu natif, des permissions caméra, du GPS, des notifications ou de la reprise après arrêt réel du téléphone.

## 12. Administration et paramètres disponibles

- Le propriétaire propose une configuration avec motif et version antérieure. Un autre titulaire habilité approuve ou rejette. Les nouveaux seuils ne réécrivent pas les droits acquis. Les options sensibles restent verrouillées. Les paramètres proposés sont exposés dans app/lib/trust/settings.ts.
- Quatre niveaux, poids, volume, valeur par colis et cumul, capacité, dette, expérience, pièces par rôle, barème de livraison et score. Le score dépend de l’échantillon et des données disponibles. Valider les poids, exclusions et règles d’avis avant utilisation commerciale.
- Protection client, délais vendeur et livreur, réponse, rappel, recours, retour, remplacement, remboursement et dérogation plus courte. La gravité minimale d’incident ne réduit jamais la gravité déclarée. La priorité initiale d’un dossier est réglable par motif. L’ajout libre de catégories et les autorisations de marchandises réglementées restent à compléter.
- Seuil facultatif de visa propriétaire, plafond de retrait, attente après modification du bénéficiaire, durée de suspension, pièces et échéance de révision de conservation. Les frais et indemnités indicatifs ne déclenchent aucun prélèvement. Le budget sur ressources propres est nul par défaut.
- La vue de supervision affiche des agrégats de la base. Des signaux invitent à examiner notamment les téléphones partagés, les pièces identiques entre boutiques, les dates anormales, les liens entre acteurs, les avis sans achat et les coupons répétés. Ces éléments demandent une appréciation humaine. Ils ne suffisent pas pour imputer une fraude.

## 13. Sécurité financière et preuves comptables

Les [frontières financières](FINANCIAL_SECURITY.md) détaillent les limites. Les montants ci-dessous sont des FCFA fictifs et les branches alternatives ne se cumulent pas.

|Cas|Constat vérifié localement|
|---|---|
|Deux vendeurs, trois colis|5 000 de produits moins 400 de remise plus 300 de livraison donnent 4 900 débités. Les lignes vendeur totalisent 4 140 nets, les commissions produit 460. Un rejeu avec un taux modifié est refusé.|
|Gel à la quantité|Une unité sur trois bloque 810. Les deux autres permettent de libérer 1 620. Une autre ligne à 900 est libérée malgré une demande tardive qui ne débite pas le vendeur.|
|Remboursement partiel|500 proviennent de 450 sur la part vendeur et 50 sur la commission. 360 sont rendus disponibles au vendeur. Une preuve de transmission distincte de la preuve de règlement est exigée dans la branche prestataire. Les deux pièces sont fictives.|
|Autres issues|La branche de libération verse 810 une seule fois. Une autre vente permet de restituer intégralement 900 au portefeuille d’origine et refuse la seconde exécution et une transmission tardive.|
|Contrôle indépendant|Un montant de 500 sur une commande de 4 900 ne contourne pas un seuil propriétaire de 4 900. Un délai de 12 h après recours a été vérifié. Une prolongation dérogatoire a été refusée.|
|Espèces et commission|Collecte fictive de 5 000 et créance de 500. Refus du double crédit numérique. Plafond, fin des missions acceptées, refus de nouvelles missions, paiement partiel, échec, reprise concurrente et dette soldée exercés en base.|
|Retraits et dépôts|Réservation, annulation, rejet de confirmation sans pièce, restitution, demandes concurrentes et contrôle des contreparties. La reprise locale conserve une clé par contenu et portefeuille, sans PIN ni destination en clair.|

Commission de livraison nulle pour la livraison personnelle du vendeur ou par son équipe. Le réseau et le partenaire de confiance suivent le barème applicable. Aucun dépôt obligatoire ni avance. Les propositions, l’attribution directe et la mission sont protégées côté SQL. Les parcours tiers, les attributions groupées et la réactivation sur les applications nécessitent encore des essais intégrés. Un encaissement global multiexpédition ambigu est refusé.

Les plafonds normaux sont de 24 h vendeur et 5 h livreur numérique après livraison confirmée. Le délai vendeur ne peut raccourcir la protection promise. La confirmation anticipée est enregistrée sans libération anticipée de cette protection. Les essais avancent les dates de test. Le financement effectif des rémunérations historiques, le rapprochement externe et les invariants après chaque opération restent à démontrer. Une réclamation après libération conserve son dossier et ses voies de recours, sans prélèvement arbitraire sur le solde.

## 14. Centre juridique et règlements

Les [36 projets et 187 articles](DRAFTS_REVIEW.md) restent privés. Le générateur vérifie leur correspondance avec le contenu versionné. Les essais de 163 portent sur la révision, le visa, la publication de données fictives, les acceptations, les liaisons et l’archivage. Les décisions citent une version liée et un article. Les acceptations historiques sont à conserver. Les liens vers le centre ne suffisent pas à prouver une acceptation contextualisée lors de chaque transaction. Les notifications de modification et la consultation de chaque ancienne version doivent être vérifiées sur les deux clients.

Le [registre juridique](LEGAL_POLICIES.md) recense les sources déjà examinées et les éléments à faire vérifier. La qualification des services au Togo et dans l’UMOA, l’identité de l’opérateur, les garanties, les frais et la conservation exigent une revue compétente. Aucun texte publié ni conformité certifiée.

## 15. Médiation, remboursements et recours

Ouverture sur commande, mission, article, quantité et motif. Les droits concernés sont isolés. L’affectation est versionnée. Un médiateur peut ajouter directement le livreur concerné. Les adhésions datées limitent l’accès aux pièces antérieures, y compris après réadmission. Prévoir une nouvelle présentation contrôlée des éléments nécessaires à un agent entrant. L’attribution seule ne révoque pas les autres intervenants.

Les décisions exigent motivation et pièce consultable. Le contrôle est distinct du proposant et le recours requiert un autre examinateur. Les issues comprennent notamment demande de preuve, rejet, remboursement, libération, retour, remplacement, restriction, réouverture et clôture. La décision, la réserve, la transmission, l’échec, la reprise et la confirmation sont distincts. Le retour et le remplacement enregistrent ligne, quantité, destination, transporteur, payeur, suivi, deux preuves et état de réception. Seules les transitions SQL ont été vérifiées pour le transport. La prise en charge physique et les codes de retour dédiés restent à intégrer.

Le circuit de préservation d’une demande officielle utilise un inventaire, une empreinte, un double contrôle et une levée. Aucune donnée communiquée à un tiers. Les avis internes sont traités par la maintenance avec protection contre les rejouements. Les canaux distants ne sont pas certifiés.

## 16. Résultats des tests

|Contrôle|Dernier résultat|
|---|---|
|TypeScript web et mobile|Deux sorties de code 0, sans émission de build natif.|
|Node avec tsx|1 472 tests réussis sur 1 472, 141 suites. Zéro échec, annulation, omission ou test en attente.|
|PostgreSQL multiconnexion|Deux variantes du schéma, aucune migration exécutée en erreur au dernier passage. Retraits, dépôts, commissions, quantités, droits, branches de décision et 76 avis internes traités en concurrence.|
|PGlite|Les scripts test-trust-sql, test-trust-money, test-trust-mediation, test-delivery-wallet --trust et test-trust-vector passent. Sept transactions équilibrées sur le cas livraison. Ces essais sont séquentiels.|
|Edge sans interface graphique|Largeur 375 px, composants réels, API interceptées, sans feuille globale. Article 2, quantité 2 sur 3, absence de notes internes côté participant, colis, écran vide, refus d’accès. IndexedDB vérifié après rechargement, concurrence et confirmation périmée.|
|Action Expo|Double appui, perte de réponse, remontage, changement de portefeuille, confirmation et indisponibilité du stockage. Transport et SecureStore simulés.|
|Registres|Générateurs des matrices et des projets juridiques vérifiés. Contrôle des espaces par git diff --check réussi sur les modifications suivies.|

Commandes de reproduction dans [HANDOFF](HANDOFF.md). Le total Node n’inclut ni les scripts SQL indépendants, ni Edge, ni le test de l’action Expo.

## 17. Échecs et risques résiduels

Les échecs intermédiaires sont conservés dans [le journal](PROGRESS.md).

- L’assertion du son attendait au plus 0,15 alors que le réglage documenté pour le portable est 0,35. Le test vérifie désormais 0,35. Aucune modification de la restitution audio.
- Le détecteur de hachages interdits signalait la clé vidéo MD5 imposée par la migration 151. L’exception vise la seule expression de cette clé dans le fichier concerné. Des contrôles négatifs préservent la détection pour une autre entrée, un autre fichier ou un autre hachage.
- Les attentes relatives aux pièces admissibles et aux arrondis XOF ont été ajustées. Une relance sous charge a observé deux appels de sondage au lieu d’un. Le test vérifie désormais les instants 29, 30, 59 et 60 ms avec horloge contrôlée et nettoyage garanti. Aucun changement du sondage applicatif.
- Les erreurs intermédiaires de schéma, d’alias SQL sur le reçu et de délimiteur de la fonction de tri ont été corrigées avant les derniers passages.
- Les nouveaux droits et contraintes peuvent interrompre les flux historiques si les comptes, les bénéficiaires et les soldes ne sont pas repris. L’audit des lectures signale encore live_sessions et public_products. Vérifier l’exposition attendue et les fonctions accessibles aux clients. Une URL de preuve déjà signée peut rester utilisable jusqu’à son expiration courte. La vérification du format ne constitue pas une analyse antivirale.
- Travaux locaux ouverts, notamment couverture des acceptations, continuité des preuves après changement d’instructeur, autorisations détaillées par nature de colis, gestion de retours physiques, ventilation d’espèces multi-expédition et tests intégrés de navigation. La perte du stockage ou le changement d’appareil peut générer une nouvelle référence. Contrôler l’historique avant une reprise ambiguë.

## 18. Blocages externes

|Dépendance|Condition de levée|
|---|---|
|Prestataire et comptabilité|Contrat, moyens supportés, bénéficiaires vérifiés, justificatifs authentifiés, preuve des fonds, délais et rapprochement sur relevés autorisés.|
|Environnement hébergé|Clone autorisé, Auth, PostgREST, RLS cumulée, rôles, abonnements temps réel, stockage R2 privé de test et contrôle de conservation.|
|Appareils|Sessions séparées, caméra et fichiers, GPS, réseau dégradé, verrouillage et redémarrage, notifications et accessibilité.|
|Revue juridique|Identité officielle, responsabilités, protection, fiscalité, transport, assurances, statut des personnes, délais, frais et mécanismes de recours.|

## 19. Décisions nécessitant l'intervention du propriétaire

1. Confirmer les quatre niveaux actuels ou approuver une transition à cinq niveaux avec correspondances, plafonds et traitement des missions en cours.
2. Valider barèmes, dettes, plafonds et seuils de supervision. Décider quels documents et marchandises correspondent à chaque rôle. Fixer le seuil de recommandation et les pondérations.
3. Arbitrer le point de départ du délai de remboursement et son articulation avec le recours. Le laboratoire compte depuis la fin de la période de recours. Valider la promesse de protection avant affichage public.
4. Désigner les contrôleurs habilités et la procédure de transfert de preuve. Autoriser séparément les capacités financières, les conditions de frais et tout budget sur ressources propres. Une simulation ne constitue aucun engagement d’indemnisation.
5. Faire relire les textes et les parcours de consentement. Distinguer la validation d’un lot, l’autorisation de publication juridique et l’autorisation de mise en service.

## 20. Procédure de recette finale et plan de mise en production à valider

1. Geler l’inventaire de livraison et les règles retenues. Rejouer les commandes de HANDOFF. Conserver les preuves et fermer les écarts locaux. Maintenir les options sensibles fermées.
2. Après autorisation, restaurer un instantané anonymisé sur un environnement séparé de même version. Comparer les schémas et identifier les variantes 73 et 78. Examiner permissions, propriétaires actifs, doublons, fractions XOF, écritures ouvertes et dossiers en cours. Répéter une restauration complète.
3. Rejouer chaque ligne des deux matrices avec comptes et rôles distincts. Comparer soldes, écritures et contreparties avant et après chaque cas. Interrompre le traitement à chaque étape sensible, puis le relancer en concurrence. Vérifier que chaque événement final reste unique et expliqué.
4. Utiliser uniquement les moyens de test autorisés du prestataire. Vérifier l’état chez celui-ci, les relevés, les erreurs et les reprises. Tester à deux appareils la révocation, les horaires, les preuves, les alertes et les recours. Exiger zéro écart financier inexpliqué et aucune lecture interdite.
5. Obtenir le visa juridique, les décisions métier et l’autorisation de livraison. Préparer une activation progressive par fonctionnalité et population, avec responsable, métriques, seuils d’arrêt et suivi des anomalies. Aucune date de lancement proposée avant ces contrôles.
6. En cas d’écart, suspendre les nouvelles opérations concernées, préserver le journal, rapprocher les opérations en vol et maintenir l’assistance. Revenir à une version compatible testée. Préparer les corrections par écritures autorisées et traçables. Éviter toute restauration qui effacerait des opérations intervenues depuis la sauvegarde.

**État de clôture** — La livraison locale est documentée. La validation de la mission et l’ouverture des flux restent en attente.
