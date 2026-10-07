# Chat marketplace (acheteur ↔ vendeur)

Messagerie interne d'IBXpress : un acheteur écrit à un vendeur depuis une fiche
produit, le vendeur répond depuis son tableau de bord, et les deux voient la même
conversation sur le web **et** sur mobile (mêmes routes, même base).

---

## 1. Où l'on discute

| Côté | Web | Mobile |
| --- | --- | --- |
| Acheteur | fiche produit → **Contacter le vendeur**, puis `/messages` | fiche produit → **Contacter le vendeur**, puis onglet Compte → **Messages** |
| Vendeur | `/seller-dashboard` → onglet **Messages**, ou `/messages` | hub **Vendeur** → section **Messages** |
| Vendeur → client | `/seller-dashboard` → **Commandes** → **Écrire au client** | hub **Vendeur** → **Commandes** → **Écrire au client** |

L'onglet Messages du vendeur et la page `/messages` affichent **le même
composant** (`app/components/chat/ChatWorkspace.jsx`) : une seule interface à
corriger. La pastille orange de l'en-tête (et du menu vendeur) indique les
messages non lus ; elle est calculée par le serveur, jamais par le navigateur.

Lien direct vers un fil : `/messages?c=<conversationId>`.

Un fil est identifié par (acheteur, vendeur, **produit**). Deux fils distincts
peuvent donc coexister avec la même boutique : celui ouvert par l'acheteur sur
une fiche produit, et celui ouvert par le vendeur depuis une commande (fil
général, sans produit) — chacun avec son historique, jamais mélangés.

---

## 2. Routes API (web et mobile)

| Méthode | Route | Rôle |
| --- | --- | --- |
| GET | `/api/chat/conversations` | mes fils (côté acheteur **et** vendeur) + aperçu + non lus |
| POST | `/api/chat/conversations` | retrouve **ou crée** le fil (`sellerId`, `productId`, `buyerId`) |
| GET | `/api/chat/conversations/{id}` | détail (interlocuteur, produit, commande) |
| GET | `/api/chat/conversations/{id}/messages?after=&limit=` | messages du fil |
| POST | `/api/chat/conversations/{id}/messages` | envoi (texte, image, facture) |
| POST | `/api/chat/conversations/{id}/read` | marque le fil comme lu |
| GET | `/api/chat/attachments?key=` | URL signée (5 min) d'une image du fil |
| GET | `/api/chat/conversations/{id}/invoices` | factures du fil, **état courant** |
| POST | `/api/chat/conversations/{id}/invoices` | le **vendeur** envoie une facture |
| POST | `/api/chat/invoices/{id}` | `declare` (client) · `confirm` (vendeur) · `cancel` |
| POST | `/api/orders/{id}/cancel` | le vendeur annule une commande (stock rendu) |

Aucune table n'est lue directement par le navigateur ou le téléphone : tout passe
par ces routes, avec le jeton de session.

---

## 3. Paiement PASSIF (factures)

Aucun prestataire de paiement n'est branché : **aucun argent ne circule
automatiquement**. Le cycle est entièrement humain et tracé :

| Étape | Qui | Ce qui se passe |
| --- | --- | --- |
| 1 | Vendeur | Compose une facture (produits + quantités + frais + remise). Les **prix viennent du catalogue**, jamais d'une saisie libre. Il peut cocher **« Frais de livraison payés à la remise »** : la facture porte alors `payment_method = cash_on_delivery`, et **seuls les frais de livraison** seront encaissés à la remise (le produit se règle sur IBXpress). Sans frais de livraison, la case est désactivée. |
| 2 | Client | Clique **Payer** : il choisit d'abord une **adresse de livraison complète** (enregistrée ou saisie), puis son moyen de paiement (Mobile Money, carte, **espèces à la livraison**, virement) et une référence éventuelle → facture **« paiement annoncé »**. Aucun débit. |
| 3 | Vendeur | **Confirme la réception** → facture **« payée »** et **commande réelle créée** avec les lignes facturées, **rattachée à cette adresse** (stock décrémenté). **Cas « frais à la remise »** : la commande passe en `cod_pending` avec `cod_expected_amount` = **frais de livraison** — le livreur encaisse ce montant à la remise, et la remise est refusée tant que l'encaissement (ou un incident motivé) n'est pas déclaré. |
| — | L'un ou l'autre | Peut **annuler** tant que rien n'est confirmé. Une facture non payée à sa date limite est présentée comme **expirée** (sans réécriture en base). |

### Paiement à la livraison : les FRAIS uniquement, par la facture du chat

