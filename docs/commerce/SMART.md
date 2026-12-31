# IBXpress · Smart Engine et coûts

Le rafraîchissement du catalogue était coûteux, les signaux bruts finissaient par disparaître et la recherche mobile ne couvrait qu'une partie du catalogue. La migration 203 complète la 201 intacte. Les intérêts sont agrégés par membre, produit et action avec décroissance, durée bornée et effacement au retrait du consentement. Les nouvelles règles proposent 30 jours de données brutes. Les versions existantes gardent leur durée.

La maintenance analyse les statistiques et modifie le plan de jointure dans sa transaction. Elle évite de reconstruire un catalogue inchangé pendant six heures au maximum. Une reconstruction nécessaire reste complète. Les résultats du fil peuvent être réutilisés 60 secondes dans une instance serveur. Les recherches couvrent les produits publics en stock, avec pages de 24, index de texte, recherche partielle et dictionnaire français/anglais limité. Les correspondances partielles peuvent encore parcourir beaucoup de lignes.

## Mesures sur PostgreSQL local

Sur 10 001 produits synthétiques, deux rafraîchissements concurrents de la vue ont pris 135 726 et 106 515 ms avant optimisation, puis 2 157 et 1 123 ms après. La table occupait 2 686 976 octets et ses index 3 342 336 octets. Ces quatre observations ne constituent pas un percentile de production. Reproduction avec le laboratoire local et les options --smart --pool-cost.

Le panneau de ressources présente des mesures sur 24 h, dont latence, volume et taille. Les rejets et doublons y sont regroupés. Aucun montant de facture, temps CPU Vercel ou trafic Supabase réel n'a été mesuré. L'économie en production reste à mesurer sur une charge comparable.

## Vérification

Le laboratoire a validé consentement, anti-rejeu, purge, agrégats, droits, conflit de version et filtrage des alertes. L'API distante renvoie installed=false et enabled=false. La personnalisation, les statistiques réelles et les alertes nécessitent encore installation et activation. La couverture multilingue, les recherches populaires et la pertinence de chaque emplacement restent à évaluer sur catalogue réel.

Captures Chrome sur données simulées · [Centre](../smart/centre.webp) · [Règles](../smart/regles.webp) · [Simulation](../smart/simulation.webp) · [Ressources](../smart/ressources.webp) · [Écran étroit](../smart/compact.webp)
