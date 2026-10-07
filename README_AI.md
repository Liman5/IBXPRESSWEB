# IBX AI Core

Cœur IA d'IBXpress : **une seule porte d'entrée**, un **routeur multi-fournisseurs**,
un **garde-fou de budget** et un **journal de consommation**. Les agents (recherche,
fiche produit, chat, assistant vendeur, images) viendront s'y brancher un par un,
sans réécrire le socle.

---

## 1. Pourquoi cette architecture

Le besoin : pouvoir changer de fournisseur d'IA (DeepSeek, Gemini, OpenAI… demain
Mistral, Claude, Qwen) **sans reconstruire la plateforme**.

```
                       IBX MOBILE  ·  SITE WEB
                                │
                                ▼
                        IBX BACKEND (Next.js)
                                │
                                ▼
                        ┌───────────────┐
                        │  IBX AI CORE  │  ← runAiTask() : la SEULE porte
                        │  (facade)     │
                        ├───────────────┤
                        │  MODEL ROUTER │  ← choisit l'outil selon la FONCTION
                        ├───────────────┤
                        │  COST GUARD   │  ← refuse AVANT de consommer
                        ├───────────────┤
                        │  USAGE METER  │  ← un appel = une ligne tracée
                        └───────┬───────┘
              ┌─────────────────┼─────────────────┐
              ▼                 ▼                 ▼
          DeepSeek           Gemini            OpenAI
              └─────────────────┼─────────────────┘
                                ▼
                     agents des lots suivants
```

**Aucun client** (téléphone ou navigateur) n'appelle un fournisseur : les clés
restent sur le serveur, et c'est l'AI Core qui décide, contrôle et journalise.

---

## 2. Les règles non négociables

1. **Aucune clé d'API côté client.** Elles vivent dans l'environnement du serveur.
2. **Aucun appel direct** depuis le mobile ou le web : tout passe par `/api/ai/*`.
3. **Fournisseur absent → `skipped` avec un motif lisible.** Jamais un faux résultat.
4. **Coût inconnu → `NULL`.** Jamais un `0` qui ferait croire à la gratuité.
5. **Tokens, images et requêtes comptés séparément** : une image ne se facture pas
   comme un jeton.
6. **Les montants sont ESTIMÉS**, jamais présentés comme des montants facturés.
7. **Le budget refuse AVANT consommation** (plafond jour, plafond mois, quota par personne).
8. **Provider-agnostic** : ajouter un fournisseur ne touche aucun agent.
9. **Le `sellerId` (ou toute identité) vient de la session**, jamais du corps de requête.
10. **L'IA n'invente rien** : un champ qu'elle ignore devient « Information non fournie ».

---

## 3. Modèle de données (migration `prisma/sql/77_ai_core.sql`)

| Table / vue | Rôle |
| --- | --- |
| `ai_settings` (ligne unique `id=1`) | interrupteur général, fonctions coupées, fournisseurs autorisés, plafonds jour/mois, quota par personne, routage par fonction |
| `ai_provider_prices` | prix par modèle (entrée, sortie, image). **Aucune ligne par défaut** : un prix se renseigne, il ne s'invente pas |
| `ai_usage_events` | une ligne par tentative : fonction, fournisseur, modèle, statut, motif, jetons, images, latence, coût ESTIMÉ, cache |
| `ai_translations` | cache des traductions (aucun accès client : contient des messages privés) |
| `v_ai_usage_daily` | vue d'agrégation : jour × fournisseur × modèle × fonction |
| `v_ai_usage_users` | vue : personnes distinctes ayant utilisé l'IA, par jour |

RLS : `ai_settings` et `ai_provider_prices` sont réservées à `is_admin()`,
`ai_usage_events` est en lecture seule pour l'administration, `ai_translations` n'a
**aucune** politique (donc aucun accès client). Les vues sont révoquées pour `anon`
et `authenticated`.

### Repli sans migration