« Payer à la livraison » **ne veut pas dire payer le total** : le client règle le
**produit sur IBXpress** et ne remet au livreur que les **frais de livraison**.

Le **panier ne propose pas** ce choix (l'API le refuse avec un message explicite) :
c'est une décision du **vendeur**, qui l'accorde dans la conversation puis dans sa
facture.

1. le client demande dans le fil s'il peut régler les frais à la remise (suggestion
   « Facture & frais à la livraison », ou « Frais à la livraison » si une facture
   existe déjà) ;
2. le vendeur répond puis crée la facture en cochant **Frais de livraison payés à la
   remise** — le montant encaissé sera exactement le champ « Livraison » de la
   facture ;
3. le client annonce son paiement (moyen pré-sélectionné : « Espèces à la
   livraison »), le vendeur confirme : la **commande** est créée en `cod_pending` ;
4. le **livreur** voit « Frais de livraison à encaisser — X », déclare l'encaissement
   (ou un incident), puis saisit le code de livraison du client.

### Adresse de livraison : obligatoire, partout

Une commande sans adresse complète ne peut être **ni expédiée ni livrée** : le
vendeur n'a ni le point de livraison, ni le nom, ni le numéro à appeler — la
commande reste bloquée et n'apparaît jamais au livreur.

La règle est unique (`app/lib/addresses/deliveryAddress.ts`) et appliquée par le
**serveur**, donc incontournable :

* **rue, ville, pays, nom du destinataire, téléphone** — la longueur du texte
  n'est pas jugée, seul le fait d'être renseigné compte, plus un numéro plausible
  (au moins 8 chiffres) ;
* **achat direct** : le panier refuse la commande (interface **et** serveur) si
  l'adresse est absente ou incomplète, avec le champ exact qui manque ;
* **facture** : l'adresse est exigée au moment où le client annonce son paiement,
  puis **figée sur la facture** (instantané) et **reprise par la commande** ;
* une adresse enregistrée mais incomplète (créée avant que le téléphone ne soit
  exigé) est signalée et ne peut pas être choisie.

C'est ce qui rend l'expédition possible : côté vendeur, le formulaire
« Livraisons » reprend automatiquement l'adresse, le nom et le téléphone.

La commande créée à l'étape 3 est **atomique et idempotente**
(`create_invoice_order`) : deux confirmations ne créent jamais deux commandes, et
un stock insuffisant annule toute l'opération. Le fil est alors rattaché à la
commande (`conversations.order_id`) et une référence de commande apparaît dans le
fil comme dans le panneau d'informations.

### Annulation d'une commande (vendeur)

`POST /api/orders/{id}/cancel` → fonction SQL `cancel_order` (migration 54) :
**le stock revient au catalogue**, les ventes redescendent, l'annulation est
idempotente, une **commande livrée** ou dont une **expédition est en cours** est
refusée avec un motif lisible. Une trace est ajoutée dans la conversation liée et
le client est prévenu.

### Temps réel et notifications

Le chat fonctionne en **temps réel** (Supabase Realtime) : voir
`README_REALTIME.md`. En résumé :

* les nouveaux messages, les changements de facture et l'agitation de la liste
  arrivent par un canal, **sans rechargement** ;
* tous les écrans partagent **un seul canal par sujet** (page Messages, fenêtre
  flottante, pastilles du bandeau) ;
* le sondage périodique n'est plus qu'un **filet de sécurité** : 30 s si le canal
  est en direct, 15 s sinon, **aucune requête** quand l'onglet est masqué ;
* l'événement **ne transporte aucune donnée affichée** : le client redemande tout
  par `/api/chat/*`, le serveur reste la source unique ;
* prérequis : migration `81_chat_realtime.sql` (publication + `REPLICA IDENTITY`),
  et une session connectée (le JWT est transmis au canal par supabase-js).

Les nouveaux messages et les changements d'état de facture arrivent par le canal
Realtime de Supabase (`messages`, `conversations`, `chat_invoices`). Si Realtime
n'est pas disponible, l'interrogation périodique reprend seule : 6 s pour le fil,
30 s quand le temps réel est actif (filet de sécurité), 60 s pour les pastilles.

