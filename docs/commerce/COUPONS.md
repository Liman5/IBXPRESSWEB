# IBXpress · Coupons

Les remises fixes et plafonnées devaient être contrôlées à la création de la commande. La migration 204 s'appuie sur les coupons vendeur existants, centralise le calcul et refuse de modifier une version inconnue de create_order. Elle maintient les restrictions sur les codes privés ou ciblés et distingue les offres publiées des brouillons. La vérification côté serveur évite de faire confiance au prix envoyé par le client.

## Vérification

Le laboratoire a contrôlé visibilité, ciblage, immutabilité, collecte, concurrence sur le quota, prix falsifié, restitution du quota après annulation définitive et archivage du reçu. Sur une commande de 20 000, la remise fixe de 750 a donné 19 250 et le plafond de 300 a donné 19 700. Ces observations proviennent de commandes de test en PostgreSQL isolé.

Le centre et les parcours existants restent disponibles selon les droits. Les nouvelles remises vendeur attendent la migration et le drapeau checkout. Les coupons financés par la plateforme restent en brouillon dans l'attente de la validation comptable. Il reste à vérifier les remboursements partiels et le paiement externe de bout en bout.

Captures de simulation · [Centre](../smart/benefits/coupons.webp) · [Vendeur](../smart/benefits/vendeur.webp) · [Studio](../smart/benefits/studio.webp) · [Format compact](../smart/benefits/compact.webp)