Si la migration 77 n'est pas exécutée, l'AI Core lit ses réglages dans
l'environnement (`IBX_AI_ENABLED`, plafonds, quota) et le dit dans l'interface.
Rien ne casse — mais **dès que la table existe, c'est elle qui décide** : couper
l'IA depuis `/admin` la coupe réellement, la variable ne peut pas la rallumer.

---

## 4. Variables d'environnement (serveur uniquement)

Aucune n'est préfixée `NEXT_PUBLIC_` : **les clés ne quittent jamais le serveur**.

| Variable | Rôle |
| --- | --- |
| `DEEPSEEK_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY` | clés des fournisseurs (au moins une) |
| `IBX_AI_ENABLED` | repli d'activation quand la table `ai_settings` n'existe pas encore |
| `IBX_AI_DEFAULT_PROVIDER` | **fournisseur essayé en premier** (`deepseek` · `gemini` · `openai`) |
| `IBX_AI_TEXT_MODEL`, `IBX_AI_VISION_MODEL`, `IBX_AI_IMAGE_MODEL`, `IBX_AI_EMBED_MODEL` | **modèle imposé par capacité**, pour tous les fournisseurs |
| `IBX_AI_DEEPSEEK_MODEL`, `IBX_AI_GEMINI_MODEL`, `IBX_AI_OPENAI_MODEL` | modèle par défaut d'un fournisseur donné |
| `IBX_AI_DAILY_BUDGET_USD`, `IBX_AI_MONTHLY_BUDGET_USD`, `IBX_AI_USER_DAILY_LIMIT` | plafonds et quota (repli) |
| `IBX_AI_VECTOR_SEARCH` | `1` = proximité sémantique d'abord, puis mots-clés |
| `IBX_AI_IMAGE_EDIT_MODEL` | modèle de **retouche** d'image (fond blanc/noir) ; vide = modèle d'image du fournisseur |

