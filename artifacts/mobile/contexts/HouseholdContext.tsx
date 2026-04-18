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

import { useHouseholdAuth } from "@/contexts/AuthContext";
import { emptyHousehold } from "@/data/household-factory";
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
  Role,
  StoreRun,
  Task,
} from "@/data/types";
import { ROLE_LABEL } from "@/data/types";
import { api, ApiError } from "@/lib/api";
import { mergeHouseholdData } from "@/lib/merge";

const CACHE_KEY_PREFIX = "fco.household.cache.";
const PUSH_DEBOUNCE_MS = 600;
// Server-side wait for the long-poll. Stays well under typical proxy timeouts.
const LONG_POLL_WAIT_SECONDS = 25;
// Fallback short-poll cadence if the live stream errors out.
const FALLBACK_POLL_INTERVAL_MS = 3000;

const newId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

type SyncState = "idle" | "syncing" | "offline" | "error";

export type RemoveMemberResult =
  | { ok: true }
  | { ok: false; reason: "not_allowed" | "not_found" | "owner_must_transfer" };

export type RemoteNotice = {
  id: string;
  at: number;
  actorId: string;
  actorName: string;
  summary: string;
};

// A more prominent, persistent notice surfaced when the *current viewer's*
// own role or capabilities changed remotely (e.g. the Owner promoted them to
// Co-admin, demoted them, or transferred ownership to them). Lives separately
// from the toast stack so it can stick around until the user acknowledges it.
export type RoleChangeNotice = {
  id: string;
  at: number;
  prevRole: Role;
  newRole: Role;
  newRoleLabel: string;
  // Capabilities the viewer now has that they didn't before, and ones they
  // had but no longer do, after applying the new role + extra grants.
  gained: Capability[];
  lost: Capability[];
  // Best-guess actor name pulled from the matching role_change activity entry.
  actorName: string;
  // Convenience flag for the "you became Owner" headline.
  becameOwner: boolean;
};

// The full set of capabilities we diff against when announcing a role change.
const ALL_CAPS: Capability[] = [
  "approve_requests",
  "edit_budget",
  "edit_pantry",
  "edit_cart",
  "edit_plan",
  "manage_members",
  "submit_request",
  "vote",
];

export const CAPABILITY_LABEL: Record<Capability, string> = {
  approve_requests: "approve requests",
  edit_budget: "edit the weekly budget",
  edit_pantry: "edit the pantry",
  edit_cart: "edit the cart",
  edit_plan: "edit the meal plan",
  manage_members: "manage members",
  submit_request: "submit requests",
  vote: "vote on requests",
};

// How long a remote-change toast stays on screen before auto-dismissing.
const NOTICE_TTL_MS = 6000;
// How long a list row stays visually highlighted after a remote change.
const HIGHLIGHT_TTL_MS = 4500;
// Cap on how many notices we keep stacked at once.
const MAX_NOTICES = 4;

