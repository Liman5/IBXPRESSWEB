# Journal et rapports de phase

## Phase 0 • 17 décembre 2026

1. Objectif atteint pour le recensement local des 70 sections. Audit statique à approfondir sur clone.
2. Services conservés décrits dans MASTER_PLAN.
3. Création des registres, de la source figée et du contrôle de couverture.
4. Aucune correction applicative dans cette phase.
5. Fichiers dans docs/trust-safety et scripts/trust-matrix.mjs.
6. Aucune migration.
7. node scripts/trust-matrix.mjs puis --check.
8. Contrôle réussi, 1 534 lignes et 91 scénarios ou consignes.
9. Risques de webhook, double crédit espèces, attribution globale, concurrence de retrait et repli admin.
10. Droits installés, soldes, prestataires et appareils non consultés.
11. Attendre identité, visas, paramètres et contrats listés dans DECISIONS et LEGAL_POLICIES.
12. Implémentation et recette des phases 1 à 13 restantes.
13. Couverture stricte 0/1534 = 0,00 %. Aucune validation propriétaire.
14. Phase suivante et en cours, fondations juridiques.

## État intermédiaire des phases 1 à 13 • 17 décembre 2026

Les lots ci-dessous décrivent les travaux locaux et les dépendances ouvertes. Le passage à une tâche indépendante ne clôt pas la phase précédente. Les 1 534 lignes comprennent consignes, exemples et exigences. La couverture compte les exigences validées par le propriétaire. Le statut En cours désigne aussi une vérification partielle au sein d’un lot. La preuve du lot n’atteste pas toute la ligne. La recette contient 35 réussites locales, 24 essais partiels et 32 scénarios ou consignes sans exécution spécifique. Ces chiffres n’expriment pas une progression commerciale.

|Repère|Contrôle reproductible|
|---|---|
|U, P|tests/trust/safety.test.ts et tests/trust/policy.test.ts sous node --import tsx --test|
|L, M, C|node scripts/test-trust-sql.mjs, node scripts/test-trust-money.mjs, node scripts/test-trust-mediation.mjs|
|W|node scripts/test-delivery-wallet.mjs, sept transactions équilibrées, puis option --trust pour le calendrier livreur|
|T|npm.cmd run typecheck et tsc mobile sans émission ni compilation native|

### Phase 1 • Règlements versionnés

1. Objectif — Règlements versionnés.
2. Acquis — Pages existantes et règles 159.
3. Ajouts — 36 projets, 187 articles, administration, reçus et instantanés.
4. Corrections — Validation des textes et verrou de publication.
5. Fichiers — app/lib/trust, app/components/trust, app/api/trust/legal, app/api/delivery/publications.
6. Migration — 163.
7. Tests — U et L.
8. Résultat — Visa fictif, refus de rétroactivité, acceptation idempotente, trois liaisons.
9. Risques — Anciennes copies divergentes.
10. Limites — Aucun visa réel, acceptation contextuelle incomplète.
11. Validation attendue — Identité et textes à valider.
12. Reste à faire — Comparer les versions 159, notifier, distinguer consentements et vérifier les parcours.
13. Couverture globale stricte de 0/1534, soit 0,00 %.
14. Suite — Identité.

### Phase 2 • Fiabiliser les justificatifs

1. Objectif — Fiabiliser les justificatifs.
2. Acquis — Stockage privé, quatre niveaux et réseau.
3. Ajouts — Contrôle de date au dépôt et à la revue, score simulé.
4. Corrections — Un dépôt périmé ne complète plus le dossier, contrôle admin actif.
5. Fichiers — app/lib/delivery/driverDocuments.ts, driverQueries.ts, app/api/delivery/admin/drivers, app/api/delivery/drivers/apply, app/lib/trust/policy.ts.
6. Migration — Aucune.
7. Tests — U et P.
8. Résultat — Dates invalides, seuil et exclusions vérifiés.
9. Risques — Expiration possible après approbation.
10. Limites — Pas de liaison du score à la recommandation.
11. Validation attendue — Catégories, niveaux, capacité et seuil.
12. Reste à faire — Renouvellement, contrôle à l’attribution, KYC vendeur et transporteur.
13. Couverture globale stricte de 0/1534, soit 0,00 %.
14. Suite — Registre.

