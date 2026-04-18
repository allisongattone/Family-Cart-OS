import { Router, type IRouter } from "express";
import crypto from "node:crypto";

import {
  createHousehold,
  createSession,
  deleteSession,
  findHouseholdByCode,
  generateInviteCode,
  updateHousehold,
} from "../lib/store";
import {
  EmailNotConfiguredError,
  sendInviteEmail,
} from "../lib/email";
import { logger } from "../lib/logger";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

type MemberLike = { id?: unknown; name?: unknown };

const ROLE_MAP: Record<string, string> = {
  owner: "manager",
  co_admin: "co_manager",
  adult: "adult_helper",
  teen: "limited_member",
  child: "child_requester",
};

const PALETTE = [
  "#3f7d5b",
  "#c97a2c",
  "#5a6c8c",
  "#a85a7a",
  "#7a9c4f",
  "#8c5a9c",
  "#c95a5a",
  "#5a9c8c",
];

function pickColor(seed: string): string {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length]!;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "??";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[1]![0]!).toUpperCase();
}

function newMemberId(): string {
  return `m_${crypto.randomBytes(5).toString("hex")}`;
}

function isValidEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

function findMember(
  data: unknown,
  memberName: string,
): { id: string; name: string } | null {
  if (!data || typeof data !== "object") return null;
  const members = (data as { members?: unknown }).members;
  if (!Array.isArray(members)) return null;
  const target = memberName.trim().toLowerCase();
  for (const m of members as MemberLike[]) {
    if (
      typeof m?.id === "string" &&
      typeof m?.name === "string" &&
      m.name.trim().toLowerCase() === target
    ) {
      return { id: m.id, name: m.name };
    }
  }
  return null;
}

type IncomingMember = {
  name?: unknown;
  age?: unknown;
  role?: unknown;
  invitePreference?: unknown;
  email?: unknown;
};

