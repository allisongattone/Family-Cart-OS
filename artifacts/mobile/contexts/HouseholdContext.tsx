import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { seedHousehold } from "@/data/seed";
import { generatePlan } from "@/data/planner";
import { memberCan, type Capability } from "@/data/permissions";
import type {
  Approval,
  CartItem,
  Household,
  Member,
  PantryItem,
  PlannedMeal,
  StoreRun,
  Task,
} from "@/data/types";

const STORAGE_KEY = "fco.household.v3";

const newId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

type Ctx = {
  household: Household;
  ready: boolean;
  currentUser: Member;
  setCurrentUser: (id: string) => void;
  resetDemo: () => void;

  // permissions
  canDo: (cap: Capability) => boolean;

  setBudget: (n: number) => void;

  // pantry
  upsertPantryItem: (item: PantryItem) => void;
  removePantryItem: (id: string) => void;
  archivePantryItem: (id: string) => void;
  unarchivePantryItem: (id: string) => void;
  adjustStock: (id: string, delta: number) => void;
  setStock: (id: string, stock: number) => void;
  toggleStaple: (id: string) => void;
  toggleAutoAdd: (id: string) => void;

  // cart
  addCartItem: (item: Partial<CartItem> & { name: string; storeId: string }) => void;
  updateCartItem: (id: string, patch: Partial<CartItem>) => void;
  removeCartItem: (id: string) => void;
  syncCartFromPantryAndPlan: () => void;

  // plan
  regeneratePlan: (effort?: "low" | "medium" | "high") => void;
  togglePinMeal: (id: string) => void;
  swapMealAt: (day: number, slot: PlannedMeal["slot"]) => void;
  removeMealAt: (day: number, slot: PlannedMeal["slot"]) => void;

  // tasks
  toggleTask: (id: string) => void;
  addTask: (t: Omit<Task, "id" | "done">) => void;

  // store runs
  addStoreRun: (s: Omit<StoreRun, "id" | "status">) => void;
  updateStoreRun: (id: string, patch: Partial<StoreRun>) => void;

  // members
  upsertMember: (m: Member) => void;
  removeMember: (id: string) => void;

  // approvals
  submitRequest: (a: Omit<Approval, "id" | "requestedAt" | "status">) => void;
  decideApproval: (
    id: string,
    decision: "approved" | "denied",
    note?: string,
  ) => void;
  castVote: (approvalId: string, vote: "up" | "down") => void;

  // capability grants
  grantCapability: (memberId: string, cap: Capability) => void;
  revokeCapability: (memberId: string, cap: Capability) => void;
};

const HouseholdContext = createContext<Ctx | null>(null);

