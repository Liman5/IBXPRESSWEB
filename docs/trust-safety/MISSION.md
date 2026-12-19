# MISSION STRATÉGIQUE — IBXPRESS TRUST & SAFETY CENTER

## Centre de confiance, de sécurité, de réglementation et de résolution des litiges

---

# PARTIE I — ORGANISATION DE LA MISSION

## 1. Objectif général

Tu interviens sur IBXpress, une marketplace multivendeur disposant d'une application mobile Expo React Native, d'une plateforme web Next.js, d'une administration, d'une base PostgreSQL/Supabase, d'un stockage Cloudflare R2, d'un système de portefeuille, de paiements, de messagerie, de notifications et d'un réseau de livraison.

Ta mission consiste à créer un système centralisé, complet, professionnel, sécurisé et évolutif appelé :

**IBXpress Trust & Safety Center**

Nom français : **Centre de confiance et de sécurité IBXpress**.

Ce centre doit permettre de réglementer, protéger et superviser l'ensemble de la marketplace.

Il doit couvrir :

- Les clients.
- Les vendeurs.
- Les boutiques.
- Les livreurs IBXpress.
- Les transporteurs professionnels.
- Les équipes de livraison personnelles des vendeurs.
- Les agents administratifs.
- Les transactions financières.
- Les commandes.
- Les livraisons.
- Les remboursements.
- Les litiges.
- Les incidents.
- Les sanctions.
- La confidentialité.
- La protection des utilisateurs.
- Les responsabilités de la plateforme.

Il ne s'agit pas d'une simple page de conditions générales.

Il s'agit d'un véritable système opérationnel de régulation de la marketplace.

---

## 2. Audit obligatoire avant modification

Commence par analyser intégralement les fonctionnalités existantes concernées.

Inspecte notamment :

- Le schéma Prisma.
- Les migrations SQL.
- Les politiques RLS.
- Les API.
- Le système d'authentification.
- Les rôles et permissions.
- Les portefeuilles.
- Les écritures comptables.
- Les paiements.
- Les retraits.
- Les remboursements.
- Les webhooks.
- Les commandes et leurs articles.
- Les commissions.
- Les missions de livraison.
- Les codes de collecte et de remise.
- Les systèmes KYC.
- Les niveaux des livreurs.
- Les sanctions existantes.
- La messagerie.
- Les notifications FCM.
- Les mécanismes temps réel.
- Le stockage Cloudflare R2.
- Les pages administratives.
- Les conditions générales déjà présentes.

Ne reconstruis pas un système qui fonctionne déjà.

Identifie ce qui est :

- Complet et fonctionnel.
- Partiellement implémenté.
- Absent.
- Incohérent.
- Vulnérable.
- Redondant.
- Nécessitant une migration.

Réutilise les services, composants et infrastructures existants.

Ne crée pas un deuxième portefeuille, un deuxième système de paiement ou un deuxième moteur de messagerie.

---

## 3. Mémoire permanente et suivi de la mission

Cette mission est importante et pourra nécessiter plusieurs sessions de travail ou plusieurs modèles IA.

Crée un dossier de documentation permanent :

`docs/trust-safety/`

Il devra contenir au minimum :

### `MASTER_PLAN.md`

Plan complet de la mission, architecture, objectifs, dépendances et phases d'implémentation.

### `REQUIREMENTS_MATRIX.md`

Matrice exhaustive de toutes les exigences du présent prompt.

Attribuer un identifiant unique à chaque exigence.

Pour chaque exigence, enregistrer :

- Identifiant.
- Description.
- Priorité.
- Phase.
- Fichiers concernés.
- État d'avancement.
- Tests associés.
- Preuves de validation.
- Limitations restantes.

Statuts autorisés :

- À analyser.
- Existant vérifié.
- À implémenter.
- En cours.
- Implémenté.
- Testé.
- Validé.
- Bloqué.

### `PROGRESS.md`

Journal permanent des travaux.

Indiquer :

- Dernière phase terminée.
- Phase actuelle.
- Travaux effectués.
- Tests exécutés.
- Problèmes rencontrés.
- Décisions prises.
- Prochaines actions.

### `DECISIONS.md`

Enregistrer toutes les décisions techniques, commerciales et fonctionnelles.

Ne pas modifier silencieusement une décision validée par le propriétaire d'IBXpress.

### `LEGAL_POLICIES.md`

Inventaire des règlements, de leurs articles, des textes juridiques à vérifier et des éléments nécessitant une validation juridique locale.

### `FINANCIAL_SECURITY.md`

Architecture financière, règles comptables, transitions de fonds, invariants et protections contre la fraude.

### `TEST_MATRIX.md`

Inventaire complet des scénarios de test et de leurs résultats.

### `HANDOFF.md`

Document permettant à un autre agent IA de reprendre immédiatement le travail sans devoir relire toute la conversation.

Mettre ces fichiers à jour à la fin de chaque phase.

Si un fichier `AGENTS.md` existe déjà, ajouter une référence à cette documentation sans supprimer les instructions existantes.

Ne jamais déclarer une fonctionnalité terminée sans preuve suffisante.

En cas de manque de contexte ou d'interruption, enregistrer précisément l'état du travail avant de s'arrêter.

---

# PARTIE II — CENTRE JURIDIQUE IBXPRESS

## 4. Création du centre juridique

Créer un centre juridique accessible depuis :

- Le site web public.
- L'application mobile.
- Les paramètres du compte.
- L'espace vendeur.
- L'espace livreur.
- L'espace transporteur.
- Le portefeuille.
- Les commandes.
- Les paiements.
- Les retraits.
- Les inscriptions.
- Les procédures KYC.
- Les procédures de litige.
- Les pages administratives.

Prévoir une interface moderne, professionnelle, compacte et cohérente avec IBXpress.

Fonctionnalités :

- Recherche de règlements.
- Classement par catégorie.
- Sommaire des articles.
- Navigation entre les sections.
- Date de publication.
- Date d'entrée en vigueur.
- Numéro de version.
- Historique des versions accessibles lorsque pertinent.
- Consultation d'un article précis depuis un litige.
- Partage d'un lien vers un règlement.
- Consultation de la version acceptée par l'utilisateur.

Ne pas afficher tous les règlements sur une seule page interminable.

---

## 5. Règlements à rédiger intégralement

Rédiger de véritables projets de règlements détaillés, structurés en chapitres et articles numérotés.

Ne pas se contenter de titres, de textes fictifs, de quelques paragraphes génériques ou de contenus Lorem Ipsum.

Préparer au minimum les documents suivants.

### A. Conditions générales d'utilisation

Couvrir :

- Identification de l'exploitant.
- Objet de la plateforme.
- Création de compte.
- Conditions d'éligibilité.
- Exactitude des informations.
- Sécurité des comptes.
- Utilisation autorisée.
- Comportements interdits.
- Droits et obligations.
- Disponibilité des services.
- Suspension.
- Fermeture de compte.
- Responsabilités.
- Réclamations.
- Modification des conditions.
- Droit applicable.
- Résolution des différends.

### B. Conditions générales d'achat et de vente

Couvrir :

- Informations sur les produits.
- Prix.
- Taxes et frais applicables.
- Formation de la commande.
- Confirmation du paiement.
- Disponibilité des articles.
- Préparation.
- Expédition.
- Livraison.
- Réception.
- Conformité.
- Garanties.
- Retours.
- Remboursements.
- Annulations.
- Produits défectueux.
- Produits non conformes.
- Défauts découverts après réception.
- Responsabilités respectives.

### C. Règlement des vendeurs

Couvrir :

- Vérification KYC.
- Informations commerciales.
- Documents professionnels applicables.
- Exactitude des fiches produits.
- Authenticité des produits.
- Disponibilité réelle du stock.
- Prix et promotions.
- Interdiction des fausses promotions.
- Contrefaçons.
- Produits interdits.
- Propriété intellectuelle.
- Délais de préparation.
- Qualité de l'emballage.
- Déclaration de la valeur des colis.
- Obligations de livraison.
- Relation avec les clients.
- Relation avec les livreurs.
- Commissions.
- Fonds en attente.
- Retraits.
- Litiges.
- Retours.
- Remboursements.
- Sanctions.
- Contestations.
- Fermeture de boutique.

### D. Règlement des clients

Couvrir :

- Exactitude des informations de commande.
- Adresse de livraison.
- Disponibilité pour la réception.
- Paiement des sommes annoncées.
- Vérification du colis.
- Utilisation du code de livraison.
- Confirmation de conformité.
- Réclamations.
- Preuves.
- Retours.
- Garanties.
- Fausses réclamations.
- Fraudes au remboursement.
- Comportements abusifs.
- Protection des données.
- Droits du consommateur.

