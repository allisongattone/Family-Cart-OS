import { strict as assert } from "node:assert";
import { test } from "node:test";

import { mergeHouseholdData as serverMerge } from "./merge.ts";
import { mergeHouseholdData as clientMerge } from "../../../mobile/lib/merge.ts";

type Doc = Record<string, unknown>;

function baseDoc(): Doc {
  return {
    id: "h1",
    name: "Household",
    inviteCode: "ABCD",
    weeklyBudget: 200,
    members: [{ id: "m1", name: "Alex", role: "manager" }],
    cart: [
      { id: "c1", name: "Milk", qty: 1, storeId: "s1" },
      { id: "c2", name: "Bread", qty: 1, storeId: "s1" },
      { id: "c3", name: "Eggs", qty: 12, storeId: "s1" },
    ],
    pantry: [{ id: "p1", name: "Salt", stock: 1 }],
    stores: [{ id: "s1", name: "Co-op" }],
    meals: [],
    plan: [],
    storeRuns: [],
    tasks: [],
    approvals: [],
    activity: [
      { id: "a0", at: "2026-04-18T10:00:00Z", actorId: "m1", kind: "edit", summary: "seed" },
    ],
  };
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

// ---------------------------------------------------------------------------
// Test 1: Two phones edit *different* records concurrently. Both edits stick.
// ---------------------------------------------------------------------------
test("concurrent edits to different records both survive merge", () => {
  const base = baseDoc();

  // Client A modifies cart item c1.
  const nextA = clone(base);
  (nextA.cart as Array<Doc>)[0]!.qty = 2;
  (nextA.cart as Array<Doc>)[0]!.name = "Milk (2%)";

  // Client B (same base) modifies cart item c2.
  const nextB = clone(base);
  (nextB.cart as Array<Doc>)[1]!.qty = 3;

  // Server applies A first against pristine current=base.
  const afterA = serverMerge(base, base, nextA);
  // Then B pushes with its own snapshot of base; current is now afterA.
  const afterB = serverMerge(afterA, base, nextB);

  const cart = afterB.cart as Array<Doc>;
  const c1 = cart.find((x) => x.id === "c1")!;
  const c2 = cart.find((x) => x.id === "c2")!;
  const c3 = cart.find((x) => x.id === "c3")!;
  assert.equal(c1.qty, 2, "client A's edit to c1 must survive");
  assert.equal(c1.name, "Milk (2%)");
  assert.equal(c2.qty, 3, "client B's edit to c2 must survive");
  assert.equal(c3.qty, 12, "untouched item c3 unchanged");
  assert.equal(cart.length, 3, "no items lost");
});

test("concurrent inserts from two clients both land", () => {
  const base = baseDoc();

  const nextA = clone(base);
  (nextA.tasks as Array<Doc>).push({ id: "t-a", title: "Pick up Alice", done: false });

  const nextB = clone(base);
  (nextB.tasks as Array<Doc>).push({ id: "t-b", title: "Buy stamps", done: false });

  const afterA = serverMerge(base, base, nextA);
  const afterB = serverMerge(afterA, base, nextB);

  const ids = (afterB.tasks as Array<Doc>).map((t) => t.id).sort();
  assert.deepEqual(ids, ["t-a", "t-b"]);
});

test("concurrent deletes from one client preserved when other client edits a different record", () => {
  const base = baseDoc();

  // Client A removes c3.
  const nextA = clone(base);
  nextA.cart = (nextA.cart as Array<Doc>).filter((c) => c.id !== "c3");

  // Client B edits c1.
  const nextB = clone(base);
  (nextB.cart as Array<Doc>)[0]!.qty = 7;

  const afterA = serverMerge(base, base, nextA);
  const afterB = serverMerge(afterA, base, nextB);

  const ids = (afterB.cart as Array<Doc>).map((c) => c.id).sort();
  assert.deepEqual(ids, ["c1", "c2"], "c3 stays deleted, c1+c2 still present");
  const c1 = (afterB.cart as Array<Doc>).find((c) => c.id === "c1")!;
  assert.equal(c1.qty, 7, "B's edit to c1 survived A's deletion of c3");
});

// ---------------------------------------------------------------------------
// Test 2: Same-record conflict resolves deterministically (last-writer-wins).
// ---------------------------------------------------------------------------
test("same-record conflict: last writer wins deterministically", () => {
  const base = baseDoc();

  const nextA = clone(base);
  (nextA.cart as Array<Doc>)[0]!.qty = 5;

  const nextB = clone(base);
  (nextB.cart as Array<Doc>)[0]!.qty = 9;

  // A pushes first.
  const afterA = serverMerge(base, base, nextA);
  assert.equal((afterA.cart as Array<Doc>)[0]!.qty, 5);

  // B pushes second with the same original base. B should win.
  const afterB = serverMerge(afterA, base, nextB);
  assert.equal(
    (afterB.cart as Array<Doc>)[0]!.qty,
    9,
    "the later push wins on the conflicted field",
  );

  // And the resolution is deterministic: replaying B's push again yields B.
  const afterB2 = serverMerge(afterB, base, nextB);
  assert.equal((afterB2.cart as Array<Doc>)[0]!.qty, 9);
});

test("same-scalar conflict: last writer wins", () => {
  const base = baseDoc();

  const nextA = clone(base);
  nextA.weeklyBudget = 250;

  const nextB = clone(base);
  nextB.weeklyBudget = 300;

  const afterA = serverMerge(base, base, nextA);
  const afterB = serverMerge(afterA, base, nextB);
  assert.equal(afterB.weeklyBudget, 300);
});

// ---------------------------------------------------------------------------
// Test 3: Client-side rebase when local edits arrive during in-flight push.
// ---------------------------------------------------------------------------
test("client rebases new local edits on top of server-merged response", () => {
  const base = baseDoc();

  // Snapshot the client sent to the server (it edited c1).
  const snapshot = clone(base);
  (snapshot.cart as Array<Doc>)[0]!.qty = 2;

  // Meanwhile, another device edited c2 and the server merged it in. The
  // server returns this `merged` document to our client.
  const merged = clone(snapshot);
  (merged.cart as Array<Doc>)[1]!.qty = 4;

  // While the push was in flight, the user kept editing locally — they
  // bumped c3 and added a new task.
  const localNow = clone(snapshot);
  (localNow.cart as Array<Doc>)[2]!.qty = 24;
  (localNow.tasks as Array<Doc>).push({
    id: "t-new",
    title: "Refill propane",
    done: false,
  });

  // Client-side rebase: current=merged (new server truth), base=snapshot
  // (what we last pushed), next=localNow (current local edits).
  const rebased = clientMerge<Doc>(merged, snapshot, localNow);

  const cart = rebased.cart as Array<Doc>;
  assert.equal(cart.find((c) => c.id === "c1")!.qty, 2, "our pushed edit survived");
  assert.equal(cart.find((c) => c.id === "c2")!.qty, 4, "remote concurrent edit survived");
  assert.equal(cart.find((c) => c.id === "c3")!.qty, 24, "in-flight local edit survived");
  const tasks = rebased.tasks as Array<Doc>;
  assert.ok(tasks.find((t) => t.id === "t-new"), "in-flight local insert survived");
});

test("client rebase: in-flight delete still applies after remote concurrent edit", () => {
  const base = baseDoc();

  // We pushed a snapshot identical to base.
  const snapshot = clone(base);

  // Server returned a merged doc that includes a remote edit to c2.
  const merged = clone(snapshot);
  (merged.cart as Array<Doc>)[1]!.qty = 99;

  // Locally, the user deleted c1 while the push was in flight.
  const localNow = clone(snapshot);
  localNow.cart = (localNow.cart as Array<Doc>).filter((c) => c.id !== "c1");

  const rebased = clientMerge<Doc>(merged, snapshot, localNow);
  const ids = (rebased.cart as Array<Doc>).map((c) => c.id).sort();
  assert.deepEqual(ids, ["c2", "c3"], "local delete of c1 still applied");
  assert.equal(
    (rebased.cart as Array<Doc>).find((c) => c.id === "c2")!.qty,
    99,
    "remote edit to c2 preserved after rebase",
  );
});

test("server merge ignores client edits to currentUserId-style scalars per device", () => {
  // Sanity: scalar 'currentUserId' from the client overrides server only when
  // the client actually changed it from base. This protects the per-device UI
  // selector from being clobbered by another device's push.
  const base = baseDoc();
  base.currentUserId = "m1";

  const current = clone(base);
  current.currentUserId = "m2"; // server reflects another device's choice

  const next = clone(base); // this client did NOT touch currentUserId

  const merged = serverMerge(current, base, next);
  assert.equal(
    merged.currentUserId,
    "m2",
    "untouched scalar from client must not overwrite server value",
  );
});
