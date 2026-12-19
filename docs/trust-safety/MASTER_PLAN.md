# Centre de confiance et de sécurité IBXpress

Base web 92c69617. MISSION.md fige le mandat. REQUIREMENTS_MATRIX.md et TEST_MATRIX.md sont les registres de référence. Un agent met à jour état, preuve, test et limite de chaque ligne affectée avant de relancer node scripts/trust-matrix.mjs puis son option --check. Le dénominateur inclut toutes les consignes et exemples. Seule une validation documentée entre au numérateur.

## État du dernier passage local

Voir [les résultats par phase](RAPPORT_FINAL.md) et [la procédure de reprise](HANDOFF.md). Les éléments historiques suivants décrivent le plan initial et les limites observées à chaque étape. Les migrations 172 à 185 complètent désormais 163 à 171. La chaîne a été rejouée sur PostgreSQL multiconnexion avec les rôles et fonctions Auth simulés. Deux variantes couvrent la présence et l’absence de l’ancienne table de rapprochement. La migration vectorielle est éprouvée séparément. La reprise sur données installées et les intégrations externes restent ouvertes.

Le registre comporte 125 lignes testées, 68 implémentées, 42 existantes vérifiées, 1 280 en cours et 19 bloquées. Aucun passage en validation propriétaire. Les 22 scénarios partiels maintiennent les phases ouvertes. Un résultat local positif sur un cas ne clôture pas une phase.

Le 18 décembre, les applications ont reçu une reprise persistante du retrait et l’indication du service indisponible. Les deux tests de reprise sont reproduits dans HANDOFF. Le test Expo simule le stockage.

## Architecture et dépendances

Next App Router et Expo appellent les mêmes routes serveur. Vérifier le JWT, relire les droits actifs, dériver chaque identifiant d'acteur, limiter les DTO et paginer. RLS fermée pour les tables sensibles. Une RPC transactionnelle vérifie la version attendue et journalise les transitions. Registre unique dans ledger_transactions et ledger_entries. R2 privé pour preuves et KYC. Notifications via le catalogue, les préférences et l'outbox en place. Aucun secret mobile. Conserver les textes historiques tant que le propriétaire n'a pas publié leurs successeurs.

|Phase|Livrable et condition de sortie|
|---|---|
|0|Inventaire local, risques, matrice, contraintes. Distinguer état du dépôt et base installée.|
|1|Brouillons A–Z, administration, cycle de vie, preuve et instantanés vérifiés en base isolée. Visa local avant diffusion.|
|2|KYC par véhicule et statut, capacités, progression et score explicable en simulation avant toute décision.|
|3|Sécuriser les RPC, le rapprochement et les écritures. Vérifier contrat prestataire et courses concurrentes avant argent réel.|
|4|Séparer espèces et numérique pour chaque expédition, plafond et régularisation confirmée. Dépend de 2 et 3.|
|5|Horloge serveur et paramètres figés. Recette du planificateur, des litiges concurrents et de la conformité.|
|6|Dossiers par objet, affectation, sélection et gel à la ligne réconcilié avec 3–5.|
|7|Étendre conversations et messages avec participants datés, preuves privées et notes distinctes. Tester la confidentialité.|
|8|Décision motivée, retour, remboursement confirmé, recours, double contrôle. Dépend de 3–7.|
|9|Incidents, sanctions, réexamen indépendant et conservation légale.|
|10|Console, statistiques réelles, permissions, seuils et audit, après validation des états.|
|11|Parcours web et Expo par rôle, notifications, réseau dégradé et mesure des temps.|
|12|Scénarios §64–66, connexions PostgreSQL concurrentes, appareils et bac à sable autorisé.|
|13|Rapport §69, matrice finale, avis locaux, plan de retour et décision du propriétaire.|

## Inventaire initial

160 fichiers SQL et 225 fichiers API relevés localement. Lecture statique ciblée, sans interrogation distante. Aucun AGENTS.md trouvé dans les deux projets.

