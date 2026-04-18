# Family Cart OS
## Product Requirements Document

**Version:** 1.0  
**Last updated:** 2026-04-18  
**Status:** Living document  
**Owner:** Product  
**Document type:** Linear-style product specification

> **Canonical source of truth**
> This PRD is the canonical description of Family Cart OS. It must be updated whenever a task is merged, a feature ships, a flow changes, or any system behavior materially changes.
>
> Before editing this file, read the full maintenance protocol at the end of this document.

---

## 1. Product summary

Family Cart OS is a household operating system for shared food, errands, and home logistics.

Most existing tools are built for one person pretending collaboration will somehow sort itself out. They do not model real household behavior: shared pantry state, delegated shopping, role-based permissions, approval flows, or multi-person coordination across devices.

Family Cart OS solves that. It gives one household a shared, real-time system for pantry tracking, meal planning, shopping lists, store runs, and household requests, with roles that match how families actually work.

---

## 2. Problem

Households constantly manage shared logistics:

- what is in the pantry
- what needs to be restocked
- what meals are planned
- who is shopping
- who is allowed to approve purchases
- who can request but not commit changes

Current solutions fail in predictable ways:

- **Shared notes apps** are unstructured and easy to overwrite
- **Paper lists** do not sync and disappear
- **Basic grocery apps** assume a single shopper and a flat permissions model
- **Group chats** turn one person into the household bottleneck

The result is friction: duplicate purchases, missed staples, stale plans, unclear responsibility, and repeated coordination overhead.

---

## 3. Target audience

### Primary
Multi-adult households, including couples, roommates, multi-generational homes, and mixed-responsibility families where one or two adults coordinate and others contribute.

### Secondary
Single-household managers who want pantry, cart, meal, and budget control now, with the option to add other members later.

### Tertiary
Teens and children in the same household who need visibility and lightweight participation without unrestricted spending or editing power.

---

## 4. Goals

1. **Shared household state across devices**  
   One household, multiple phones, no lost edits.

2. **Role-based access that reflects real family dynamics**  
   Support Owner, Co-admin, Adult, Teen, and Child behavior cleanly.

3. **Fast sync**  
   Committed updates should feel real time, with a target of 1 second or less on healthy connections.

4. **Real onboarding**  
   New households must start with real user data, not fake seed content.

5. **Owner control**  
   Owners must be able to invite, remove, promote, demote, and transfer control safely.

---

## 5. Non-goals

Family Cart OS is **not** intended to be:

- a general-purpose group to-do app
- a grocery ordering or store checkout platform
- a recipe content marketplace
- a nutrition tracking product beyond lightweight meal tags
- a general event calendar for non-household scheduling
- a multi-household switching product within one active session

---

## 6. Competitive landscape

| Alternative | Current user behavior | Weakness Family Cart OS exploits |
| --- | --- | --- |
| Shared notes apps (Apple Notes, Google Keep) | Free-text shared lists | No structure, no roles, no pantry model, high edit collision risk |
| AnyList / Out of Milk / OurGroceries | Shared grocery checklists | List-only model, weak household permissions, no pantry or meal planning layer |
| Cozi / FamilyWall | Family planner with list features | Calendar-first, weaker pantry state, limited record-level collaboration |
| Paper list on the fridge | Add items when noticed | No off-site visibility, no sync, no cost tracking, easy to lose |
| Group chat or text thread | Requests routed through one person | Manager bottleneck, poor memory, no durable system state |

---

## 7. Tech stack snapshot

- **Monorepo:** pnpm workspaces, TypeScript 5.9, Node 24
- **Mobile app (`artifacts/mobile`):**
  - Expo
  - React Native
  - Expo Router
  - Inter fonts
  - AsyncStorage for offline read cache
  - Replit Auth as the device-level gate
- **API (`artifacts/api-server`):**
  - Express 5
  - Drizzle ORM
  - Postgres
  - Zod (`zod/v4`)
  - pino logging
  - esbuild bundling
- **Mockup sandbox (`artifacts/mockup-sandbox`):**
  - Vite-based preview surface
- **Shared libraries:**
  - `lib/db` for Drizzle schema
  - `lib/api-spec` for OpenAPI to Orval-generated client
- **Email delivery:**
  - AgentMail
  - `SENDGRID_API_KEY` and `RESEND_API_KEY` supported as alternate providers

---

## 8. Roles and permissions

### Role mapping

| User-facing role | Internal role | Default capabilities |
| --- | --- | --- |
| Owner | `manager` | Full control, including budget, members, permissions, and ownership transfer |
| Co-admin | `co_manager` | Full household management except removing or replacing the Owner |
| Adult | `adult_helper` | Submit requests and vote; pantry, cart, and plan edits only when granted |
| Teen | `limited_member` | Submit requests and vote |
| Child | `child_requester` | Submit requests only |

### Hard rules

- The **first creator of a household is always the Owner**
- The Owner role is **not editable during setup**
- Members under age 13 are **forced to Child**
- Age-based Child assignment disables the role selector and explains why
- Each household must have **exactly one Owner**
- The server rejects any mutation that violates the single-Owner invariant
- Owners may grant additional per-member capabilities beyond the base role

