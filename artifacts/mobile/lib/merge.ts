// Client-side mirror of the server's three-way merge. Used to rebase local
// state on top of merged data returned from the server when there are still
// pending local edits in flight.

type AnyRecord = { id: string; [k: string]: unknown };
type DataObj = Record<string, unknown>;

function asObj(v: unknown): DataObj {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as DataObj) : {};
}

function asArray(v: unknown): AnyRecord[] {
  return Array.isArray(v)
    ? (v as unknown[]).filter(
        (x): x is AnyRecord =>
          !!x &&
          typeof x === "object" &&
          typeof (x as AnyRecord).id === "string",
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

  for (const id of baseMap.keys()) {
    if (!nextMap.has(id)) currentMap.delete(id);
  }
  for (const [id, item] of nextMap) {
    const baseItem = baseMap.get(id);
    if (!baseItem || !deepEqual(baseItem, item)) {
      currentMap.set(id, item);
    }
  }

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
  return deepEqual(baseVal, nextVal) ? currentVal : nextVal;
}

export function mergeHouseholdData<T = unknown>(
  current: unknown,
  base: unknown,
  next: unknown,
): T {
  const c = asObj(current);
  const b = asObj(base);
  const n = asObj(next);

  const out: DataObj = { ...c };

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
  return out as T;
}
