import { Router } from "express";
import { requireMainAdmin } from "../middlewares/adminAuth";
import { listFeatures, setFeatureEnabled, FEATURE_DEFINITIONS } from "../lib/features";

const router = Router();

router.get("/settings/features", requireMainAdmin, async (_req, res): Promise<void> => {
  const features = await listFeatures();
  res.json(features);
});

router.patch("/settings/features/:key", requireMainAdmin, async (req, res): Promise<void> => {
  const key = Array.isArray(req.params.key) ? req.params.key[0]! : req.params.key;
  const def = FEATURE_DEFINITIONS.find((f) => f.key === key);
  if (!def) {
    res.status(404).json({ error: "Unknown feature key" });
    return;
  }
  const { enabled } = req.body as { enabled?: unknown };
  if (typeof enabled !== "boolean") {
    res.status(400).json({ error: "enabled must be a boolean" });
    return;
  }
  await setFeatureEnabled(key, enabled);
  const features = await listFeatures();
  const updated = features.find((f) => f.key === key)!;
  res.json(updated);
});

export default router;