type Ctx = {
  household: Household;
  ready: boolean;
  currentUser: Member;
  setCurrentUser: (id: string) => void;
  resetDemo: () => void;

  // sync
  syncState: SyncState;
  lastSyncedAt: string | null;

  // remote-change awareness
  remoteNotices: RemoteNotice[];
  dismissNotice: (id: string) => void;
  clearNotices: () => void;
  isRecentlyChanged: (id: string) => boolean;

  // role-change awareness (viewer's own role/caps changed remotely)
  roleChangeNotice: RoleChangeNotice | null;
  acknowledgeRoleChange: () => void;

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
  createStoreRun: (s: Omit<StoreRun, "id" | "status"> & { status?: StoreRun["status"] }) => void;
  updateStoreRun: (id: string, patch: Partial<StoreRun>) => void;
  deleteStoreRun: (id: string) => void;
  linkCartItemToRun: (cartItemId: string, runId: string | null) => void;

  // members
  upsertMember: (m: Member) => void;
  removeMember: (id: string) => RemoveMemberResult;
  setMemberRole: (memberId: string, role: Role) => void;
  transferOwnership: (memberId: string) => void;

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
  const { auth } = useHouseholdAuth();

  const [household, setHousehold] = useState<Household>(() => emptyHousehold());
  const [ready, setReady] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>("idle");
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [remoteNotices, setRemoteNotices] = useState<RemoteNotice[]>([]);
  const [recentRemoteIds, setRecentRemoteIds] = useState<Record<string, number>>(
    {},
  );
  const [roleChangeNotice, setRoleChangeNotice] =
    useState<RoleChangeNotice | null>(null);

  const cacheKey = auth ? `${CACHE_KEY_PREFIX}${auth.householdId}` : null;

  // Track the server's known version to allow last-write-wins sync.
  const versionRef = useRef<number>(0);

  // Latest household always available for async operations (push, etc.)
  const householdRef = useRef(household);
  useEffect(() => {
    householdRef.current = household;
  }, [household]);

  // Snapshot of the last household data successfully pushed to (or pulled
  // from) the server. We keep both a JSON form (for fast equality checks)
  // and a parsed object (for use as the `base` in three-way merges).
  const lastPushedJsonRef = useRef<string>("");
  const lastPushedDataRef = useRef<Household | null>(null);

  // While a local push is in-flight (or pending in debounce), suppress
  // remote-state replacement so we don't clobber the user's edits.
  const pendingPushRef = useRef(false);
  const pushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pushInFlightRef = useRef(false);
  const pushAgainRef = useRef(false);

  // ---- Remote-change diffing: surface notices and row highlights ----
  // Compare the snapshot we *had* (prev) with the *new* server-side document
  // (next), and emit toasts + highlight ids for anything that wasn't done by
  // the local user. Both arguments must be data the server has acknowledged
  // (so prev should be `lastPushedDataRef.current` or the just-sent snapshot,
  // not a half-edited local state).
  const REMOTE_DIFF_FIELDS = [
    "cart",
    "pantry",
    "approvals",
    "tasks",
    "plan",
    "storeRuns",
  ] as const;

  const noteRemoteChanges = useCallback(
    (prev: Household | null, next: Household, viewerId: string) => {
      if (!prev) return;

      // Notice text comes from the server's activity log. We treat any
      // activity entry that's new since `prev` and authored by someone else
      // as a remote-change toast.
      const prevActIds = new Set(prev.activity.map((a) => a.id));
      const newActs = next.activity.filter(
        (a) => !prevActIds.has(a.id) && a.actorId !== viewerId,
      );
      if (newActs.length > 0) {
        const memberById = new Map(next.members.map((m) => [m.id, m]));
        const now = Date.now();
        const additions: RemoteNotice[] = newActs
          // Activity is stored newest-first; flip so the freshest ends up
          // on top of the stack after we prepend below.
          .slice()
          .reverse()
          .map((a) => {
            const member = memberById.get(a.actorId);
            const name = member?.name ?? "A teammate";
            // Server summaries are written from the actor's perspective
            // ("Added eggs to cart"). Lowercase the first letter so it
            // reads naturally after the actor's name.
            const tail =
              a.summary.charAt(0).toLowerCase() + a.summary.slice(1);
            return {
              id: a.id,
              at: now,
              actorId: a.actorId,
              actorName: name,
              summary: `${name} ${tail}`,
            };
          });
        setRemoteNotices((curr) => {
          const existingIds = new Set(curr.map((n) => n.id));
          const fresh = additions.filter((n) => !existingIds.has(n.id));
          if (fresh.length === 0) return curr;
          return [...fresh, ...curr].slice(0, MAX_NOTICES);
        });
      }

      // Highlights: every id whose serialized contents differ between prev
      // and next gets a transient marker. Keyed by item id so list rows
      // can react regardless of which collection they live in.
      const changed: Record<string, number> = {};
      const now = Date.now();
      for (const f of REMOTE_DIFF_FIELDS) {
        const before = (prev as unknown as Record<string, { id: string }[]>)[f];
        const after = (next as unknown as Record<string, { id: string }[]>)[f];
        if (!Array.isArray(before) || !Array.isArray(after)) continue;
        const beforeMap = new Map(
          before.map((x) => [x.id, JSON.stringify(x)] as const),
        );
        for (const item of after) {
          const a = JSON.stringify(item);
          const b = beforeMap.get(item.id);
          if (b !== a) changed[item.id] = now;
        }
      }
      if (Object.keys(changed).length > 0) {
        setRecentRemoteIds((curr) => ({ ...curr, ...changed }));
      }

      // Detect a change to the *viewer's own* role or capabilities. We diff
      // the effective capability set so a manager flipping
      // `extraCapabilities` (e.g. revoking grocery-shopping powers) also
      // surfaces a banner — not just role-name swaps.
      const prevMe = prev.members.find((m) => m.id === viewerId);
      const nextMe = next.members.find((m) => m.id === viewerId);
      if (prevMe && nextMe) {
        const prevCaps = new Set(
          ALL_CAPS.filter((cap) => memberCan(prevMe, cap)),
        );
        const nextCaps = new Set(
          ALL_CAPS.filter((cap) => memberCan(nextMe, cap)),
        );
        const gained = ALL_CAPS.filter(
          (c) => nextCaps.has(c) && !prevCaps.has(c),
        );
        const lost = ALL_CAPS.filter(
          (c) => prevCaps.has(c) && !nextCaps.has(c),
        );
        const roleChanged = prevMe.role !== nextMe.role;
        if (roleChanged || gained.length > 0 || lost.length > 0) {
          // Find the most recent role_change activity that's new in this
          // diff so we can attribute the change to its actor.
          const prevActIdSet = new Set(prev.activity.map((a) => a.id));
          const triggering = next.activity.find(
            (a) => a.kind === "role_change" && !prevActIdSet.has(a.id),
          );
          const actor = triggering
            ? next.members.find((m) => m.id === triggering.actorId)
            : null;
          setRoleChangeNotice({
            id: triggering?.id ?? newId("rc"),
            at: Date.now(),
            prevRole: prevMe.role,
            newRole: nextMe.role,
            newRoleLabel: ROLE_LABEL[nextMe.role],
            gained,
            lost,
            actorName: actor?.name ?? "An owner",
            becameOwner:
              prevMe.role !== "manager" && nextMe.role === "manager",
          });
        }
      }
    },
    [],
  );

  const dismissNotice = useCallback((id: string) => {
    setRemoteNotices((curr) => curr.filter((n) => n.id !== id));
  }, []);

  const clearNotices = useCallback(() => {
    setRemoteNotices([]);
  }, []);

  const acknowledgeRoleChange = useCallback(() => {
    setRoleChangeNotice(null);
  }, []);

  const isRecentlyChanged = useCallback(
    (id: string) => {
      const t = recentRemoteIds[id];
      return t != null && Date.now() - t < HIGHLIGHT_TTL_MS;
    },
    [recentRemoteIds],
  );

  // Periodic prune: drop expired notices/highlights so they fade out even
  // if no further state changes arrive.
  useEffect(() => {
    if (remoteNotices.length === 0 && Object.keys(recentRemoteIds).length === 0)
      return;
    const t = setInterval(() => {
      const now = Date.now();
      setRemoteNotices((curr) =>
        curr.filter((n) => now - n.at < NOTICE_TTL_MS),
      );
      setRecentRemoteIds((curr) => {
        let mutated = false;
        const next: Record<string, number> = {};
        for (const [k, v] of Object.entries(curr)) {
          if (now - v < HIGHLIGHT_TTL_MS) next[k] = v;
          else mutated = true;
        }
        return mutated ? next : curr;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [remoteNotices.length, recentRemoteIds]);

  // ---- Hydration: load cache, then fetch from server ----
  useEffect(() => {
    if (!auth) {
      setReady(true);
      return;
    }
    setReady(false);
    // Drop any role-change banner left over from a previous session so it
    // doesn't follow the user across households.
    setRoleChangeNotice(null);
    let mounted = true;
    const ac = new AbortController();
    (async () => {
      // Try cache first for instant render
      try {
        const raw = await AsyncStorage.getItem(
          `${CACHE_KEY_PREFIX}${auth.householdId}`,
        );
        if (raw && mounted) {
          const parsed = JSON.parse(raw) as {
            data: Household;
            version: number;
          };
          if (parsed?.data) {
            setHousehold({ ...parsed.data, currentUserId: auth.memberId });
            versionRef.current = parsed.version ?? 0;
            lastPushedJsonRef.current = JSON.stringify(parsed.data);
            lastPushedDataRef.current = parsed.data;
          }
        }
      } catch {
        // ignore
      }

      // Then pull authoritative from server
      try {
        const res = await api.getHousehold(
          auth.householdId,
          auth.token,
          ac.signal,
        );
        if (!mounted) return;
        const data = res.data as Household;
        const next: Household = { ...data, currentUserId: auth.memberId };
        setHousehold(next);
        versionRef.current = res.version;
        lastPushedJsonRef.current = JSON.stringify(data);
        lastPushedDataRef.current = data;
        setLastSyncedAt(res.updatedAt);
        setSyncState("idle");
      } catch (err) {
        if (!mounted) return;
        if ((err as ApiError).status === 401) {
          // session invalid; AuthProvider will handle re-auth via UI.
        } else {
          setSyncState("offline");
        }
      } finally {
        if (mounted) setReady(true);
      }
    })();

    return () => {
      mounted = false;
      ac.abort();
    };
  }, [auth?.householdId, auth?.token, auth?.memberId]);

  // ---- Cache writes ----
  useEffect(() => {
    if (!ready || !cacheKey) return;
    AsyncStorage.setItem(
      cacheKey,
      JSON.stringify({ data: household, version: versionRef.current }),
    ).catch(() => {});
  }, [household, ready, cacheKey]);

  // ---- Push (debounced) ----
  const flushPush = useCallback(async () => {
    if (!auth) return;
    if (pushInFlightRef.current) {
      pushAgainRef.current = true;
      return;
    }
    const snapshot = householdRef.current;
    const json = JSON.stringify(snapshot);
    if (json === lastPushedJsonRef.current) {
      pendingPushRef.current = false;
      return;
    }
    pushInFlightRef.current = true;
    setSyncState("syncing");
    try {
      // Strip currentUserId (per-device UI selector) from base/data so it
      // doesn't perturb the merge — the server treats it as scalar but each
      // device wants its own value preserved locally.
      const base = lastPushedDataRef.current;
      const res = await api.putHousehold(
        auth.householdId,
        auth.token,
        snapshot,
        base ?? undefined,
      );
      versionRef.current = res.version;
      // The server returns the post-merge document. Use it as the new base
      // for the next push and, when safe, fold any concurrent remote edits
      // back into local state so the UI reflects them immediately.
      const merged = (res.data as Household | undefined) ?? snapshot;
      // Diff what we sent against what came back to surface anything other
      // devices contributed during the round-trip.
      noteRemoteChanges(snapshot, merged, auth.memberId);
      lastPushedDataRef.current = merged;
      lastPushedJsonRef.current = JSON.stringify(merged);
      const mergedJson = JSON.stringify(merged);
      if (mergedJson !== json) {
        const localNow = householdRef.current;
        const localJson = JSON.stringify(localNow);
        if (localJson === json) {
          // No edits arrived during the push — adopt the merged document.
          setHousehold({
            ...(merged as Household),
            currentUserId: auth.memberId,
          });
        } else {
          // The user kept editing while we were pushing. Rebase those edits
          // on top of the merged document so the next push sends a clean
          // diff against the new base.
          const rebased = mergeHouseholdData<Household>(
            merged,
            snapshot,
            localNow,
          );
          setHousehold({ ...rebased, currentUserId: auth.memberId });
        }
      }
      setLastSyncedAt(res.updatedAt);
      setSyncState("idle");
    } catch (err) {
      if ((err as ApiError).status === 401) {
        setSyncState("error");
      } else {
        setSyncState("offline");
      }
    } finally {
      pushInFlightRef.current = false;
      if (pushAgainRef.current) {
        pushAgainRef.current = false;
        // immediate retry to flush any changes that landed during the request
        void flushPush();
      } else {
        pendingPushRef.current = false;
      }
    }
  }, [auth?.householdId, auth?.token]);

  const schedulePush = useCallback(() => {
    if (!auth) return;
    pendingPushRef.current = true;
    if (pushTimerRef.current) clearTimeout(pushTimerRef.current);
    pushTimerRef.current = setTimeout(() => {
      pushTimerRef.current = null;
      void flushPush();
    }, PUSH_DEBOUNCE_MS);
  }, [auth, flushPush]);

  // Schedule a push whenever local state changes after hydration.
  useEffect(() => {
    if (!ready || !auth) return;
    const json = JSON.stringify(household);
    if (json === lastPushedJsonRef.current) return;
    schedulePush();
  }, [household, ready, auth, schedulePush]);

  // ---- Live subscription (long-poll) for remote changes ----
  useEffect(() => {
    if (!auth || !ready) return;
    let cancelled = false;
    const ac = new AbortController();
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

    const applyRemote = async () => {
      if (cancelled) return;
      if (pendingPushRef.current || pushInFlightRef.current) return;
      const res = await api.getHousehold(
        auth.householdId,
        auth.token,
        ac.signal,
      );
      if (cancelled) return;
      if (pendingPushRef.current || pushInFlightRef.current) return;
      const data = res.data as Household;
      // Diff against the last server-acknowledged document we held so we
      // notice exactly what teammates changed since we last synced.
      noteRemoteChanges(lastPushedDataRef.current, data, auth.memberId);
      setHousehold({ ...data, currentUserId: auth.memberId });
      versionRef.current = res.version;
      lastPushedJsonRef.current = JSON.stringify(data);
      lastPushedDataRef.current = data;
      setLastSyncedAt(res.updatedAt);
    };

    const loop = async () => {
      while (!cancelled) {
        // Skip remote pulls while local edits are pending — our outgoing
        // push will three-way-merge with the server anyway. Wait briefly
        // and re-check.
        if (pendingPushRef.current || pushInFlightRef.current) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        try {
          const v = await api.waitForVersion(
            auth.householdId,
            auth.token,
            versionRef.current,
            LONG_POLL_WAIT_SECONDS,
            ac.signal,
          );
          if (cancelled) return;
          if (v.version > versionRef.current) {
            await applyRemote();
          }
          setSyncState("idle");
        } catch (err) {
          if (cancelled || ac.signal.aborted) return;
          setSyncState("offline");
          // Fallback: brief delay before reconnecting so we don't spin if
          // the stream is unavailable.
          await new Promise<void>((resolve) => {
            fallbackTimer = setTimeout(() => {
              fallbackTimer = null;
              resolve();
            }, FALLBACK_POLL_INTERVAL_MS);
          });
        }
      }
    };

    void loop();

    return () => {
      cancelled = true;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      ac.abort();
    };
  }, [auth?.householdId, auth?.token, auth?.memberId, ready]);

  // Flush pending push on unmount
  useEffect(
    () => () => {
      if (pushTimerRef.current) clearTimeout(pushTimerRef.current);
    },
    [],
  );

  const update = useCallback(
    (fn: (h: Household) => Household) => setHousehold(fn),
    [],
  );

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
    if (cacheKey) await AsyncStorage.removeItem(cacheKey);
    const fresh = seedHousehold();
    const next = auth
      ? { ...fresh, currentUserId: auth.memberId }
      : fresh;
    setHousehold(next);
    // The reset is a local action — discard any stale remote-change banners
    // and highlights so the UI starts from a clean state.
    setRemoteNotices([]);
    setRecentRemoteIds({});
    setRoleChangeNotice(null);
    // Force-push the reset state to the server. Clearing the base means the
    // server will replace whatever it has rather than three-way-merging the
    // demo seed with the existing household.
    lastPushedJsonRef.current = "";
    lastPushedDataRef.current = null;
    schedulePush();
  }, [cacheKey, auth, schedulePush]);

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
      if (!isAllowed("edit_cart")) {
        if (__DEV__)
          console.warn(
            "[HouseholdContext] direct cart add blocked — submit a request instead",
          );
        return;
      }
      update((h) => {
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
  }, [update, logActivity, isAllowed]);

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
        }),
      ),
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
  const createStoreRun = useCallback(
    (s: Omit<StoreRun, "id" | "status"> & { status?: StoreRun["status"] }) =>
      guard("edit_cart", () =>
        update((h) => {
          const run: StoreRun = {
            id: newId("sr"),
            storeId: s.storeId,
            scheduledFor: s.scheduledFor,
            assignedToId: s.assignedToId,
            status: s.status ?? "planned",
          };
          const store = h.stores.find((x) => x.id === run.storeId);
          return logActivity(
            { ...h, storeRuns: [...h.storeRuns, run] },
            "cart_add",
            `Scheduled a ${store?.name ?? "store"} run`,
          );
        }),
      ),
    [update, guard, logActivity],
  );

  const updateStoreRun = useCallback(
    (id: string, patch: Partial<StoreRun>) =>
      guard("edit_cart", () =>
        update((h) => {
          const prev = h.storeRuns.find((s) => s.id === id);
          if (!prev) return h;
          const nextRun: StoreRun = { ...prev, ...patch };
          const becomingDone =
            patch.status === "done" && prev.status !== "done";
          let next: Household = {
            ...h,
            storeRuns: h.storeRuns.map((s) => (s.id === id ? nextRun : s)),
          };
          if (becomingDone) {
            const tagged = h.cart.filter(
              (c) => c.storeRunId === id && c.status !== "purchased",
            );
            if (tagged.length > 0) {
              next = {
                ...next,
                cart: next.cart.map((c) =>
                  c.storeRunId === id && c.status !== "purchased"
                    ? { ...c, status: "purchased" }
                    : c,
                ),
              };
              const store = h.stores.find((x) => x.id === nextRun.storeId);
              next = logActivity(
                next,
                "cart_purchase",
                `Completed ${store?.name ?? "store"} run — ${tagged.length} item${tagged.length === 1 ? "" : "s"} purchased`,
              );
            } else {
              const store = h.stores.find((x) => x.id === nextRun.storeId);
              next = logActivity(
                next,
                "cart_purchase",
                `Completed ${store?.name ?? "store"} run`,
              );
            }
          } else if (
            patch.assignedToId !== undefined &&
            patch.assignedToId !== prev.assignedToId
          ) {
            const assignee = h.members.find(
              (m) => m.id === patch.assignedToId,
            );
            const store = h.stores.find((x) => x.id === nextRun.storeId);
            next = logActivity(
              next,
              "cart_add",
              assignee
                ? `Assigned ${store?.name ?? "store"} run to ${assignee.name}`
                : `Cleared assignee on ${store?.name ?? "store"} run`,
            );
          }
          return next;
        }),
      ),
    [update, guard, logActivity],
  );

  const deleteStoreRun = useCallback(
    (id: string) =>
      guard("edit_cart", () =>
        update((h) => {
          const target = h.storeRuns.find((s) => s.id === id);
          if (!target) return h;
          const store = h.stores.find((x) => x.id === target.storeId);
          // Untag any cart items linked to this run.
          const next: Household = {
            ...h,
            storeRuns: h.storeRuns.filter((s) => s.id !== id),
            cart: h.cart.map((c) =>
              c.storeRunId === id ? { ...c, storeRunId: undefined } : c,
            ),
          };
          return logActivity(
            next,
            "cart_add",
            `Cancelled ${store?.name ?? "store"} run`,
          );
        }),
      ),
    [update, guard, logActivity],
  );

  const linkCartItemToRun = useCallback(
    (cartItemId: string, runId: string | null) =>
      guard("edit_cart", () =>
        update((h) => ({
          ...h,
          cart: h.cart.map((c) =>
            c.id === cartItemId
              ? { ...c, storeRunId: runId ?? undefined }
              : c,
          ),
        })),
      ),
    [update, guard],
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

  // Returns a structured result so callers can react to the “Owner must
  // transfer ownership first” case with a user-facing prompt rather than
  // a silent no-op. The server enforces the single-Owner invariant too,
  // but we surface the rule client-side to coach the user.
  const removeMember = useCallback(
    (id: string): RemoveMemberResult => {
      if (!isAllowed("manage_members"))
        return { ok: false, reason: "not_allowed" };
      const h = householdRef.current;
      const target = h.members.find((m) => m.id === id);
      if (!target) return { ok: false, reason: "not_found" };
      if (target.role === "manager")
        return { ok: false, reason: "owner_must_transfer" };
      update((curr) => ({
        ...curr,
        members: curr.members.filter((m) => m.id !== id),
      }));
      return { ok: true };
    },
    [update, isAllowed],
  );

  // Change a member's role. Refuses to change the current Owner's role
  // (use `transferOwnership` instead) and refuses to set role to "manager"
  // (which would create two Owners — also use `transferOwnership`).
  const setMemberRole = useCallback(
    (memberId: string, role: Role) =>
      guard("manage_members", () =>
        update((h) => {
          const target = h.members.find((m) => m.id === memberId);
          if (!target) return h;
          if (target.role === "manager") {
            if (__DEV__)
              console.warn(
                "[HouseholdContext] Owner role can only change via transferOwnership",
              );
            return h;
          }
          if (role === "manager") {
            if (__DEV__)
              console.warn(
                "[HouseholdContext] Use transferOwnership to make someone Owner",
              );
            return h;
          }
          if (target.role === role) return h;
          const next: Household = {
            ...h,
            members: h.members.map((m) =>
              m.id === memberId ? { ...m, role } : m,
            ),
          };
          return logActivity(
            next,
            "role_change",
            `Changed ${target.name}'s role to ${role.replace("_", "-")}`,
          );
        }),
      ),
    [update, guard, logActivity],
  );

  // Atomic ownership swap: target becomes Owner (manager), the previous
  // Owner becomes Co-admin (co_manager). Only the current Owner can call.
  const transferOwnership = useCallback(
    (memberId: string) =>
      guard("manage_members", () =>
        update((h) => {
          const currentOwner = h.members.find((m) => m.role === "manager");
          const target = h.members.find((m) => m.id === memberId);
          if (!currentOwner || !target) return h;
          if (currentOwner.id !== h.currentUserId) {
            if (__DEV__)
              console.warn(
                "[HouseholdContext] Only the current Owner can transfer ownership",
              );
            return h;
          }
          if (target.id === currentOwner.id) return h;
          if (target.role === "child_requester") {
            if (__DEV__)
              console.warn(
                "[HouseholdContext] Cannot transfer ownership to a child member",
              );
            return h;
          }
          const next: Household = {
            ...h,
            members: h.members.map((m) => {
              if (m.id === target.id) return { ...m, role: "manager" };
              if (m.id === currentOwner.id)
                return { ...m, role: "co_manager" };
              return m;
            }),
          };
          return logActivity(
            next,
            "role_change",
            `${currentOwner.name} transferred ownership to ${target.name}`,
          );
        }),
      ),
    [update, guard, logActivity],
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
        }),
      ),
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
    syncState,
    lastSyncedAt,
    remoteNotices,
    dismissNotice,
    clearNotices,
    isRecentlyChanged,
    roleChangeNotice,
    acknowledgeRoleChange,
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
    createStoreRun,
    updateStoreRun,
    deleteStoreRun,
    linkCartItemToRun,
    upsertMember,
    removeMember,
    setMemberRole,
    transferOwnership,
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
