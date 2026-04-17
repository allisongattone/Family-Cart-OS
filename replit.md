# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.

## Family Cart OS sync

The Family Cart OS mobile app keeps household state on the API server so it can
be shared across devices. Endpoints live under `/api`:

- `POST /auth/signup` — create a new household (code + member name + initial seed data) and get a session token.
- `POST /auth/login` — join an existing household by code + member name.
- `POST /auth/logout`, `GET /auth/me` — session helpers.
- `GET /households/:id` — full household document (auth required).
- `GET /households/:id/version` — cheap polling endpoint returning `{ version, updatedAt }`.
- `PUT /households/:id` — replace the full household document; bumps version. Last-write-wins.

Server-side storage is an in-memory map persisted to `artifacts/api-server/.data/households.json`.
The mobile `HouseholdContext` hydrates from server, debounces pushes (~600ms),
and polls every 3s for remote changes (skipping pulls while a local push is
pending so user edits aren't clobbered). AsyncStorage is now an offline cache,
not the source of truth.
