# Chat – temps réel (Supabase Realtime)

Objectif : la réponse du vendeur apparaît **sans recharger ni attendre**, et les
interrogations périodiques ne servent plus que de **filet de sécurité**.

---

## 1. Principe

```
écriture (message, facture, état de lecture)
        │
        ▼
   Supabase Postgres ──► publication `supabase_realtime`
        │
        ▼
   Canal Realtime ──► le navigateur reçoit « quelque chose a changé »
        │
        ▼
   Le client REDEMANDE les données par /api/chat/*  ← le serveur reste la source
```

Point décisif : **l'événement ne transporte aucune donnée affichée**. Il dit
seulement qu'il faut relire. Une donnée périmée ne peut donc jamais s'afficher, et
les règles d'accès restent celles du serveur.

---

## 2. Canaux réellement ouverts (un seul par sujet)

| Sujet | Contenu | Qui s'y abonne |
| --- | --- | --- |
| `chat-conversation-<fil>` | `messages` + `chat_invoices` du fil, filtrés | `useChatThread`, `useConversationInvoices` |
| `chat-user-conversations` | `conversations` de la personne connectée (aucun filtre : **c'est la RLS qui filtre**) | `useConversationList`, `useChatUnread` |

Tous les écrans partagent le même canal : la page Messages, la fenêtre flottante
et les pastilles du bandeau n'ouvrent plus chacune le leur (`realtime.ts`,
registre `createRealtimeHub`).

Cadence de sondage selon l'état du canal :

| État | Fil / liste | Pastille « Messages » |
| --- | --- | --- |
| `live` | 30 s (battement) | 5 min |
| indisponible | 15 s (repli) | 60 s |

Dans tous les cas : **aucune requête quand l'onglet est masqué**, et rattrapage
immédiat au retour (voir `README_DB_PERFORMANCE.md`).

---

## 3. Mise en service (3 points obligatoires)

1. **Exécuter `prisma/sql/81_chat_realtime.sql`** :
   * appartenance des tables à la publication `supabase_realtime` ;
   * `REPLICA IDENTITY FULL` — **sans lui, les UPDATE/DELETE ne transportent que
     la clé primaire** : le filtre `conversation_id=eq.…` devient inévaluable et
     l'événement est perdu (facture confirmée, message supprimé, fil archivé).
2. **Supabase → Database → Replication** : la publication `supabase_realtime` doit
   contenir `messages`, `conversations`, `chat_invoices`.
3. **Supabase Auth** : la personne doit être connectée — le JWT est transmis
   automatiquement au socket (`supabase.auth` → `realtime.setAuth`). Realtime sans
   jeton = `anon` = **RLS ne livre rien** (les politiques visent `authenticated`).

Interrupteur d'exploitation : `NEXT_PUBLIC_CHAT_REALTIME=0` désactive entièrement
l'abonnement (retour au sondage pur), sans redéploiement logique à modifier.

---

## 4. Vérifier que le temps réel fonctionne

1. Ouvrir la même conversation dans **deux navigateurs** (acheteur / vendeur).
2. Envoyer un message d'un côté → il doit apparaître de l'autre en moins d'une
   seconde, avec la mention **« En direct »** dans l'en-tête du fil.
3. Supabase → **Reports / API** : pendant ces échanges, le nombre de requêtes ne
   doit pas augmenter en rafale régulière (le sondage est ralenti).
4. Onglet en arrière-plan 5 minutes → **aucune** requête, puis un rattrapage
   unique au retour.

---

## 5. Si la mention « En direct » n'apparaît pas

| Symptôme | Cause probable | Correction |
| --- | --- | --- |
| Jamais « En direct », rechargement 15 s | migration 81 non exécutée / Realtime désactivé | exécuter 81, vérifier la publication |
| Canal `CHANNEL_ERROR` | Realtime coupé pour le projet | Supabase → Settings → Realtime |
| Connecté mais **aucun** événement | session absente (rôle `anon`) → RLS refuse | se reconnecter ; ne jamais tester en navigation privée sans session |
| Messages visibles mais pas les factures | identité de réplique par défaut | `REPLICA IDENTITY FULL` (migration 81) |
| Messages modifiés/supprimés non vus | idem | idem |

Rien de tout cela ne casse l'application : dans le doute, le **sondage reprend
seul** (la mention « En direct » disparaît, c'est tout).