|Périmètre|Constat et suite|
|---|---|
|Modèles|prisma/schema.prisma couvre neuf modèles métier historiques. Les SQL 05–06, 27, 43, 47, 56, 62, 129–133 étendent commande, articles, variantes, promotions, expéditions et reprise. Deux fichiers 130. Éviter une synchronisation Prisma qui écraserait ces extensions.|
|Identité|app/lib/supabaseServer.ts valide le Bearer. 26_admins et 51_signup_role_and_admin_guard, delivery/adminPolicy.ts gèrent cinq niveaux. getAdminContext admet un repli historique de profil ou courriel même après une ligne inactive. Exiger admins actif pour le nouveau périmètre.|
|KYC|SQL 03, 10, 29 et stockage seller_document, sans preuve d'un contrôle RCCM/IFU par statut. SQL 14 et drivers/me/documents assurent une procédure documentaire privée, catégories statiques dans delivery/config.ts et statut distinct du dépôt. Quatre niveaux actuels, pas cinq. Vérifier les expirations à chaque attribution.|
|Livraison|16 fige les prix, 17–19 et 162 encadrent acceptation, preuves et codes privés. 104, 156–161 gèrent livraison personnelle, partenaires, horaires, dispatch et tournées. networkView.ts classe déjà les profils. Conserver cartes et géolocalisation. Score pondéré, plafond cumulé et dette à établir.|
|Litiges|23_delivery_returns_disputes et caseService.ts traitent incidents, retours, litiges par mission, notes visibles aux parties et résolution. Pas de preuve de lien atomique aux lignes du registre. Les notes existantes ne sont pas un journal confidentiel.|
|Messagerie|52 et 135 imposent un couple unique. 81, 100, 103, 144, 154 et app/lib/chat gèrent temps réel, archive, médias, factures et voix. Ne pas réutiliser l'historique privé dans une médiation. Étendre aussi RLS, droits serveur et pagination.|
|Stockage et alertes|app/lib/storage/config.ts, validation.ts, paths.ts et r2Client.ts séparent les buckets. Vérifier révocation, rétention et signatures réelles. SQL 25, 31, 99–102, 106 et notifications/service.ts gèrent préférences, FCM, regroupement et quotas. Livraison FCM non vérifiée.|
|Contenus|app/terms-of-use et privacy-policy sont statiques, recopiés dans IBXpressMobile/src/features/content/legalText.ts. Acceptation sans version dans register. app/admin/page.jsx et les écrans spécialisés restent en place. Bannières, live, international, promotions et IBX AI attestés par les dossiers app et SQL 82, 89, 96, 118–128, 137–139, 150–155.|
|Argent|Voir FINANCIAL_SECURITY.md. Conditions de production non établies.|

## Vérifications complémentaires après l’inventaire

- La migration 159 fournit déjà six projets de règles de livraison, des reçus et une administration via app/api/delivery/publications. Conserver leurs identifiants et leurs dates. Lier chaque ancienne version à un successeur après comparaison humaine, sans convertir les reçus historiques en accords nouveaux. Contrôler aussi les pages statiques et leurs copies mobiles.
- La facture chat 144 impute bien le produit au portefeuille lorsque seuls les frais sont dus à la remise. Vérifier séparément checkout, création de commande et chat. Le seul état cod_pending ne démontre pas le montant payé. Le choix du premier vendeur dans orderWalletService ne suffisait ni au débit ni à la libération. Les deux contrôles locaux refusent une attribution ambiguë.
- Le couple de messagerie 52 reste unique. La migration 166 autorise les dossiers hors couple et isole notes, adhésions et preuves. Rejouer les politiques cumulées 52, 81, 100, 103, 135, 144 et 154 et les abonnements avant toute ouverture. Les essais actuels recréent seulement un sous-ensemble.
- Chaque lot 163 à 171 est préparé pour une revue locale. Les dépendances de 166, 167 et 168 incluent le journal de 163. 169 suppose les tables précédentes. 170 dépend des rémunérations 157 et du calendrier 167. 171 réutilise les écritures de 113 et 116, avec le suivi de 167. Le plan d’essai détaillé est dans HANDOFF. L’ordre de migration ne vaut aucune autorisation d’activation.
