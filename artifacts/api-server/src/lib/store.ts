import { promises as fs } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

import { logger } from "./logger";

export type HouseholdRecord = {
  id: string;
  code: string;
  data: unknown;
  version: number;
  updatedAt: string;
};

export type Session = {
  token: string;
  householdId: string;
  memberId: string;
  createdAt: string;
};

type StoreShape = {
  households: Record<string, HouseholdRecord>;
  sessions: Record<string, Session>;
};

const DATA_DIR = path.resolve(process.cwd(), ".data");
const DATA_FILE = path.join(DATA_DIR, "households.json");

const state: StoreShape = {
  households: {},
  sessions: {},
};

let loaded = false;
let saveTimer: NodeJS.Timeout | null = null;

async function load(): Promise<void> {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw) as StoreShape;
    if (parsed && typeof parsed === "object") {
      state.households = parsed.households ?? {};
      state.sessions = parsed.sessions ?? {};
      logger.info(
        {
          households: Object.keys(state.households).length,
          sessions: Object.keys(state.sessions).length,
        },
        "Loaded household store from disk",
      );
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      logger.warn({ err }, "Failed to load household store; starting fresh");
    }
  }
}

function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void persist();
  }, 250);
}

async function persist(): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${DATA_FILE}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(state), "utf8");
    await fs.rename(tmp, DATA_FILE);
  } catch (err) {
    logger.error({ err }, "Failed to persist household store");
  }
}

function normalizeCode(code: string): string {
  return code.trim().toLowerCase();
}

// Friendly invite codes. Avoid characters that look alike (0/O, 1/I/L).
const INVITE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export function generateInviteCode(): string {
  const bytes = crypto.randomBytes(8);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += INVITE_ALPHABET[bytes[i]! % INVITE_ALPHABET.length];
  }
  // Format as two groups of 4 for readability (e.g. abcd-2xyz).
  return `${out.slice(0, 4)}-${out.slice(4, 8)}`;
}

export async function findHouseholdByCode(
  code: string,
): Promise<HouseholdRecord | null> {
  await load();
  const norm = normalizeCode(code);
  for (const h of Object.values(state.households)) {
    if (h.code === norm) return h;
  }
  return null;
}

export async function getHousehold(
  id: string,
): Promise<HouseholdRecord | null> {
  await load();
  return state.households[id] ?? null;
}

export async function createHousehold(input: {
  code: string;
  data: unknown;
}): Promise<HouseholdRecord> {
  await load();
  const norm = normalizeCode(input.code);
  if (!norm) throw new Error("household code is required");

  const existing = await findHouseholdByCode(norm);
  if (existing) {
    throw Object.assign(new Error("household_exists"), { code: "EXISTS" });
  }

  const id = `hh_${crypto.randomBytes(6).toString("hex")}`;
  const record: HouseholdRecord = {
    id,
    code: norm,
    data: input.data,
    version: 1,
    updatedAt: new Date().toISOString(),
  };
  state.households[id] = record;
  scheduleSave();
  return record;
}

export async function updateHousehold(
  id: string,
  data: unknown,
): Promise<HouseholdRecord | null> {
  await load();
  const existing = state.households[id];
  if (!existing) return null;
  existing.data = data;
  existing.version += 1;
  existing.updatedAt = new Date().toISOString();
  scheduleSave();
  return existing;
}

export async function createSession(input: {
  householdId: string;
  memberId: string;
}): Promise<Session> {
  await load();
  const token = crypto.randomBytes(24).toString("hex");
  const session: Session = {
    token,
    householdId: input.householdId,
    memberId: input.memberId,
    createdAt: new Date().toISOString(),
  };
  state.sessions[token] = session;
  scheduleSave();
  return session;
}

export async function getSession(token: string): Promise<Session | null> {
  await load();
  return state.sessions[token] ?? null;
}

export async function deleteSession(token: string): Promise<void> {
  await load();
  if (state.sessions[token]) {
    delete state.sessions[token];
    scheduleSave();
  }
}