---

## 9. Feature areas

Feature status values:

- `Shipped`
- `In flight`
- `Planned`
- `Idea`
- `Removed`

---

### 9.1 Real household creation — `Shipped`

#### Job stories
- As a household creator, I want to enter my real household name and member names so the app reflects my actual family from day one.
- As an Owner, I want to define household members during setup, including age, role, and optional email, so I can invite people immediately or later.

#### Acceptance criteria
- Create-household flow includes:
  1. household name
  2. creator name
  3. fixed role badge showing **Owner of household**
  4. numeric field for **How many members live here?**
  5. **Invite others now?** toggle
- Each additional member supports:
  - name
  - age
  - role/access (Co-admin, Adult, Teen)
  - invite now with email or invite later
- Members under 13 are automatically set to Child
- Submission creates:
  - one real household
  - one Owner member record
  - planned member records
  - pending invite records
- Success screen shows a server-generated invite code with copy action
- Invite code is independent from household name
- No demo seed data appears in newly created households

---

### 9.2 Household persistence in Postgres — `Shipped`

#### Acceptance criteria
- Household and session data persist in Postgres through Drizzle
- Core persistence uses `households` and `household_sessions`
- Data survives API restarts and redeploys
- Unique invite code conflicts return a clean `household_exists` error

---

### 9.3 Realtime sync via long-poll — `Shipped`

#### Acceptance criteria
- `GET /households/:id/version?since=<n>&wait=<s>` long-polls for up to 25 seconds
- Endpoint returns immediately when a newer version is committed
- Mobile `HouseholdContext` maintains a continuous long-poll loop
- On version change, client fetches a full updated snapshot
- Network failures fall back to a 3-second retry
- Target latency for committed change to cross-device update is 1 second or less on healthy connections

---

### 9.4 Per-record three-way merge — `Shipped`

#### Acceptance criteria
- Every client `PUT` includes `{ data, base }`
- Server performs three-way merge on ID-keyed collections inside a single Drizzle transaction
- Supported merged collections include:
  - members
  - stores
  - pantry
  - cart
  - meals
  - plan
  - storeRuns
  - tasks
  - approvals
- Concurrent edits to different records both persist
- Concurrent edits to the same record resolve deterministically to last writer
- Activity log merges by ID and is capped at 200 entries, newest first
- `PUT` response returns the merged document so the client can rebase in-flight edits

---

### 9.5 Owner and Co-admin management — `Shipped`

#### Acceptance criteria
- Family screen includes an **Owner controls** section visible only to the current Owner
- Owner can promote or demote eligible adults to Co-admin
- Owner can transfer ownership to another adult
- Transfer flow explains:
  - target becomes Owner
  - current Owner becomes Co-admin
- Edit-member modal hides Manager from the general role picker
- Owner role is locked in member edit UI
- Every transfer writes an activity entry of type `role_change`

---

### 9.6 Invite delivery — `Shipped`

#### Acceptance criteria
- Members marked **invite now** with valid emails receive real invite emails
- Invite email includes:
  - household name
  - inviter name
  - invite code
- Delivery state writes back to the member record:
  - `inviteSentAt`
  - `inviteLastError`
- Family screen displays per-member invite state:
  - Invite sent
  - Pending
  - Invite failed
- Owners and Co-admins can resend invite emails
- Resend updates delivery timestamps and error state

---

### 9.7 Deep-link invite emails — `In flight`

#### Job story
- As an invited member, I want to tap a link in the invite email and land directly in the join flow with the code prefilled.

#### Acceptance criteria
- Invite emails contain a Universal Link or App Link
- Cold launch from invite link opens the app directly to the join screen
- Invite code is prefilled automatically
- Web fallback displays the invite code in plain text for users without the app

---

### 9.8 Pantry, cart, meal plan, and store runs — `Shipped`

#### Job stories
- As a household member, I want to mark pantry items low when I notice them so restocking becomes visible immediately.
- As a planner, I want meal suggestions based on available ingredients and dietary constraints.
- As a shopper, I want store-specific shopping views with cost rollups.

#### Acceptance criteria
- Pantry items support:
  - stock
  - capacity
  - low threshold
  - recurring or staple state
  - preferred store
  - expiry
  - restock log
- Cart items support:
  - priority (`must`, `nice`, `later`)
  - status (`pending`, `approved`, `purchased`)
  - source (`manual`, `plan`, `staple`, `request`)
  - store
  - estimated price
- Meal plan generator in `data/planner.ts` creates a 7-day plan using:
  - meal library
  - pantry availability
  - per-member dietary tags
- Store runs support store assignment, assignee, and status
- All collections sync through the per-record merge system

---

### 9.9 Approvals and requests — `Shipped`

#### Acceptance criteria
- Children and teens can submit cart item requests
- Owners and Co-admins can approve or deny requests
- Adults with `approve_requests` capability can also approve or deny
- Approval actions support an optional note
- Approval objects include a vote log
- Approval and denial actions write activity entries

