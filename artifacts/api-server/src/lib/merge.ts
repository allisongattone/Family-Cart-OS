// Three-way merge for household documents.
//
// Given the household state the client last saw from the server (`base`), the
// client's new state (`next`), and the household state currently on the server
// (`current`), produce a merged document that:
//   - keeps concurrent edits to *different* records from both sides,
//   - resolves concurrent edits to the *same* record by last-writer-wins
//     (the side whose record content the client just sent always wins for
//     records it actually touched),
//   - applies the client's deletions and insertions to id-keyed collections.

type AnyRecord = { id: string; [k: string]: unknown };
type DataObj = Record<string, unknown>;

function asObj(v: unknown): DataObj {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as DataObj) : {};
}

function asArray(v: unknown): AnyRecord[] {
  return Array.isArray(v)
    ? (v as unknown[]).filter(
        (x): x is AnyRecord =>
          !!x && typeof x === "object" && typeof (x as AnyRecord).id === "string",
      )
    : [];
}

const ID_ARRAY_FIELDS = [
  "members",
  "stores",
  "pantry",
  "cart",
  "meals",
  "plan",
  "storeRuns",
  "tasks",
  "approvals",
] as const;

const SCALAR_FIELDS = [
  "name",
  "inviteCode",
  "weeklyBudget",
  "currentUserId",
] as const;

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function mergeArrayById(
  current: AnyRecord[],
  base: AnyRecord[],
  next: AnyRecord[],
): AnyRecord[] {
  const baseMap = new Map(base.map((x) => [x.id, x] as const));
  const nextMap = new Map(next.map((x) => [x.id, x] as const));
  const currentMap = new Map(current.map((x) => [x.id, x] as const));

  // Removals the client made (present in base but not in next).
  for (const id of baseMap.keys()) {
    if (!nextMap.has(id)) currentMap.delete(id);
  }
  // Adds & updates the client made (present in next, missing or different
  // from base). These overwrite whatever the server has.
  for (const [id, item] of nextMap) {
    const baseItem = baseMap.get(id);
    if (!baseItem || !deepEqual(baseItem, item)) {
      currentMap.set(id, item);
    }
  }

  // Output: prefer the client's ordering for items it knows about, then
  // append any items only the server knows about, preserving server order.
  const seen = new Set<string>();
  const out: AnyRecord[] = [];
  for (const item of next) {
    const r = currentMap.get(item.id);
    if (r && !seen.has(item.id)) {
      out.push(r);
      seen.add(item.id);
    }
  }
  for (const item of current) {
    if (!seen.has(item.id) && currentMap.has(item.id)) {
      out.push(currentMap.get(item.id)!);
      seen.add(item.id);
    }
  }
  return out;
}

function mergeActivity(
  current: AnyRecord[],
  base: AnyRecord[],
  next: AnyRecord[],
): AnyRecord[] {
  // Activity is an append-only log capped at 200 entries. Union by id so
  // entries from either side are preserved, then sort by `at` descending.
  const baseIds = new Set(base.map((x) => x.id));
  const out = new Map<string, AnyRecord>();
  for (const e of current) out.set(e.id, e);
  for (const e of next) {
    if (!baseIds.has(e.id) || out.has(e.id)) out.set(e.id, e);
  }
  return Array.from(out.values())
    .sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")))
    .slice(0, 200);
}

function mergeScalar(
  currentVal: unknown,
  baseVal: unknown,
  nextVal: unknown,
): unknown {
  // If the client changed this scalar (next != base), take the client's value.
  // Otherwise, leave whatever the server currently has.
  return deepEqual(baseVal, nextVal) ? currentVal : nextVal;
}

export function mergeHouseholdData(
  current: unknown,
  base: unknown,
  next: unknown,
): DataObj {
  const c = asObj(current);
  const b = asObj(base);
  const n = asObj(next);

  const out: DataObj = { ...c };

  // `id` is immutable.
  if ("id" in c) out.id = c.id;
  else if ("id" in n) out.id = n.id;

  for (const f of SCALAR_FIELDS) {
    out[f] = mergeScalar(c[f], b[f], n[f]);
  }
  for (const f of ID_ARRAY_FIELDS) {
    out[f] = mergeArrayById(asArray(c[f]), asArray(b[f]), asArray(n[f]));
  }
  out.activity = mergeActivity(
    asArray(c.activity),
    asArray(b.activity),
    asArray(n.activity),
  );

  // Forward any other unknown fields the client touched, in case the schema
  // grows in the future. (Avoid clobbering server-only fields the client
  // doesn't even know about.)
  const known = new Set<string>([
    "id",
    "activity",
    ...SCALAR_FIELDS,
    ...ID_ARRAY_FIELDS,
  ]);
  for (const k of Object.keys(n)) {
    if (known.has(k)) continue;
    if (!(k in b) || !deepEqual(b[k], n[k])) {
      out[k] = n[k];
    }
  }
  return out;
}