### Phase 3 • Limiter les crédits et débits indus

1. Objectif — Limiter les crédits et débits indus.
2. Acquis — Registre 65, résolution vendeur 70.
3. Ajouts — RPC de dépôt contrôlée et restrictions de droits.
4. Corrections — Webhook manuel refusé, contrôle des montants, vendeur et livraison.
5. Fichiers — app/api/wallet/webhooks, app/lib/wallet, FINANCIAL_SECURITY.md.
6. Migrations — 164 et 171.
7. Tests — U et M.
8. Résultat — Montant divergent, rejeu, débit excessif et droits contrôlés.
9. Risques — Ancien traitement manuel non authentifié, comptes mutualisés.
10. Limites — Sans PSP, concurrence réelle ni clone intégral.
11. Validation attendue — Contrats, unités, signatures et rapprochement.
12. Reste à faire — Aligner arrondis, sorties, reprises, permissions et réconciliation.
13. Couverture globale stricte de 0/1534, soit 0,00 %.
14. Suite — Espèces.

### Phase 4 • Séparer espèces et disponible

1. Objectif — Séparer espèces et disponible.
2. Acquis — Codes et parcours COD.
3. Ajouts — Reçus, exposition, plafond optionnel, relevé.
4. Corrections — Suppression du repli sur le prix produit, exclusion du crédit de livraison en espèces, tarif personnel nul.
5. Fichiers — app/lib/orders/codService.ts, app/lib/delivery/pricing.ts, missionService.ts, route delivery-code, tests/delivery/pricing.test.ts.
6. Migration — 165.
7. Tests — U, M et W.
8. Résultat — Cas 3000/300/2700, plafond et fin de mission simulés.
9. Risques — Créance non rapprochée et anciennes rémunérations.
10. Limites — Une mission réseau en XOF, aucun plafond actif.
11. Validation attendue — Barème, plafond et modes de régularisation.
12. Reste à faire — Comptabilité de la dette, règlement, reprise et contrôle de tous les canaux.
13. Couverture globale stricte de 0/1534, soit 0,00 %.
14. Suite — Protection.

### Phase 5 • Distinguer livraison et conformité

1. Objectif — Distinguer livraison et conformité.
2. Acquis — Maintenance existante et registre.
3. Ajouts — Délais figés, confirmations et lot de 50.
4. Corrections — Refus de sortie avant échéance et en présence d’un dossier global ouvert.
5. Fichiers — app/api/cron/maintenance, app/api/trust/protection, app/trust/protection.
6. Migrations — 167 et 170.
7. Tests — M.
8. Résultat — Libération de 1350 après échéance fictive, rejeu nul, délai de cinq heures et ciblage livreur testés.
9. Risques — Ancienne libération immédiate.
10. Limites — Cadence non garantie, financement des gains à rapprocher.
11. Validation attendue — Délais, disponibilité du prestataire et planificateur.
12. Reste à faire — Parcours livreur de bout en bout, colis multiples, éligibilité anticipée et reprise.
13. Couverture globale stricte de 0/1534, soit 0,00 %.
14. Suite — Litiges.

### Phase 6 • Limiter le gel aux droits visés

1. Objectif — Limiter le gel aux droits visés.
2. Acquis — Dossiers 23 et comptes existants.
3. Ajouts — Lignes financées, dossier et gel dans une transaction.
4. Corrections — Contrôles d’auteur, appartenance, échéance et rejouement.
5. Fichiers — app/api/trust/protection, app/trust/protection, app/lib/delivery/caseService.ts.
6. Migration — 167 partagé.
7. Tests — M.
8. Résultat — 900 sous litige, solde du second article distinct.
9. Risques — Autres chemins de litige globaux.
10. Limites — Pas de sortie de gel ni ventilation multivendeur.
11. Validation attendue — Méthode de répartition et déductions.
12. Reste à faire — Unifier tous les parcours et détailler les quantités.
13. Couverture globale stricte de 0/1534, soit 0,00 %.
14. Suite — Médiation.

### Phase 7 • Isoler les échanges de médiation