### E. Contrat et règlement du réseau de livreurs IBXpress

Couvrir :

- Conditions d'inscription.
- Vérification d'identité.
- Vérification des véhicules.
- Documents obligatoires.
- Disponibilité.
- Zones desservies.
- Acceptation des missions.
- Refus des missions.
- Engagements après acceptation.
- Collecte.
- Vérification du colis.
- Transport.
- Remise.
- Codes de validation.
- Paiement en espèces.
- Commissions dues.
- Rémunération.
- Retraits.
- Niveaux.
- Score de confiance.
- Capacité de transport.
- Livraisons groupées.
- Géolocalisation.
- Sécurité routière.
- Accidents.
- Pannes.
- Pertes.
- Vols.
- Agressions.
- Détériorations.
- Colis interdits.
- Retours.
- Annulations.
- Indemnités éventuelles.
- Confidentialité.
- Litiges.
- Sanctions.
- Contestations.
- Exclusion du réseau.

### F. Règlement des transporteurs professionnels

Adapter les obligations aux différentes catégories :

- Motos.
- Taxis.
- Voitures.
- Utilitaires.
- Camions.
- Autres véhicules autorisés.

Prévoir les permis, assurances, autorisations professionnelles, documents des véhicules, capacités de transport et responsabilités applicables.

### G. Règlement des équipes de livraison des vendeurs

Distinguer clairement :

- Vendeur livrant lui-même.
- Équipe personnelle du vendeur.
- Livreur indépendant appartenant au réseau IBXpress.
- Livreur de confiance du réseau IBXpress.

Définir les responsabilités et les obligations de vérification adaptées à chaque mode.

### H. Politique de paiement

Couvrir :

- Moyens de paiement.
- Confirmation des paiements.
- Prestataires de paiement.
- Fonds en attente.
- Répartition financière.
- Commissions.
- Paiements échoués.
- Paiements en double.
- Paiements frauduleux.
- Rapprochement financier.
- Protection des transactions.
- Contestations de paiement.

### I. Politique des portefeuilles et retraits

Couvrir :

- Nature du portefeuille.
- Solde disponible.
- Fonds en attente.
- Fonds sous litige.
- Commissions à reverser.
- Retraits en cours.
- Vérification d'identité.
- Sécurité des retraits.
- Délais annoncés.
- Échecs.
- Annulations.
- Restrictions justifiées.
- Opérations suspectes.
- Droits de contestation.

### J. Politique de rémunération des vendeurs et livreurs

Définir les règles de libération des fonds, les délais maximaux annoncés, les exceptions, les commissions, les gains en espèces et les gains numériques.

### K. Politique de livraison et de réception

Couvrir les responsabilités depuis la préparation jusqu'à la remise, les codes, les preuves, les incidents, les adresses incorrectes, les destinataires absents et les retours.

### L. Politique d'annulation

Distinguer :

- Annulation avant préparation.
- Annulation après préparation.
- Annulation avant départ du livreur.
- Annulation après départ.
- Annulation après collecte.
- Annulation imputable au vendeur.
- Annulation imputable au client.
- Annulation imputable au livreur.
- Annulation pour force majeure.

### M. Politique de retour et remboursement

Couvrir :

- Conditions d'éligibilité.
- Produit non conforme.
- Produit défectueux.
- Produit manquant.
- Produit endommagé.
- Colis non livré.
- Retour volontaire.
- Remplacement.
- Remboursement partiel.
- Remboursement intégral.
- Frais de retour.
- Délais.
- Preuves.
- Garanties légales.
- Frais éventuels autorisés.
- Exceptions légalement applicables.

### N. Politique de protection des transactions

Définir la période de protection financière, la confirmation de conformité, la libération des fonds, le gel ciblé et les procédures après libération.

### O. Politique de résolution des litiges

Définir :

- Ouverture d'un dossier.
- Participants.
- Médiation.
- Collecte des preuves.
- Délais.
- Gel des fonds.
- Décisions.
- Remboursements.
- Libération des fonds.
- Contestations.
- Réouverture.
- Clôture.
- Recours externes et judiciaires.

### P. Politique de gestion des incidents et indemnisations

Couvrir :

- Perte.
- Vol.
- Accident.
- Agression.
- Détérioration.
- Mauvais emballage.
- Fausse déclaration.
- Force majeure.
- Responsabilité établie.
- Assurances applicables.
- Coopération avec les autorités.
- Indemnisation lorsqu'elle est légalement ou contractuellement due.

Ne pas promettre une assurance ou une indemnisation systématique inexistante.

### Q. Politique de confidentialité

Couvrir :

- Données collectées.
- Finalités.
- Bases juridiques applicables.
- Données KYC.
- Données financières.
- Données de livraison.
- Messages.
- Photos.
- Vidéos.
- Destinataires des données.
- Sous-traitants.
- Hébergement.
- Transferts internationaux.
- Conservation.
- Sécurité.
- Droits des utilisateurs.
- Suppression et restrictions légales de conservation.

### R. Politique de géolocalisation

Couvrir :

- Autorisations.
- Finalité.
- Suivi pendant les missions.
- Suivi en arrière-plan.
- Personnes autorisées à consulter la position.
- Précision.
- Conservation.
- Arrêt du suivi.
- Confidentialité.
- Livraisons groupées.

### S. Politique KYC et vérification des identités

Définir les documents, les contrôles, les refus, les renouvellements, les expirations et les recours.

### T. Politique de lutte contre la fraude

Couvrir :

- Faux comptes.
- Usurpation d'identité.
- Faux documents.
- Fraudes aux paiements.
- Fraudes aux retraits.
- Fausses livraisons.
- Manipulation des codes.
- Faux litiges.
- Collusion.
- Manipulation des avis.
- Manipulation des soldes.
- Abus administratifs.

### U. Règlement des produits interdits et réglementés

Définir les catégories interdites ou soumises à autorisation, les obligations des vendeurs et transporteurs, ainsi que les procédures de retrait des annonces.

### V. Politique de propriété intellectuelle

Couvrir les contrefaçons, les marques, les droits d'auteur, les signalements et les procédures de contestation.

### W. Politique des avis et évaluations

Couvrir les avis vérifiés, les faux avis, les avis achetés, les abus, la modération et les recours.

### X. Politique de communication et de messagerie

Couvrir :

- Harcèlement.
- Menaces.
- Insultes.
- Escroqueries.
- Spam.
- Partage de données personnelles.
- Communications commerciales.
- Signalements.
- Messagerie de médiation.
- Conservation des preuves.

### Y. Politique de sanctions et contestations

Définir les avertissements, restrictions, suspensions, exclusions, procédures contradictoires et recours.

### Z. Politiques complémentaires de la marketplace

Auditer les autres modules réellement existants et rédiger les politiques nécessaires :

- Publicités sponsorisées.
- Promotions.
- Live commerce.
- Services numériques.
- Abonnements.
- IBX AI.
- Vente internationale.
- Notifications commerciales.
- Cookies et technologies similaires.
- Accessibilité.
- Signalements de sécurité.

Adapter chaque politique aux fonctionnalités réellement présentes.

Ne pas inventer des services, garanties, assurances ou engagements inexistants.

---

## 6. Conformité juridique au Togo et dans l'UMOA

IBXpress démarre notamment au Togo.

Les projets de règlements doivent tenir compte des textes applicables, notamment :

- Réglementation BCEAO relative aux services de paiement.
- Instruction BCEAO n°001-01-2024, sous réserve de vérification de son état d'application.
- Réglementation relative aux transactions électroniques.
- Protection des données personnelles.
- Cybersécurité et cybercriminalité.
- Protection des consommateurs.
- Obligations commerciales.
- Transport de marchandises.
- Assurances obligatoires.
- Fiscalité.
- Lutte contre le blanchiment et le financement du terrorisme lorsque applicable.
- Réglementation relative aux prestataires de paiement.
- Statut professionnel des livreurs et transporteurs.

Vérifier les textes auprès de sources officielles lorsque les outils disponibles le permettent.

Ne pas inventer des références légales.

Ne pas présenter les documents générés comme juridiquement certifiés.

Identifier les articles nécessitant une validation par un juriste togolais, le prestataire de paiement ou une autorité compétente.

Ne pas inventer le nom juridique de l'entreprise, son RCCM, son IFU, son adresse officielle ou ses autorisations.

