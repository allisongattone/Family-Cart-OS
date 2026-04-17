import type { Household, Member } from "./types";

const placeholderMember: Member = {
  id: "m_placeholder",
  name: "",
  role: "manager",
  avatarColor: "#3f7d5b",
  initials: "??",
  dietary: [],
  dislikes: [],
  likes: [],
  fallbacks: [],
  notify: false,
};

// Minimal household used as the placeholder in HouseholdProvider's initial
// state, before the real household is loaded from cache or the server. It
// contains no demo seed data; production households built by the server are
// what users actually see once hydration finishes.
export const emptyHousehold = (): Household => ({
  id: "",
  name: "",
  weeklyBudget: 0,
  currentUserId: placeholderMember.id,
  members: [placeholderMember],
  // Placeholder store so screens that index `stores[0]` during the brief
  // window before the real household hydrates from cache/server don't crash.
  stores: [
    {
      id: "s_placeholder",
      name: "Store",
      shortName: "Store",
      color: "#3f7d5b",
    },
  ],
  pantry: [],
  cart: [],
  meals: [],
  plan: [],
  storeRuns: [],
  tasks: [],
  approvals: [],
  activity: [],
});