Chaque message reçu crée une **notification réelle** (cloche de l'en-tête), avec
deux garde-fous : on ne sonne pas quelqu'un qui lit le fil depuis moins de deux
minutes, et les messages non lus d'un même fil sont **regroupés** au lieu de
s'empiler.

### Suggestions de réponses

Sous le fil, des propositions construites **localement** à partir du contexte
(côté, produit, facture déjà envoyée) : questions pour le client, réponses et
proposition de facture pour le vendeur. Un appui **remplit le champ de saisie** —
rien n'est jamais envoyé automatiquement, et aucun service externe n'intervient.

## 4. Base de données

Migrations à exécuter une fois dans l'éditeur SQL Supabase :

**`prisma/sql/52_chat_conversations_messages.sql`** :

* `conversations` — `buyer_id`, `seller_id`, `product_id`, `order_id`,
  `channel` (`internal`, `whatsapp`, `email`, `sms`, `other`),
  `external_thread_id`, `status` (`open`, `archived`, `closed`),
  `last_message_at`, `buyer_last_read_at`, `seller_last_read_at` ;
* `messages` — `conversation_id`, `sender_id`, `sender_role`
  (`buyer` / `seller` / `system`), `type` (`text`, `image`, `invoice`, `system`,
  `order_reference`), `body`, `metadata` (JSONB), `edited_at`, `deleted_at` ;
* index unique partiel : **un seul fil ouvert** par (acheteur, vendeur, produit) —
  « Contacter le vendeur » recliqué rouvre le même fil, sans doublon ;
* RLS : on ne lit et n'écrit que dans ses propres conversations
  (`is_conversation_participant`), les index couvrent les listes et les compteurs.

**`prisma/sql/53_chat_invoices_passive_payment.sql`** : table `chat_invoices`
(lignes, montants, moyen de paiement, échéance, commande liée), fonction
`create_invoice_order` (commande atomique et idempotente), et **abonnement
Realtime** des tables `messages`, `conversations` et `chat_invoices`.

**`prisma/sql/54_seller_order_cancellation.sql`** : fonction `cancel_order`
(annulation traçable, stock rendu, refus si une expédition est en cours).

**`prisma/sql/55_invoice_delivery_address.sql`** : adresse de livraison sur la
facture (`delivery_address_id` + instantané `delivery_address`) et commande créée
**avec cette adresse** — sans elle, la confirmation est refusée
(`ADRESSE_MANQUANTE`).

### Images

Bucket **privé** R2, clés `chat/{conversationId}/{uuid}.{ext}` (scope
`chat_attachment`, 8 Mo, images uniquement, 4 par message). Le serveur revérifie
le dossier et le fichier avant d'enregistrer le message, puis délivre une URL
signée aux seuls participants. Aucun lien public n'existe.

---

## 4. Sécurité

* l'identité vient **toujours** de la session : `buyer_id` / `seller_id` envoyés
  par le client ne sont jamais utilisés tels quels ;
* `loadConversationAccess` revérifie l'appartenance à **chaque** lecture et
  écriture (404 / 403, jamais de fuite entre vendeurs ou entre acheteurs) ;
* `sender_role` est **déduit** de la conversation, pas du corps de la requête ;
* `system` et `order_reference` sont refusés aux clients (messages serveur) ;
* une facture incohérente (total ≠ produit + livraison + frais − remise) est
  refusée, jamais corrigée en silence.

---

## 5. WhatsApp (préparé, désactivé par défaut)

Un fil peut avoir un canal externe (`conversations.channel` +
`external_thread_id` : le numéro au format international). L'envoi passe par
`app/lib/chat/channels.ts`, **seul endroit qui parle à un fournisseur**.

Sans `WHATSAPP_ACCESS_TOKEN` et `WHATSAPP_PHONE_NUMBER_ID` (voir `.env.example`),
aucun envoi ne part : le résultat est consigné dans `messages.metadata.external`
(`skipped` + motif lisible) — jamais un faux « envoyé ». Le message reste dans le
fil IBXpress dans tous les cas.

## 6. Volontairement laissé pour la phase suivante

1. **Encaissement réel** : brancher un prestataire (Stripe, API Mobile Money).
   Aujourd'hui « payée » est une confirmation humaine du vendeur.
2. **Remboursement** d'une commande livrée (annulation refusée par choix).
3. **Annulation côté acheteur** : le modèle la permet, l'interface ne l'expose
   pas encore.
4. **Fils à plus de deux personnes** : `buyer_last_read_at` /
   `seller_last_read_at` suffisent à un fil à deux ; une table `participants`
   sera nécessaire ensuite (déjà noté dans la migration 52).
5. **Recherche et filtres avancés** dans la liste (colonnes `status` /
   `archived` déjà en place).
6. **WhatsApp entrant** : la réception d'un message externe (webhook) n'est pas
   branchée — seul l'envoi est préparé.