Prévoir ces informations dans une configuration administrative dédiée.

Les règlements doivent rester en brouillon jusqu'à leur validation et publication autorisées.

Ne jamais utiliser une clause contractuelle pour supprimer abusivement les droits impératifs des consommateurs.

---

# PARTIE III — ADMINISTRATION JURIDIQUE

## 7. Gestion complète des règlements

Créer une section administrative dédiée.

Fonctionnalités :

- Créer un règlement.
- Modifier un brouillon.
- Dupliquer une version.
- Éditeur de texte enrichi sécurisé.
- Organiser les chapitres.
- Numéroter les articles.
- Ajouter des liens internes.
- Prévisualiser.
- Soumettre à validation.
- Publier.
- Programmer une entrée en vigueur.
- Archiver.
- Consulter les anciennes versions.
- Comparer deux versions.
- Rechercher un article.
- Associer un règlement à un rôle.
- Associer un règlement à une fonctionnalité.
- Exiger une nouvelle acceptation lorsque nécessaire.
- Exporter ou imprimer un règlement.
- Consulter les statistiques d'acceptation.

Sécuriser le contenu contre les injections HTML et XSS.

Les versions publiées doivent être immuables.

Une modification crée une nouvelle version.

---

## 8. Acceptation et preuve contractuelle

Enregistrer :

- Identifiant utilisateur.
- Identifiant du règlement.
- Version.
- Empreinte du contenu.
- Date et heure d'acceptation.
- Contexte de l'acceptation.
- Informations techniques strictement nécessaires.

Distinguer l'acceptation contractuelle du consentement relatif aux données personnelles lorsque nécessaire.

Ne pas précocher les cases exigeant une action volontaire.

Lors d'une modification importante :

- Notifier les utilisateurs concernés.
- Présenter les changements essentiels.
- Permettre la consultation du texte complet.
- Demander une nouvelle acceptation si nécessaire.

Ne pas bloquer arbitrairement l'accès aux fonds existants, aux litiges, à l'assistance ou aux droits légaux en cas de refus d'une nouvelle version.

Chaque commande, mission et litige doit pouvoir retrouver les versions des règlements applicables au moment des engagements concernés.

Aucune modification rétroactive abusive.

---

# PARTIE IV — IDENTITÉ, KYC ET CONFIANCE

## 9. Vérification sérieuse des livreurs et transporteurs

Aucune caution financière obligatoire.

La confiance doit reposer sur l'identité vérifiée, les documents, les compétences et les performances.

Prévoir selon la catégorie et les obligations applicables :

- Carte d'identité.
- Selfie de vérification.
- Photo de profil.
- Téléphone vérifié.
- Adresse de résidence.
- Permis de conduire.
- Plaque d'immatriculation.
- Carte grise.
- Photo du véhicule.
- Assurance.
- Autorisation du propriétaire du véhicule si nécessaire.
- Autorisations professionnelles applicables.
- Informations sur le type de véhicule.
- Capacité de transport.
- Zones desservies.

Les documents obligatoires doivent être configurables depuis l'administration.

Prévoir :

- Vérification manuelle.
- Demande de complément.
- Approbation.
- Refus motivé.
- Expiration.
- Renouvellement.
- Suspension de l'éligibilité lorsque nécessaire.
- Contestation.

Ne pas assimiler automatiquement un document téléversé à un document authentifié.

Les documents sensibles doivent être stockés dans Cloudflare R2 privé.

Ne jamais exposer les documents KYC aux vendeurs ou clients.

---

## 10. Vérification des vendeurs et autres acteurs

Auditer le KYC vendeur existant.

Prévoir selon le statut :

- Identité.
- Téléphone.
- Informations commerciales.
- RCCM.
- IFU.
- Documents de société.
- Représentant autorisé.
- Coordonnées de règlement vérifiées.
- Documents spécifiques aux produits réglementés.

Appliquer des exigences proportionnées aux particuliers, professionnels et entreprises.

Pour les équipes de livraison personnelles des vendeurs, prévoir une identification et une traçabilité adaptées aux responsabilités exercées.

---

## 11. Niveaux et compétences des livreurs

Réutiliser le système de niveaux existant.

Distinguer :

- Identité vérifiée.
- Niveau de compétence.
- Score de confiance.
- Type de véhicule.
- Capacité de transport.
- Autorisation de transporter certaines catégories de colis.

Prévoir cinq niveaux configurables si compatibles avec le système existant.

Exemples de plafonds par colis, à considérer comme paramètres initiaux à valider :

- Niveau 1 : 25 000 FCFA.
- Niveau 2 : 75 000 FCFA.
- Niveau 3 : 150 000 FCFA.
- Niveau 4 : 300 000 FCFA.
- Niveau 5 : 500 000 FCFA.

Configurer également :

- Valeur totale transportée simultanément.
- Nombre de missions simultanées.
- Poids maximal.
- Volume maximal.
- Types de colis autorisés.
- Preuves supplémentaires nécessaires.
- Conditions de progression.

Ne pas activer automatiquement des plafonds élevés sans validation du propriétaire.

---

## 12. Score de confiance

Prévoir un score transparent et configurable.

Pondération indicative :

- Livraisons réussies : 35 %.
- Respect des délais : 20 %.
- Sécurité des colis : 20 %.
- Avis vérifiés : 15 %.
- Respect des engagements acceptés : 10 %.

Prendre en compte un nombre minimal de missions avant d'attribuer un score représentatif.

Ne pas pénaliser automatiquement :

- Refus d'une proposition.
- Indisponibilité volontaire.
- Retard imputable au vendeur.
- Retard imputable au client.
- Panne justifiée.
- Accident.
- Force majeure.
- Litige non encore résolu.

Les livreurs performants doivent être davantage recommandés aux vendeurs.

Les nouveaux livreurs doivent conserver des possibilités de progression.

Prévoir une explication des changements de score et une possibilité de contestation.

---

## 13. Livreurs de confiance des vendeurs

Conserver et améliorer les fonctionnalités existantes :

- Découverte des livreurs.
- Recherche par localité.
- Zones desservies.
- Disponibilité.
- Horaires.
- Niveau.
- Score.
- Véhicule.
- Nombre de livraisons.
- Avis vérifiés.
- Discussion.
- Ajout aux livreurs de confiance.
- Proposition directe de mission.
- Acceptation volontaire du livreur.

Un livreur de confiance appartenant au réseau IBXpress reste soumis aux règles financières et opérationnelles du réseau.

Ne pas confondre cette relation avec une équipe personnelle employée ou gérée directement par le vendeur.

---

# PARTIE V — COMMISSIONS ET PAIEMENTS EN ESPÈCES

## 14. Règles de commission

Décision validée :

- Vendeur livrant lui-même : aucune commission sur les frais de livraison.
- Équipe personnelle du vendeur : aucune commission sur les frais de livraison.
- Livreur du réseau IBXpress : commission configurable.
- Livreur de confiance appartenant au réseau IBXpress : commission configurable.

La commission sur la vente du produit reste indépendante.

Ne pas modifier arbitrairement le modèle commercial existant de la marketplace.

Les conditions financières d'une mission acceptée doivent être conservées dans un instantané immuable.

---

## 15. Paiement en espèces des frais de livraison

Le prix du produit reste payé en ligne selon le système existant.

Lorsque les frais de livraison sont payables en espèces :

- Afficher le montant exact au client.
- Afficher le montant exact au livreur.
- Afficher la rémunération nette du livreur.
- Afficher la commission IBXpress.
- Interdire les frais supplémentaires non autorisés.
- Conserver le mode de paiement sélectionné.
- Confirmer l'encaissement réel.
- Générer un reçu.

Exemple :

- Frais de livraison : 3 000 FCFA.
- Commission IBXpress : 300 FCFA.
- Gain net du livreur : 2 700 FCFA.

Le livreur reçoit physiquement les 3 000 FCFA.

Le système enregistre les 300 FCFA comme commission due à IBXpress.

Ne jamais créditer les 3 000 FCFA ou les 2 700 FCFA encaissés physiquement dans le solde numérique retirable.

Ils peuvent apparaître dans les statistiques de revenus, mais pas comme argent numérique disponible.

---

## 16. Confirmation de la collecte, du paiement et de la livraison

Conserver les responsabilités distinctes :

- Le vendeur génère ou affiche le code de collecte.
- Le livreur saisit le code de collecte.
- Le client génère ou affiche le code de remise.
- Le livreur saisit le code de remise.

Le livreur ne doit jamais générer ou consulter directement les codes secrets des autres acteurs.

