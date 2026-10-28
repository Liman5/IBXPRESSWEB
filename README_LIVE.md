# IBXpress – Live shopping (vendeur en direct)

Guide de la fonction « live vendeur » : un **vendeur vérifié** diffuse sa caméra
et son micro, les acheteurs regardent depuis le site, le **produit présenté**
s'affiche à côté de la vidéo avec un bouton **Acheter**, et le vendeur peut
changer de produit en direct.

> Transport vidéo : **LiveKit** (Cloud au début, auto-hébergé sur VPS ensuite).
> La vérité métier reste dans **Supabase** (produits, stock, chat, état du live).

---

## 1. Ce qui existe maintenant

| Écran | Adresse | Public |
|---|---|---|
| Lives en cours | `/live` | tout le monde |
| Regarder un live | `/live/{id}` | tout le monde (achat/chat : compte requis pour écrire) |
| Démarrer un live | `/live/start` | vendeur **vérifié** |
| Surveillance admin | `/admin/lives` | administrateur IBXpress |

Navigation : entrée **Lives** dans la colonne de gauche (`Sidebar`).

### Côté serveur

| Route | Rôle |
|---|---|
| `GET /api/live` | lives en cours (public) |
| `POST /api/live` | démarrer un live (vendeur vérifié) |
| `GET /api/live/{id}` | détail + produit **relu en base** (prix, stock) |
| `POST /api/live/{id}/token` | jeton LiveKit : diffuseur **ou** spectateur |
| `POST /api/live/{id}/end` | terminer **son** live |
| `POST /api/live/{id}/featured` | changer le produit présenté |
| `GET/POST /api/live/{id}/messages` | chat (écriture : compte + 1 msg/s) |
| `DELETE /api/live/{id}/messages/{msgId}` | supprimer un message (vendeur) |
| `POST /api/live/{id}/ban` | bloquer un spectateur (vendeur) |
| `POST /api/live/{id}/report` | signaler le live |
| `GET /api/admin/live` | lives + spectateurs connectés (admin) |
| `POST /api/admin/live/{id}/stop` | couper un live (admin) |

### Base de données – migration `89_live_shopping.sql`

- `live_sessions` : une session par live (`live` / `ended` / `blocked`),
  **index unique partiel** = un seul live actif par vendeur ;
- `live_messages` : chat persistant (suppression douce) ;
- `live_bans` : spectateurs bloqués pour CE live ;
- `live_reports` : signalements + compteur d'alerte.

Deux triggers protègent la base même si quelqu'un écrit directement en SQL :

1. le produit en vedette doit appartenir au **vendeur du live** ;
2. un message n'est accepté que dans un live **en cours**, et seul le vendeur
   propriétaire peut être marqué « vendeur ».

Le prix et le stock ne sont **jamais** stockés dans la session : ils sont relus
dans `products` à chaque réponse de l'API.

---

## 1 bis. Mise en production : interrupteur et durcissement

### `LIVE_ENABLED` — fermé par défaut

Le live est **désactivé** tant que `LIVE_ENABLED` ne vaut pas explicitement
`1`, `true`, `yes` ou `on`.

| Quand `LIVE_ENABLED` est faux | Effet |
|---|---|
| Menu de gauche | l'entrée **Lives** n'existe plus |
| Tableau de bord | la bannière « En direct » est masquée |
| `/live`, `/live/{id}`, `/live/start` | **404** (verrou serveur dans `app/live/layout.jsx`) |
| `/admin/lives` | **404** |
| `/api/live/*` et `/api/admin/live/*` | **503** avec un message clair (`live_disabled`) |
| Reste du site | **aucun module LiveKit** n'est importé (garanti par un test statique) |

Le drapeau est lu **côté serveur** (`app/lib/live/config.ts`) puis transmis au
navigateur par un simple booléen (`LiveFeatureProvider`) : impossible de
l'activer depuis la console du navigateur.

