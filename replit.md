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

## Product spec (PRD)

The canonical product description lives at **`docs/PRD.md`**. It covers the
problem, audience, goals/non-goals, role model, feature areas (each with
status: Shipped / In flight / Planned), architecture summary, and success
metrics.

**Living document — keep it current.** Whenever you ship, change, or remove a
feature (any merged project task, or any direct edit to behaviour, endpoints,
schema, roles, or stack), update `docs/PRD.md` before marking your work
complete. The full update protocol is at the bottom of that file under
"Maintenance protocol for future updates" — read and follow those steps
(update relevant feature sections, bump version, add a changelog row).

## Family Cart OS sync

The Family Cart OS mobile app keeps household state on the API server so it
can be shared across devices. Endpoints live under `/api`:

- `POST /household-auth/signup` — create a new household (household name,
  creator name, planned members, invite preferences) and get a session token
  + server-generated invite code.
- `POST /household-auth/login` — join an existing household by invite code +
  member name.
- `POST /household-auth/logout`, `GET /household-auth/me` — session helpers.
- `GET /households/:id` — full household document (auth required).
- `GET /households/:id/version?since=<n>&wait=<s>` — long-poll (≤25 s) that
  returns as soon as a newer version is committed.
- `PUT /households/:id` — accepts `{ data, base? }`. With `base`, the server
  three-way merges per-record collections; without `base`, last-write-wins.
  Bumps version and returns the merged document.
- `POST /households/:id/invites/:memberId/resend` — Owner/Co-admin only.

Server-side storage is Postgres via Drizzle (`households` and
`household_sessions` tables in `lib/db`). The mobile `HouseholdContext`
hydrates from the server, debounces pushes (~600 ms) sending the last-known
server snapshot as `base` for merge, and runs a continuous long-poll loop for
remote changes — falling back to a 3 s retry on network errors. AsyncStorage
is an offline read cache only.