Pour une livraison avec paiement en espèces :

- Afficher le montant à encaisser.
- Permettre au livreur de confirmer le montant reçu.
- Informer le client du montant enregistré.
- Enregistrer la remise du colis.
- Générer un reçu.
- Enregistrer la commission due.

Le code confirme la remise physique, mais ne constitue pas à lui seul une preuve incontestable du paiement en espèces.

Prévoir un signalement de désaccord sur le montant encaissé.

Ne pas enregistrer deux fois la même commission.

---

## 17. Plafond des commissions à reverser

Décision validée :

Un livreur peut effectuer des missions payées en espèces sans payer obligatoirement une commission d'avance.

IBXpress enregistre progressivement les commissions dues.

Exemples de plafonds configurables :

- Niveau 1 : 500 FCFA.
- Niveau 2 : 1 500 FCFA.
- Niveau 3 : 3 000 FCFA.
- Niveau 4 : 5 000 FCFA.
- Niveau 5 : 10 000 FCFA.

Ces montants doivent être validés avant activation.

Prendre en compte :

- Commissions déjà dues.
- Commissions en cours de régularisation.
- Exposition prévisionnelle des missions acceptées.
- Missions simultanées.

Lorsque le plafond est atteint :

- Bloquer toutes les nouvelles missions du réseau IBXpress.
- Bloquer les nouvelles propositions directes.
- Empêcher le contournement par un autre écran ou une autre API.
- Permettre la finalisation des missions déjà acceptées.
- Permettre l'accès au portefeuille.
- Permettre l'accès à l'assistance.
- Permettre la régularisation.

Après confirmation réelle de la régularisation, rétablir automatiquement l'éligibilité si aucune autre restriction n'existe.

Ne pas appliquer de pénalité supplémentaire non autorisée.

Ne pas présenter ce plafond comme un crédit financier disponible.

---

## 18. Régularisation des commissions

Prévoir :

- Paiement Mobile Money via le prestataire autorisé.
- Paiement intégral.
- Paiement partiel si autorisé.
- Compensation avec des gains numériques disponibles lorsque contractuellement et juridiquement autorisée.
- Historique des régularisations.
- Reçus.
- Notification de confirmation.
- Traitement des échecs.
- Prévention des doubles paiements.

Ne jamais considérer une commission comme payée sur la seule déclaration du livreur.

Attendre la confirmation financière réelle.

---

# PARTIE VI — SÉCURITÉ FINANCIÈRE

## 19. Architecture financière

Auditer profondément l'architecture existante.

Les fonds réels doivent être gérés dans le cadre contractuel et réglementaire du prestataire de paiement autorisé.

Le portefeuille IBXpress représente les écritures financières et les droits économiques des utilisateurs.

Vérifier que le prestataire autorise réellement :

- Encaissement pour une marketplace.
- Répartition entre bénéficiaires.
- Conservation temporaire des fonds.
- Paiements différés.
- Retraits.
- Remboursements.
- Compensation.
- Rapprochement financier.

Ne pas supposer qu'un simple compte marchand permet légalement de conserver les fonds de tiers.

Si une capacité n'est pas confirmée, documenter le blocage et conserver la fonctionnalité concernée désactivée en production.

Ne pas présenter IBXpress comme une banque ou un établissement de monnaie électronique sans autorisation.

---

## 20. Comptabilité sécurisée

Réutiliser le registre comptable existant s'il respecte les invariants nécessaires.

Sinon, proposer et implémenter une évolution compatible vers une comptabilité en partie double.

Garantir :

- Équilibre des écritures.
- Transactions atomiques.
- Montants entiers adaptés au FCFA.
- Absence de calcul financier en virgule flottante.
- Idempotence.
- Unicité des références.
- Protection contre les doubles crédits.
- Protection contre les doubles débits.
- Protection contre les doubles remboursements.
- Protection contre les doubles retraits.
- Verrouillage transactionnel adapté.
- Protection contre les opérations concurrentes.
- Traçabilité des corrections.
- Écritures de contrepassation.
- Rapprochement avec le prestataire.

Aucun utilisateur ne doit pouvoir modifier directement son solde.

Un administrateur ne doit pas pouvoir créer de l'argent en modifiant un champ de base de données.

Les ajustements financiers autorisés doivent produire des écritures équilibrées, motivées et auditées.

---

## 21. États financiers distincts

Distinguer clairement :

- Fonds payés.
- Fonds en attente de livraison.
- Fonds en attente de libération.
- Fonds disponibles.
- Fonds réservés.
- Fonds sous litige.
- Fonds en cours de retrait.
- Fonds remboursés.
- Fonds en cours de remboursement.
- Commissions à reverser.
- Espèces encaissées.
- Gains numériques.

Ne jamais mélanger les espèces physiques avec les soldes numériques.

Ne jamais compter deux fois un même montant dans plusieurs catégories de solde.

---

## 22. Sécurisation des webhooks et retraits

Vérifier :

- Signature des webhooks.
- Authenticité des événements.
- Protection contre le rejeu.
- Correspondance du montant.
- Correspondance de la devise.
- Correspondance de la référence.
- Identité du bénéficiaire.
- Statut réel chez le prestataire.
- Gestion des événements reçus dans le désordre.
- Gestion des délais réseau.
- Réconciliation après échec.

Pour les retraits :

- Vérifier le KYC applicable.
- Vérifier le solde disponible.
- Réserver les fonds atomiquement.
- Vérifier le bénéficiaire.
- Renforcer l'authentification lorsque nécessaire.
- Appliquer les limites autorisées.
- Empêcher les doubles retraits.
- Traiter les échecs.
- Confirmer le retrait uniquement après confirmation réelle.

Prévoir une protection renforcée après changement du numéro Mobile Money ou des coordonnées de retrait.

---

# PARTIE VII — LIBÉRATION DES FONDS

## 23. Fonds des vendeurs

Le système existant doit continuer à empêcher le retrait des fonds d'une commande non livrée.

Ne pas bloquer les fonds disponibles provenant d'autres commandes légitimes.

Après confirmation effective de la livraison :

- Délai maximal normal annoncé : sous 24 heures.
- Délai opérationnel configurable.
- Libération anticipée possible sous conditions.
- Gel ciblé si litige.

Le message utilisateur doit indiquer :

« Vos fonds seront normalement disponibles sous 24 heures après confirmation de la livraison, sauf litige ou vérification justifiée. »

Ne pas annoncer un délai trompeur.

Distinguer la disponibilité du solde et le délai réel du retrait chez le prestataire.

---

## 24. Fonds des livreurs

Pour les missions payées numériquement :

- Délai maximal normal annoncé : sous 5 heures après livraison confirmée.
- Délai opérationnel configurable.
- Possibilité de libération plus rapide.
- Gel ciblé uniquement si le litige concerne la rémunération ou la responsabilité du livreur.

Un litige concernant exclusivement la qualité du produit ne doit pas automatiquement bloquer le gain d'un livreur ayant correctement effectué sa mission.

Pour les missions en espèces, les gains physiques sont déjà détenus par le livreur.

Ne pas les créditer une seconde fois.

---

## 25. Configuration administrative des délais

Prévoir des paramètres distincts :

- Délai maximal annoncé au vendeur.
- Délai opérationnel vendeur.
- Délai maximal annoncé au livreur.
- Délai opérationnel livreur.
- Période de protection financière du client.
- Conditions de libération anticipée.
- Délai de traitement des remboursements.
- Délais de réponse aux litiges.
- Délais de retour.
- Délais de contestation.

Autoriser une configuration en minutes, heures ou jours selon le paramètre.

Exemples :

- 30 minutes.
- 1 heure.
- 2 heures.
- 3 heures.
- 5 heures.
- 12 heures.
- 24 heures.
- 48 heures.
- 72 heures.

Le délai opérationnel interne peut être inférieur au délai maximal annoncé, mais ne doit pas contourner la protection financière promise au client.

Si la période de protection est de cinq heures, empêcher la libération non garantie des fonds vendeur avant son expiration.

Une libération anticipée peut être autorisée après confirmation explicite de conformité du client, à condition de préserver les droits légaux et de disposer d'un mécanisme de remboursement adéquat.

Prévoir une validation des configurations incohérentes.

Conserver les paramètres applicables à chaque transaction dans un instantané.

Ne pas modifier rétroactivement les engagements existants.

---

## 26. Automatisation de la libération

La libération doit fonctionner côté serveur.

Elle ne doit pas dépendre :