Pour ouvrir le live : renseigner `LIVE_ENABLED=1` **et** les trois clés LiveKit,
puis redémarrer / redéployer (la valeur est lue à l'exécution du serveur).

La barrière est aussi posée **dans le service** (`assertLiveEnabled()` au début
de chaque opération) : une route ajoutée demain ne pourra pas exposer le live
par oubli.

### Limitation de débit partagée (migration 90)

L'ancien compteur en mémoire est supprimé. Le compteur vit désormais en base
(`public.rate_limit_counters`) et est incrémenté **atomiquement** par
`public.consume_rate_limit(cle, limite, fenetre_secondes)` :

- fonctionne à l'identique sur **Vercel** (plusieurs instances) et sur un VPS ;
- table et fonction **inaccessibles** aux rôles `anon` / `authenticated`
  (seul le service role du serveur peut les utiliser) ;
- nettoyage opportuniste des compteurs de plus de 24 h ;
- si la fonction est absente ou si la base répond une erreur, la requête est
  laissée passer (**fail-open assumé**) : une panne du compteur ne doit pas
  bloquer un vendeur légitime. Les protections métier (compte obligatoire,
  1 message/seconde en base, propriété vérifiée) restent actives.

Compteurs en place : jetons de live (40 / 5 min / IP), signalements
(20 / h / compte ou 5 / h / IP), autorisations d'images produits
(80 / h / vendeur ≈ 40 photos).

**Purge des compteurs** : la tâche `/api/cron/maintenance` supprime les
enregistrements plus anciens que `RATE_LIMIT_RETENTION_HOURS` (24 h par défaut).
Elle est protégée par `CRON_SECRET` et planifiée par `vercel.json` (03:00).
Voir aussi `README_PRODUCT_IMAGES.md` §7 pour le nettoyage R2 associé.

### Plafond de participants et seuil d'invités

| Variable | Défaut | Effet |
|---|---|---|
| `LIVEKIT_MAX_PARTICIPANTS` | `100` | la salle est créée par le serveur avec ce plafond : LiveKit refuse les personnes en trop ; l'API renvoie en plus `429 room_full` avec un message clair |
| `LIVE_ANONYMOUS_VIEWER_LIMIT` | `30` | au-delà de N spectateurs anonymes connectés, l'API renvoie `401 login_required` et l'écran propose **Se connecter** (0 = seuil désactivé) |

Le comptage des invités se fait sur les identités `guest:` créées par IBXpress ;
les personnes connectées ne sont pas concernées. Le diffuseur n'est jamais
bloqué par le plafond (LiveKit applique la limite, mais il garde sa place).

### Sondage HTTP : uniquement en repli

Le temps réel LiveKit reste la source normale :

- **aucun** appel périodique tant que la connexion est `connected` et que la
  qualité réseau est `good`/`excellent` ;
- le repli démarre **seulement** si LiveKit est `disconnected`/`reconnecting`
  ou si la qualité est `poor`/`lost` (les messages de données peuvent être
  perdus) ;
- intervalle : **8 secondes** (fourchette demandée : 5 à 10 s) ;
- au retour de la connexion, une **resynchronisation immédiate** est faite ;
- le chat suit la même règle : historique chargé une fois, puis messages
  poussés par le canal de données, sondage uniquement en repli.

Règle testée dans `shouldFallbackToPolling` (`app/lib/live/policy.ts`).

### Confidentialité du chat (migration 91)

Audit de la migration 89 : la politique RLS autorisait la lecture de la
**ligne entière** (donc `author_id` et `deleted_by`), et une politique donnait
les messages supprimés à tout vendeur authentifié. Une politique RLS ne sait
pas masquer des colonnes : la correction passe par les **privilèges de
colonnes** :

- `REVOKE ALL` sur `live_messages` pour `anon`/`authenticated`, puis
  `GRANT SELECT (id, live_id, author_name, is_seller, body, created_at)` ;
- `author_id`, `deleted_by`, `deleted_at`, `is_deleted` ne sont plus lisibles
  depuis un navigateur (le serveur, en service role, les garde pour la modération) ;
- contrainte `author_name NOT LIKE '%@%'` : une adresse e-mail ne peut pas être
  stockée dans le nom affiché ;
- `live_bans` et `live_reports` : plus aucun accès client ;
- le code n'utilise **plus l'e-mail** (même tronqué) comme nom public : nom du
  profil ou « Spectateur », nom de boutique pour le vendeur.

Vérification SQL fournie à la fin de `prisma/sql/91_live_privacy.sql`.

---

### Affichage spectateur : plein écran PORTRAIT (type TikTok)

`/live/[liveId]` n'utilise plus la coquille du site : la vidéo occupe tout
l'écran, dans un **cadre portrait** (420 px centré sur ordinateur, plein écran
sur téléphone), et les informations sont **posées par-dessus**, en petit, pour
que la personne filmée reste bien visible.

- **en haut** : retour, badge « EN DIRECT », spectateurs, puis économiser la
  data, partager et signaler (boutons ronds de 32 px) ;
- **en bas** : vendeur + titre, **carte produit CARRÉE** (photo carrée, prix,
  stock, bouton **Acheter**), chat en surimpression et zone de commentaire ;
