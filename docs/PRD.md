# Family Cart OS — Product Requirements Document

---
Version: 1.0
Last updated: 2026-04-18
Status: Living
Owner: Product (you)
Format: Linear-style project spec, kept as a living document.
---

> **Maintenance protocol (read first if you're an agent updating this file).**
> This PRD is the canonical product description for Family Cart OS. It must be
> updated **every time a project task is merged** (or any feature/flow ships).
> The full update protocol lives at the bottom of this file under
> "Maintenance protocol for future updates" — read it before editing.

---

## 1. Problem

Households run on shared logistics — what's in the pantry, what to cook,
what to buy, who's running which errand — but every existing tool optimises
for one person. Shared notes apps lose context, paper lists don't sync,
and grocery apps assume a single shopper. Families end up double-buying,
forgetting staples, arguing about whose turn it is, and asking "did anyone
take chicken out of the freezer?" five times a week.

Family Cart OS is the shared operating system for a household's food and
errands. One household, every phone, real-time pantry / meal plan / cart /
errand list, with permissions that fit how families actually divide labour
(one or two managing adults, other adults helping, teens with light access,
kids who can request but not commit).

## 2. Audience

- **Primary**: Multi-adult households (couples, roommate-style families,
  multi-generational homes) where 1–2 adults coordinate the household and
  others contribute.
- **Secondary**: Single managers who want pantry/meal/budget tracking and
  plan to add family members later.
- **Tertiary**: Teens and kids inside the same household who need to request
  items or check what's planned without being able to overspend.

## 3. Goals & non-goals

### Goals
1. One household, multiple devices, no lost edits.
2. Roles map to real family dynamics: Owner, Co-admin, Adult, Teen, Child.
3. Realtime-feeling sync across phones (≤1 s for committed changes).
4. Real onboarding — no demo data leaking into freshly created households.
5. Owners stay in control of access (invite, transfer, demote, remove).

### Non-goals
- A general-purpose group todo app.
- A grocery-store integration / online ordering layer (out of scope today;
  the cart is a shopping list with cost estimates, not a checkout).
- Recipe content library / nutrition tracking beyond simple meal tags.
- Calendar/scheduling for non-household events.
- Multi-household switching for one user (one household per session).

## 4. Alternatives & competitive landscape

| Alternative                                | How users solve this today              | Key weakness we exploit                                                |
| ------------------------------------------ | --------------------------------------- | ---------------------------------------------------------------------- |
| Shared notes apps (Apple Notes, Keep)      | Free-text shared list                   | No structure, no roles, edits clobber each other, no pantry/meal model |
| AnyList / Out of Milk / OurGroceries       | Shared grocery list with categories     | List-only — no pantry stock, no meal plan, no roles, no household concept |
| Cozi / FamilyWall                          | Family planner with calendar + list     | Calendar-first; weak pantry tracking; no per-record realtime merge     |
| Paper list on the fridge                   | Whoever sees it adds to it              | Off-site shoppers can't see it; no cost rollup; lost when discarded    |
| "Just text the manager"                    | Requests routed verbally or in chat     | Manager becomes the bottleneck; nothing is recorded                    |

## 5. Tech stack snapshot

- **Monorepo**: pnpm workspaces, TypeScript 5.9, Node 24.
- **Mobile app** (`artifacts/mobile`): Expo / React Native, Expo Router, Inter
  fonts, AsyncStorage as offline cache, Replit Auth as the device-level gate.
- **API** (`artifacts/api-server`): Express 5, Drizzle ORM, Postgres,
  Zod (`zod/v4`), pino logging, esbuild bundle.
- **Mockup sandbox** (`artifacts/mockup-sandbox`): Vite-based design surface
  for canvas previews.
- **Shared libs**: `lib/db` (Drizzle schema), `lib/api-spec` (OpenAPI →
  Orval-generated client).
- **Email**: AgentMail integration for invite delivery
  (`SENDGRID_API_KEY` / `RESEND_API_KEY` also accepted as alternates).

## 6. Roles & permissions model

User-facing roles in the app, with the internal role each maps to:

| User-facing label | Internal role      | Defaults                                                            |
| ----------------- | ------------------ | ------------------------------------------------------------------- |
| Owner             | `manager`          | Everything, including budget, members, role transfer                |
| Co-admin          | `co_manager`       | Everything except removing the Owner / transferring ownership       |
| Adult             | `adult_helper`     | Submit requests + vote; pantry/cart/plan edits only if Owner grants |
| Teen              | `limited_member`   | Submit requests + vote                                              |
| Child             | `child_requester`  | Submit requests only (no votes, no edits)                           |

Hard rules:
- The **first creator of a household is always Owner** and that field is not
  editable in setup. Ownership can be transferred later.
- **Members under 13 are forced to Child** at create time and the role
  selector is disabled with an explanation.
- **Exactly one Owner per household.** The server rejects PUTs that violate
  the single-Owner invariant.
- Owners can grant per-member extra capabilities on top of their role
  (e.g. promoting an Adult to also approve requests).

## 7. Feature areas

Each feature area below has its own job stories, acceptance criteria, and
status. Status uses: `Shipped` · `In flight` · `Planned` · `Idea`.

### 7.1 Real household creation — `Shipped`

**Job stories**
- When I'm setting up the app for my family, I want to enter our real names
  and household name (not pick from a fake demo roster), so the app feels
  like ours from day one.
- When I add other family members at setup, I want to capture name, age,
  role/access, and an optional email so I can invite them now or later.

**Acceptance**
- Create-household form has, in order: household name → your name → role
  badge fixed to "Owner of household" → numeric "How many members live
  here?" (incl. creator) → "Invite others now?" toggle.
- Per additional member: name, age, role/access (Co-admin / Adult / Teen),
  invite-now (with email) or invite-later. Age < 13 locks role to Child.
- Submission creates a real household with one Owner record, planned member
  records, and pending invite records.
- Owner sees the server-generated invite code on the success screen with a
  copy button; the code is independent from the household name.
- No demo seed data (Diana / Troy / Marcus / Riley / Aiden) appears in
  freshly created households.

### 7.2 Household persistence in Postgres — `Shipped`

**Acceptance**
- Households and sessions persist in Postgres via Drizzle (`households`
  and `household_sessions` tables).
- Data survives api-server restarts and redeploys.
- Unique-code conflicts surface as a clean `household_exists` error.

### 7.3 Realtime sync (long-poll) — `Shipped`

**Acceptance**
- `GET /households/:id/version?since=<n>&wait=<s>` long-polls (≤ 25 s) and
  returns as soon as a newer version is committed.
- Mobile `HouseholdContext` runs a continuous long-poll loop and pulls the
  full snapshot whenever a newer version arrives. Network failure falls
  back to a 3 s retry.
- End-to-end committed change → other-device update target ≤ 1 s on a
  healthy connection.

### 7.4 Per-record three-way merge — `Shipped`

**Acceptance**
- Every client PUT sends `{ data, base }`. Server three-way merges id-keyed
  collections (members, stores, pantry, cart, meals, plan, storeRuns,
  tasks, approvals) inside a single Drizzle transaction.
- Two phones editing **different** records both keep their edits.
- Two phones editing the **same** record resolve to the last writer
  deterministically.
- Activity log unions by id and is capped at 200 entries, newest first.
- The PUT response includes the merged document so the client can rebase
  in-flight edits.

### 7.5 Owner / Co-admin management — `Shipped`

**Acceptance**
- Family screen shows an "Owner controls" section visible only to the
  current Owner.
- Owner can promote/demote any adult to Co-admin (single tap toggle).
- Owner can transfer ownership to another adult; confirmation modal
  explains: target becomes Owner, current Owner becomes Co-admin.
- Edit-member modal hides the Manager option from the role picker and
  locks the Owner's role.
- An activity entry of kind `role_change` is written for each transfer.

### 7.6 Invite delivery (AgentMail) — `Shipped`

**Acceptance**
- Members marked "invite now" with a valid email get a real invite email
  with the household name, inviter's name, and the invite code.
- `inviteSentAt` and `inviteLastError` are written back onto the member.
- Family screen shows a per-member badge: "Invite sent" / "Pending" /
  "Invite failed".
- Owners and Co-admins see a "Resend invite email" button per member.
- Resend re-runs the same delivery and updates timestamps/error.

### 7.7 Deep-link invite emails — `In flight`

**Job story**
- When I receive a Family Cart OS invite email, I want to tap one button
  and land in the join screen with the code prefilled, so I don't have to
  copy-paste anything.

**Acceptance (in progress)**
- Invite emails contain a Universal/App Link that opens the mobile app.
- Cold-launching the app from the link routes straight to the join
  screen with the invite code prefilled.
- Web fallback shows the code in plain text for users without the app.

### 7.8 Pantry, cart, meal plan, store runs — `Shipped` (existing)

**Job stories**
- When I'm pulling something out of the freezer, I want to mark it low so
  the family knows to restock without me texting anyone.
- When I'm planning the week, I want auto-generated meals from what we
  already have, so dinners stop being a daily emergency.
- When I'm at the store, I want one screen showing what to buy here vs.
  another store, with running cost.

**Acceptance (existing behaviour, retained)**
- Pantry items track stock, capacity, low threshold, recurring/staple,
  preferred store, expiry, restock log.
- Cart items have priority (must / nice / later), status (pending /
  approved / purchased), source (manual / plan / staple / request),
  store, and estimated price.
- Meal plan generator (`data/planner.ts`) builds a 7-day plan from the
  meal library, respecting per-member dietary tags and pantry availability.
- Store runs are scheduled per store with assignee + status.
- All collections sync via the per-record merge from §7.4.

### 7.9 Approvals & requests — `Shipped` (existing)

**Acceptance (existing behaviour, retained)**
- Children/teens can submit requests for cart items.
- Owners and Co-admins (or Adults granted `approve_requests`) can
  approve/deny with an optional note.
- Approvals carry a vote log so families can see who supported what.
- Approval/denial writes an activity entry.

### 7.10 Budget editor & store-trip planner — `Planned` (Task #13)

**Job story**
- When I'm planning the week's spend, I want to set/edit the household
  budget and see how the cart maps to specific store trips so I can keep
  totals under target.

### 7.11 "Heads up" notifications — `Planned` (Task #14)

**Job story**
- When another family member changes the plan or the cart while I'm
  using the app, I want a small, non-intrusive heads-up so I don't miss
  the change.

### 7.12 Two-phone collaboration test — `Planned` (Task #15)

Automated end-to-end test that two simulated phones editing concurrently
never lose data, codifying the §7.4 invariants.

### 7.13 Owner self-removal / sign-out warning — `Planned` (Task #16)

Block (or warn) the only Owner from removing themselves or signing out
without first transferring ownership.

### 7.14 Live demotion message — `Planned` (Task #17)

When a member's role is changed live (e.g. demoted from Co-admin), show
a clear message on their device explaining what changed and what they
can no longer do.

### 7.15 One-tap join from email — `Planned` (Task #18)

Companion to §7.7: invitee taps the email link and the join is completed
without re-typing the invite code.

### 7.16 Re-invite flow — `Planned` (Task #19)

Owner can send a fresh invite (new email, same pending member) if the
first one was missed or expired.

## 8. Architecture summary

```
┌─────────────────────────────────────────────────────────────┐
│ Mobile (Expo)                                               │
│  HouseholdContext  ──long-poll──▶ /households/:id/version   │
│        │                                                    │
│        ├── PUT /households/:id (data + base)                │
│        └── AsyncStorage cache (offline fallback only)       │
└──────────────────────┬──────────────────────────────────────┘
                       │
┌──────────────────────▼──────────────────────────────────────┐
│ API server (Express)                                        │
│  /household-auth/*    create, login, logout, me             │
│  /households/*        get, version (long-poll), put (merge) │
│  /households/.../invites/.../resend                         │
│  email.ts             AgentMail / SendGrid / Resend         │
│  merge.ts             three-way per-record merge            │
│  store.ts             Drizzle access + EventEmitter         │
└──────────────────────┬──────────────────────────────────────┘
                       │
┌──────────────────────▼──────────────────────────────────────┐
│ Postgres (Drizzle)                                          │
│  households (id, code, jsonb data, version, ts)             │
│  household_sessions (token, household_id, member_id, ts)    │
└─────────────────────────────────────────────────────────────┘
```

## 9. Success metrics

| Metric                                     | Target                | How measured                        |
| ------------------------------------------ | --------------------- | ----------------------------------- |
| Time from edit on device A → device B      | ≤ 1 s p50, ≤ 3 s p95  | Long-poll latency probes            |
| Lost edits per 1k concurrent writes        | 0                     | §7.12 collaboration test            |
| Invite email delivery rate                 | ≥ 95 % accepted       | AgentMail send result               |
| Onboarding completion (start → household)  | ≥ 80 %                | Funnel: open create → success screen|
| Owner-loss incidents (no Owner in HH)      | 0                     | Server-side single-Owner invariant  |

## 10. Open questions

- Push notifications (APNs/FCM) for "heads up" — out of scope until §7.11
  is designed; relying on long-poll for now.
- Multi-household switching — explicitly non-goal; revisit if users ask.
- Offline-first writes (queue while offline, replay on reconnect) — not
  yet supported; AsyncStorage is read-cache only today.

---

## Maintenance protocol for future updates

**This file must be kept in sync with what actually ships.** Every time a
project task is merged (or you implement / change a feature in any way), do
the following before marking your work complete:

1. **Update §7 (Feature areas).**
   - If the change ships a brand-new feature, add a new subsection
     (`### 7.N <Title> — Shipped`) with job stories and acceptance criteria
     drawn from the merged task description.
   - If the change extends or modifies an existing feature, edit that
     subsection's acceptance criteria and bump the status if it changed
     (e.g. `Planned` → `In flight` → `Shipped`).
   - If the change removes a feature, mark the subsection `Removed` and
     keep a one-line note explaining when and why.

2. **Update §8 (Architecture summary)** if endpoints, tables, services,
   or major libraries changed.

3. **Update §5 (Tech stack snapshot)** if a dependency / runtime / major
   library was added or removed.

4. **Update §6 (Roles & permissions)** if the role model or capability
   matrix changed.

5. **Update §9 (Success metrics)** if any target moved or a new metric is
   now measurable.

6. **Update §10 (Open questions)** — resolve anything the merged work
   answered, add any new ones it surfaced.

7. **Bump the version + add a changelog row.** Increment the minor version
   (`1.0` → `1.1`) for a feature change, the patch (`1.1` → `1.1.1`) for a
   docs-only correction, and the major (`1.x` → `2.0`) for a structural
   rewrite. Set `Last updated` to today.

8. **Keep it short.** This is a living spec, not a textbook. Each
   subsection should fit on one screen. Prefer trimming over appending.

### Changelog

| Version | Date       | Author        | Change summary                                                                 |
| ------- | ---------- | ------------- | ------------------------------------------------------------------------------ |
| 1.0     | 2026-04-18 | Replit Agent  | Initial PRD covering Tasks #5–#11 (shipped) and #12–#19 (in flight / planned). |