1. Objectif — Isoler les échanges de médiation.
2. Acquis — Chat 52, R2, temps réel et notifications.
3. Ajouts — Ajout du livreur de la mission, échanges, notes et images.
4. Corrections — Filtrage par adhésion, ancienneté et révocation.
5. Fichiers — app/api/trust/mediation, app/trust/mediation, app/lib/notifications, app/messages, AdminCasesPanel.tsx.
6. Migration — 166.
7. Tests — C.
8. Résultat — Le livreur ajouté ne voit pas la pièce antérieure. Lecture des notes interdite au rôle client authentifié.
9. Risques — Risque de fuite via anciennes politiques ou URL signée.
10. Limites — Accès R2 et FCM non testés, images uniquement.
11. Validation attendue — Durées de conservation et droits.
12. Reste à faire — Tester sur clone, étendre supports, gérer fichiers orphelins et révocation.
13. Couverture globale stricte de 0/1534, soit 0,00 %.
14. Suite — Résolutions.

### Phase 8 • Motiver les décisions et recours

1. Objectif — Motiver les décisions et recours.
2. Acquis — Dossiers et remboursements historiques.
3. Ajouts — Proposition web et SQL, contrôle indépendant, recours web, simulation de remboursement.
4. Corrections — Rejet des dépassements et des articles inexistants.
5. Fichiers — app/lib/trust/policy.ts, app/api/trust/mediation, app/trust/mediation, app/api/trust/review, app/admin/trust/review.
6. Migration — 168.
7. Tests — C et P.
8. Résultat — Double validation, recours, réexamen et conservation des arrondis en simulation.
9. Risques — Écart entre montant brut et droit net.
10. Limites — Aucun virement, retour ni remplacement exécuté par ce module.
11. Validation attendue — Délais, frais, responsabilité et financement.
12. Reste à faire — Recette des outils de médiation, réservations et exécution idempotente après validation.
13. Couverture globale stricte de 0/1534, soit 0,00 %.
14. Suite — Incidents.

### Phase 9 • Encadrer les mesures disciplinaires

1. Objectif — Encadrer les mesures disciplinaires.
2. Acquis — Signalements existants.
3. Ajouts — Catégories, avertissement et mesures motivées contestables.
4. Corrections — Réexamen par un tiers et restriction des destinataires.
5. Fichiers — app/lib/delivery/casePolicy.ts, app/trust/mediation.
6. Migration — 168 partagé.
7. Tests — C.
8. Résultat — Avertissement contesté par le livreur fictif.
9. Risques — Conflits d’intérêts et confidentialité.
10. Limites — Aucune sanction appliquée.
11. Validation attendue — Proportionnalité, preuve et droit au recours.
12. Reste à faire — Rétablissement, fraude, transfert de garde, coopération et indemnisation.
13. Couverture globale stricte de 0/1534, soit 0,00 %.
14. Suite — Administration.

### Phase 10 • Superviser les dossiers

1. Objectif — Superviser les dossiers.
2. Acquis — Administration et permissions antérieures.
3. Ajouts — Indicateurs par période, recherche et pagination.
4. Corrections — Droits actifs, rejet du repli après révocation, éditeur des habilitations réservé au propriétaire.
5. Fichiers — app/admin/trust, app/api/trust/overview, app/components/delivery/AdminTeamPanel.tsx, app/lib/admin/adminService.ts, app/api/admin/team, app/lib/supabaseServer.ts, app/lib/delivery/adminPolicy.ts.
6. Migration — 169.
7. Tests — C.
8. Résultat — Deux recours, 900 gelés et 200 dus pour les données de test distinctes.
9. Risques — Autres autorisations anciennes à revoir.
10. Limites — Peu de réglages et de statistiques avancées.
11. Validation attendue — Séparation des fonctions et délégations.
12. Reste à faire — Éditeur de paramètres, historique complet et alertes.
13. Couverture globale stricte de 0/1534, soit 0,00 %.
14. Suite — Interfaces.

### Phase 11 • Rendre les fonctions accessibles

1. Objectif — Rendre les fonctions accessibles.
2. Acquis — Navigation et identité existantes.
3. Ajouts — Centre web et Expo, liens vers protection et médiation web.
4. Corrections — Accès depuis le compte, pied de page et parcours métier.
5. Fichiers — app/trust, app/admin, app/components/layout, app/profile, app/register, app/my-orders, app/wallet, pages des tableaux de bord et fichiers mobiles dans HANDOFF.
6. Migration — Aucune.
7. Tests — T.
8. Résultat — Types web et mobile valides.
9. Risques — Navigation privée et droits à éprouver en situation.
10. Limites — Aucun test visuel, sur appareil ou de lecteur d’écran.
11. Validation attendue — Libellés et audience.
12. Reste à faire — Compléter les écrans natifs et les notifications.
13. Couverture globale stricte de 0/1534, soit 0,00 %.
14. Suite — Sécurité et tests.

