import { Router, type IRouter, type Request, type Response } from "express";
import { openai } from "@workspace/integrations-openai-ai-server";

const router: IRouter = Router();

type SuggestMealBody = {
  prompt?: unknown;
  pantry?: unknown;
  restrictions?: unknown;
  dislikes?: unknown;
  effort?: unknown;
};

router.post("/ai/suggest-meal", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const MAX_PROMPT = 500;
  const MAX_ITEM = 60;
  const cleanList = (xs: unknown, cap: number): string[] => {
    if (!Array.isArray(xs)) return [];
    return xs
      .filter((s): s is string => typeof s === "string")
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s.length <= MAX_ITEM)
      .slice(0, cap);
  };

  const body = (req.body ?? {}) as SuggestMealBody;
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) {
    res.status(400).json({ error: "prompt is required" });
    return;
  }
  if (prompt.length > MAX_PROMPT) {
    res.status(400).json({ error: `prompt must be <= ${MAX_PROMPT} characters` });
    return;
  }
  const pantry = cleanList(body.pantry, 60);
  const restrictions = cleanList(body.restrictions, 20);
  const dislikes = cleanList(body.dislikes, 20);
  const effort =
    body.effort === "low" || body.effort === "medium" || body.effort === "high"
      ? body.effort
      : "medium";

  const system = [
    "You are a meal-planning assistant for a busy household.",
    "Reply with a single concise meal suggestion (3-5 short paragraphs max).",
    "Structure: 1) Meal name, 2) why it fits, 3) ingredients (highlight what is already in pantry), 4) ~5 step method.",
    "Respect dietary restrictions strictly. Avoid disliked ingredients.",
    "Match the requested effort level. Plain text, no markdown headings, no emojis.",
  ].join(" ");

  const userMsg = [
    `Request: ${prompt}`,
    `Effort level: ${effort}`,
    pantry.length ? `Pantry available: ${pantry.join(", ")}` : "Pantry: (unknown)",
    restrictions.length
      ? `Dietary restrictions across the household: ${restrictions.join(", ")}`
      : "Dietary restrictions: none",
    dislikes.length
      ? `Disliked ingredients to avoid: ${dislikes.join(", ")}`
      : "Disliked ingredients: none",
  ].join("\n");

  try {
    const completion = await openai.chat.completions.create({
      model: "gpt-5.2",
      max_completion_tokens: 8192,
      messages: [
        { role: "system", content: system },
        { role: "user", content: userMsg },
      ],
    });

    const suggestion = completion.choices[0]?.message?.content?.trim() ?? "";
    if (!suggestion) {
      res.status(502).json({ error: "Empty response from model" });
      return;
    }
    res.json({ suggestion });
  } catch (err) {
    req.log.error({ err }, "AI suggest-meal error");
    res.status(500).json({ error: "AI request failed" });
  }
});

export default router;
