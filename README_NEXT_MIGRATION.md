# Migration Next.js Fullstack

Ce projet a ete migre vers Next.js (App Router) en conservant le front React existant via une couche de compatibilite.

## Ce qui a ete migre

- Runtime principal: Next.js
- Front legacy conserve: rendu via route catch-all Next et `react-router-dom`
- API Next active: `GET /api/health`
- Environnement client: variables `NEXT_PUBLIC_*` uniquement

## Commandes

- Developpement Next: `npm run dev`
- Build Next: `npm run build`
- Start production Next: `npm run start`
- Dev fullstack (Next + server existant): `npm run dev:all`

## Structure cle

- `app/layout.jsx`: layout global Next
- `app/[[...slug]]/page.jsx`: capture toutes les routes front existantes
- `src/legacy/LegacyAppClient.jsx`: pont client vers `src/App.jsx`
- `app/api/health/route.js`: endpoint API fullstack de base

## Securite

Le token GitHub detecte dans `.env` doit etre considere comme compromis.

1. Revoquer immediatement l'ancien token dans GitHub
2. Creer un nouveau token avec scopes minimaux
3. Mettre le nouveau token dans `.env.local` (non versionne)