- `/live` est un **fil vertical** : on tombe directement sur un live qui joue,
  et on glisse vers le haut pour le suivant (les autres ne sont que des
  affiches : aucune salle LiveKit n'est ouverte pour eux) ;
- s'il n'y a aucun live : écran calme, sans erreur, avec rafraîchissement
  automatique ;
- le mode « Économiser ma data » reste accessible (icône en haut à droite) ;
- `LiveChat` et le produit acceptent un `variant` (`"panel"` pour la régie,
  `"overlay"` pour le plein écran) : le code de modération reste **unique** ;
- le rendu vidéo (`contain` / `cover`) est un réglage de `useLiveRoom` lu par
  référence : le changer ne reconnecte jamais la salle.

### Régie du vendeur : plein écran lui aussi

`/live/start` n'est plus un formulaire à côté d'un aperçu 16/9 : la caméra
**remplit tout l'écran** (cadre portrait 440 px) et les commandes sont posées
par-dessus, comme sur TikTok.

| Zone | Contenu |
| --- | --- |
| Haut | retour, badge « APERÇU »/« EN DIRECT », spectateurs, **Terminer** |
| Droite | micro, caméra, face avant/arrière (boutons ronds) |
| Gauche | qualité **360p / 720p** |
| Bas | produit présenté (carte carrée), chat borné et défilant, bandeau data |
| Bouton **Produit** | feuille avec **recherche dans la boutique** du vendeur |

Avant le direct, le même cadre affiche l'aperçu caméra et un panneau de
démarrage (titre + « Démarrer le live »).

### Chat : hauteur bornée

Le chat a une **hauteur fixe** (`min(28vh, 190px)` côté spectateur,
`min(30vh, 190px)` en régie) : il s'arrête à une ligne nette au-dessus de la
zone de commentaire et **défile** au-delà, au lieu de grimper sur la vidéo.
Les textes y sont réduits (auteur 10 px, message 11 px, heure 9 px).


Quand le propriétaire ouvre son propre live (`isOwner` renvoyé par le jeton),
des commandes apparaissent **sur la vidéo** :

| Commande | Effet |
| --- | --- |
| **Produit** | panneau de recherche dans SA boutique (`/api/seller/products`) ; le produit choisi est publié par `/api/live/{id}/featured` |
| **Régie** | accès à `/live/start` (caméra, micro, qualité) |
| **Épingler** (dans le chat) | fige une annonce en haut du chat, visible par tous |
| **Supprimer** / **Bloquer** | retire un message / exclut son auteur |

`POST /api/live/{id}/pin { messageId }` (ou `null`) : réservé au propriétaire,
diffusé en temps réel (`pinned`) à tous les spectateurs.

### Chat ÉPHÉMÈRE : rien n'est enregistré en base

Les messages d'un live **ne sont pas persistés**. `app/lib/live/chatStore.ts`
garde les messages en mémoire, par live :

- cadence « 1 message par seconde » par auteur ;
- 200 messages maximum par live (les plus anciens sont oubliés) ;
- oubli complet du salon après 2 h sans activité ;
- un seul message épinglé par live.

Conséquences : plus aucune donnée personnelle ne survit à un live, la table
`live_messages` n'est plus écrite (elle reste en base pour l'historique), et une
indisponibilité de cette table ne peut plus casser le chat. Les messages en
direct arrivent par le canal de données LiveKit ; le repli HTTP peut manquer les
plus anciens si plusieurs instances serveur tournent (assumé : chat temporaire).

## 2. Installation (développement, LiveKit Cloud)

### Étape 1 – Appliquer les migrations

Dans Supabase → **SQL Editor**, exécuter **dans cet ordre** :

1. `prisma/sql/89_live_shopping.sql` (tables du live) ;
2. `prisma/sql/90_rate_limit_counters.sql` (compteur de débit partagé) ;
3. `prisma/sql/91_live_privacy.sql` (confidentialité du chat) ;
4. `prisma/sql/92_product_media_thumbnail.sql` (miniatures produits, voir README_STORAGE.md).

Vérification :

```sql
select id, seller_id, room_name, status, product_id, started_at
  from public.live_sessions order by started_at desc;

select public.consume_rate_limit('test:1', 2, 60); -- true
select public.consume_rate_limit('test:1', 2, 60); -- true
select public.consume_rate_limit('test:1', 2, 60); -- false
delete from public.rate_limit_counters where bucket_key = 'test:1';
```

### Étape 2 – Créer le projet LiveKit

1. Compte sur <https://livekit.io> → **New project** ;
2. noter l'URL `wss://…`, l'**API Key** et l'**API Secret**.

### Étape 3 – Renseigner `.env` (jamais dans Git)