### Phase 12 • Mesurer les invariants et régressions

1. Objectif — Mesurer les invariants et régressions.
2. Acquis — Suite Node et PGlite existants.
3. Ajouts — Scénarios locaux et matrices.
4. Corrections — Ajout des cas négatifs et des droits SQL.
5. Fichiers — tests/trust, scripts/test-trust-*.mjs, scripts/trust-matrix.mjs.
6. Migration — Aucune supplémentaire.
7. Tests — U, P, L, M, C, W, T et suite globale.
8. Résultat — 1467 sur 1469 et trois scripts PostgreSQL dédiés réussis.
9. Risques — Deux échecs détaillés ci-dessous.
10. Limites — Mono-session, fixtures partielles, aucune mesure de charge.
11. Validation attendue — Recette externe et risques restants.
12. Reste à faire — Traiter les lignes partielles et non exécutées.
13. Couverture globale stricte de 0/1534, soit 0,00 %.
14. Suite — Validation encore ouverte.

### Phase 13 • Préparer la revue de clôture

1. Objectif — Préparer la revue de clôture.
2. Acquis — Source et matrices.
3. Ajouts — Journal, décisions et consignes de reprise.
4. Corrections — Vérification des deux matrices.
5. Fichiers — docs/trust-safety, scripts/trust-matrix.mjs.
6. Migration — Aucune.
7. Tests — Contrôle des matrices.
8. Résultat — 70 sections inventoriées.
9. Risques — Voir FINANCIAL_SECURITY et phases 1 à 12.
10. Limites — Critères de clôture non atteints.
11. Validation attendue — Validation finale réservée au propriétaire.
12. Reste à faire — Toutes les lignes non validées et les conditions du §70.
13. Couverture globale stricte de 0/1534, soit 0,00 %.
14. Suite — Reprendre les contrôles ouverts sans activation.

## Détail de la non-régression

Commande locale node --import tsx --test --test-concurrency=2 "tests/**/*.test.ts". Dix tests dédiés réussis dans la suite globale. Les deux échecs sur des chemins inchangés sont reproductibles dans les trois passages de la suite, avant et après ajout des tests de simulation. Aucun test désactivé.

- tests/ai/robotSound.test.ts attend un volume maximal de 0,15. Le réglage existant vaut 0,35.
- tests/security/no-plaintext-password.test.ts signale l’usage de MD5 dans app/lib/live/presentations.ts. L’entrée observée est une URL vidéo, avec une dépendance SQL 151. Réexaminer le détecteur et le format des identifiants ensemble pour préserver les correspondances. Ce signal seul ne démontre pas la présence de mots de passe en clair.

## Contrôle du dernier lot local

|État de la matrice|Lignes|
|---|---:|
|Existant vérifié|42|
|En cours|1 041|
|Implémenté|67|
|Testé|77|
|Bloqué|6|
|À implémenter|301|
|Validé|0|

Les neuf migrations 163–171 ont été chargées sur des bases de test distinctes, par domaine. Le dernier passage des contrôles SQL comprend les deux colis, le montant divergent, le signalement lié au livreur, la réclamation produit, l’ancienne inversion 113 et la sortie 116. Les contrôles des matrices et du recueil privé sont reproductibles avec les commandes de HANDOFF. La compilation TypeScript web a été relancée après ajout de l’écran d’instruction. Le dernier passage de la suite Node globale précède ce dernier écran. Les parcours HTTP et visuels de cet écran restent à exécuter.

La phase 5 concerne aussi app/lib/ops/deliveryMaintenance.ts, app/lib/delivery/payoutService.ts et la route de remise delivery-code. Une erreur de lecture des dossiers empêche leur libération automatique dans le traitement concerné. Les phases 8 à 10 incluent le détail des décisions, le contrôle d’accès aux pièces avant revue, la motivation du réexamen et les protections d’administration détaillées dans DECISIONS. La phase 1 inclut le recueil privé généré par scripts/trust-policy-review.mjs.