---

### 9.10 Budget editor and store-trip planner — `Planned` (Task #13)

#### Job story
- As a household manager, I want to edit the budget and map cart items to store trips so I can keep spending within target.

---

### 9.11 Heads-up notifications — `Planned` (Task #14)

#### Job story
- As an active user, I want lightweight in-app change notifications when another household member updates the plan or cart while I am using the app.

---

### 9.12 Two-phone collaboration test — `Planned` (Task #15)

#### Scope
Automated end-to-end validation that two simulated devices can edit concurrently without losing data, codifying the merge guarantees defined in section 9.4.

---

### 9.13 Owner self-removal and sign-out warning — `Planned` (Task #16)

#### Scope
Prevent or warn the sole Owner before they remove themselves or sign out without transferring ownership first.

---

### 9.14 Live demotion message — `Planned` (Task #17)

#### Scope
When a user is demoted in real time, their device should show a clear explanation of what changed and which permissions were removed.

---

### 9.15 One-tap join from email — `Planned` (Task #18)

#### Scope
Extend deep-link invite flow so the invitee can complete join flow from the email path without retyping the code.

---

### 9.16 Re-invite flow — `Planned` (Task #19)

#### Scope
Allow the Owner to send a fresh invite for the same pending member using a new email if the original invite was missed or expired.

---

## 10. Architecture summary

```text
┌─────────────────────────────────────────────────────────────┐
│ Mobile (Expo)                                               │
│  HouseholdContext  ──long-poll──▶ /households/:id/version   │
│        │                                                    │
│        ├── PUT /households/:id (data + base)                │
│        └── AsyncStorage cache (offline read fallback)       │
└──────────────────────┬──────────────────────────────────────┘
                       │
┌──────────────────────▼──────────────────────────────────────┐
│ API server (Express)                                        │
│  /household-auth/*    create, login, logout, me             │
│  /households/*        get, version, put (merge)             │
│  /households/.../invites/.../resend                         │
│  email.ts             AgentMail / SendGrid / Resend         │
│  merge.ts             per-record three-way merge            │
│  store.ts             Drizzle access + EventEmitter         │
└──────────────────────┬──────────────────────────────────────┘
                       │
┌──────────────────────▼──────────────────────────────────────┐
│ Postgres (Drizzle)                                          │
│  households (id, code, jsonb data, version, ts)             │
│  household_sessions (token, household_id, member_id, ts)    │
└─────────────────────────────────────────────────────────────┘
```

---

## 11. Success metrics

| Metric | Target | Measurement |
| --- | --- | --- |
| Device A edit to Device B visibility | ≤ 1s p50, ≤ 3s p95 | Long-poll latency probes |
| Lost edits per 1,000 concurrent writes | 0 | Collaboration test coverage |
| Invite email delivery rate | ≥ 95% accepted | Provider send result |
| Onboarding completion rate | ≥ 80% | Funnel from create start to success |
| Owner-loss incidents | 0 | Server-side single-Owner invariant |

---

## 12. Open questions

- Push notifications for heads-up behavior are out of scope until in-app notifications are designed
- Multi-household switching remains a non-goal unless user demand changes materially
- Offline write queueing is not yet supported
- AsyncStorage currently functions as a read cache, not a write-replay system

---

## 13. Maintenance protocol for future updates

This PRD must stay aligned with shipped behavior.

Whenever a task is merged or a feature changes, complete the following before considering the work finished:

### 13.1 Update feature areas
- Add a new subsection in section 9 for every newly shipped feature
- Update acceptance criteria for any changed feature
- Change status where appropriate:
  - `Planned` → `In flight`
  - `In flight` → `Shipped`
- If a feature is removed, mark it `Removed` and include a brief reason

### 13.2 Update architecture
Revise section 10 if any of the following changed:

- endpoints
- services
- tables
- event flow
- major libraries

### 13.3 Update tech stack
Revise section 7 if a runtime, dependency, or major infrastructure component was added, removed, or replaced.

### 13.4 Update roles and permissions
Revise section 8 if the capability model, role mapping, or permission enforcement changed.

### 13.5 Update metrics
Revise section 11 if a target changes or a new measurable KPI is added.

### 13.6 Update open questions
Revise section 12 to remove resolved unknowns and add newly surfaced ones.

### 13.7 Versioning rules
- Increment **minor** version for shipped feature changes  
  Example: `1.0` → `1.1`
- Increment **patch** version for documentation-only corrections  
  Example: `1.1` → `1.1.1`
- Increment **major** version for structural rewrites  
  Example: `1.x` → `2.0`

Also update `Last updated` to the current date.

### 13.8 Keep the document lean
This is a living spec, not a mausoleum for old paragraphs. Keep each feature section compact and current. Trim obsolete detail instead of stacking more sludge on top.

---

## 14. Changelog

| Version | Date | Author | Summary |
| --- | --- | --- | --- |
| 1.0 | 2026-04-18 | Replit Agent | Initial PRD covering Tasks #5-#11 as shipped and Tasks #12-#19 as in flight or planned |