- De l'ouverture de l'application.
- D'une action du vendeur.
- D'un compte à rebours client.
- D'une requête répétitive depuis le mobile.

Réutiliser le mécanisme de tâches planifiées existant.

Prévoir :

- Date d'éligibilité.
- Traitement par lots.
- Idempotence.
- Reprise après interruption.
- Verrouillage concurrent.
- Vérification finale de l'absence de litige.
- Notification de disponibilité.

Tester particulièrement la concurrence entre l'ouverture d'un litige et la libération des fonds au même instant.

---

# PARTIE VIII — PROTECTION DU CLIENT

## 27. Vérification après livraison

Après validation du code de remise, afficher une interface invitant le client à vérifier sa commande.

Message :

« Votre colis a été livré. Vérifiez que les articles reçus correspondent à votre commande et qu'ils sont en bon état. »

Afficher :

- Articles reçus.
- Période de protection restante.
- Date limite exacte.
- Bouton « Tout est conforme ».
- Bouton « Signaler un problème ».
- Accès aux conditions de protection.

Envoyer une notification après livraison.

Ne pas assimiler le code de remise à une confirmation de conformité du produit.

---

## 28. Période de protection financière

Valeur initiale proposée : cinq heures après livraison effective.

Cette durée doit être configurable.

Pendant cette période, le client peut signaler un problème et déclencher le mécanisme de protection financière des fonds concernés.

Motifs :

- Produit non conforme.
- Produit défectueux.
- Produit endommagé.
- Article manquant.
- Mauvaise référence.
- Mauvaise quantité.
- Produit suspect ou contrefait.
- Problème de livraison.
- Paiement en espèces contesté.
- Autre motif justifié.

Le client doit pouvoir sélectionner précisément les articles concernés.

---

## 29. Confirmation anticipée de conformité

Le client peut confirmer que tout est conforme.

Avant confirmation, expliquer clairement les conséquences sur la période de protection financière et la libération des fonds.

Ne pas utiliser de mécanisme trompeur ou de case précochée.

Ne pas supprimer les droits légaux relatifs aux défauts cachés, garanties ou autres protections impératives.

La confirmation peut permettre une libération anticipée si les conditions configurées et les garanties financières le permettent.

---

## 30. Réclamations après expiration

Après expiration de la période de protection :

- Ne pas déclencher automatiquement un gel sur des fonds déjà libérés.
- Permettre une réclamation via l'assistance.
- Traiter les garanties applicables.
- Traiter les défauts découverts ultérieurement.
- Traiter les fraudes.
- Traiter les obligations légales.

Ne pas promettre un remboursement automatique si les fonds ne sont plus disponibles.

Prévoir une procédure de récupération ou de règlement auprès du responsable lorsque légalement et contractuellement possible.

Ne pas utiliser les fonds d'autres utilisateurs pour financer ce remboursement.

---

# PARTIE IX — CENTRE DE RÉSOLUTION DES LITIGES

## 31. Création du centre de résolution

Créer un véritable centre de résolution administratif.

Il doit permettre :

- Consultation des nouveaux dossiers.
- Attribution à un agent.
- Recherche.
- Filtres.
- Priorités.
- Catégories.
- Montants concernés.
- Statuts.
- Délais.
- Participants.
- Historique.
- Preuves.
- Règlements applicables.
- Décisions.
- Remboursements.
- Retours.
- Contestations.
- Escalade.
- Statistiques.

Prévoir une pagination et un chargement progressif.

Ne pas charger simultanément toutes les conversations et toutes les pièces jointes.

---

## 32. Ouverture d'un litige

Permettre l'ouverture d'un dossier depuis :

- Une commande.
- Un article précis.
- Une livraison.
- Un paiement.
- Un retrait.
- Un remboursement.
- Un incident.
- Une sanction.
- L'assistance.

Les acteurs autorisés peuvent ouvrir un dossier selon leur rôle.

Enregistrer :

- Référence du dossier.
- Demandeur.
- Participants.
- Commande concernée.
- Articles concernés.
- Mission concernée.
- Motif.
- Description.
- Montant.
- Date.
- Preuves initiales.
- Version des règlements applicables.
- Statut.

Empêcher les dossiers financiers en double sur le même objet lorsque cela provoquerait un double gel ou un double remboursement.

Permettre de compléter un dossier existant.

---

## 33. Gel ciblé des fonds

Lorsqu'un litige éligible est ouvert pendant la période de protection :

- Identifier le montant exact concerné.
- Identifier les articles concernés.
- Identifier le vendeur concerné.
- Identifier les frais et remises associés.
- Réserver ou geler uniquement les fonds nécessaires.
- Empêcher leur retrait.
- Enregistrer une écriture financière traçable.
- Informer les parties.

Exemple :

Un vendeur dispose de 250 000 FCFA.

Un article de 50 000 FCFA fait l'objet d'un litige.

Ne pas bloquer les 250 000 FCFA.

Geler uniquement le montant justifié lié à l'article et aux obligations financières concernées.

Pour une commande multivendeur, ne jamais bloquer les fonds des autres vendeurs non concernés.

Pour une commande contenant plusieurs articles, conserver le règlement normal des articles non contestés.

Gérer correctement :

- Remises.
- Coupons.
- Taxes.
- Quantités.
- Commissions.
- Frais de livraison.
- Remboursements précédents.
- Fonds déjà libérés.
- Litiges simultanés.

Le gel doit être atomique et idempotent.

---

## 34. Visibilité du gel pour le vendeur

Dans son portefeuille, afficher :

- Montant disponible.
- Montant en attente.
- Montant sous litige.
- Référence du dossier.
- Produit concerné.
- Motif.
- Date du gel.
- État du traitement.
- Action « Consulter le litige ».

Le vendeur doit comprendre précisément pourquoi ses fonds sont bloqués.

Ne pas révéler des informations privées non nécessaires.

---

## 35. États du dossier

Prévoir une machine à états explicite, adaptée aux fonctionnalités existantes :

- Nouveau.
- En attente d'attribution.
- En cours d'examen.
- En attente de réponse.
- En attente de preuves.
- En médiation.
- Retour demandé.
- Retour en cours.
- Remplacement en cours.
- Décision proposée.
- Décision validée.
- Remboursement programmé.
- Remboursement en cours.
- Remboursement confirmé.
- Fonds libérés.
- En contestation.
- Transféré à un responsable.
- Résolu.
- Clôturé.
- Réouvert si autorisé.

Séparer les états du dossier des états financiers.

Un dossier résolu ne signifie pas nécessairement que le remboursement a déjà été exécuté.

---

# PARTIE X — MESSAGERIE DE MÉDIATION

## 36. Conversation multipartite privée

Réutiliser le moteur de messagerie IBXpress existant.

Créer un type de conversation dédié aux litiges.

Participants principaux :

- Client.
- Vendeur.
- Agent administratif ou médiateur.

Le personnel autorisé doit pouvoir intégrer directement un livreur dans la conversation lorsque sa participation est nécessaire.

Il ne s'agit pas uniquement d'envoyer une invitation que le livreur pourrait ignorer.

Prévoir une action administrative :

« Ajouter le livreur au dossier ».

Après ajout :

- Le livreur devient participant autorisé.
- Il reçoit une notification.
- La conversation apparaît dans son espace de messagerie.
- Il peut suivre les échanges autorisés.
- Il peut répondre.
- Il peut transmettre ses preuves.
- Il peut consulter les décisions qui le concernent.

Prévoir également l'ajout d'un autre agent administratif, d'un responsable financier ou d'un transporteur concerné.

Limiter l'accès à l'historique et aux données selon la nécessité et les autorisations.

Ne pas exposer les informations financières privées ou les documents KYC aux participants non autorisés.

---

## 37. Fonctionnalités du chat de litige

Réutiliser les fonctionnalités existantes lorsque possible :

- Messages texte.
- Photos.
- Vidéos.
- Documents.
- Messages vocaux.
- Notifications.
- Statuts de lecture.
- Réponses.
- Traduction si disponible.
- Téléversement optimisé.
- Pagination.
- Temps réel.

Ajouter :

- Messages système.
- Identification du rôle de chaque participant.
- Badge officiel du médiateur.
- Demandes de preuves.
- Références des articles du règlement.
- Résumé de la commande.
- Résumé du montant gelé.
- Historique des décisions.
- Notifications de changement d'état.

Ne pas créer une nouvelle infrastructure de messagerie indépendante.

Ne pas utiliser de polling intensif.

---

## 38. Conservation des preuves

Les preuves doivent être stockées dans Cloudflare R2 privé.

