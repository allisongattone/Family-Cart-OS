import type { Member, Role } from "./types";

export type Capability =
  | "approve_requests"
  | "edit_budget"
  | "edit_pantry"
  | "edit_cart"
  | "edit_plan"
  | "manage_members"
  | "submit_request"
  | "vote";

const MATRIX: Record<Role, Capability[]> = {
  manager: [
    "approve_requests",
    "edit_budget",
    "edit_pantry",
    "edit_cart",
    "edit_plan",
    "manage_members",
    "submit_request",
    "vote",
  ],
  co_manager: [
    "approve_requests",
    "edit_budget",
    "edit_pantry",
    "edit_cart",
    "edit_plan",
    "submit_request",
    "vote",
  ],
  // Adult helpers are trusted adults but only get edit powers when the
  // manager grants them explicitly (via Member.extraCapabilities). By default
  // they can submit requests and vote like any other adult.
  adult_helper: ["submit_request", "vote"],
  limited_member: ["submit_request", "vote"],
  child_requester: ["submit_request"],
};

export const can = (role: Role, capability: Capability): boolean =>
  MATRIX[role].includes(capability);

// A member can do a capability if their role allows it, OR if they have been
// granted it explicitly (e.g. an Adult Helper temporarily promoted to approve
// requests for the weekend). Granted-only powers cannot exceed manager scope.
export const memberCan = (member: Member, capability: Capability): boolean => {
  if (MATRIX[member.role].includes(capability)) return true;
  return (member.extraCapabilities ?? []).includes(capability);
};

// Capabilities a manager can additionally grant a non-manager member.
export const GRANTABLE: Capability[] = [
  "approve_requests",
  "edit_budget",
  "edit_pantry",
  "edit_cart",
  "edit_plan",
  "manage_members",
];