export const HouseholdProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [household, setHousehold] = useState<Household>(() => seedHousehold());
  const [ready, setReady] = useState(false);

  // Load from storage
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw && mounted) {
          const parsed = JSON.parse(raw) as Household;
          setHousehold(parsed);
        }
      } catch {
        // ignore
      } finally {
        if (mounted) setReady(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Persist
  useEffect(() => {
    if (!ready) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(household)).catch(() => {});
  }, [household, ready]);

  const update = useCallback(
    (fn: (h: Household) => Household) => setHousehold(fn),
    [],
  );

  // Keep a synchronous handle on the latest household for capability gating.
  const householdRef = useRef(household);
  useEffect(() => {
    householdRef.current = household;
  }, [household]);

  const isAllowed = useCallback((capability: Capability) => {
    const h = householdRef.current;
    const user = h.members.find((m) => m.id === h.currentUserId);
    if (!user) return false;
    return memberCan(user, capability);
  }, []);

  const guard = useCallback(
    <T,>(capability: Capability, fn: () => T): T | undefined => {
      if (!isAllowed(capability)) {
        if (__DEV__) {
          const u = householdRef.current.members.find(
            (m) => m.id === householdRef.current.currentUserId,
          );
          console.warn(
            `[HouseholdContext] ${u?.name ?? "User"} lacks capability "${capability}"`,
          );
        }
        return undefined;
      }
      return fn();
    },
    [isAllowed],
  );

  const canDo = useCallback((cap: Capability) => isAllowed(cap), [isAllowed]);

  const logActivity = useCallback(
    (
      h: Household,
      kind: import("@/data/types").ActivityEntry["kind"],
      summary: string,
      actorId?: string,
    ): Household => ({
      ...h,
      activity: [
        {
          id: newId("ac"),
          at: new Date().toISOString(),
          actorId: actorId ?? h.currentUserId,
          kind,
          summary,
        },
        ...h.activity,
      ].slice(0, 200),
    }),
    [],
  );

  const currentUser = useMemo(
    () =>
      household.members.find((m) => m.id === household.currentUserId) ??
      household.members[0]!,
    [household],
  );

  const setCurrentUser = useCallback(
    (id: string) => update((h) => ({ ...h, currentUserId: id })),
    [update],
  );

  const resetDemo = useCallback(async () => {
    await AsyncStorage.removeItem(STORAGE_KEY);
    setHousehold(seedHousehold());
  }, []);

  const setBudget = useCallback(
    (n: number) =>
      guard("edit_budget", () =>
        update((h) =>
          logActivity(
            { ...h, weeklyBudget: n },
            "approval",
            `Updated weekly budget to $${n.toFixed(0)}`,
          ),
        ),
      ),
    [update, logActivity, guard],
  );

  // ---------- Pantry ----------
  const upsertPantryItem = useCallback(
    (item: PantryItem) =>
      guard("edit_pantry", () =>
        update((h) => {
          const exists = h.pantry.some((p) => p.id === item.id);
          return {
            ...h,
            pantry: exists
              ? h.pantry.map((p) => (p.id === item.id ? item : p))
              : [...h.pantry, item],
          };
        }),
      ),
    [update, guard],
  );

  const removePantryItem = useCallback(
    (id: string) =>
      guard("edit_pantry", () =>
        update((h) => ({ ...h, pantry: h.pantry.filter((p) => p.id !== id) })),
      ),
    [update, guard],
  );

  const archivePantryItem = useCallback(
    (id: string) =>
      guard("edit_pantry", () =>
        update((h) => ({
          ...h,
          pantry: h.pantry.map((p) =>
            p.id === id
              ? { ...p, archived: true, autoAddToCart: false }
              : p,
          ),
        })),
      ),
    [update, guard],
  );

  const unarchivePantryItem = useCallback(
    (id: string) =>
      guard("edit_pantry", () =>
        update((h) => ({
          ...h,
          pantry: h.pantry.map((p) =>
            p.id === id ? { ...p, archived: false } : p,
          ),
        })),
      ),
    [update, guard],
  );

  const adjustStock = useCallback(
    (id: string, delta: number) =>
      guard("edit_pantry", () =>
        update((h) => {
          const at = new Date().toISOString();
          const target = h.pantry.find((p) => p.id === id);
          const next: Household = {
            ...h,
            pantry: h.pantry.map((p) =>
              p.id === id
                ? {
                    ...p,
                    stock: Math.max(0, p.stock + delta),
                    lastRestockedAt:
                      delta > 0 ? at : p.lastRestockedAt,
                    restockLog: [
                      { at, delta, by: h.currentUserId },
                      ...(p.restockLog ?? []),
                    ].slice(0, 25),
                  }
                : p,
            ),
          };
          if (!target) return next;
          return logActivity(
            next,
            "pantry_restock",
            `${delta > 0 ? "Added" : "Used"} ${Math.abs(delta)} ${target.unit} of ${target.name}`,
          );
        }),
      ),
    [update, guard, logActivity],
  );

  const setStock = useCallback(
    (id: string, stock: number) =>
      guard("edit_pantry", () =>
        update((h) => ({
          ...h,
          pantry: h.pantry.map((p) =>
            p.id === id ? { ...p, stock: Math.max(0, stock) } : p,
          ),
        })),
      ),
    [update, guard],
  );

  const toggleStaple = useCallback(
    (id: string) =>
      guard("edit_pantry", () =>
        update((h) => ({
          ...h,
          pantry: h.pantry.map((p) =>
            p.id === id ? { ...p, recurringStaple: !p.recurringStaple } : p,
          ),
        })),
      ),
    [update, guard],
  );

  const toggleAutoAdd = useCallback(
    (id: string) =>
      guard("edit_pantry", () =>
        update((h) => ({
          ...h,
          pantry: h.pantry.map((p) =>
            p.id === id ? { ...p, autoAddToCart: !p.autoAddToCart } : p,
          ),
        })),
      ),
    [update, guard],
  );

  // ---------- Cart ----------
  const addCartItem: Ctx["addCartItem"] = useCallback(
    (item) => {
      // Limited members & children must go through approvals, not direct add
      if (!isAllowed("edit_cart")) {
        if (__DEV__)
          console.warn(
            "[HouseholdContext] direct cart add blocked — submit a request instead",
          );
        return;
      }
      update((h) => {
        // de-dupe by name+store
        if (
          h.cart.some(
            (c) =>
              c.name.toLowerCase() === item.name.toLowerCase() &&
              c.storeId === item.storeId &&
              c.status !== "purchased",
          )
        ) {
          return h;
        }
        const ci: CartItem = {
          id: newId("c"),
          name: item.name,
          category: item.category ?? "pantry",
          storeId: item.storeId,
          qty: item.qty ?? 1,
          unit: item.unit ?? "ct",
          estimatedPrice: item.estimatedPrice ?? 0,
          priority: item.priority ?? "nice",
          status: item.status ?? "approved",
          source: item.source ?? "manual",
          pantryItemId: item.pantryItemId,
          requestedById: item.requestedById,
          note: item.note,
          addedAt: new Date().toISOString(),
        };
        return logActivity(
          { ...h, cart: [...h.cart, ci] },
          "cart_add",
          `Added ${ci.name} to cart`,
        );
      });
    },
    [update, logActivity, isAllowed],
  );

  const updateCartItem = useCallback(
    (id: string, patch: Partial<CartItem>) =>
      guard("edit_cart", () =>
        update((h) => {
          const prev = h.cart.find((c) => c.id === id);
          const next: Household = {
            ...h,
            cart: h.cart.map((c) =>
              c.id === id ? { ...c, ...patch } : c,
            ),
          };
          if (
            prev &&
            patch.status === "purchased" &&
            prev.status !== "purchased"
          ) {
            return logActivity(
              next,
              "cart_purchase",
              `Marked ${prev.name} as purchased`,
            );
          }
          return next;
        }),
      ),
    [update, guard, logActivity],
  );

  const removeCartItem = useCallback(
    (id: string) =>
      guard("edit_cart", () =>
        update((h) => ({ ...h, cart: h.cart.filter((c) => c.id !== id) })),
      ),
    [update, guard],
  );

  const syncCartFromPantryAndPlan = useCallback(() => {
    if (!isAllowed("edit_cart")) {
      if (__DEV__)
        console.warn("[HouseholdContext] auto-sync blocked: lacks edit_cart");
      return;
    }
    update((h) => {
      let next = h;
      const adds: CartItem[] = [];

      // Recurring staples below threshold and auto-add → add to cart
      for (const p of h.pantry) {
        if (p.archived) continue;
        if (
          p.recurringStaple &&
          p.autoAddToCart &&
          p.stock <= p.lowThreshold &&
          !h.cart.some(
            (c) =>
              c.pantryItemId === p.id && c.status !== "purchased",
          )
        ) {
          adds.push({
            id: newId("c"),
            name: p.name,
            category: p.category,
            storeId: p.preferredStoreId ?? h.stores[0]!.id,
            qty: Math.max(1, Math.ceil(p.capacity - p.stock)),
            unit: p.unit,
            estimatedPrice: p.estimatedPrice,
            priority: p.stock === 0 ? "must" : "nice",
            status: "approved",
            source: "staple",
            pantryItemId: p.id,
            addedAt: new Date().toISOString(),
          });
        }
      }

      // Plan ingredients missing from pantry → add to cart.
      // If a pantry record exists, use its details; otherwise fall back to a
      // name-only line so the planner never silently drops a needed item.
      for (const pl of h.plan) {
        const meal = h.meals.find((m) => m.id === pl.mealId);
        if (!meal) continue;
        for (const ing of meal.ingredients) {
          const item = h.pantry.find(
            (pi) =>
              !pi.archived &&
              pi.name.toLowerCase() === ing.toLowerCase(),
          );

          if (item && item.stock > item.lowThreshold) continue;

          // De-dupe by pantry id when possible, otherwise by name.
          const dupBy = (c: { pantryItemId?: string; name: string }) =>
            item
              ? c.pantryItemId === item.id
              : c.name.toLowerCase() === ing.toLowerCase();
          if (
            h.cart.some(
              (c) => dupBy(c) && c.status !== "purchased",
            ) ||
            adds.some(dupBy)
          ) {
            continue;
          }

          if (!item) {
            // Name-only fallback for ingredients with no pantry record yet.
            const niceName = ing
              .split(" ")
              .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
              .join(" ");
            adds.push({
              id: newId("c"),
              name: niceName,
              category: "pantry",
              storeId: h.stores[0]!.id,
              qty: 1,
              unit: "ct",
              estimatedPrice: 0,
              priority: "must",
              status: "approved",
              source: "plan",
              addedAt: new Date().toISOString(),
            });
            continue;
          }

          adds.push({
            id: newId("c"),
            name: item.name,
            category: item.category,
            storeId: item.preferredStoreId ?? h.stores[0]!.id,
            qty: 1,
            unit: item.unit,
            estimatedPrice: item.estimatedPrice,
            priority: "must",
            status: "approved",
            source: "plan",
            pantryItemId: item.id,
            addedAt: new Date().toISOString(),
          });
        }
      }

      if (adds.length > 0) {
        next = {
          ...next,
          cart: [...next.cart, ...adds],
        };
        next = logActivity(
          next,
          "cart_add",
          `Auto-added ${adds.length} items from plan & staples`,
        );
      }
      return next;
    });
  }, [update, logActivity]);

  // ---------- Plan ----------
  const regeneratePlan = useCallback(
    (effort: "low" | "medium" | "high" = "medium") =>
      guard("edit_plan", () =>
        update((h) =>
          logActivity(
            { ...h, plan: generatePlan(h, effort, h.plan) },
            "plan_regenerate",
            "Regenerated weekly plan",
          ),
        ),
      ),
    [update, logActivity, guard],
  );

  const togglePinMeal = useCallback(
    (id: string) =>
      guard("edit_plan", () =>
        update((h) => ({
          ...h,
          plan: h.plan.map((p) =>
            p.id === id ? { ...p, pinned: !p.pinned } : p,
          ),
        })),
      ),
    [update, guard],
  );

  const swapMealAt = useCallback(
    (day: number, slot: PlannedMeal["slot"]) =>
      guard("edit_plan", () =>
      update((h) => {
        const others = h.plan.filter(
          (p) => !(p.day === day && p.slot === slot && !p.pinned),
        );
        const replacement = generatePlan(
          { ...h, plan: others },
          "medium",
          others,
        ).filter((p) => p.day === day && p.slot === slot);
        return {
          ...h,
          plan: [...others, ...replacement].sort((a, b) =>
            a.day === b.day ? 0 : a.day - b.day,
          ),
        };
      })),
    [update, guard],
  );

  const removeMealAt = useCallback(
    (day: number, slot: PlannedMeal["slot"]) =>
      guard("edit_plan", () =>
        update((h) => ({
          ...h,
          plan: h.plan.filter((p) => !(p.day === day && p.slot === slot)),
        })),
      ),
    [update, guard],
  );

  // ---------- Tasks ----------
  const toggleTask = useCallback(
    (id: string) =>
      update((h) => ({
        ...h,
        tasks: h.tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
      })),
    [update],
  );

  const addTask = useCallback(
    (t: Omit<Task, "id" | "done">) =>
      update((h) => ({
        ...h,
        tasks: [...h.tasks, { ...t, id: newId("t"), done: false }],
      })),
    [update],
  );

  // ---------- Store Runs ----------
  const addStoreRun = useCallback(
    (s: Omit<StoreRun, "id" | "status">) =>
      update((h) => ({
        ...h,
        storeRuns: [
          ...h.storeRuns,
          { ...s, id: newId("sr"), status: "planned" },
        ],
      })),
    [update],
  );

  const updateStoreRun = useCallback(
    (id: string, patch: Partial<StoreRun>) =>
      update((h) => ({
        ...h,
        storeRuns: h.storeRuns.map((s) => (s.id === id ? { ...s, ...patch } : s)),
      })),
    [update],
  );

  // ---------- Members ----------
  const upsertMember = useCallback(
    (m: Member) =>
      guard("manage_members", () =>
        update((h) => {
          const exists = h.members.some((x) => x.id === m.id);
          return {
            ...h,
            members: exists
              ? h.members.map((x) => (x.id === m.id ? m : x))
              : [...h.members, m],
          };
        }),
      ),
    [update, guard],
  );

  const removeMember = useCallback(
    (id: string) =>
      guard("manage_members", () =>
        update((h) => ({
          ...h,
          members: h.members.filter((m) => m.id !== id),
        })),
      ),
    [update, guard],
  );

  // ---------- Approvals ----------
  const submitRequest: Ctx["submitRequest"] = useCallback(
    (a) => {
      if (!isAllowed("submit_request")) {
        if (__DEV__)
          console.warn("[HouseholdContext] submit_request not allowed");
        return;
      }
      update((h) =>
        logActivity(
          {
            ...h,
            approvals: [
              {
                ...a,
                id: newId("a"),
                requestedAt: new Date().toISOString(),
                status: "pending",
              },
              ...h.approvals,
            ],
          },
          "request",
          `Submitted request: ${a.title}`,
          a.requestedById,
        ),
      );
    },
    [update, logActivity, isAllowed],
  );

  const decideApproval = useCallback(
    (id: string, decision: "approved" | "denied", note?: string) =>
      guard("approve_requests", () =>
      update((h) => {
        const ap = h.approvals.find((a) => a.id === id);
        if (!ap) return h;
        let next: Household = {
          ...h,
          approvals: h.approvals.map((a) =>
            a.id === id
              ? {
                  ...a,
                  status: decision,
                  decidedById: h.currentUserId,
                  decidedAt: new Date().toISOString(),
                  decisionNote: note,
                }
              : a,
          ),
        };
        if (decision === "approved" && ap.cartItemDraft) {
          const draft = ap.cartItemDraft;
          const exists = next.cart.some(
            (c) =>
              c.name.toLowerCase() === draft.name.toLowerCase() &&
              c.storeId === draft.storeId &&
              c.status !== "purchased",
          );
          if (!exists) {
            next = {
              ...next,
              cart: [
                ...next.cart,
                {
                  id: newId("c"),
                  name: draft.name,
                  category: draft.category ?? "pantry",
                  storeId: draft.storeId,
                  qty: draft.qty ?? 1,
                  unit: draft.unit ?? "ct",
                  estimatedPrice: draft.estimatedPrice ?? 0,
                  priority: draft.priority ?? "nice",
                  status: "approved",
                  source: "request",
                  requestedById: ap.requestedById,
                  addedAt: new Date().toISOString(),
                },
              ],
            };
          }
        }
        next = logActivity(
          next,
          decision === "approved" ? "approval" : "denial",
          `${decision === "approved" ? "Approved" : "Denied"}: ${ap.title}`,
        );
        return next;
      })),
    [update, logActivity, guard],
  );

  const castVote = useCallback(
    (approvalId: string, vote: "up" | "down") =>
      guard("vote", () =>
        update((h) => {
          const at = new Date().toISOString();
          return {
            ...h,
            approvals: h.approvals.map((a) => {
              if (a.id !== approvalId) return a;
              const others = (a.votes ?? []).filter(
                (v) => v.memberId !== h.currentUserId,
              );
              return {
                ...a,
                votes: [...others, { memberId: h.currentUserId, vote, at }],
              };
            }),
          };
        }),
      ),
    [update, guard],
  );

  const grantCapability = useCallback(
    (memberId: string, cap: Capability) =>
      guard("manage_members", () =>
        update((h) => ({
          ...h,
          members: h.members.map((m) =>
            m.id === memberId
              ? {
                  ...m,
                  extraCapabilities: Array.from(
                    new Set([...(m.extraCapabilities ?? []), cap]),
                  ),
                }
              : m,
          ),
        })),
      ),
    [update, guard],
  );

  const revokeCapability = useCallback(
    (memberId: string, cap: Capability) =>
      guard("manage_members", () =>
        update((h) => ({
          ...h,
          members: h.members.map((m) =>
            m.id === memberId
              ? {
                  ...m,
                  extraCapabilities: (m.extraCapabilities ?? []).filter(
                    (c) => c !== cap,
                  ),
                }
              : m,
          ),
        })),
      ),
    [update, guard],
  );

  const value: Ctx = {
    household,
    ready,
    currentUser,
    setCurrentUser,
    resetDemo,
    canDo,
    setBudget,
    upsertPantryItem,
    removePantryItem,
    archivePantryItem,
    unarchivePantryItem,
    adjustStock,
    setStock,
    toggleStaple,
    toggleAutoAdd,
    addCartItem,
    updateCartItem,
    removeCartItem,
    syncCartFromPantryAndPlan,
    regeneratePlan,
    togglePinMeal,
    swapMealAt,
    removeMealAt,
    toggleTask,
    addTask,
    addStoreRun,
    updateStoreRun,
    upsertMember,
    removeMember,
    submitRequest,
    decideApproval,
    castVote,
    grantCapability,
    revokeCapability,
  };

  return (
    <HouseholdContext.Provider value={value}>
      {children}
    </HouseholdContext.Provider>
  );
};

export const useHousehold = (): Ctx => {
  const ctx = useContext(HouseholdContext);
  if (!ctx) throw new Error("useHousehold must be used inside HouseholdProvider");
  return ctx;
};