Le dossier peut être repris avec [les consignes de reprise](HANDOFF.md), [la matrice complète](REQUIREMENTS_MATRIX.md), [la recette](TEST_MATRIX.md) et [le recueil privé](DRAFTS_REVIEW.md).

## Reprise de finalisation • 17 décembre 2026

Mandat complémentaire dans FINALISATION.md. L’ensemble des dix documents initiaux a été relu. La matrice de 1 534 lignes reste la référence avec 91 lignes de recette. Les résultats ci-dessous complètent les états antérieurs. Aucune validation officielle ne change.

Le nouveau laboratoire dans dist/trust-lab utilise PostgreSQL Windows 19 beta, sur 127.0.0.1 avec SCRAM et base neuve à chaque exécution. Les rôles, la table auth.users et les fonctions d’identité Supabase sont reproduits localement. Tests sans secrets applicatifs. La migration 10 comportait une virgule finale. Le commentaire hors syntaxe SQL de la migration 73 signale explicitement son caractère optionnel. Cette suppression reste exclue du parcours par défaut. La variante sans rapprochement historique a été testée sur base neuve avec adaptation du commentaire uniquement en mémoire. La migration 78 a été exercée séparément sur PGlite avec vector. La migration 169 gère l’absence de la table sans afficher de faux zéro.

Lots 172 et 173. Le premier rejeu avec missions réelles de test a révélé une référence à un statut cod_incident inexistant dans la migration 165. Après correction du prédicat, node scripts/trust-lab.mjs --scenarios --extended passe. Les deux connexions PostgreSQL ont exercé des réservations et annulations concurrentes, le contrôle du contenu d’une clé, le versement et le remboursement concurrents, la restitution sur confirmation fictive, les droits SQL, l’échec et le règlement partiel des commissions et la réactivation. Aucun transfert réel. Les fonctions de configuration et la page /admin/trust/settings préservent quatre niveaux. La publication de paramètres, le traitement de bénéficiaires et les connecteurs restent verrouillés. Le déploiement simultané du code et des migrations nécessite une recette intégrale.

## Colis et décisions en base isolée

Les migrations 174 et 175 prolongent 167 à 171. Rejouer node scripts/trust-lab.mjs --scenarios --extended --rights --decisions sur une base neuve. Le manifeste précède le paiement. Deux sessions ont testé une vente de 4 900 FCFA, un gel de 810, un remboursement partiel de 500 dont 50 sur la commission et 360 rendus disponibles au vendeur. Les justificatifs de transmission et de règlement sont fictifs et inaccessibles en écriture au rôle applicatif. Les transitions de retour et de remplacement sont testées en SQL. L’exécution reste désactivée. Poursuivre par la révocation, les justificatifs, les notifications et le mobile. Ne pas oublier de stopper PostgreSQL local.

## Suite des travaux locaux

Les migrations 176 et 177 appliquent les contrôles sur les nouvelles attributions, les dossiers et la cloche. Le rejeu avec --decisions a chargé 173 fichiers et testé les refus KYC, la capacité, la suspension puis le rétablissement, la clôture et la réouverture et 100 notifications en concurrence. La réadmission du livreur maintient la limite d’historique. La route mobile trust-safety est liée à trust, wallet, driver/reglements et orders/[orderId]. TypeScript mobile réussi. La première relance de 1 471 tests a signalé deux assertions sur le nombre de pièces et les arrondis. Relancer après correction et vérifier les composants avec scripts/trust-browser.mjs. Les autorisations externes restent inchangées.


## Dernier passage local du 17 décembre 2026

Les résultats ci-dessous remplacent les décomptes et limites intermédiaires. Le détail des fichiers et des 14 phases figure dans [RAPPORT_FINAL.md](RAPPORT_FINAL.md). Sources MISSION et FINALISATION conservées. Le contrôle de la matrice confirme 1 534 lignes et 91 scénarios, dont 69 réussites locales et 22 résultats partiels. Aucune validation officielle.

