# IBX AI · Enveloppes techniques du pilote

Les quotas ci-dessous sont partagés avec les autres usages du compte. Le disponible réel est inconnu. Aucun abonnement souscrit et aucune estimation de facture fondée sur des données financières personnelles.

| Service | Allocation gratuite indicative | Coût ou contrainte à surveiller |
|---|---|---|
| [D1](https://developers.cloudflare.com/d1/platform/pricing/) | 5 millions de lignes lues et 100 000 écrites par jour, 5 Go cumulés | Les index et FTS5 comptent. Au-delà de l'inclus payant, 0,001 USD par million de lectures, 1 USD par million d'écritures, 0,75 USD par Go-mois |
| [R2 Standard](https://developers.cloudflare.com/r2/pricing/) | 10 Go-mois, 1 million d'opérations A et 10 millions B par mois | 4,50 et 0,36 USD par million. 0,0185 USD par Go-mois pour les nouvelles souscriptions au 1er janvier 2027, transition annoncée pour les anciens contrats |
| [Workers](https://developers.cloudflare.com/workers/platform/pricing/) | 100 000 requêtes par jour, 10 ms CPU par invocation | Mesurer le CPU des imports et des reprises avant d'ouvrir la synchronisation |
| [Vectorize](https://developers.cloudflare.com/vectorize/platform/pricing/) | 5 millions de dimensions stockées et 30 millions interrogées par mois | À 1 024 dimensions, 4 882 vecteurs occupent presque toute la franchise de stockage. Vérifier aussi la consommation liée aux mutations |
| [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) | 10 000 neurones par jour | [BGE-M3](https://developers.cloudflare.com/workers-ai/models/bge-m3/) consomme environ 1 075 neurones par million de tokens, équivalent affiché de 0,012 USD |

Les seuils ne constituent pas un plafond de facturation global. Le Worker borne également les écritures R2 à 20 000 et les lectures à 100 000 par jour, les tentatives d'indexation à 120 par jour. Rester sur l'offre gratuite pour ce pilote et laisser Vectorize éteint tant que la consommation cumulée n'est pas connue. Le Worker agrège les métadonnées D1 de lignes lues, écrites et de taille après opération quand elles sont disponibles. Cela exclut ses propres écritures de comptage et ne mesure ni la facture, ni les CPU-ms, ni la taille individuelle des index. Vérifier les tableaux de bord et suspendre le pilote en cas de dérive. La file des suppressions doit rester accessible.

## DeepSeek

[Tarification et modèles officiels](https://api-docs.deepseek.com/quick_start/pricing). Le routeur local choisit deepseek-flash. La documentation indique une fenêtre de 1 million de tokens, prise en charge de la vision sur Flash et absence sur V4 Pro. Les limites applicatives sont beaucoup plus petites. L'appel de classification est borné à 600 tokens de sortie, la réponse rapide à 500. Le modèle ne dispose d'aucune navigation autonome ni d'une fonction de génération d'images par ce parcours.

Prix Flash par million de tokens hors pointe et en pointe, respectivement. Entrée en cache 0,003 et 0,006 USD, entrée non cachée 0,15 et 0,30 USD, sortie 0,60 et 1,20 USD. Pour 1 000 tours de 4 000 tokens entrants non cachés et 500 sortants cumulés par tour, l'estimation va de 0,90 à 1,80 USD. Ce scénario n'inclut ni reprise, ni images, ni repli fournisseur, ni Vercel. La facture et les tokens de bout en bout ne sont pas vérifiés. Aucun prix d'abonnement ou coût en crédits client modifié.