```bash
# Ouvre réellement le live (faux par défaut)
LIVE_ENABLED=1

LIVEKIT_URL=wss://votre-projet.livekit.cloud
LIVEKIT_API_KEY=...
LIVEKIT_API_SECRET=...
# facultatif : durée de vie d'un jeton (secondes), 600 par défaut
LIVEKIT_TOKEN_TTL_SECONDS=600
# facultatif : plafond de la salle et seuil d'invités
LIVEKIT_MAX_PARTICIPANTS=100
LIVE_ANONYMOUS_VIEWER_LIMIT=0
```

Puis redémarrer `npm run dev`. Sans `LIVE_ENABLED=1`, les écrans `/live`
répondent 404 et les API 503 ; sans les trois clés LiveKit, les routes
expliquent ce qui manque et **le reste du site continue de fonctionner**.

### Étape 4 – Vérifier

1. se connecter avec un compte **vendeur vérifié** (`seller_profiles.is_verified = true`) ;
2. `/live/start` → autoriser caméra + micro → titre → **Démarrer le live** ;
3. sur un second appareil (ou navigation privée), ouvrir `/live` puis le live ;
4. toucher un produit dans « Mes produits » : l'acheteur le voit changer ;
5. écrire dans le chat : le message apparaît des deux côtés ;
6. **Terminer le live** : les spectateurs voient « Ce live est terminé ».

---

## 3. Sécurité (ce qui est garanti, et comment)

| Risque | Protection |
|---|---|
| Un spectateur diffuse | Le jeton spectateur a `canPublish: false` et `canPublishData: false` ; la décision est prise en base, jamais dans le navigateur |
| Un vendeur diffuse dans la salle d'un autre | Le jeton diffuseur exige `live.seller_id` = boutique de l'utilisateur connecté |
| Un non-vendeur ouvre un live | `POST /api/live` exige `is_verified = true` et refuse les comptes suspendus |
| Secret LiveKit exposé | `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` sont lus uniquement côté serveur, sans préfixe `NEXT_PUBLIC_` |
| Produit d'un autre vendeur affiché | Filtre `seller_id` en base + trigger `trg_live_sessions_guard_featured` |
| Prix/stock falsifiés côté client | Toujours relus dans `products` à la réponse |
| Spam de chat | Compte obligatoire, 1 message/seconde (vérifié en base), 300 caractères, filtre de mots |
| Usurpation d'auteur | `author_id` = session, `author_name` lu dans `profiles` / `seller_profiles` |
| Signalements en boucle | Limite par IP (5/h) ou par compte (20/h) |
| Live inapproprié | Bouton **Signaler**, compteur d'alertes, coupure admin immédiate |
| Fuite de message temps réel | Les messages de données viennent du **serveur** (SDK admin) ; un spectateur ne peut pas en envoyer |

### Limites connues (à traiter avant une très large audience)

- Le plafond de participants est appliqué par LiveKit **et** vérifié par l'API,
  mais deux inscriptions simultanées peuvent brièvement dépasser le comptage
  côté API : LiveKit reste le juge final et refuse le participant en trop.
- Le compteur de débit est **fail-open** si la base est injoignable : une panne
  technique ne bloque pas les vendeurs, mais la limite n'est pas appliquée
  pendant cette panne. La base reste la protection forte (propriété, 1 msg/s,
  compte obligatoire).
- Aucun enregistrement (replay) du live n'est fait : LiveKit transporte, il ne
  stocke pas. Pour un replay, ajouter **LiveKit Egress** + stockage R2.
- Les signalements **n'alertent pas encore par e-mail** : ils sont visibles dans
  `/admin/lives` (compteur) et en base (`live_reports`).

---

## 4. Connexions lentes et data limitée (Togo)

- **360p par défaut** (`VideoPresets.h360`, 24 i/s) ; bouton **720p** pour les
  produits qui demandent du détail ;
- **simulcast** + **dynacast** + **adaptiveStream** : LiveKit réduit
  automatiquement ce qu'il envoie à chaque spectateur ;
- bouton spectateur **« Économiser ma data (audio + photo) »** : la vidéo est
  masquée, le son continue et la photo du produit s'affiche en grand ;
- estimation affichée : `≈ 30 Mo / 10 min` en 360p, `≈ 1,8 Mo / 10 min` en audio
  seul (chiffres volontairement approximatifs, calculés par
  `estimateDataUsageMb`) ;
- **reconnexion automatique** : LiveKit se reconnecte seul ; l'interface affiche
  « Connexion instable — nous vous reconnectons… » puis « Le vendeur revient
  bientôt » si la coupure dure ;