Prévoir :

- Contrôle d'accès.
- URL signées de courte durée.
- Vérification des types de fichiers.
- Limites de taille.
- Validation des fichiers.
- Métadonnées.
- Horodatage.
- Empreinte d'intégrité lorsque pertinent.
- Historique de consultation administrative.
- Politique de conservation.
- Suppression conforme aux obligations légales.

Un participant ne doit pas pouvoir effacer définitivement une preuve importante afin de compromettre un litige.

Conserver les preuves nécessaires sans conserver indéfiniment toutes les données personnelles.

Prévoir un mécanisme de conservation légale lorsqu'une procédure judiciaire l'exige.

---

## 39. Notes administratives internes

Prévoir des notes privées accessibles uniquement aux agents autorisés.

Elles doivent être clairement séparées de la conversation visible par les utilisateurs.

Enregistrer :

- Auteur.
- Date.
- Contenu.
- Modifications.
- Motif.
- Niveau d'accès.

Éviter toute publication accidentelle d'une note interne dans la conversation publique du dossier.

---

# PARTIE XI — DÉCISIONS ET REMBOURSEMENTS

## 40. Outils du médiateur

Depuis le dossier administratif, afficher les informations nécessaires :

- Commande.
- Produits.
- Paiements.
- Livraison.
- Codes validés.
- Historique des statuts.
- Preuves.
- Participants.
- Fonds concernés.
- Règlements applicables.
- Historique des décisions.

Prévoir les actions :

- Demander une preuve.
- Demander une réponse.
- Ajouter un participant.
- Ajouter une note interne.
- Proposer une résolution.
- Demander un retour.
- Demander un remplacement.
- Autoriser un remboursement intégral.
- Autoriser un remboursement partiel.
- Libérer les fonds du vendeur.
- Répartir les fonds selon une décision justifiée.
- Transférer à un responsable.
- Signaler une fraude.
- Proposer une sanction.
- Clôturer.
- Réexaminer.

Chaque décision financière doit être motivée.

Permettre de citer les articles précis des règlements applicables.

---

## 41. Remboursement intégral

Si la décision est favorable au client :

- Calculer le montant réellement remboursable.
- Vérifier les fonds disponibles.
- Vérifier les remboursements précédents.
- Déterminer les frais applicables.
- Afficher un récapitulatif.
- Exiger une confirmation.
- Exiger une seconde validation si nécessaire.
- Programmer ou transmettre le remboursement.
- Notifier le client.
- Enregistrer les écritures comptables.
- Attendre la confirmation du prestataire.
- Générer un reçu.

Ne jamais rembourser plus que le montant éligible.

Ne jamais créer artificiellement des fonds pour couvrir un remboursement.

---

## 42. Remboursement partiel

Permettre de sélectionner :

- Articles concernés.
- Quantités.
- Montant.
- Motif.
- Frais autorisés.
- Montant restant dû au vendeur.

Calculer correctement la répartition.

Prévenir les erreurs d'arrondi et les doubles remboursements.

---

## 43. Frais et pénalités

Ne pas appliquer systématiquement une pénalité au client.

Distinguer :

- Frais de traitement réels.
- Frais de retour.
- Frais de livraison.
- Frais contractuellement autorisés.
- Sanctions pour fraude établie.

Si le produit est défectueux, non conforme ou si le problème est imputable au vendeur ou à IBXpress, ne pas imposer de frais injustifiés au client.

En cas de changement d'avis, appliquer uniquement les frais autorisés par la politique applicable et la réglementation.

Les paramètres doivent être configurables par motif et responsabilité.

Prévoir :

- Montant fixe.
- Pourcentage.
- Plafond.
- Exemption.
- Partie responsable.
- Justification.
- Version applicable.

Empêcher toute configuration manifestement incohérente, notamment des frais supérieurs au montant remboursable.

Les frais doivent être transparents avant validation de la décision.

---

## 44. Délais de remboursement

Permettre au personnel autorisé de sélectionner un délai annoncé parmi les configurations disponibles :

- Sous 24 heures.
- Sous 48 heures.
- Sous 72 heures.
- Autre délai autorisé et justifié.

Afficher au client :

- Montant brut.
- Frais autorisés éventuels.
- Montant net.
- Moyen de remboursement.
- Date de décision.
- Délai annoncé.
- Statut réel.

Privilégier le moyen de paiement d'origine lorsque possible et applicable.

Ne pas imposer un remboursement en portefeuille si cela contrevient aux droits de l'utilisateur.

Le bouton de remboursement doit déclencher une véritable opération sécurisée.

Ne pas modifier simplement le statut en « Remboursé ».

---

## 45. Décision favorable au vendeur

Lorsque le vendeur obtient gain de cause :

- Enregistrer la décision motivée.
- Informer le client.
- Libérer les fonds concernés.
- Appliquer les écritures comptables nécessaires.
- Notifier le vendeur.
- Conserver les possibilités de recours applicables.

Le bouton « Libérer les fonds » doit être sécurisé et idempotent.

Ne pas libérer deux fois les mêmes fonds.

---

## 46. Retour et remplacement

Prévoir les situations où un remboursement nécessite un retour préalable.

Enregistrer :

- Produit à retourner.
- Quantité.
- Motif.
- Adresse de retour.
- Responsable des frais.
- Mode de transport.
- Délai.
- Preuve d'expédition.
- Preuve de réception.
- État du produit.
- Décision finale.

Réutiliser le réseau de livraison IBXpress lorsque pertinent.

Prévoir un suivi du retour et des codes adaptés si nécessaire.

Ne pas réutiliser abusivement un code déjà consommé.

Pour un remplacement, conserver la traçabilité entre le produit initial et le produit de remplacement.

---

## 47. Contestation et réexamen

Permettre aux parties de contester une décision dans les conditions prévues.

Prévoir :

- Motif de contestation.
- Nouvelles preuves.
- Date limite.
- Attribution à un autre responsable lorsque possible.
- Décision motivée.
- Historique.

Ne pas effacer la décision initiale.

Si une opération financière a déjà été exécutée, ne pas prétendre pouvoir l'annuler sans mécanisme financier réel.

---

# PARTIE XII — INCIDENTS ET RESPONSABILITÉS

## 48. Transfert de responsabilité du colis

Distinguer :

- Préparation chez le vendeur.
- Collecte effective.
- Transport.
- Remise effective.
- Vérification du produit.
- Retour éventuel.

Le code de collecte constitue une preuve de prise en charge.

Le code de livraison constitue une preuve de remise.

Ces codes ne déterminent pas à eux seuls toutes les responsabilités juridiques.

---

## 49. Gestion des incidents de transport

Prévoir les catégories suivantes :

- Colis perdu.
- Colis volé.
- Colis endommagé.
- Accident.
- Agression.
- Panne.
- Mauvais emballage.
- Valeur mal déclarée.
- Colis interdit.
- Vendeur absent.
- Client absent.
- Adresse incorrecte.
- Paiement contesté.
- Refus de réception.
- Autre incident.

Pour chaque incident :

- Enregistrer les faits.
- Identifier les parties.
- Collecter les preuves.
- Préserver les fonds concernés lorsque justifié.
- Examiner les responsabilités.
- Appliquer les règlements.
- Prévoir une décision.
- Permettre un recours.

Ne pas attribuer automatiquement la responsabilité au livreur.

Ne pas prélever automatiquement la valeur intégrale d'un colis perdu sur son portefeuille sans fondement légal et procédure appropriée.

---

## 50. Indemnisation et réserve financière

IBXpress est une plateforme en phase de lancement.

Ne pas promettre une couverture systématique de toutes les pertes.

Prévoir uniquement les indemnisations légalement ou contractuellement dues et financièrement réalisables.

Une future réserve financière interne peut être prévue, mais :

- Désactivée par défaut.
- Alimentée uniquement par les ressources propres d'IBXpress.
- Séparée des fonds des utilisateurs.
- Configurable.
- Comptabilisée.
- Auditée.
- Non présentée comme une assurance.

Ne pas créer un système d'assurance sans partenaire et autorisations nécessaires.

Prévoir les indemnités de déplacement ou d'annulation comme règles configurables, sans engagement financier automatique non validé.

---

## 51. Coopération judiciaire

Prévoir une procédure administrative permettant :

- Conservation sécurisée des preuves.
- Préparation d'un dossier d'incident.
- Export autorisé des informations pertinentes.
- Traçabilité des documents transmis.
- Enregistrement d'une référence de plainte.
- Suivi d'une demande officielle.

