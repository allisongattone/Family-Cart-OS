import { Router, type IRouter } from "express";

import {
  createHousehold,
  createSession,
  deleteSession,
  findHouseholdByCode,
} from "../lib/store";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

type MemberLike = { id?: unknown; name?: unknown };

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

router.post("/household-auth/signup", async (req, res) => {
  const { code, household, memberName } = (req.body ?? {}) as {
    code?: string;
    household?: unknown;
    memberName?: string;
  };

  if (!code || typeof code !== "string" || !code.trim()) {
    res.status(400).json({ error: "code_required" });
    return;
  }
  if (!household || typeof household !== "object") {
    res.status(400).json({ error: "household_required" });
    return;
  }
  if (!memberName || typeof memberName !== "string") {
    res.status(400).json({ error: "member_name_required" });
    return;
  }

  const member = findMember(household, memberName);
  if (!member) {
    res.status(400).json({ error: "member_not_in_household" });
    return;
  }

  try {
    const record = await createHousehold({ code, data: household });
    const session = await createSession({
      householdId: record.id,
      memberId: member.id,
    });
    res.status(201).json({
      token: session.token,
      householdId: record.id,
      memberId: member.id,
      version: record.version,
    });
  } catch (err) {
    if ((err as { code?: string }).code === "EXISTS") {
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
