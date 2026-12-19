# Recette

Chaque ligne exige la totalité du scénario. Les résultats partiels sont consignés séparément. Après chaque mouvement vérifier somme des débits = somme des crédits par devise, solde non négatif des ayants droit, unicité, contrepartie et absence de crédit espèces. Utiliser uniquement des fixtures isolées.

|ID|Scénario ou consigne|Résultat|Preuve|
|---|---|---|---|
|V-TS-64-001|Tester au minimum : · Création et publication d'un règlement.|Réussi localement|scripts/test-trust-sql.mjs • PostgreSQL isolé, visa et publication fictifs|
|V-TS-64-002|Tester au minimum : · Versionnement.|Réussi localement|scripts/test-trust-sql.mjs • PostgreSQL isolé, visa et publication fictifs|
|V-TS-64-003|Tester au minimum : · Acceptation.|Réussi localement|scripts/test-trust-sql.mjs • PostgreSQL isolé, visa et publication fictifs|
|V-TS-64-004|Tester au minimum : · Consultation d'une ancienne version.|Réussi localement|scripts/test-trust-sql.mjs • ancienne version archivée relue via acceptation, navigation d’article dans Edge|
|V-TS-64-005|Tester au minimum : · KYC livreur.|Réussi localement|scripts/trust-extended.mjs • renouvellement, progression 1 vers 2, offre, direct et attribution, refus des accès et des résultats PSP contradictoires en SQL|
|V-TS-64-006|Tester au minimum : · KYC transporteur.|Réussi localement|scripts/trust-extended.mjs • PostgreSQL, expiration, renouvellement, camion, capacité en litres. Classification par véhicule à confirmer|
|V-TS-64-007|Tester au minimum : · Expiration des documents.|Réussi localement|scripts/trust-extended.mjs • PostgreSQL, expiration, renouvellement, camion, capacité en litres. Classification par véhicule à confirmer|
|V-TS-64-008|Tester au minimum : · Progression de niveau.|Réussi localement|scripts/trust-extended.mjs • renouvellement, progression 1 vers 2, offre, direct et attribution, refus des accès et des résultats PSP contradictoires en SQL|
|V-TS-64-009|Tester au minimum : · Score de confiance.|Réussi localement|tests/trust/policy.test.ts • Seuil, explication, poids et exclusions en simulation|
|V-TS-64-010|Tester au minimum : · Recommandation de livreurs.|Partiel|178 et scripts/trust-decision-cases.mjs • échantillon SQL et tests/trust/scores.test.ts pour le classement. Recette vendeur à terminer|
|V-TS-64-011|Tester au minimum : · Livraison personnelle du vendeur sans commission livraison.|Réussi localement|tests/trust/safety.test.ts • Calcul XOF et vendeur personnel|
|V-TS-64-012|Tester au minimum : · Livraison réseau avec commission.|Réussi localement|tests/trust/safety.test.ts • Calcul XOF et vendeur personnel|
|V-TS-64-013|Tester au minimum : · Livraison en espèces.|Réussi localement|scripts/test-trust-money.mjs • Mission unique, encaissement exact et exposition|
|V-TS-64-014|Tester au minimum : · Confirmation du montant encaissé.|Réussi localement|scripts/test-trust-money.mjs • Mission unique, encaissement exact et exposition|
|V-TS-64-015|Tester au minimum : · Calcul de la commission.|Réussi localement|tests/trust/safety.test.ts • Calcul XOF et vendeur personnel|
|V-TS-64-016|Tester au minimum : · Plafond de commissions.|Réussi localement|scripts/trust-extended.mjs • règlement partiel, échec, rejeu et réouverture des offres, prestataire simulé|
|V-TS-64-017|Tester au minimum : · Blocage de toutes les nouvelles missions.|Réussi localement|scripts/trust-extended.mjs • renouvellement, progression 1 vers 2, offre, direct et attribution, refus des accès et des résultats PSP contradictoires en SQL|
|V-TS-64-018|Tester au minimum : · Finalisation des missions déjà acceptées.|Réussi localement|scripts/test-trust-money.mjs • Mission unique, encaissement exact et exposition|
|V-TS-64-019|Tester au minimum : · Régularisation.|Réussi localement|scripts/trust-extended.mjs • règlement partiel, échec, rejeu et réouverture des offres, prestataire simulé|
|V-TS-64-020|Tester au minimum : · Réactivation automatique.|Réussi localement|scripts/trust-extended.mjs • règlement partiel, échec, rejeu et réouverture des offres, prestataire simulé|
|V-TS-64-021|Tester au minimum : · Paiement numérique.|Réussi localement|scripts/trust-rights-cases.mjs • PostgreSQL deux sessions, 2 boutiques, 3 colis, quantités et remise, interruption puis reprise|
|V-TS-64-022|Tester au minimum : · Fonds vendeur bloqués avant livraison.|Réussi localement|scripts/trust-rights-cases.mjs • PostgreSQL deux sessions, 2 boutiques, 3 colis, quantités et remise, interruption puis reprise|
|V-TS-64-023|Tester au minimum : · Libération vendeur.|Réussi localement|scripts/trust-rights-cases.mjs • PostgreSQL deux sessions, 2 boutiques, 3 colis, quantités et remise, interruption puis reprise|
|V-TS-64-024|Tester au minimum : · Libération livreur.|Réussi localement|scripts/test-delivery-wallet.mjs --trust • délai, litige ciblé et rejeu sur le pont 157|
|V-TS-64-025|Tester au minimum : · Confirmation anticipée de conformité.|Réussi localement|scripts/test-trust-money.mjs • conformité anticipée enregistrée sans réduction de la protection promise|
|V-TS-64-026|Tester au minimum : · Expiration de la protection.|Réussi localement|scripts/trust-rights-cases.mjs • PostgreSQL deux sessions, 2 boutiques, 3 colis, quantités et remise, interruption puis reprise|
|V-TS-64-027|Tester au minimum : · Ouverture d'un litige.|Réussi localement|scripts/trust-rights-cases.mjs • PostgreSQL deux sessions, 2 boutiques, 3 colis, quantités et remise, interruption puis reprise|
|V-TS-64-028|Tester au minimum : · Gel ciblé.|Réussi localement|scripts/trust-rights-cases.mjs • PostgreSQL deux sessions, 2 boutiques, 3 colis, quantités et remise, interruption puis reprise|
|V-TS-64-029|Tester au minimum : · Commande multiarticles.|Réussi localement|scripts/trust-rights-cases.mjs • PostgreSQL deux sessions, 2 boutiques, 3 colis, quantités et remise, interruption puis reprise|
|V-TS-64-030|Tester au minimum : · Commande multivendeur.|Réussi localement|scripts/trust-rights-cases.mjs • PostgreSQL deux sessions, 2 boutiques, 3 colis, quantités et remise, interruption puis reprise|
|V-TS-64-031|Tester au minimum : · Ajout direct du livreur au chat.|Réussi localement|scripts/test-trust-mediation.mjs • Contrôles SQL sur participants et décisions|
|V-TS-64-032|Tester au minimum : · Envoi de preuves.|Partiel|Signature des documents contrôlée, R2 et analyse antivirale à vérifier|
|V-TS-64-033|Tester au minimum : · Permissions de messagerie.|Réussi localement|scripts/test-trust-mediation.mjs • révocation, antériorité après réadmission et lecture SQL refusée|
|V-TS-64-034|Tester au minimum : · Remboursement intégral.|Réussi localement|scripts/trust-decision-cases.mjs • portefeuille d’origine crédité une seule fois, plafond, deux agents concurrents|
|V-TS-64-035|Tester au minimum : · Remboursement partiel.|Réussi localement|scripts/trust-decision-cases.mjs • 500 FCFA réservés puis rapprochés, reprise, retour et remplacement en base isolée. Justificatifs simulés|
|V-TS-64-036|Tester au minimum : · Frais autorisés.|Partiel|tests/trust/policy.test.ts • Calcul hors ligne sans réservation ni paiement|
|V-TS-64-037|Tester au minimum : · Retour.|Réussi localement|scripts/trust-decision-cases.mjs • 500 FCFA réservés puis rapprochés, reprise, retour et remplacement en base isolée. Justificatifs simulés|
|V-TS-64-038|Tester au minimum : · Remplacement.|Réussi localement|scripts/trust-decision-cases.mjs • 500 FCFA réservés puis rapprochés, reprise, retour et remplacement en base isolée. Justificatifs simulés|
|V-TS-64-039|Tester au minimum : · Libération des fonds vendeur.|Réussi localement|scripts/test-trust-money.mjs • libération 116, contrôle du net et du dossier, exclusion de 113|
|V-TS-64-040|Tester au minimum : · Contestation.|Réussi localement|scripts/test-trust-mediation.mjs • Contrôles SQL sur participants et décisions|
|V-TS-64-041|Tester au minimum : · Sanction.|Réussi localement|scripts/trust-decision-cases.mjs • suspension, nouvelle mission refusée, assistance maintenue puis rétablissement. Audit SQL|
|V-TS-64-042|Tester au minimum : · Rétablissement.|Réussi localement|scripts/trust-decision-cases.mjs • suspension, nouvelle mission refusée, assistance maintenue puis rétablissement. Audit SQL|
|V-TS-64-043|Tester au minimum : · Notifications.|Partiel|177 et scripts/trust-decision-cases.mjs • 76 avis internes en concurrence et contrôle du reçu en espèces. Push non vérifié|
|V-TS-64-044|Tester au minimum : · Historique administratif.|Réussi localement|scripts/trust-decision-cases.mjs • suspension, nouvelle mission refusée, assistance maintenue puis rétablissement. Audit SQL|
|V-TS-65-001|Tester impérativement : · Tentative de modification du solde depuis le client.|Réussi localement|scripts/trust-lab-cases.mjs • PostgreSQL, deux connexions indépendantes, soldes et permissions|
|V-TS-65-002|Tester impérativement : · Tentative de retrait supérieur au solde.|Réussi localement|scripts/trust-lab-cases.mjs • PostgreSQL, deux connexions indépendantes, soldes et permissions|
|V-TS-65-003|Tester impérativement : · Double retrait concurrent.|Réussi localement|scripts/trust-lab-cases.mjs • PostgreSQL, deux connexions indépendantes, soldes et permissions|
|V-TS-65-004|Tester impérativement : · Double remboursement concurrent.|Réussi localement|scripts/trust-lab-cases.mjs • PostgreSQL, deux connexions indépendantes, soldes et permissions|
|V-TS-65-005|Tester impérativement : · Double libération.|Réussi localement|scripts/trust-rights-cases.mjs • PostgreSQL deux sessions, 2 boutiques, 3 colis, quantités et remise, interruption puis reprise|
|V-TS-65-006|Tester impérativement : · Double gel.|Réussi localement|scripts/trust-rights-cases.mjs • PostgreSQL deux sessions, 2 boutiques, 3 colis, quantités et remise, interruption puis reprise|
|V-TS-65-007|Tester impérativement : · Double paiement de commission.|Réussi localement|scripts/trust-extended.mjs • règlement partiel, échec, rejeu et réouverture des offres, prestataire simulé|
|V-TS-65-008|Tester impérativement : · Webhook falsifié.|Réussi localement|tests/trust/safety.test.ts • Signature invalide et manuel rejetés|
|V-TS-65-009|Tester impérativement : · Webhook rejoué.|Réussi localement|scripts/trust-lab-cases.mjs • PostgreSQL, deux connexions indépendantes, soldes et permissions|
|V-TS-65-010|Tester impérativement : · Webhook reçu dans le désordre.|Réussi localement|scripts/trust-extended.mjs • renouvellement, progression 1 vers 2, offre, direct et attribution, refus des accès et des résultats PSP contradictoires en SQL|
|V-TS-65-011|Tester impérativement : · Paiement avec montant incorrect.|Réussi localement|scripts/test-trust-money.mjs • Rôles, montant, rejouabilité et écritures en mémoire|
|V-TS-65-012|Tester impérativement : · Remboursement supérieur au montant autorisé.|Réussi localement|scripts/trust-decision-cases.mjs • portefeuille d’origine crédité une seule fois, plafond, deux agents concurrents|
|V-TS-65-013|Tester impérativement : · Crédit numérique indu après encaissement en espèces.|Réussi localement|scripts/test-trust-money.mjs • Rôles, montant, rejouabilité et écritures en mémoire|
|V-TS-65-014|Tester impérativement : · Ouverture d'un litige pendant une libération automatique.|Réussi localement|scripts/trust-rights-cases.mjs • PostgreSQL deux sessions, 2 boutiques, 3 colis, quantités et remise, interruption puis reprise|
|V-TS-65-015|Tester impérativement : · Ouverture d'un litige pendant un retrait.|Réussi localement|scripts/trust-rights-cases.mjs • retrait pendant un gel, mauvais acheteur, autre boutique, montant ou commission incohérents|
|V-TS-65-016|Tester impérativement : · Deux agents traitant simultanément le même dossier.|Réussi localement|scripts/trust-decision-cases.mjs • portefeuille d’origine crédité une seule fois, plafond, deux agents concurrents|
|V-TS-65-017|Tester impérativement : · Contournement des permissions.|Réussi localement|scripts/trust-lab-cases.mjs • PostgreSQL, deux connexions indépendantes, soldes et permissions|
|V-TS-65-018|Tester impérativement : · Accès non autorisé à une conversation.|Réussi localement|scripts/test-trust-mediation.mjs • révocation, antériorité après réadmission et lecture SQL refusée|
|V-TS-65-019|Tester impérativement : · Accès non autorisé à une preuve.|Réussi localement|scripts/test-trust-mediation.mjs • révocation, antériorité après réadmission et lecture SQL refusée|
|V-TS-65-020|Tester impérativement : · Accès non autorisé aux documents KYC.|Réussi localement|scripts/trust-extended.mjs • renouvellement, progression 1 vers 2, offre, direct et attribution, refus des accès et des résultats PSP contradictoires en SQL|
|V-TS-65-021|Tester impérativement : · Manipulation des identifiants de commande.|Réussi localement|scripts/trust-rights-cases.mjs • retrait pendant un gel, mauvais acheteur, autre boutique, montant ou commission incohérents|
|V-TS-65-022|Tester impérativement : · Modification rétroactive d'une politique.|Réussi localement|scripts/test-trust-sql.mjs • Publication passée et modification refusées|
|V-TS-65-023|Tester impérativement : · Injection dans les contenus juridiques.|Réussi localement|scripts/trust-browser.mjs • balise affichée comme texte dans Edge. Contrôles unitaires de contenu|
|V-TS-65-024|Tester impérativement : · Échec du prestataire de paiement.|Réussi localement|scripts/trust-decision-cases.mjs • 500 FCFA réservés puis rapprochés, reprise, retour et remplacement en base isolée. Justificatifs simulés|
|V-TS-65-025|Tester impérativement : · Interruption d'une tâche planifiée.|Réussi localement|scripts/trust-rights-cases.mjs • PostgreSQL deux sessions, 2 boutiques, 3 colis, quantités et remise, interruption puis reprise|
|V-TS-65-026|Tester impérativement : · Reprise après interruption.|Réussi localement|scripts/trust-rights-cases.mjs • PostgreSQL deux sessions, 2 boutiques, 3 colis, quantités et remise, interruption puis reprise|
|V-TS-65-027|Tester impérativement : · Rapprochement financier.|Partiel|182–183 et scripts/trust-extended.mjs • rapprochement du registre rejoué dans les deux variantes sur relevé fictif altéré. Relevés externes requis|
|V-TS-65-028|Vérifier les invariants comptables après chaque scénario financier.|Partiel|scripts/trust-lab.mjs --invariants • 530 contrôles par variante, dont 85 après refus. Couverture complète de bout en bout non démontrée|
|V-TS-65-029|Ne pas utiliser de véritables fonds pour les tests sans autorisation.|Réussi localement|PROGRESS.md • Fonds fictifs uniquement|
|V-TS-66-001|Vérifier que les modifications ne cassent pas : · Marketplace.|Partiel|Parcours locaux SQL, composants web et contrôles TypeScript. Recette complète sur environnement autorisé à effectuer|
|V-TS-66-002|Vérifier que les modifications ne cassent pas : · Commandes.|Partiel|Parcours locaux SQL, composants web et contrôles TypeScript. Recette complète sur environnement autorisé à effectuer|
|V-TS-66-003|Vérifier que les modifications ne cassent pas : · Paiements.|Partiel|tests/wallet et scripts/trust-lab-cases.mjs • recettes locales, connecteurs désactivés|
|V-TS-66-004|Vérifier que les modifications ne cassent pas : · Portefeuille.|Partiel|tests/wallet et scripts/trust-lab-cases.mjs • recettes locales, connecteurs désactivés|
|V-TS-66-005|Vérifier que les modifications ne cassent pas : · Retraits.|Partiel|Retraits SQL en concurrence et référence après interruption • scripts/trust-lab-cases.mjs, scripts/trust-browser.mjs et scripts/trust-mobile-retry.mjs. Prestataire et appareil à vérifier|
|V-TS-66-006|Vérifier que les modifications ne cassent pas : · Abonnements.|Partiel|subscriptions.test.ts, bannerCleanup.test.ts, deleteCampaign.test.ts et robotSound.test.ts • contrôles unitaires uniquement|
|V-TS-66-007|Vérifier que les modifications ne cassent pas : · Publicités.|Partiel|subscriptions.test.ts, bannerCleanup.test.ts, deleteCampaign.test.ts et robotSound.test.ts • contrôles unitaires uniquement|
|V-TS-66-008|Vérifier que les modifications ne cassent pas : · IBX AI.|Partiel|subscriptions.test.ts, bannerCleanup.test.ts, deleteCampaign.test.ts et robotSound.test.ts • contrôles unitaires uniquement|
|V-TS-66-009|Vérifier que les modifications ne cassent pas : · Messagerie.|Partiel|Parcours locaux SQL, composants web et contrôles TypeScript. Recette complète sur environnement autorisé à effectuer|
|V-TS-66-010|Vérifier que les modifications ne cassent pas : · Notifications.|Partiel|notificationsEngine, locationPolicy, networkView, adminPolicy et scripts/trust-extended.mjs • tests locaux, parcours complets à valider|
|V-TS-66-011|Vérifier que les modifications ne cassent pas : · KYC.|Partiel|Parcours locaux SQL, composants web et contrôles TypeScript. Recette complète sur environnement autorisé à effectuer|
|V-TS-66-012|Vérifier que les modifications ne cassent pas : · Livraison.|Partiel|Parcours locaux SQL, composants web et contrôles TypeScript. Recette complète sur environnement autorisé à effectuer|
|V-TS-66-013|Vérifier que les modifications ne cassent pas : · GPS.|Partiel|notificationsEngine, locationPolicy, networkView, adminPolicy et scripts/trust-extended.mjs • tests locaux, parcours complets à valider|
|V-TS-66-014|Vérifier que les modifications ne cassent pas : · Livraisons groupées.|Partiel|notificationsEngine, locationPolicy, networkView, adminPolicy et scripts/trust-extended.mjs • tests locaux, parcours complets à valider|
|V-TS-66-015|Vérifier que les modifications ne cassent pas : · Livreurs de confiance.|Partiel|notificationsEngine, locationPolicy, networkView, adminPolicy et scripts/trust-extended.mjs • tests locaux, parcours complets à valider|
|V-TS-66-016|Vérifier que les modifications ne cassent pas : · Administration existante.|Partiel|185, scripts/trust-extended.mjs et app/admin/layout.jsx • droits actifs et protections des profils, recette en session réelle requise|
|V-TS-66-017|Exécuter les vérifications TypeScript, tests unitaires, tests d'intégration et autres vérifications disponibles.|Réussi localement|PROGRESS.md • TypeScript web et Expo, 1 472 tests Node, PostgreSQL multiconnexion, PGlite, composants Edge sur API simulée|
|V-TS-66-018|Ne pas présenter un test simulé comme une validation réelle sur appareil ou auprès d'un prestataire financier.|Réussi localement|PROGRESS.md • Séparation explicite des preuves et des validations externes|