Priorité des modèles : **capacité** > **fournisseur** > défaut du code. Une valeur
inconnue est **ignorée** (l'IA continue de fonctionner). Le **routage fixé dans
l'administration reste prioritaire** sur `IBX_AI_DEFAULT_PROVIDER`.

## 5. Routes API

| Méthode | Route | Rôle |
| --- | --- | --- |
| GET | `/api/ai/translate` | langues proposées au bouton « Traduire » |
| POST | `/api/ai/translate` | `{ text, target, source? }` → traduction, ou `status` + `reason` |
| GET | `/api/admin/ai` | Centre de contrôle IA (usage, coûts estimés, fournisseurs, prix) — permission `ai.view` |
| GET | `/api/admin/ai/settings` | réglages + prix + modèles déclarés — permission `ai.settings` |
| PUT | `/api/admin/ai/settings` | `{ settings?, prices? }` — validation complète AVANT écriture |

Un `200` ne signifie pas « fait » : `status` (`ok`, `skipped`, `failed`, `refused`)
et `reason` disent ce qui s'est réellement passé.

---

## 6. Ajouter un fournisseur (aucun agent à modifier)

1. Créer `app/lib/ai/providers/<nom>.ts` en respectant le contrat `AiProviderAdapter`
   (`app/lib/ai/providers/types.ts`).
2. Le déclarer dans `app/lib/ai/constants.ts` (`AI_PROVIDERS`, `AI_PROVIDER_ENV`) et
   dans `app/lib/ai/providers/registry.ts` (`ADAPTERS`, `PROVIDER_ORDER`).
3. Ajouter sa clé dans `.env.example`, puis renseigner ses prix depuis
   `/admin` > Centre de contrôle IA > « Prix des modèles ».

Rien d'autre : le routeur, le budget, le journal et l'interface le prennent en
compte immédiatement.

---

## 7. Ajouter un agent (lot suivant)

```ts
import { AI_SURFACES, AI_TASKS } from "./constants";
import { runAiTask } from "./facade";

const result = await runAiTask({
  task: AI_TASKS.LISTING,   // 1. déclarer la FONCTION, jamais le fournisseur
  text: userPrompt,
  system: systemPrompt,
  supabase,
  userId: user.id,          // 2. identité issue de la SESSION
  surface: AI_SURFACES.MOBILE,
});
```

Puis, dans `app/lib/ai/tasks.ts`, passer `implemented: true` pour la fonction
concernée. Tant que la fiche dit `implemented: false`, tout appel est refusé avec
le motif « pas encore branchée » — jamais servi approximativement.

## 8. Ce qui est livré aujourd'hui

### Socle (lot 1)
`runAiTask()` (porte unique), Model Router multi-fournisseurs, adaptateurs isolés
(clés jamais journalisées, délai maximal, aucune exception qui casse l'app),
prix + coût estimé (`NULL` si inconnu), **refus de budget AVANT consommation**,
kill switch global **et par fonction**, journal `ai_usage_events`, cache de
traduction, garde-fous de sortie (« Information non fournie »), Centre de
contrôle IA dans `/admin`.

### Agents (lots 2 à 6)
| Fonction | Route | Ce qu'elle garantit |
| --- | --- | --- |
| **Recherche (texte)** | `POST /api/ai/search` | l'IA produit des **filtres** ; les produits viennent du catalogue réel. **Proximité sémantique** si l'index est alimenté et `IBX_AI_VECTOR_SEARCH=1`, sinon mots-clés — le mode réellement utilisé est toujours annoncé (`searchMode`). Sans IA, la recherche fonctionne quand même |
| **Recherche par photo** | `POST /api/ai/search` avec `image` | lecture de l'image par un modèle de vision (Gemini/OpenAI), puis recherche **réelle** au catalogue |
| **Fiche produit** | `POST /api/ai/listing` | fiche **proposée** sur `LISTING_FIELDS` ; champ absent → « Information non fournie » ; champs hors format écartés |
| **Chat** | `POST /api/ai/chat` | reformuler / raccourcir / professionnaliser / traduire. L'IA remplit la zone de saisie, **elle n'envoie jamais** |
| **Assistant vendeur** | `POST /api/ai/seller-assistant` | répond à partir des chiffres **réels** de SA boutique (produits, vues, commandes, avis) ; les indicateurs absents sont listés comme indisponibles |
| **Visuel marketing** | `POST /api/ai/product-image` | visuel **généré**, toujours accompagné de la mention « image générée par IA ». Avec `mediaId`, l'étiquette est **écrite en base** (`ai_generated` + mention obligatoire, migration 79) : la base refuse un visuel IA sans mention |

Recherche catalogue utilisable seule : `GET /api/products/search?q=…&maxPrice=…&category=…&sort=…`.

**Effets IA visibles (sobres et explicites)**
`<AiStatusPill/>` affiche l'état réel — « IA prête », « IA désactivée », « IA sans
fournisseur », « fonction coupée » — depuis `GET /api/ai/status` (aucune clé n'est
jamais exposée ; seul le **nom** des fournisseurs configurés sort). `<AiWorkingBadge/>`
et `app/ai-effects.css` donnent l'effet « génération en cours » (respiration,
balayage premium, anneau dégradé, trois points d'écriture) — **désactivés** si la
personne demande moins de mouvement (`prefers-reduced-motion`).

**Amélioration d'une photo produit** (`<ProductImageAiPanel/>`, monté dans le
formulaire produit) : choisir la photo → fond **blanc** ou **noir** (ou garder le
fond) → génération → **comparaison côte à côte** → garder ou écarter. L'original
n'est jamais touché, la proposition n'est pas publiée avant la décision.

**Aucune image n'est jamais stockée ni renvoyée en base64** : la retouche comme la
génération passent par **R2**, et l'API ne renvoie qu'une **URL** d'image (plus
l'identifiant de la proposition). La base ne contient que des métadonnées — clé
d'objet, URL, type, taille — jamais un flux d'image.

**Les deux visuels IA sont des PROPOSITIONS** : ils vivent dans `product_media`
avec `is_ai_proposal = TRUE`, donc invisibles pour les acheteurs jusqu'au choix du
vendeur (« Garder ce visuel » / « Écarter la proposition »). La photo d'origine
n'est jamais supprimée ni écrasée.

**Réindexation automatique** : dès qu'une fiche produit est créée ou modifiée, son
vecteur est recalculé en tâche de fond (`scheduleProductIndexing`) — sans ralentir
ni faire échouer l'enregistrement.

| Méthode | Route | Rôle |
| --- | --- | --- |
| GET | `/api/ai/status` | état PUBLIC de l'IA (activée, fournisseurs par leur nom, fonctions disponibles) |
| POST | `/api/ai/product-image` `mode: "improve"` | retouche une photo (fond blanc/noir) → **proposition** stockée dans R2, non publiée |
| POST | `/api/ai/product-image-apply` | `keep` (le visuel rejoint la galerie) ou `discard` (retiré de la base et du stockage) |

### Index vectoriel (lot 7 — socle)
Migration `prisma/sql/78_ai_embeddings.sql` (`pgvector`, table `ai_embeddings`,
fonction `match_ai_embeddings`), capacités `embed` (OpenAI, Gemini), service
d'indexation et routes `GET`/`POST /api/admin/ai/embeddings`. Un produit déjà à
jour **n'est pas repayé** (empreinte du texte indexé).

---

## 9. Ce qui n'est PAS fait (et qui n'est pas prétendu)

1. **Première indexation du catalogue** : chaque création ou modification de fiche
   réindexe SON produit, mais les produits déjà en base doivent être indexés une
   première fois depuis le Centre de contrôle IA (« Indexer 25 produits »).
2. **Proximité sémantique à activer** : la recherche par similarité ne s'utilise
   qu'avec `IBX_AI_VECTOR_SEARCH=1`. Sans elle, les mots-clés servent — et le mode
   réellement utilisé est toujours annoncé (`searchMode`, `modeReason`).
3. **Retouche volontairement limitée** : elle agit sur le fond, la lumière et le
   cadrage. Le produit n'est jamais modifié (interdictions écrites dans la
   consigne) : détourage multi-objets ou « relooking » produit ne sont pas gérés,
   et ne le seront pas par cette fonction.

