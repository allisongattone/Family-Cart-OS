import type { Role } from "./types";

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
  adult_helper: [
    "edit_pantry",
    "edit_cart",
    "edit_plan",
    "submit_request",
    "vote",
  ],
  limited_member: ["submit_request", "vote"],
  child_requester: ["submit_request"],
};

export const can = (role: Role, capability: Capability): boolean =>
  MATRIX[role].includes(capability);