Ne pas transmettre automatiquement des données personnelles à des tiers.

Toute communication aux autorités doit suivre une procédure légale et des autorisations adaptées.

---

# PARTIE XIII — SANCTIONS ET LUTTE CONTRE LA FRAUDE

## 52. Sanctions progressives

Prévoir :

- Rappel du règlement.
- Avertissement.
- Restriction ciblée.
- Suspension temporaire.
- Suspension conservatoire.
- Exclusion définitive lorsque justifiée.

Appliquer ces mécanismes selon le rôle et la gravité.

Enregistrer :

- Motif.
- Règlement applicable.
- Article.
- Preuves.
- Date.
- Durée.
- Agent responsable.
- Conditions de rétablissement.
- Possibilité de contestation.

Ne pas confondre une suspension liée aux commissions dues avec une sanction disciplinaire.

---

## 53. Détection des comportements frauduleux

Prévoir des contrôles contre :

- Faux comptes.
- Documents falsifiés.
- Faux livreurs.
- Fausses livraisons.
- Manipulation des codes.
- Faux paiements.
- Doubles remboursements.
- Doubles retraits.
- Manipulation des soldes.
- Faux litiges.
- Faux avis.
- Collusion entre acteurs.
- Contournement des plafonds.
- Abus de promotions.
- Abus administratifs.

Utiliser des indicateurs de risque explicables.

Ne pas sanctionner automatiquement une personne sur la seule base d'un signal non confirmé.

Prévoir une vérification humaine pour les décisions graves.

---

# PARTIE XIV — ADMINISTRATION ET PERMISSIONS

## 54. Tableau de bord Trust & Safety

Créer un tableau de bord centralisé.

Afficher notamment :

- Nouveaux litiges.
- Litiges actifs.
- Litiges résolus.
- Litiges en retard.
- Fonds sous litige.
- Remboursements en attente.
- Remboursements confirmés.
- Remboursements échoués.
- Commissions à reverser.
- Livreurs suspendus pour commissions dues.
- KYC en attente.
- Documents expirés.
- Incidents de livraison.
- Signalements de fraude.
- Sanctions.
- Contestations.
- Anomalies de rapprochement financier.

Les statistiques doivent provenir de données réelles.

Prévoir des filtres temporels et des accès aux dossiers correspondants.

---

## 55. Configuration centralisée

Permettre au propriétaire autorisé de gérer :

- Commissions de livraison.
- Plafonds de commissions dues.
- Niveaux.
- Score de confiance.
- Plafonds de valeur des colis.
- Capacités de transport.
- Documents KYC.
- Délais de libération.
- Périodes de protection.
- Délais de remboursement.
- Délais de réponse.
- Frais autorisés.
- Retours.
- Annulations.
- Indemnités.
- Motifs de litige.
- Catégories d'incidents.
- Sanctions.
- Seuils de validation financière.
- Règles de sécurité.
- Politiques de conservation.
- Règlements.
- Notifications.
- Activation progressive des fonctionnalités.

Utiliser des paramètres typés, validés et audités.

Ne pas multiplier des paramètres contradictoires dans différentes pages.

---

## 56. Rôles administratifs

Réutiliser et étendre le système de permissions existant.

Distinguer au minimum :

### Agent d'assistance

- Consultation autorisée.
- Communication.
- Ouverture de dossier.
- Demande de preuves.

### Médiateur

- Examen.
- Ajout de participants.
- Proposition de résolution.
- Décisions dans les limites autorisées.

### Responsable financier

- Validation des opérations sensibles.
- Remboursements.
- Libération de fonds.
- Rapprochement.

### Responsable Trust & Safety

- Gestion des dossiers complexes.
- Fraudes.
- Sanctions.
- Contestations.
- Supervision.

### Super administrateur

- Configuration générale.
- Gestion des permissions.
- Publication des règlements.
- Supervision des opérations.

Ne pas accorder automatiquement tous les droits financiers à chaque agent.

Vérifier les autorisations côté serveur pour chaque action.

---

## 57. Double validation et journal d'audit

Prévoir une double validation configurable pour :

- Remboursements importants.
- Ajustements financiers.
- Libérations exceptionnelles.
- Modifications des paramètres financiers.
- Opérations présentant un risque élevé.

Lorsque la double validation est requise, le même agent ne doit pas pouvoir approuver seul sa propre demande.

Enregistrer :

- Identité de l'agent.
- Action.
- Date.
- Montant.
- Motif.
- Dossier.
- Ancienne valeur.
- Nouvelle valeur.
- Approbateur.
- Résultat.

Les journaux doivent être protégés contre les modifications ordinaires.

Ne pas enregistrer les secrets, codes de validation ou informations sensibles inutiles dans les journaux.

---

# PARTIE XV — INTERFACES UTILISATEURS

## 58. Interface client

Créer ou compléter :

- Centre juridique.
- Protection des commandes.
- Confirmation de conformité.
- Signalement d'un problème.
- Sélection des articles contestés.
- Mes litiges.
- Chat de médiation.
- Suivi des remboursements.
- Suivi des retours.
- Consultation des décisions.
- Contestation.
- Assistance.

---

## 59. Interface vendeur

Créer ou compléter :

- Centre juridique vendeur.
- Fonds disponibles.
- Fonds en attente.
- Fonds sous litige.
- Détails des libérations.
- Mes litiges.
- Chat de médiation.
- Transmission de preuves.
- Retours.
- Remboursements.
- Décisions.
- Contestations.
- Livreurs de confiance.
- Obligations et sanctions.

Réutiliser le portefeuille existant.

---

## 60. Interface livreur et transporteur

Créer ou compléter :

- Règlement du réseau.
- Documents KYC.
- Niveau.
- Score de confiance.
- Progression.
- Plafonds.
- Gains numériques.
- Revenus encaissés en espèces.
- Commissions dues.
- Régularisation.
- Restrictions de missions.
- Incidents.
- Litiges.
- Chat de médiation.
- Sanctions.
- Contestations.
- Assistance.

Ne pas modifier inutilement la carte GPS et les fonctionnalités de livraison déjà travaillées.

---

## 61. Identité visuelle

Respecter l'identité IBXpress existante.

Utiliser :

- Orange officiel.
- Fond clair.
- Composants existants.
- Icônes SVG légères.
- Interfaces compactes.
- Hiérarchie claire.
- États financiers compréhensibles.
- Boutons proportionnés.
- Illustrations légères lorsque nécessaires.

Éviter :

- AI Slop.
- Dégradés excessifs.
- Grandes cartes inutiles.
- Doublons.
- Animations lourdes.
- Textes techniques visibles par défaut.
- Écrans de chargement globaux inutiles.

Prévoir des interfaces mobiles et web adaptées à leurs usages respectifs.

---

# PARTIE XVI — NOTIFICATIONS ET PERFORMANCES

## 62. Notifications

Réutiliser FCM et les notifications existantes.

Prévoir notamment :

- Nouvelle version d'un règlement.
- Document KYC expirant.
- KYC approuvé ou refusé.
- Progression de niveau.
- Commission proche du plafond.
- Commission due.
- Suspension des nouvelles missions.
- Régularisation confirmée.
- Livraison confirmée.
- Invitation à vérifier la commande.
- Expiration prochaine de la protection.
- Fonds disponibles.
- Litige ouvert.
- Fonds gelés.
- Ajout à une conversation de médiation.
- Nouveau message.
- Demande de preuve.
- Décision.
- Retour demandé.
- Remboursement programmé.
- Remboursement confirmé.
- Remboursement échoué.
- Fonds libérés.
- Sanction.
- Contestation.

Respecter les préférences de notification, les limites existantes et la nature transactionnelle des messages importants.

Éviter les notifications répétitives.

---

## 63. Optimisation des performances

Réutiliser :

- Les API existantes.
- Les mécanismes temps réel.
- Les caches.
- Les services de stockage.
- Les tâches planifiées.
- Les composants.
- Les systèmes de pagination.

Ne pas introduire de polling intensif.

Ne pas charger tous les règlements simultanément.

Ne pas charger toutes les preuves d'un dossier avant consultation.

Ne pas ajouter de dépendance native ou de service payant sans justification et autorisation.

Vérifier les index PostgreSQL nécessaires.

Éviter les requêtes N+1.

Prévoir un traitement asynchrone des opérations longues.

L'application doit rester adaptée aux connexions mobiles instables et aux smartphones modestes.

---

# PARTIE XVII — TESTS ET VALIDATION

## 64. Tests fonctionnels obligatoires

