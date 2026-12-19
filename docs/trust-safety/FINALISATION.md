# MISSION FINALE — FINALISATION INTÉGRALE DU CENTRE DE CONFIANCE ET DE SÉCURITÉ IBXPRESS

## 1. Objectif impératif

Reprends immédiatement l'intégralité de la mission IBXpress Trust & Safety Center.

Ton précédent rapport montre que des fondations importantes ont été réalisées, mais que de nombreuses fonctionnalités restent partielles, incomplètes ou non testées.

Cette fois-ci, ta mission consiste à terminer l'ensemble des travaux réalisables, de manière autonome, sans attendre une nouvelle instruction entre les phases.

Il ne s'agit pas d'une nouvelle mission ni d'une reconstruction du projet. Il s'agit de la finalisation intégrale de la mission originale.

## 2. Mémoire permanente obligatoire

Relis intégralement les documents présents dans `docs/trust-safety/` :

- MISSION.md
- MASTER_PLAN.md
- REQUIREMENTS_MATRIX.md
- TEST_MATRIX.md
- PROGRESS.md
- DECISIONS.md
- LEGAL_POLICIES.md
- FINANCIAL_SECURITY.md
- DRAFTS_REVIEW.md
- HANDOFF.md

La mission originale de 70 sections demeure la référence officielle.

Les 1 534 exigences et les 91 scénarios ou consignes de recette doivent être conservés.

Ne supprime aucune exigence et ne modifie aucune décision commerciale validée par le propriétaire.

Analyse les fonctionnalités existantes et les modifications déjà réalisées avant de poursuivre.

## 3. Exécution autonome de toutes les phases

Ne t'arrête pas à la fin d'une phase.

Ne demande pas au propriétaire de confirmer chaque étape intermédiaire.

Organise toi-même l'ordre des travaux selon leurs dépendances techniques et leur niveau de criticité.

Poursuis automatiquement jusqu'à avoir terminé toutes les fonctionnalités réalisables localement.

Lorsqu'un blocage externe empêche une fonctionnalité d'être activée, documente-le, prépare son intégration sécurisée et continue les autres travaux indépendants.

Ne confonds jamais un blocage externe avec une fonctionnalité que tu peux encore développer localement.

## 4. Finalisation financière complète

Termine notamment :

- La compatibilité des migrations 163 à 171 avec le schéma historique complet.
- La sécurité des fonctions SQL, des permissions et des politiques RLS.
- La protection contre les doubles crédits, doubles retraits et doubles remboursements.
- Les transactions atomiques et les verrous concurrents.
- L'idempotence avec vérification du contenu des opérations.
- Les arrondis et montants XOF.
- La vérification des webhooks.
- Le rapprochement comptable.
- La traçabilité de l'origine et de la destination des fonds.
- La réservation des retraits.
- Les mécanismes de reprise après erreur.
- L'identification du financement réel des rémunérations et remboursements.

Conserve le registre comptable existant.

Aucun utilisateur ni administrateur ne doit pouvoir créer artificiellement de l'argent ou modifier directement un solde.

## 5. Espèces et commissions des livreurs

Termine intégralement le système de commissions sur les livraisons payées en espèces.

Respecte les décisions suivantes :

- Aucune caution obligatoire.
- Aucune avance obligatoire de commission.
- Aucune commission de livraison pour le vendeur qui livre personnellement ou avec sa propre équipe.
- Commission configurable pour les livreurs du réseau IBXpress et les partenaires de confiance.
- Enregistrement du montant réellement encaissé.
- Séparation entre espèces physiques et portefeuille numérique.
- Registre des commissions dues.
- Plafonds configurables depuis l'administration.
- Blocage de toutes les nouvelles missions lorsque le plafond applicable est atteint.
- Possibilité de terminer les missions déjà acceptées.
- Régularisation de la dette.
- Justificatifs de paiement.
- Réactivation automatique après confirmation du règlement, sous réserve des autres conditions d'éligibilité.

Vérifie tous les canaux d'attribution et d'acceptation des missions.

Aucune somme encaissée physiquement ne doit être créditée une deuxième fois dans le portefeuille numérique.

## 6. Protection et libération des fonds

Termine le système pour toutes les configurations de commandes :

- Multiarticles.
- Multivendeurs.
- Quantités multiples.
- Expéditions multiples.
- Livraisons partielles.
- Remises et coupons.
- Commissions.
- Remboursements partiels.
- Litiges sur une quantité précise.

Chaque droit financier doit être lié à son financement, sa commande, son vendeur, son article, sa quantité et son expédition.

Les fonds du vendeur restent protégés avant livraison.

Respecte les objectifs métier :

- Disponibilité vendeur normalement dans les 24 heures suivant la livraison confirmée.
- Disponibilité livreur payé numériquement normalement dans les 5 heures suivant la livraison confirmée.
- Délais internes configurables et potentiellement plus courts.

Garantis la cohérence entre les délais internes, les engagements annoncés et la période de protection financière du client.

Les réglages internes ne doivent jamais permettre de contourner une protection promise.

Préserve les droits légaux et les recours après expiration de la protection interne.