router.post("/household-auth/signup", async (req, res) => {
  const body = (req.body ?? {}) as {
    householdName?: unknown;
    creatorName?: unknown;
    inviteOthers?: unknown;
    members?: unknown;
  };

  const householdName =
    typeof body.householdName === "string" ? body.householdName.trim() : "";
  const creatorName =
    typeof body.creatorName === "string" ? body.creatorName.trim() : "";

  if (!householdName) {
    res.status(400).json({ error: "household_name_required" });
    return;
  }
  if (householdName.length > 60) {
    res.status(400).json({ error: "household_name_too_long" });
    return;
  }
  if (!creatorName) {
    res.status(400).json({ error: "creator_name_required" });
    return;
  }
  if (creatorName.length > 40) {
    res.status(400).json({ error: "creator_name_too_long" });
    return;
  }

  const inviteOthers = body.inviteOthers === true;
  const rawMembers: IncomingMember[] = Array.isArray(body.members)
    ? (body.members as IncomingMember[])
    : [];
  if (rawMembers.length > 19) {
    res.status(400).json({ error: "too_many_members" });
    return;
  }

  type PlannedMember = {
    id: string;
    name: string;
    role: string;
    age: number;
    avatarColor: string;
    initials: string;
    dietary: string[];
    dislikes: string[];
    likes: string[];
    fallbacks: string[];
    notify: boolean;
    invitePending: boolean;
    inviteEmail?: string;
    inviteSentAt?: string;
    inviteLastError?: string;
  };

  const plannedMembers: PlannedMember[] = [];
  for (let i = 0; i < rawMembers.length; i++) {
    const m = rawMembers[i]!;
    const name = typeof m.name === "string" ? m.name.trim() : "";
    if (!name) {
      res.status(400).json({ error: "member_name_required" });
      return;
    }
    if (name.length > 40) {
      res.status(400).json({ error: "member_name_too_long" });
      return;
    }
    const age =
      typeof m.age === "number" && Number.isFinite(m.age) && m.age >= 0
        ? Math.floor(m.age)
        : NaN;
    if (!Number.isFinite(age) || age < 0 || age > 120) {
      res.status(400).json({ error: "member_age_invalid" });
      return;
    }
    const requestedRole =
      typeof m.role === "string" ? m.role.toLowerCase() : "";
    const internalRole =
      age < 13 ? "child_requester" : (ROLE_MAP[requestedRole] ?? "");
    if (!internalRole) {
      res.status(400).json({ error: "member_role_invalid" });
      return;
    }

    let inviteEmail: string | undefined;
    let invitePending = true;
    if (inviteOthers && m.invitePreference === "now") {
      const email = typeof m.email === "string" ? m.email.trim() : "";
      if (!email || !isValidEmail(email)) {
        res.status(400).json({ error: "member_email_invalid" });
        return;
      }
      inviteEmail = email;
    }

    plannedMembers.push({
      id: newMemberId(),
      name,
      role: internalRole,
      age,
      avatarColor: pickColor(name + i),
      initials: initialsOf(name),
      dietary: [],
      dislikes: [],
      likes: [],
      fallbacks: [],
      notify: age >= 13,
      invitePending,
      inviteEmail,
    });
  }

  // Generate a unique invite code
  let inviteCode = "";
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = generateInviteCode();
    const exists = await findHouseholdByCode(candidate);
    if (!exists) {
      inviteCode = candidate;
      break;
    }
  }
  if (!inviteCode) {
    res.status(500).json({ error: "invite_code_generation_failed" });
    return;
  }

  const ownerId = newMemberId();
  const owner = {
    id: ownerId,
    name: creatorName,
    role: "manager",
    avatarColor: pickColor(creatorName),
    initials: initialsOf(creatorName),
    dietary: [],
    dislikes: [],
    likes: [],
    fallbacks: [],
    notify: true,
    invitePending: false,
  };

  const now = new Date().toISOString();
  const householdData = {
    id: "",
    name: householdName,
    inviteCode,
    weeklyBudget: 0,
    currentUserId: ownerId,
    members: [owner, ...plannedMembers],
    // Seed a single neutral store so the cart/pantry/family UIs (which assume
    // at least one store exists for "preferred store" selectors) keep working
    // for fresh households. Owners can rename or add more in store settings.
    stores: [
      {
        id: `s_${crypto.randomBytes(4).toString("hex")}`,
        name: "My Store",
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
    activity: [
      {
        id: `ac_${crypto.randomBytes(4).toString("hex")}`,
        at: now,
        actorId: ownerId,
        kind: "role_change",
        summary: `${creatorName} created the household`,
      },
    ],
  };

  try {
    const record = await createHousehold({
      code: inviteCode,
      data: householdData,
      buildData: (id) => ({ ...householdData, id }),
    });

    // Deliver "invite now" emails. We do this inline so the timestamps land
    // in the initial household record the client receives.
    const toInvite = plannedMembers.filter(
      (m) => typeof m.inviteEmail === "string" && m.inviteEmail.length > 0,
    );
    let inviteResults: {
      sent: number;
      failed: number;
      configured: boolean;
    } = { sent: 0, failed: 0, configured: true };

    if (toInvite.length > 0) {
      let configured = true;
      const updates = await Promise.all(
        toInvite.map(async (m) => {
          try {
            await sendInviteEmail({
              to: m.inviteEmail!,
              toName: m.name,
              householdName,
              inviterName: creatorName,
              inviteCode,
            });
            return { id: m.id, sentAt: new Date().toISOString() };
          } catch (err) {
            if (err instanceof EmailNotConfiguredError) {
              configured = false;
              return { id: m.id, error: "email_not_configured" };
            }
            logger.error(
              { err, memberId: m.id },
              "invite_email_send_failed",
            );
            return { id: m.id, error: "send_failed" };
          }
        }),
      );
      const updateById = new Map(updates.map((u) => [u.id, u]));
      const finalData = {
        ...householdData,
        id: record.id,
        members: (
          record.data as {
            members: { id: string; [k: string]: unknown }[];
          }
        ).members.map((m) => {
          const u = updateById.get(m.id);
          if (!u) return m;
          if (u.sentAt) {
            return { ...m, inviteSentAt: u.sentAt, inviteLastError: undefined };
          }
          return { ...m, inviteLastError: u.error };
        }),
      };
      const updated = await updateHousehold(record.id, finalData);
      if (updated) record.version = updated.version;
      inviteResults = {
        sent: updates.filter((u) => u.sentAt).length,
        failed: updates.filter((u) => !u.sentAt).length,
        configured,
      };
    }

    const session = await createSession({
      householdId: record.id,
      memberId: ownerId,
    });
    res.status(201).json({
      token: session.token,
      householdId: record.id,
      memberId: ownerId,
      inviteCode,
      version: record.version,
      invites: inviteResults,
    });
  } catch (err) {
    if ((err as { code?: string }).code === "EXISTS") {
      // Extremely unlikely after the unique-check loop.
      res.status(409).json({ error: "household_exists" });
      return;
    }
    throw err;
  }
});

router.post("/household-auth/login", async (req, res) => {
  const { code, memberName } = (req.body ?? {}) as {
    code?: string;
    memberName?: string;
  };

  if (!code || typeof code !== "string") {
    res.status(400).json({ error: "code_required" });
    return;
  }
  if (!memberName || typeof memberName !== "string") {
    res.status(400).json({ error: "member_name_required" });
    return;
  }

  const record = await findHouseholdByCode(code);
  if (!record) {
    res.status(404).json({ error: "household_not_found" });
    return;
  }

  const member = findMember(record.data, memberName);
  if (!member) {
    res.status(404).json({ error: "member_not_found" });
    return;
  }

  const session = await createSession({
    householdId: record.id,
    memberId: member.id,
  });
  res.json({
    token: session.token,
    householdId: record.id,
    memberId: member.id,
    inviteCode: record.code,
    version: record.version,
  });
});

router.post("/household-auth/logout", requireAuth, async (req, res) => {
  if (req.session) await deleteSession(req.session.token);
  res.status(204).end();
});

router.get("/household-auth/me", requireAuth, (req, res) => {
  res.json({
    householdId: req.session!.householdId,
    memberId: req.session!.memberId,
  });
});

export default router;