Tester au minimum :

- Création et publication d'un règlement.
- Versionnement.
- Acceptation.
- Consultation d'une ancienne version.
- KYC livreur.
- KYC transporteur.
- Expiration des documents.
- Progression de niveau.
- Score de confiance.
- Recommandation de livreurs.
- Livraison personnelle du vendeur sans commission livraison.
- Livraison réseau avec commission.
- Livraison en espèces.
- Confirmation du montant encaissé.
- Calcul de la commission.
- Plafond de commissions.
- Blocage de toutes les nouvelles missions.
- Finalisation des missions déjà acceptées.
- Régularisation.
- Réactivation automatique.
- Paiement numérique.
- Fonds vendeur bloqués avant livraison.
- Libération vendeur.
- Libération livreur.
- Confirmation anticipée de conformité.
- Expiration de la protection.
- Ouverture d'un litige.
- Gel ciblé.
- Commande multiarticles.
- Commande multivendeur.
- Ajout direct du livreur au chat.
- Envoi de preuves.
- Permissions de messagerie.
- Remboursement intégral.
- Remboursement partiel.
- Frais autorisés.
- Retour.
- Remplacement.
- Libération des fonds vendeur.
- Contestation.
- Sanction.
- Rétablissement.
- Notifications.
- Historique administratif.

---

## 65. Tests financiers et de sécurité

Tester impérativement :

- Tentative de modification du solde depuis le client.
- Tentative de retrait supérieur au solde.
- Double retrait concurrent.
- Double remboursement concurrent.
- Double libération.
- Double gel.
- Double paiement de commission.
- Webhook falsifié.
- Webhook rejoué.
- Webhook reçu dans le désordre.
- Paiement avec montant incorrect.
- Remboursement supérieur au montant autorisé.
- Crédit numérique indu après encaissement en espèces.
- Ouverture d'un litige pendant une libération automatique.
- Ouverture d'un litige pendant un retrait.
- Deux agents traitant simultanément le même dossier.
- Contournement des permissions.
- Accès non autorisé à une conversation.
- Accès non autorisé à une preuve.
- Accès non autorisé aux documents KYC.
- Manipulation des identifiants de commande.
- Modification rétroactive d'une politique.
- Injection dans les contenus juridiques.
- Échec du prestataire de paiement.
- Interruption d'une tâche planifiée.
- Reprise après interruption.
- Rapprochement financier.

Vérifier les invariants comptables après chaque scénario financier.

Ne pas utiliser de véritables fonds pour les tests sans autorisation.

---

## 66. Tests de non-régression

Vérifier que les modifications ne cassent pas :

- Marketplace.
- Commandes.
- Paiements.
- Portefeuille.
- Retraits.
- Abonnements.
- Publicités.
- IBX AI.
- Messagerie.
- Notifications.
- KYC.
- Livraison.
- GPS.
- Livraisons groupées.
- Livreurs de confiance.
- Administration existante.

Exécuter les vérifications TypeScript, tests unitaires, tests d'intégration et autres vérifications disponibles.

Ne pas présenter un test simulé comme une validation réelle sur appareil ou auprès d'un prestataire financier.

---

# PARTIE XVIII — PLAN D'EXÉCUTION

## 67. Phases de travail

### Phase 0 — Audit et documentation

Créer la mémoire permanente, la matrice exhaustive et identifier les fonctionnalités existantes.

### Phase 1 — Fondations juridiques

Modèles de données, versionnement, acceptation, administration et projets complets de règlements.

### Phase 2 — Identité et confiance

KYC, véhicules, niveaux, scores, plafonds et recommandations.

### Phase 3 — Fondations financières

Audit comptable, sécurité des portefeuilles, états financiers et invariants.

### Phase 4 — Commissions et espèces

Calcul, encaissement, commissions dues, plafonds, blocages et régularisation.

### Phase 5 — Libération des fonds

Délais, tâches planifiées, protection financière et confirmation de conformité.

### Phase 6 — Litiges et gel ciblé

Dossiers, états, montants, articles concernés et permissions.

### Phase 7 — Messagerie de médiation

Conversations multipartites, ajout direct du livreur, preuves et notifications.

### Phase 8 — Résolutions financières

Remboursements, libérations, retours, remplacements et contestations.

### Phase 9 — Incidents et sanctions

Responsabilités, signalements, fraude, sanctions et recours.

### Phase 10 — Administration complète

Tableaux de bord, paramètres, rôles, permissions, validations et audits.

### Phase 11 — Interfaces utilisateurs

Mobile, web, vendeur, livreur, client et administration.

### Phase 12 — Sécurité et tests approfondis

Tests financiers, concurrence, permissions, performance et non-régression.

### Phase 13 — Validation finale

Rapport exhaustif, matrice de couverture et préparation de la mise en production.

Respecter les dépendances entre les phases.

Ne pas implémenter les boutons financiers définitifs avant d'avoir sécurisé les fondations comptables.

---

## 68. Restrictions opérationnelles

Tu es autorisé à analyser et modifier localement les fichiers nécessaires.

Tu peux créer les migrations nécessaires et les tester dans un environnement isolé.

En revanche :

- Aucun commit sans autorisation.
- Aucun push sans autorisation.
- Aucun déploiement sans autorisation.
- Aucune mise à jour OTA sans autorisation.
- Aucun build natif sans autorisation.
- Aucune migration de production sans autorisation.
- Aucune suppression destructive de données.
- Aucun remboursement réel.
- Aucun retrait réel.
- Aucune modification réelle des fonds utilisateurs.
- Aucun changement financier en production.
- Aucun nouveau service payant sans autorisation.

Ne pas modifier les secrets ou identifiants de production.

Ne pas publier les règlements juridiquement non validés.

Utiliser des fonctionnalités désactivables et des mécanismes de déploiement progressif pour les modules sensibles.

---

## 69. Rapport obligatoire après chaque phase

À la fin de chaque phase, fournir :

1. Objectif de la phase.
2. Fonctionnalités existantes conservées.
3. Fonctionnalités ajoutées.
4. Corrections effectuées.
5. Fichiers modifiés.
6. Migrations créées.
7. Tests exécutés.
8. Résultats réels.
9. Vulnérabilités identifiées.
10. Limitations.
11. Décisions nécessitant une validation.
12. Exigences restantes.
13. Pourcentage de couverture calculé à partir de la matrice.
14. Prochaine phase.

Mettre à jour tous les documents de suivi concernés.

Ne pas inventer un pourcentage d'avancement.

Une exigence implémentée mais non testée ne doit pas être considérée comme entièrement validée.

---

## 70. Critères de clôture de la mission

La mission ne sera considérée comme terminée que lorsque :

- Toutes les exigences du présent prompt sont enregistrées.
- Toutes les exigences sont traitées ou explicitement documentées comme bloquées.
- Les règlements sont rédigés intégralement.
- Les interfaces sont accessibles.
- Les paramètres administratifs fonctionnent.
- Les permissions sont sécurisées.
- Les opérations financières sont traçables.
- Les fonds sont correctement protégés.
- Les commissions en espèces sont correctement enregistrées.
- Les litiges permettent un gel ciblé.
- La messagerie de médiation fonctionne.
- Les livreurs peuvent être ajoutés directement aux dossiers concernés.
- Les remboursements sont sécurisés.
- Les décisions sont motivées.
- Les sanctions sont contestables.
- Les tests sont documentés.
- Les limitations juridiques et financières sont identifiées.
- Les fonctionnalités nécessitant une validation externe restent désactivées jusqu'à autorisation.

Ne pas déclarer la plateforme juridiquement conforme sans validation compétente.

Ne pas déclarer le système prêt pour la production simplement parce que les interfaces existent.

---

# INSTRUCTION FINALE

Cette mission constitue une fondation stratégique d'IBXpress.

Privilégie la sécurité, la cohérence, la traçabilité, la simplicité d'utilisation et la fiabilité plutôt que la rapidité apparente.

Ne saute aucune exigence.

Ne remplace pas les fonctionnalités existantes sans nécessité.

Ne t'arrête pas à une simple proposition d'architecture.

Commence immédiatement par la phase 0, crée la mémoire permanente de la mission, réalise l'audit et poursuis l'implémentation locale des phases autorisées.

Si tu rencontres un blocage juridique, financier ou technique important, documente-le précisément, désactive la fonctionnalité risquée si nécessaire et poursuis les travaux indépendants.

Le propriétaire d'IBXpress supervisera chaque phase et décidera de la validation finale, de la publication des règlements et de la mise en production.