Termine le planificateur, les notifications, les reprises et les traitements automatiques.

## 7. Centre de résolution des litiges

Termine le centre de médiation complet prévu dans la mission originale.

Le client doit pouvoir sélectionner la commande, le produit, la quantité et le motif concernés.

Le vendeur doit pouvoir consulter :

- Le montant gelé.
- Le produit concerné.
- Le motif du litige.
- L'état du dossier.
- Les preuves.
- Les délais.
- Les décisions.

Seuls les fonds concernés doivent être gelés.

Ne bloque pas les autres commandes ni l'intégralité du portefeuille du vendeur.

Termine les parcours de réclamation avant et après libération des fonds, en distinguant clairement leurs conséquences financières.

## 8. Messagerie de médiation

Termine l'intégration avec le système de messagerie existant.

Le dossier doit permettre une discussion entre :

- Le client.
- Le vendeur.
- Le médiateur IBXpress.
- Le livreur lorsque sa participation est nécessaire.
- Les autres intervenants autorisés.

Le personnel habilité doit pouvoir ajouter directement le livreur à la conversation, sans dépendre d'une invitation à accepter.

Prévoir les messages, photos, vidéos, documents, justificatifs, notifications, historique et suivi en temps réel.

Séparer strictement les notes administratives confidentielles des messages visibles par les participants.

Contrôler les permissions côté serveur, la révocation des accès et le stockage privé Cloudflare R2.

Ne crée pas un deuxième moteur de messagerie indépendant.

## 9. Décisions, remboursements et recours

Termine toutes les actions administratives prévues :

- Remboursement intégral.
- Remboursement partiel.
- Libération des fonds au vendeur.
- Retour du produit.
- Remplacement.
- Demande de preuves supplémentaires.
- Rejet motivé.
- Réexamen.
- Recours.
- Clôture du dossier.

Prévoir les boutons opérationnels dans l'administration, avec confirmation, permissions, contrôles indépendants et journal d'audit.

Relie les décisions au registre financier sécurisé.

Prévoir les délais de remboursement configurables, notamment 24 heures, 48 heures ou 72 heures.

Distingue remboursement demandé, réservé, transmis, confirmé, échoué et repris.

Les frais et pénalités doivent être configurables, justifiés, transparents et légalement admissibles.

Ne pénalise pas automatiquement un client victime d'une faute du vendeur.

Aucune exécution financière réelle ne doit être activée sans autorisation et validation des capacités du prestataire.

## 10. KYC, niveaux et confiance

Termine toutes les exigences relatives aux vendeurs, livreurs, transporteurs professionnels et équipes personnelles.

Prévoir les justificatifs adaptés à chaque catégorie :

- Identité.
- Photo et vérification.
- Immatriculation.
- Permis lorsque requis.
- Documents du véhicule.
- Assurance applicable.
- Autorisations professionnelles.
- Documents commerciaux.
- Expiration et renouvellement.

Termine les niveaux, les scores de confiance, les capacités de transport, les plafonds de valeur et les recommandations aux vendeurs.

Ne remplace pas silencieusement les quatre niveaux historiques par cinq niveaux sans décision validée.

Les niveaux, seuils et pondérations doivent être administrables.

Termine les mécanismes de suspension, restriction, réactivation et recours.

## 11. Centre juridique complet

Conserve les 36 projets de règlements et les 187 articles déjà rédigés.

Relis-les en comparaison avec la mission originale et complète toutes les dispositions manquantes.

Termine :

- Le classement par catégorie.
- La recherche.
- Le sommaire.
- La navigation par article.
- Le versionnement.
- L'historique.
- La consultation des anciennes versions.
- Les liens directs vers les articles.
- Les acceptations contextualisées.
- Les notifications de modification.
- La gestion des dates d'entrée en vigueur.
- Les références juridiques depuis les dossiers de litige.

Intègre les règlements dans tous les parcours prévus par la mission originale, sur le web et sur mobile.

Préserve les acceptations historiques.

Aucune publication juridique officielle sans validation du propriétaire et revue juridique appropriée.

## 12. Administration intégrale

Termine le centre administratif de confiance et de sécurité.

Le propriétaire doit disposer d'une administration complète permettant de gérer notamment :

- Les règlements et leurs versions.
- Les délais financiers internes.
- Les délais de protection.
- Les commissions.
- Les plafonds de dette.
- Les niveaux des livreurs.
- Les scores de confiance.
- Les justificatifs KYC.
- Les capacités de transport.
- Les catégories de litiges.
- Les motifs de réclamation.
- Les délais de réponse.
- Les remboursements.
- Les frais autorisés.
- Les retours.
- Les sanctions.
- Les recours.
- Les notifications.
- Les habilitations du personnel.
- Les statistiques.
- Les journaux d'audit.

Tous les paramètres métier pertinents de la mission originale doivent être administrables.

Les réglages sensibles doivent disposer de validations serveur, de limites de sécurité, d'un historique des modifications et de permissions spécifiques.

Aucun réglage administratif ne doit pouvoir contourner les invariants comptables, les droits acquis ou les protections légales.

Ne laisse pas des paramètres métier arbitrairement codés en dur lorsqu'ils doivent être configurables.