- repli par sondage HTTP **uniquement si le canal de données échoue**
  (déconnexion, reconnexion, qualité `poor`/`lost`), toutes les **8 s** ; hors
  de ces cas, le produit et les messages arrivent par le temps réel, sans appel
  périodique. Le sondage **s'arrête quand l'onglet est masqué**
  (`lib/client/polling`).

---

## 5. Modération

**Pendant le live**, le vendeur peut :

- supprimer un message (suppression **douce**, trace conservée en base) ;
- bloquer un spectateur : plus de chat et retrait immédiat de la salle LiveKit
  (`live_bans` + `removeParticipant`).

**Administration** (section **Lives en direct** de `/admin`, ou page dédiée
`/admin/lives`) :

- liste des lives en cours, nombre réel de spectateurs connectés (via LiveKit) ;
- nombre de signalements reçus ;
- **Couper le live** : statut `blocked`, salle fermée, spectateurs déconnectés,
  motif conservé dans `live_sessions.ended_reason`.

> La section admin utilise le MÊME composant que la page dédiée
> (`app/components/admin/AdminLivesPanel.jsx`) : une seule logique, deux points
> d'entrée. Elle n'apparaît dans le menu que si `LIVE_ENABLED` est actif.

Filtre de mots : liste courte et assumée (`BANNED_WORDS` dans
`app/lib/live/policy.ts`). Il attrape l'évident ; la modération humaine reste la
vraie protection. Une liste trop large bloquerait des phrases innocentes.

---

## 6. Tests

```bash
npm test                                    # toute la suite
node --import tsx --test tests/live/livePolicy.test.ts   # uniquement le live
npm run typecheck                           # TypeScript
```

Les tests couvrent (sans navigateur ni base) : rôle diffuseur/spectateur,
compte non vérifié, live terminé, spectateur bloqué, validation du chat, limite
1 msg/s, lecture tolérante des événements temps réel, estimation de data et
limitation de débit.

---

## 7. Passer de LiveKit Cloud à votre serveur (phase 3)

1. VPS **Ubuntu 24.04 LTS** + nom de domaine (ex. `live.mondomaine.com`) pointé
   vers l'IP ;
2. suivre la documentation officielle **<https://docs.livekit.io/home/self-hosting/>**
   (Docker, TLS, TURN, ports) — ne pas improviser les ports ;
3. générer une paire de clés :

   ```bash
   docker run --rm livekit/livekit-server generate-keys
   ```

4. remplacer dans `.env` :

   ```bash
   LIVEKIT_URL=wss://live.mondomaine.com
   LIVEKIT_API_KEY=nouvelle_cle
   LIVEKIT_API_SECRET=nouveau_secret
   ```

5. **aucun changement de code** : le serveur renvoie simplement la nouvelle URL
   et signe les jetons avec les nouvelles clés ;
6. retester avec **deux appareils réels**, dont un en 3G, avant d'ouvrir aux
   vendeurs.

> Les ports à ouvrir sont ceux de la documentation LiveKit (signalisation
> HTTPS/WSS, TURN/TLS, plage UDP de médias). Un pare-feu trop fermé se traduit
> par « connexion impossible » alors que le serveur semble démarré.

---

## 8. Liste de contrôle avant lancement

- [ ] Migration 89 appliquée et vérifiée en SQL ;
- [ ] `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` dans `.env` (jamais dans Git) ;
- [ ] Test avec **2 appareils réels**, dont un en 3G ;
- [ ] Seuls des vendeurs `is_verified = true` arrivent à diffuser (tester un compte non vérifié) ;
- [ ] Un spectateur ne peut pas publier (tester avec les outils du navigateur) ;
- [ ] Le prix et le stock changent bien en base → l'interface suit ;
- [ ] Chat : limite 1 msg/s, mots interdits, suppression, blocage ;
- [ ] `LIVE_ANONYMOUS_VIEWER_LIMIT` réglé (30 par défaut) et comportement vérifié ;
- [ ] `CRON_SECRET` configuré ; `/api/cron/maintenance?dryRun=1` vérifié ;
- [ ] `R2_ORPHAN_CLEANUP_MODE=dry-run` au lancement (passer à `apply` après lecture d'un rapport) ;
- [ ] Bouton **Signaler** et coupure depuis `/admin/lives` ;
- [ ] Message clair si le réseau coupe ;
- [ ] Sauvegarde / snapshot du serveur avant ouverture ;
- [ ] Conditions d'utilisation : contenus interdits, droits des acheteurs, remboursements ;
- [ ] 3 à 5 vendeurs testeurs invités avant l'ouverture à tous.

