import type { NextFunction, Request, Response } from "express";

import { getSession, type Session } from "../lib/store";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      session?: Session;
    }
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.header("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) {
    res.status(401).json({ error: "missing_token" });
    return;
  }
  const session = await getSession(match[1]!);
  if (!session) {
    res.status(401).json({ error: "invalid_token" });
    return;
  }
  req.session = session;
  next();
}