## 13. Interfaces web et mobile

Termine toutes les interfaces destinées aux clients, vendeurs, livreurs, transporteurs et administrateurs.

Respecte l'identité visuelle existante d'IBXpress.

Les interfaces doivent être modernes, compactes, professionnelles, rapides et adaptées aux smartphones.

Évite :

- Les pages interminables.
- Les informations dupliquées.
- Les chargements globaux inutiles.
- Les appels API redondants.
- Les journaux techniques visibles par les utilisateurs.
- Les statistiques fictives.
- Les boutons sans fonctionnalité.
- Les données de démonstration dans les interfaces réelles.

Réutilise les composants existants, notamment le portefeuille, la messagerie, les notifications et les parcours de livraison.

Vérifie la navigation, les états vides, les erreurs, les permissions, les chargements et les conditions de réseau dégradé.

## 14. Tests et non-régression

Exécute l'intégralité des scénarios de la mission originale et complète les tests nécessaires.

Vérifie particulièrement :

- Les opérations financières concurrentes.
- Les doubles exécutions.
- Les accès non autorisés.
- Les commandes multivendeurs.
- Les livraisons partielles.
- Les gels ciblés.
- Les remboursements partiels.
- Les sorties de fonds gelés.
- Les dettes de commission.
- Les réactivations.
- Les permissions administratives.
- La confidentialité des conversations.
- Les preuves privées.
- Le versionnement des règlements.
- Les notifications.
- Les interfaces web et mobile.

Utilise PostgreSQL multiconnexion sur une base isolée lorsque disponible.

Ne présente pas les tests PGlite séquentiels comme une preuve suffisante de sécurité concurrente.

Exécute les contrôles TypeScript web et mobile ainsi que les suites de non-régression.

Examine également les deux échecs historiques signalés, sans modifier arbitrairement les fonctionnalités indépendantes.

Ne masque aucun test échoué.

## 15. Gestion des interruptions et du contexte

Cette mission peut être longue.

En cas de réduction du contexte, consulte immédiatement la mémoire permanente.

Mets régulièrement à jour PROGRESS.md, REQUIREMENTS_MATRIX.md, TEST_MATRIX.md et HANDOFF.md.

Enregistre les fichiers modifiés, les décisions, les preuves et les prochaines actions.

Ne recommence pas les travaux déjà réalisés.

Si une limite de quota ou de session impose une interruption, laisse un état de reprise exact permettant de continuer immédiatement.

Tant que tu disposes des capacités nécessaires, poursuis les travaux sans attendre une nouvelle instruction.

## 16. Restrictions impératives

Aucun :

- Commit.
- Push.
- Déploiement web.
- Déploiement OTA.
- Build natif.
- Paiement réel.
- Remboursement réel.
- Migration de production.
- Publication juridique officielle.
- Chargement des secrets de production.
- Modification distante non autorisée.

Préserve les deux projets locaux C:\IBXPRESSWEB et C:\IBXpressMobile ainsi que leurs modifications existantes.

Utilise uniquement des environnements isolés autorisés et des données de test.

## 17. Critères de clôture

Avant de produire ton rapport final, relis intégralement les 70 sections originales.

Compare chaque exigence avec le code réellement implémenté et les preuves disponibles.

Ne déclare pas une fonctionnalité terminée simplement parce qu'une interface, une table SQL, une route API ou une documentation existe.

Vérifie le fonctionnement complet des parcours et leurs interactions.

Toute exigence encore réalisable localement doit être traitée avant la clôture.

Les seules limitations restantes doivent être explicitement justifiées : dépendance externe, autorisation nécessaire, équipement indisponible, validation juridique ou décision du propriétaire.

Ne transforme pas artificiellement une exigence partielle en exigence terminée.

La validation officielle reste réservée au propriétaire.

## 18. Rapport final unique

Lorsque tous les travaux réalisables sont terminés, produis un rapport final exhaustif comprenant :

1. Résumé exécutif.
2. État des 14 phases.
3. État des 1 534 exigences.
4. Résultats des 91 scénarios de recette.
5. Fonctionnalités réellement opérationnelles.
6. Fonctionnalités existantes réutilisées.
7. Fonctionnalités nouvellement implémentées.
8. Corrections de sécurité.
9. Migrations SQL et dépendances.
10. Interfaces web réalisées.
11. Interfaces mobiles réalisées.
12. Administration et paramètres disponibles.
13. Sécurité financière et preuves comptables.
14. Centre juridique et règlements.
15. Médiation, remboursements et recours.
16. Résultats des tests.
17. Échecs et risques résiduels.
18. Blocages externes.
19. Décisions nécessitant l'intervention du propriétaire.
20. Procédure de recette finale et plan de mise en production à valider.

Distingue clairement les fonctionnalités testées localement, celles simulées, celles incomplètes et celles nécessitant une validation externe.

Actualise tous les documents permanents.

Ne t'arrête pas après un simple audit ou une nouvelle proposition de plan.

Commence immédiatement l'implémentation et poursuis de manière autonome jusqu'à la finalisation maximale de l'ensemble de la mission IBXpress Trust & Safety Center.