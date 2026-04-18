export type Role =
  | "manager"
  | "co_manager"
  | "adult_helper"
  | "limited_member"
  | "child_requester";

export const ROLE_LABEL: Record<Role, string> = {
  manager: "Manager",
  co_manager: "Co-Manager",
  adult_helper: "Adult Helper",
  limited_member: "Limited Member",
  child_requester: "Child Requester",
};

export type Member = {
  id: string;
  name: string;
  role: Role;
  age?: number;
  avatarColor: string;
  initials: string;
  dietary: string[]; // e.g. "low-carb", "no-pork"
  dislikes: string[]; // foods they refuse
  likes: string[]; // foods they love
  fallbacks: string[]; // safe foods if nothing else works
  notes?: string;
  notify: boolean;
  // Manager-granted extra powers on top of the member's role defaults.
  extraCapabilities?: import("./permissions").Capability[];
  // Planned member who hasn't joined yet (record exists but no session has
  // been created for them). When `true` the member shows as pending in the UI.
  invitePending?: boolean;
  // Email captured during create-household for "invite now" members.
  inviteEmail?: string;
  // Set when an invite email has been queued/delivered for this member.
  inviteSentAt?: string;
  // Last error code from the email provider, if delivery failed. Cleared on
  // a successful resend.
  inviteLastError?: string;
};

// User-facing role labels used in the create-household form. They map onto
// the internal roles above (with age < 13 always forced to child).
export type CreateMemberRole = "co_admin" | "adult" | "teen" | "child";

export const CREATE_ROLE_LABEL: Record<CreateMemberRole, string> = {
  co_admin: "Co-admin",
  adult: "Adult",
  teen: "Teen",
  child: "Child",
};

export type Store = {
  id: string;
  name: string;
  color: string;
  shortName: string;
};

export type ItemCategory =
  | "produce"
  | "meat"
  | "dairy"
  | "pantry"
  | "frozen"
  | "snacks"
  | "beverages"
  | "household"
  | "personal_care"
  | "bakery"
  | "breakfast";

export const CATEGORY_LABEL: Record<ItemCategory, string> = {
  produce: "Produce",
  meat: "Meat",
  dairy: "Dairy",
  pantry: "Pantry",
  frozen: "Frozen",
  snacks: "Snacks",
  beverages: "Beverages",
  household: "Household",
  personal_care: "Personal Care",
  bakery: "Bakery",
  breakfast: "Breakfast",
};

export type PantryLocation =
  | "pantry"
  | "fridge"
  | "freezer"
  | "snacks"
  | "household";

export const PANTRY_LABEL: Record<PantryLocation, string> = {
  pantry: "Pantry",
  fridge: "Fridge",
  freezer: "Freezer",
  snacks: "Snacks",
  household: "Household",
};

export type RestockEntry = {
  at: string;
  delta: number;
  by?: string; // memberId
};

export type PantryItem = {
  id: string;
  name: string;
  category: ItemCategory;
  location: PantryLocation;
  unit: string; // "ct", "lb", "oz", "box"
  stock: number;
  capacity: number; // full stock target
  lowThreshold: number;
  recurringStaple: boolean;
  autoAddToCart: boolean;
  expiresAt?: string; // ISO date
  freshnessDays?: number;
  lastRestockedAt?: string;
  preferredStoreId?: string;
  estimatedPrice: number;
  notes?: string;
  restockLog?: RestockEntry[];
  // Archived items are kept on file (with their history) but hidden from
  // the active inventory and excluded from auto-cart logic.
  archived?: boolean;
};

export type Priority = "must" | "nice" | "later";

export const PRIORITY_LABEL: Record<Priority, string> = {
  must: "Must Buy",
  nice: "Nice to Have",
  later: "Later",
};

export type CartStatus = "pending" | "approved" | "purchased";

export type CartItem = {
  id: string;
  name: string;
  category: ItemCategory;
  storeId: string;
  qty: number;
  unit: string;
  estimatedPrice: number;
  priority: Priority;
  status: CartStatus;
  source: "manual" | "plan" | "staple" | "request";
  pantryItemId?: string;
  requestedById?: string;
  note?: string;
  addedAt: string;
  // When tagged to a planned store run, completing that run automatically
  // flips this item to "purchased".
  storeRunId?: string;
};

export type MealSlot = "breakfast" | "lunch" | "dinner" | "snack";

export const MEAL_LABEL: Record<MealSlot, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snack",
};

export type Meal = {
  id: string;
  name: string;
  slot: MealSlot;
  effort: "low" | "medium" | "high";
  microwaveable: boolean;
  lowCarb: boolean;
  spicy: boolean;
  acidic: boolean;
  ingredients: string[]; // pantry item names (lowercase match)
  forbiddenTags: string[]; // dietary tags it conflicts with, e.g. "no-pork"
  estimatedCost: number;
  tags: string[]; // descriptive: "comfort", "quick"
};

export type PlannedMeal = {
  id: string;
  day: number; // 0-6 (Mon..Sun)
  slot: MealSlot;
  mealId: string;
  pinned: boolean;
};

export type StoreRun = {
  id: string;
  storeId: string;
  scheduledFor: string; // ISO datetime
  assignedToId?: string;
  status: "planned" | "in_progress" | "done";
};

export type Task = {
  id: string;
  title: string;
  assignedToId?: string;
  due?: string;
  done: boolean;
};

export type ApprovalVote = {
  memberId: string;
  vote: "up" | "down";
  at: string;
};

export type Approval = {
  id: string;
  type: "request" | "budget_change";
  title: string;
  detail: string;
  requestedById: string;
  requestedAt: string;
  status: "pending" | "approved" | "denied";
  decidedById?: string;
  decidedAt?: string;
  decisionNote?: string;
  votes?: ApprovalVote[];
  // For requests:
  cartItemDraft?: Partial<CartItem> & { name: string; storeId: string };
};

export type ActivityEntry = {
  id: string;
  at: string;
  actorId: string;
  kind:
    | "approval"
    | "denial"
    | "request"
    | "cart_add"
    | "cart_purchase"
    | "pantry_restock"
    | "plan_regenerate"
    | "role_change";
  summary: string;
};

export type Household = {
  id: string;
  name: string;
  // Server-generated invite credential. Separate from `name` — renaming the
  // household never changes this code. Other devices use it to join.
  inviteCode?: string;
  weeklyBudget: number;
  currentUserId: string; // who is "logged in" in the demo
  members: Member[];
  stores: Store[];
  pantry: PantryItem[];
  cart: CartItem[];
  meals: Meal[]; // meal library
  plan: PlannedMeal[]; // current week
  storeRuns: StoreRun[];
  tasks: Task[];
  approvals: Approval[];
  activity: ActivityEntry[];
};

export type StoreStrategy = "cheapest" | "fewest_stops" | "balanced";