- 178 à 185 ajoutent échantillon de recommandation, paiements historiques atomiques, droits des pièces privées, conservation contrôlée, progression, contrôles de boutique et d’équipe, priorisation et contrôle des administrateurs actifs. 173 et 175 incluent désormais le seuil sur commande entière, le budget indicatif et les délais réduits. Les signaux agrégés en 183 sont réservés à l’examen humain.
- PostgreSQL sur deux bases neuves, 181 puis 182 fichiers exécutés sur 183 sans échec. Le cas 73 dépend de la variante. La migration 78 passe séparément avec PGlite. Les essais ont révélé une ambiguïté d’alias dans l’avis de collecte et une erreur de délimiteur PL/pgSQL en 184. Corrigées avant les deux relectures finales. Le lot a traité 76 avis internes en concurrence. Serveur arrêté et absence de postmaster.pid vérifiée.
- TypeScript web et mobile réussis. Suite finale Node de 1 472 tests dans 141 suites, aucune erreur ni omission. Les assertions historiques ont été revues pour le volume documenté de 0,35 et la seule clé vidéo MD5 compatible avec 151. Contrôles négatifs pour le détecteur de mots de passe. Les tests des pièces admissibles et des arrondis XOF ont aussi été actualisés. Les cinq scripts SQL isolés passent. Edge à 375 px avec transports simulés a vérifié article, réclamation, notes absentes, composition de colis, état vide et refus d’accès.
- Toujours ouverts, notamment les essais de restauration, les sessions Supabase et R2, les circuits prestataire et les parcours mobiles sur appareil. Maintenir les contrôles d’activation et les restrictions. Voir HANDOFF pour le rejeu.

## Reprise et non-régression du 18 décembre 2026

Après la première consolidation, ajout de la référence persistante au retrait sur les deux clients, du booléen de disponibilité au tableau de bord et de l’obligation du PIN dans les interfaces. Aucun PIN ni numéro en clair dans les références locales. Essais réussis avec scripts/trust-browser.mjs sous Edge et scripts/trust-mobile-retry.mjs sur la fonction Expo, stockage et réseau mobiles simulés.

Un passage supplémentaire a révélé une instabilité de tests/client/polling.test.ts. La fenêtre attendue de 50 ms a pris environ 156 ms sous charge et deux appels avaient eu lieu au lieu d’un. Le processus du test resté actif a été identifié et arrêté. Le test utilise désormais une horloge contrôlée à 29, 30, 59 et 60 ms et libère le sondage même sur échec. Le code de sondage de l’application est inchangé. Résultat du rejeu complet après correction, 1 472 succès dans 141 suites, zéro échec, annulation ou omission. Les deux vérifications TypeScript passent. Échec intermédiaire et dernier relevé conservés localement dans dist/trust-polling-failure.log et dist/trust-latest.log.

La relecture des 70 sections confirme la correspondance des descriptions avec les lignes de la matrice. Les mentions historiques de limites concernant les pièces, les quantités et les décisions ont été corrigées. Le décompte des scénarios reste de 69 réussites locales et 22 tests partiels.

## Reprise sur le poste local : contrôle du remboursement

- La proposition administrative affiche le plafond et le montant net choisi avant validation indépendante. Les montants non entiers ou hors plafond sont bloqués dans le formulaire ; la règle comptable et les contrôles serveur existants sont inchangés.
- Le test Edge sur le composant réel et des API intégralement simulées confirme l'affichage de 500 FCFA, le refus de 901 FCFA pour un plafond de 900 FCFA, le refus de 899,5 FCFA et l'envoi d'une proposition seule. La suite navigateur, les vérifications TypeScript web et mobile et les 14 tests unitaires du centre passent.
- Les journaux préexistants des deux variantes PostgreSQL couvrent déjà la facture fictive de messagerie : 1 005 FCFA débités et 100 FCFA à la remise, ainsi que 530 contrôles comptables par variante, dont 85 après refus. Les deux variantes ont aussi été rejouées avec les invariants actifs : 188 et 189 fichiers appliqués sur 190, sans erreur (exclusions documentées : 73 selon la variante, 78 dans les deux). Les 530 contrôles, dont 85 après refus, passent dans chaque variante et le serveur de test est arrêté.
- Le test navigateur ne valide pas un remboursement réel, les frais appliqués en production, le parcours complet sur appareil ni le visa de recette. Le décompte des 91 scénarios n'est pas révisé ici.
