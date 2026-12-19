# Reprise • 18 décembre 2026

Consulter d’abord [le bilan unique](RAPPORT_FINAL.md), les deux matrices et les consignes intactes MISSION.md et FINALISATION.md. État local web 92c69617 avec modifications non livrées. PostgreSQL isolé arrêté après les deux relectures sans erreur de migration. Le registre conserve 1 534 exigences et 91 scénarios. Aucun visa du propriétaire. Conserver les modifications présentes dans C:\IBXPRESSWEB et C:\IBXpressMobile.

Fichiers Expo touchés sur les deux passages

- `src/app/trust.tsx`
- `src/app/(tabs)/account.tsx`
- `src/components/layout/AppFooter.tsx`
- `src/app/driver/reglements.tsx`
- `src/app/orders/[orderId].tsx`
- `src/app/trust-safety.tsx`
- `src/app/trust-business.tsx`
- `src/app/wallet.tsx`
- `src/api/wallet.ts`

## Reproduire sur poste Windows isolé

Ne jamais charger .env ni pointer ces essais vers une base existante. Les modules de la racine et du mobile sont déjà installés. Les premiers essais PGlite utilisent dist/livraison-tools/node_modules. Les dépendances du laboratoire sont figées dans scripts/trust-lab-dependencies. Si elles manquent sur un poste neuf autorisé à télécharger les dépendances, créer exclusivement dist/trust-lab et y copier package.json et package-lock.json du dossier de dépendances, puis lancer `npm.cmd ci --prefix dist/trust-lab --ignore-scripts --no-audit --no-fund` dans ce dossier de laboratoire neuf depuis la racine web. Ne pas réinstaller par-dessus une instance en marche.

```powershell
node scripts/trust-matrix.mjs --check
node scripts/trust-policy-review.mjs --check
npm.cmd run typecheck
C:\IBXpressMobile\node_modules\.bin\tsc.cmd -p C:\IBXpressMobile\tsconfig.json --noEmit --incremental false
node --import tsx --test --test-concurrency=2 "tests/**/*.test.ts"
node scripts/test-trust-sql.mjs
node scripts/test-trust-money.mjs
node scripts/test-trust-mediation.mjs
node scripts/test-delivery-wallet.mjs --trust
node scripts/test-trust-vector.mjs
node scripts/trust-browser.mjs
node scripts/trust-mobile-retry.mjs
try {
  node scripts/trust-lab.mjs --scenarios --extended --rights --decisions --audit --grants
  if ($LASTEXITCODE) { throw "Échec du schéma historique" }
  node scripts/trust-lab.mjs --scenarios --extended --rights --decisions --without-legacy-reconciliation
  if ($LASTEXITCODE) { throw "Échec de la variante 73" }
} finally {
  if (Test-Path dist/trust-lab/isolated-pg/postmaster.pid) { node scripts/trust-lab.mjs --stop }
}
git diff --check
```

Le cluster local de test écoute sur 127.0.0.1 au port 55943. Le lanceur vérifie son répertoire et crée une base neuve par passage. Le fichier replay.json est remplacé à chaque passage. Les identifiants éphémères du laboratoire et ses bases restent dans dist, hors Git. Ne rien copier vers un autre environnement. Utiliser le même compte Windows pour démarrer et arrêter le processus. Avec tsx, le bac à sable Windows a déjà renvoyé uv_os_get_passwd ENOMEM. Les résultats de la suite complète proviennent de l’exécution locale autorisée hors bac. Edge intercepte les requêtes des composants. trust-mobile-retry.mjs lit la fonction de l’écran Expo voisin et simule ses dépendances. Aucun serveur Next relié à une base distante.

## Priorités de reprise

1. Examiner les 22 lignes partielles et les exigences en cours par phase. Vérifier l’identité des 1 534 lignes avec le générateur. Aucun passage au statut Validé sans visa explicite.
2. Poursuivre localement le contrôle des versions et acceptations sur tous les écrans d’action, la reprise des requêtes mobiles sur appareil réel après redémarrage, le retour logistique et les scénarios de bout en bout. Garder fermés les flux sensibles.
3. Sur environnement distinct autorisé, vérifier une restauration historique anonymisée, les quatre rôles Supabase, les droits cumulés, les abonnements, le propriétaire actif et les révocations. Relever les soldes d’ouverture, les fractions XOF et les transactions en attente. Interdire tout déploiement en cas d’écart.
4. Exiger la preuve du financement des rémunérations, des autorisations du prestataire, des justificatifs de règlement et du rapprochement. Rejouer sur appareils avec comptes synthétiques, réseau dégradé et stockage R2 de test. Ne jamais considérer un export de l’inventaire comme une transmission.
5. Aucune publication, migration distante, opération réelle, lecture des secrets, livraison web ou native, OTA, commit ou push autorisés. Les déclencheurs SQL prennent effet dès installation. Le propriétaire et les intervenants compétents doivent examiner les textes, les habilitations, les choix métier et le plan de retour.
