import { Router, type IRouter } from "express";

import {
  EmailNotConfiguredError,
  sendInviteEmail,
} from "../lib/email";
import { logger } from "../lib/logger";
import {
  getHousehold,
  mergeHousehold,
  onHouseholdUpdate,
  updateHousehold,
} from "../lib/store";
import { requireAuth } from "../middlewares/auth";

const MAX_LONG_POLL_MS = 25_000;

const router: IRouter = Router();

router.use("/households", requireAuth);

type ResendMember = {
  id: string;
  name?: string;
  role?: string;
  inviteEmail?: string;
  invitePending?: boolean;
};

type ResendData = {
  name?: string;
  inviteCode?: string;
  members?: ResendMember[];
};

router.get("/households/:id", async (req, res) => {
  if (req.session!.householdId !== req.params.id) {
    res.status(403).json({ error: "forbidden" });
    return;
  }
  const record = await getHousehold(req.params.id);
  if (!record) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.json({
    id: record.id,
    code: record.code,
    data: record.data,
    version: record.version,
    updatedAt: record.updatedAt,
  });
});

router.get("/households/:id/version", async (req, res) => {
  if (req.session!.householdId !== req.params.id) {
    res.status(403).json({ error: "forbidden" });
    return;
  }
  const record = await getHousehold(req.params.id);
  if (!record) {
    res.status(404).json({ error: "not_found" });
    return;
  }

  const sinceRaw = req.query["since"];
  const waitRaw = req.query["wait"];
  const since =
    typeof sinceRaw === "string" ? Number.parseInt(sinceRaw, 10) : NaN;
  const waitMs = (() => {
    if (typeof waitRaw !== "string") return 0;
    const n = Number.parseInt(waitRaw, 10);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(n * 1000, MAX_LONG_POLL_MS);
  })();

  // Fast path: caller has no version, or already behind, or no wait requested.
  if (
    !Number.isFinite(since) ||
    record.version > since ||
    waitMs === 0
  ) {
    res.json({ version: record.version, updatedAt: record.updatedAt });
    return;
  }

  // Long-poll: wait for an update event or timeout.
  let settled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let unsubscribe = () => {};

  const finish = (version: number, updatedAt: string) => {
    if (settled) return;
    settled = true;
    if (timer) clearTimeout(timer);
    unsubscribe();
    if (!res.writableEnded) {
      res.json({ version, updatedAt });
    }
  };

  unsubscribe = onHouseholdUpdate(req.params.id, (evt) => {
    if (evt.version > since) finish(evt.version, evt.updatedAt);
  });

  timer = setTimeout(() => {
    finish(record.version, record.updatedAt);
  }, waitMs);

  req.on("close", () => {
    if (settled) return;
    settled = true;
    if (timer) clearTimeout(timer);
    unsubscribe();
  });
});

router.put("/households/:id", async (req, res) => {
  if (req.session!.householdId !== req.params.id) {
    res.status(403).json({ error: "forbidden" });
    return;
  }
  const body = (req.body ?? {}) as { data?: unknown; base?: unknown };
  if (!body.data || typeof body.data !== "object") {
    res.status(400).json({ error: "data_required" });
    return;
  }
  // Enforce the single-Owner invariant. The household must always have
  // exactly one member with role "manager" — losing the Owner would leave
  // the household with nobody who can manage members or transfer ownership.
  const incoming = body.data as { members?: Array<{ role?: string }> };
  if (Array.isArray(incoming.members)) {
    const ownerCount = incoming.members.filter(
      (m) => m && m.role === "manager",
    ).length;
    if (ownerCount !== 1) {
      res
        .status(400)
        .json({ error: "invalid_owner_count", ownerCount });
      return;
    }
  }
  // When the client provides the base snapshot it last saw from the server,
  // perform a per-record three-way merge so concurrent edits from another
  // device don't get clobbered. Without a base we fall back to the original
  // last-write-wins behaviour for compatibility.
  const record =
    body.base !== undefined && body.base !== null && typeof body.base === "object"
      ? await mergeHousehold(req.params.id, body.base, body.data)
      : await updateHousehold(req.params.id, body.data);
  if (!record) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.json({
    version: record.version,
    updatedAt: record.updatedAt,
    data: record.data,
  });
});

router.post(
  "/households/:id/invites/:memberId/resend",
  async (req, res) => {
    if (req.session!.householdId !== req.params.id) {
      res.status(403).json({ error: "forbidden" });
      return;
    }
    const record = await getHousehold(req.params.id);
    if (!record) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const data = (record.data ?? {}) as ResendData;
    const members = Array.isArray(data.members) ? data.members : [];
    const me = members.find((m) => m.id === req.session!.memberId);
    if (!me || (me.role !== "manager" && me.role !== "co_manager")) {
      res.status(403).json({ error: "not_allowed" });
      return;
    }
    const target = members.find((m) => m.id === req.params.memberId);
    if (!target) {
      res.status(404).json({ error: "member_not_found" });
      return;
    }
    if (!target.invitePending) {
      res.status(400).json({ error: "member_already_joined" });
      return;
    }
    if (
      typeof target.inviteEmail !== "string" ||
      target.inviteEmail.length === 0
    ) {
      res.status(400).json({ error: "no_invite_email" });
      return;
    }
    if (typeof data.inviteCode !== "string" || !data.inviteCode) {
      res.status(500).json({ error: "missing_invite_code" });
      return;
    }

    let sentAt: string | undefined;
    let errorCode: string | undefined;
    try {
      await sendInviteEmail({
        to: target.inviteEmail,
        toName: target.name,
        householdName: data.name ?? "your household",
        inviterName: me.name ?? "A household manager",
        inviteCode: data.inviteCode,
      });
      sentAt = new Date().toISOString();
    } catch (err) {
      if (err instanceof EmailNotConfiguredError) {
        errorCode = "email_not_configured";
      } else {
        logger.error(
          { err, memberId: target.id },
          "invite_email_resend_failed",
        );
        errorCode = "send_failed";
      }
    }

    const nextData = {
      ...data,
      members: members.map((m) =>
        m.id === target.id
          ? sentAt
            ? { ...m, inviteSentAt: sentAt, inviteLastError: undefined }
            : { ...m, inviteLastError: errorCode }
          : m,
      ),
    };
    const updated = await updateHousehold(req.params.id, nextData);

    if (errorCode) {
      res.status(502).json({
        error: errorCode,
        version: updated?.version ?? record.version,
      });
      return;
    }
    res.json({
      sentAt,
      version: updated?.version ?? record.version,
    });
  },
);

export default router;
