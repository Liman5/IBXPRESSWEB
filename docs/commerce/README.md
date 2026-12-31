# IBXpress · Livraison Android Preview du 31 décembre 2026

## Versions publiées

Les références main distantes ont été vérifiées après les deux push. [Web](https://github.com/Liman5/IBXPRESSWEB/commit/3ab61f360864c40ca5f0077dceb3eb30dd00aa47) et [mobile](https://github.com/Liman5/IBXpressMobile/commit/15266bf2a51da124296ea324ed4c3956c75371f6).

[OTA Android Preview](https://expo.dev/accounts/ibravane5/projects/ibxpress-mobile/updates/ab250804-91cb-4f82-b089-610e30df7ef4) publiée sur preview, runtime 1.5.0. Groupe ab250804-91cb-4f82-b089-610e30df7ef4, mise à jour Android 01a2cdf2-efff-7d88-a04a-fa46ebc05c47. Aucune publication Play Store ni reconstruction native.

Sur Vercel, /api/smart renvoie le nouveau champ reminder, moteur désactivé et version zéro. Les vues admin et vendeur renvoient 401 sans session. La recherche publique répond avec une liste vide avant installation de la procédure SQL. Le client peut exploiter son catalogue local.

## Rapports et captures

- [Smart Engine et ressources](SMART.md)
- [IBX Coins](COINS.md)
- [Affiliation](AFFILIATION.md)
- [Coupons](COUPONS.md)
- [Notifications et essai Android physique](NOTIFICATIONS.md)

## Recette et suite

Compilation web locale avec configuration de test, contrôles TypeScript, 1 590 tests web et 61 tests mobiles réussis. Les captures proviennent de scénarios Chrome simulés. L'export Android a traité 2 981 modules. L'installation et le démarrage de cette OTA sur le téléphone restent à confirmer, y compris après fermeture complète en mode avion et après reconnexion.

Le laboratoire PostgreSQL jetable a passé 202 scripts dont 201 à 206. Deux scripts historiques ont été exclus, 73 (suppression de tables) et 78 (embeddings). Les deux contrôles en lecture seule ont été testés sur le schéma complet avec l'option --commerce-checks du laboratoire. Ce test ne vérifie pas les éventuelles divergences de la base distante.

Suivre le [guide de migration manuelle](MIGRATIONS.md) sur un clone avant la base partagée. Aucune migration distante ni activation financière effectuée. Attendre la confirmation du propriétaire avant activation. Ne pas partager de secrets ni de jetons.
