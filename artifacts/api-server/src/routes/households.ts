import { Router, type IRouter } from "express";

import { getHousehold, updateHousehold } from "../lib/store";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

router.use("/households", requireAuth);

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
  res.json({ version: record.version, updatedAt: record.updatedAt });
});

router.put("/households/:id", async (req, res) => {
  if (req.session!.householdId !== req.params.id) {
    res.status(403).json({ error: "forbidden" });
    return;
  }
  const body = (req.body ?? {}) as { data?: unknown };
  if (!body.data || typeof body.data !== "object") {
    res.status(400).json({ error: "data_required" });
    return;
  }
  const record = await updateHousehold(req.params.id, body.data);
  if (!record) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.json({ version: record.version, updatedAt: record.updatedAt });
});

export default router;