---

## 10. Tests

`npm test` exécute `tests/ai/*.test.ts` : modules **purs** (routeur, catalogue des
fonctions, prix, garde-fou de budget, agrégations, clés de cache, garde-fous de
sortie, réglages, filtres de recherche, fiche produit, suggestions d'écran) et
**façade sur client simulé** (aucun réseau, aucune clé, aucune base).

---

## 11. Diagnostic en conditions réelles (ce que l'expérience a appris)

Trois scripts livrés, à lancer depuis la racine :

| Commande | Ce qu'elle répond |
| --- | --- |
| `node scripts/check-ai-env.mjs` | les noms de variables attendus sont-ils présents ? quelles clés sont renseignées (jamais affichées) ? lignes non reconnues ? |
| `node --import tsx scripts/check-ai-providers.ts` | quel fournisseur servira **chaque fonction**, avec quel modèle — et le motif exact du refus sinon |
| `node --import tsx scripts/test-ai-live.ts` | **appel réel minimal** sur chaque fournisseur : proven working, ou motif d'échec |
| `node --import tsx scripts/list-ai-models.ts` | les modèles **réellement accessibles à votre clé** (Google et DeepSeek) |
| `node --import tsx scripts/probe-ai-models.ts` | essaie les modèles texte / image / retouche et retient ceux qui fonctionnent |

### Quatre constats, désormais encodés dans le produit

1. **Les identifiants de modèles changent vite.** Google a retiré `gemini-2.0-flash`
   puis `gemini-2.5-flash` (« no longer available to new users ») et indique
   `gemini-3.8-flash`. D'où : modèles réglables par variable, et jamais un nom
   « codé en dur » dans un agent.
2. **Les modèles récents facturent du RAISONNEMENT.** Mesuré : **99 jetons de
   raisonnement** pour répondre « OK ». Conséquences : budgets de sortie assez
   larges (sinon réponse **vide**, qui ressemble à tort à une panne) et **coût**
   qui additionne `candidatesTokenCount + thoughtsTokenCount`.
3. **Une surcharge fournisseur est passagère.** Observé en vrai : `503 — spikes in
   demand are usually temporary`. D'où **une reprise automatique** sur 429/5xx
   (sans coût : un 503 n'est pas facturé), et **aucune** reprise sur une erreur
   définitive (400, 404, clé invalide).
4. **Les visuels ne se font pas partout de la même façon.** Sur l'API `v1beta`,
   les modèles d'image Google répondent `404 not found for API version v1beta` :
   la génération et la retouche d'image y sont donc **honnêtement refusées**, avec
   un motif. Avec une clé **OpenAI** (`gpt-image-1`), les deux fonctions marchent
   via l'adaptateur existant — sans changer une ligne d'agent.

---

## 12. L'INTERRUPTEUR GÉNÉRAL : comment il se comporte

### Il enregistre TOUT DE SUITE (correctif important)

Avant, l'interrupteur ne modifiait qu'un **brouillon** : le réglage ne partait
qu'en cliquant « Enregistrer les réglages », **situé bien plus bas dans la page**.
Un interrupteur qui n'applique rien tout seul **semble ne pas fonctionner** — c'est
exactement ce qui a été constaté sur la plateforme.

Désormais :

| Comportement | Détail |
| --- | --- |
| Clic sur l'interrupteur | enregistrement **immédiat** en base (+ mention « Enregistrement… ») |
| Réussite | message de confirmation + **date et heure de la dernière modification** affichées sous l'interrupteur |
| Échec | message d'erreur **et** retour de l'affichage à l'état **réellement** enregistré |
| Migration 77 absente | interrupteur **désactivé**, avec la raison écrite et la migration à exécuter |

### Une écriture sans effet n'est JAMAIS annoncée comme réussie

`updateAiSettings` fait un **`upsert` de la ligne `id=1`** (et non un simple
`UPDATE`), puis **relit la base et compare** (`settingsFingerprint`). Si le réglage
n'a pas été conservé, la réponse est un **refus explicite** — jamais un « ok » qui
laisserait croire que l'IA est coupée alors qu'elle tourne encore. C'est la règle
la plus importante de ce module : ici, un mensonge coûterait de l'argent.

### Le bandeau des capacités suit l'interrupteur

Le bandeau « Ce que l'IA sait faire » reçoit son état du **même appel** que le
panneau : il bascule donc en « IA prête / IA désactivée / IA sans fournisseur »
dès l'enregistrement, sans requête supplémentaire ni rechargement de page.

---

## 13. Diagnostic en une commande

```powershell
node scripts/check-ai-db.mjs
```

Lecture seule. Il vérifie, en direct dans la base :

1. `ai_settings` — existence de la ligne `id=1` et **valeur réelle** de
   l'interrupteur + horodatage de la dernière modification ;
2. `ai_provider_prices`, `ai_usage_events` — présence et volumétrie ;
3. `ai_embeddings` (78), `product_media.ai_generated` (79), `is_ai_proposal` (80)
   — migrations des étiquettes et de l'index vectoriel ;
4. **qui a le droit de couper l'IA** : niveau de chaque compte `admins`
   (`owner`/`admin` → `ai.settings` ; `operations`/`support`/`finance` → `ai.view`
   seulement, donc **consultation seule**) ;
5. un **verdict** : migrations manquantes, dans l'ordre d'exécution.

> Il n'affiche jamais une clé, et n'écrit rien. Les sondes évitent les requêtes
> `HEAD` (réponse sans corps ⇒ message d'erreur **vide**, donc inexploitable).




