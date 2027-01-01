# IBX AI — Déploiement progressif et historique

Le pilote utilise le domaine Vercel Production de l’application Android Preview, sans environnement Vercel supplémentaire. La même liste explicite d’UUID est requise côté serveur et Worker. Les identifiants sont configurés hors Git. Ne jamais utiliser de joker. Les préférences et le mode temporaire continuent de s’appliquer.

## Données et dépendances

- Supabase reste la référence pour les droits, les identités, les appartenances aux fils, les préférences, les titres, le statut des conversations et la pagination. Les identifiants des messages assurent aussi la détection des doublons. Le chat lit le contenu récent pour composer les demandes et le contexte de rédaction. Les actions utilisent les identifiants et les données structurées des messages. Les crédits, les approbations et les pièces jointes restent dans leurs systèmes actuels.
- D1 gère les faits, résumés, segments actifs, index FTS5, états de traitement, demandes de suppression et compteurs. Le corps d’un segment archivé peut être vidé dans D1 après 30 jours. Le préfixe de recherche de 512 caractères peut lui-même représenter tout un court message.
- R2 ne reçoit actuellement que des segments texte filtrés, limités à 9 000 caractères, sans campagne ni tour temporaire ni commande explicite de mémoire. Il manque les données structurées nécessaires à une restitution complète. Aucun retrait des originaux n’est justifié.
- Vectorize contient les vecteurs avec identifiants aléatoires et espaces de noms par compte. Le texte est relu après contrôle du propriétaire dans D1. La propagation des écritures et suppressions est asynchrone.

## Étapes avant toute réduction de Supabase

1. Limiter le transfert aux nouveaux fils de contrôle. Pour chaque fil, comparer nombre de lignes, dates, rôles, identifiants et contenu. La resynchronisation récente de huit messages ne couvre pas une panne plus longue. Réconcilier les plages manquantes par curseur stable, sur copie de test en premier.
2. Préparer une enveloppe versionnée par message avec données nécessaires au rendu, référence de pièce jointe, longueur et empreinte du contenu. Écarter les secrets et isoler les messages non admissibles. Conserver une référence de récupération dans Supabase. Toute modification du schéma Supabase doit être livrée séparément pour exécution manuelle.
3. Tester la relecture R2 en parallèle de la source actuelle, les tris avec horodatages identiques, la pagination, les recherches, les cartes, le renommage, les suppressions et la restauration. Vérifier que les actions ne peuvent jamais être rejouées par une lecture. Simuler les indisponibilités et restaurer sur clone avant de changer la source principale.
4. Après accord explicite, activer la lecture par petits groupes d’UUID avec repli Supabase. Mesurer les octets réellement occupés avant et après, séparément des octets écrits dans R2. Une suppression logique ne garantit pas de baisse immédiate du volume physique. Aucun retrait de corps avant accord spécifique et sauvegarde restaurable.
5. En cas d’incident, désactiver d’abord les nouvelles synchronisations côté serveur, conserver l’accès de nettoyage pour les suppressions et vérifier la file avant de retirer un UUID du Worker. Ne pas restaurer un souvenir supprimé lors du retour arrière.

Économie mesurable de cette livraison sur les corps Supabase existants : 0 octet retiré. Aucun import de masse, aucune migration Supabase.
