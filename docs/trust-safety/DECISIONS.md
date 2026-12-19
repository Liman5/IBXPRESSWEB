# Décisions du 17 décembre 2026

- Propriétaire, §14–18. Commission produit indépendante. Zéro commission de livraison pour vendeur et équipe personnelle. Réseau et partenaire de confiance relèvent du même barème configurable. Aucun dépôt obligatoire ni avance. Encaissement physique distinct du disponible. Plafond atteint, refuser toute nouvelle mission et proposition, préserver missions acceptées, assistance, portefeuille et régularisation. Réactivation après confirmation sous réserve des autres restrictions.
- Propriétaire, §23–30. Objectifs normaux vendeur 24 h, livreur numérique 5 h. Protection de cinq heures proposée. Aucune promesse publique avant garantie technique et contractuelle. Remise distincte de conformité.
- À valider par le propriétaire. Plafonds des cinq niveaux et de dette, pondération, seuil statistique, commissions, frais, durées, dérogations, motifs, conservation, habilitations et identité légale. Pas de remplacement silencieux des quatre niveaux existants.
- Choix locaux. Maintenir le registre, le chat, les codes, le GPS et les systèmes de stockage et notification. Migrations additionnelles testées uniquement sur fixtures. Réserver la publication au propriétaire actif et la subordonner à une revue distincte et à un verrou serveur. Les textes sont des projets. Aucun déploiement, commit, push, OTA, build natif ou modification distante.

## Paramètres locaux laissés inactifs

Aucune variable ajoutée aux environnements. Les conditions décrites ci-dessous documentent les contrôles du code. Elles ne constituent pas une procédure d’activation.

|Paramètre|Portée et décision requise|
|---|---|
|TRUST_LEGAL_PUBLICATION, TRUST_LEGACY_PUBLICATION|Publication serveur sur le canal correspondant seulement avec enabled. Vérifier l’identité, les articles, le visa et l’articulation des deux canaux.|
|TRUST_VERIFIED_TOPUPS|Nom exact du fournisseur autorisé pour la vérification distante. Garder fermé jusqu’à recette et rapprochement. Un déploiement prématuré interromprait les recharges automatiques.|
|TRUST_PROTECTION, DELIVERY_AUTOMATION_MODE|Lecture et réclamation pour les commandes protégées avec enabled. Le cron exige aussi apply pour écrire. Aucune règle active dans trust_release_rules. La désactivation de l’API ne retire pas les contraintes et droits déjà inscrits en base.|
|TRUST_CASH_STATEMENT|Relevés livreurs sous enabled. Table trust_cash_limits vide. Ni avance ni prélèvement automatique.|
|TRUST_MEDIATION, TRUST_REVIEWS|Médiation avec enabled. Affichage des décisions et dépôt de recours soumis au second indicateur. Aucune action de paiement.|
|Sans interrupteur applicatif|Les protections SQL entrent en vigueur lors de la migration. Les contrôles de pièces, rôles, tarifs, encaissement et vendeur changent avec le code. Les vérifier sur clone avant toute livraison.|

Le calcul du score omet entièrement les observations justifiées et exige un avis vérifié si son poids est positif. Le seuil reste un argument obligatoire. La simulation de retour exprime le total XOF des quantités reconnues et impute les arrondis par différence de cumuls. Aucun tarif de retour appliqué par défaut. Le propriétaire doit valider le calcul, les sources et la portée des exclusions. Le recours actuel est unique par décision et exige un autre réviseur. Évaluer le droit de chaque partie à contester indépendamment et les délais de notification avant usage.

## Revue de dossier et accès

Les cinq habilitations sont gérées depuis l’équipe d’administration par le propriétaire actif. L’écriture de l’équipe requiert désormais une ligne active avec admins.manage. Vérifier l’existence d’un propriétaire habilité avant toute livraison. Une ligne révoquée ou une erreur de lecture de la table admins interrompt la résolution des droits, y compris pour les anciens profils. Après 185, l’absence de ligne active refuse également l’accès général par le serveur et les fonctions SQL modifiées.

L’instruction web exige le rôle de médiateur actif sur le dossier. Une proposition référence une pièce, une version applicable et un article. La validation requiert un autre agent habilité, le réexamen un troisième. Le journal atteste une demande d’accès à la preuve, sans attester la lecture effective ou le téléchargement. L’accès est limité aux pièces postérieures à l’adhésion. Un agent arrivé plus tard doit obtenir une nouvelle pièce accessible à tous les intervenants habilités avant une nouvelle proposition. Prévoir une procédure encadrée de transfert ou de demande de nouvelle preuve pour les recours déjà déposés. La migration 175 sépare la décision de son exécution, qui reste verrouillée hors laboratoire. Les délais saisis pour les essais sont fictifs.


## Choix techniques du dernier passage

- Les quatre niveaux et les seuils historiques restent la référence en l’absence d’arbitrage. Les montants et poids proposés dans app/lib/trust/settings.ts ne valent pas approbation. Les catégories existantes restent disponibles. Le réglage d’incident peut augmenter la gravité initiale. Il ne peut pas diminuer la gravité déclarée. Le réglage du litige classe le nouveau dossier.
- Le seuil de visa propriétaire est facultatif, à zéro par défaut. Un montant positif se compare à la commande entière. Le contrôle indépendant reste obligatoire. Un délai dérogatoire de remboursement doit raccourcir le délai de référence de 24, 48 ou 72 heures. La configuration requiert motif, version antérieure et contrôleur distinct. Le délai d’exécution testé part de la fin du recours. Faire valider le point de départ avant de promettre un délai au client.
- Budget sur ressources propres et indemnités de déplacement ou annulation sont des valeurs indicatives à zéro par défaut. Aucun droit, assurance, compte de réserve ou versement généré. Les frais restent calculables hors ligne uniquement.
- Aucun environnement activé. Les contrôles supplémentaires portent sur TRUST_SETTINGS_APPLY, TRUST_BUSINESS_KYC, TRUST_LEVELS, TRUST_RECOMMENDATIONS, TRUST_PRESERVATION, TRUST_NOTIFICATIONS, TRUST_EXECUTION et TRUST_ORIGINAL_WALLET_REFUNDS. TRUST_WITHDRAWALS et TRUST_DESTINATION_HMAC nécessitent une gestion séparée des bénéficiaires et des clés. TRUST_CASH_PROCESSOR concerne la confirmation des règlements. TRUST_ISOLATED_SANDBOX est réservé aux essais. Les droits SQL et les contrôles applicatifs sans option exigent une livraison coordonnée.

## Reprise du retrait • 18 décembre 2026

Le tableau du portefeuille expose un booléen de disponibilité sans transmettre la clé de vérification. L’écran signale la fermeture du service et l’obligation du PIN. La demande conserve sa référence avant envoi dans IndexedDB sur le web et SecureStore sur Expo. Le stockage concerne une empreinte du contenu et un UUID, jamais le PIN ni le numéro en clair. Un échec du stockage avant envoi bloque la nouvelle demande. Une confirmation ne retire que la clé qui lui correspond. Une perte du stockage, un changement d’appareil ou un autre contenu nécessitent de contrôler l’historique.
