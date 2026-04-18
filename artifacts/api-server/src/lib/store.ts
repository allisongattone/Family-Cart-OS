import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { eq } from "drizzle-orm";

import {
  db,
  householdSessionsTable,
  householdsTable,
} from "@workspace/db";

import { mergeHouseholdData } from "./merge";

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

export type HouseholdUpdateEvent = {
  householdId: string;
  version: number;
  updatedAt: string;
};

const householdEvents = new EventEmitter();
householdEvents.setMaxListeners(0);

export function onHouseholdUpdate(
  householdId: string,
  listener: (evt: HouseholdUpdateEvent) => void,
): () => void {
  const channel = `update:${householdId}`;
  householdEvents.on(channel, listener);
  return () => {
    householdEvents.off(channel, listener);
  };
}

function emitHouseholdUpdate(evt: HouseholdUpdateEvent): void {
  householdEvents.emit(`update:${evt.householdId}`, evt);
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
  return `${out.slice(0, 4)}-${out.slice(4, 8)}`;
}

function rowToRecord(row: typeof householdsTable.$inferSelect): HouseholdRecord {
  return {
    id: row.id,
    code: row.code,
    data: row.data,
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function findHouseholdByCode(
  code: string,
): Promise<HouseholdRecord | null> {
  const norm = normalizeCode(code);
  if (!norm) return null;
  const [row] = await db
    .select()
    .from(householdsTable)
    .where(eq(householdsTable.code, norm));
  return row ? rowToRecord(row) : null;
}

export async function getHousehold(
  id: string,
): Promise<HouseholdRecord | null> {
  const [row] = await db
    .select()
    .from(householdsTable)
    .where(eq(householdsTable.id, id));
  return row ? rowToRecord(row) : null;
}

export async function createHousehold(input: {
  code: string;
  data: unknown;
  buildData?: (id: string) => unknown;
}): Promise<HouseholdRecord> {
  const norm = normalizeCode(input.code);
  if (!norm) throw new Error("household code is required");

  const id = `hh_${crypto.randomBytes(6).toString("hex")}`;
  const data = input.buildData ? input.buildData(id) : input.data;
  try {
    const [row] = await db
      .insert(householdsTable)
      .values({
        id,
        code: norm,
        data: data as Record<string, unknown>,
        version: 1,
      })
      .returning();
    return rowToRecord(row!);
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "23505") {
      throw Object.assign(new Error("household_exists"), { code: "EXISTS" });
    }
    throw err;
  }
}

export async function updateHousehold(
  id: string,
  data: unknown,
): Promise<HouseholdRecord | null> {
  const [existing] = await db
    .select()
    .from(householdsTable)
    .where(eq(householdsTable.id, id));
  if (!existing) return null;
  const [row] = await db
    .update(householdsTable)
    .set({
      data: data as Record<string, unknown>,
      version: existing.version + 1,
      updatedAt: new Date(),
    })
    .where(eq(householdsTable.id, id))
    .returning();
  if (!row) return null;
  const record = rowToRecord(row);
  emitHouseholdUpdate({
    householdId: record.id,
    version: record.version,
    updatedAt: record.updatedAt,
  });
  return record;
}

export async function mergeHousehold(
  id: string,
  base: unknown,
  next: unknown,
): Promise<HouseholdRecord | null> {
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(householdsTable)
      .where(eq(householdsTable.id, id));
    if (!existing) return null;
    const merged = mergeHouseholdData(existing.data, base, next);
    const [row] = await tx
      .update(householdsTable)
      .set({
        data: merged as Record<string, unknown>,
        version: existing.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(householdsTable.id, id))
      .returning();
    return row ? rowToRecord(row) : null;
  });
}

export async function createSession(input: {
  householdId: string;
  memberId: string;
}): Promise<Session> {
  const token = crypto.randomBytes(24).toString("hex");
  const [row] = await db
    .insert(householdSessionsTable)
    .values({
      token,
      householdId: input.householdId,
      memberId: input.memberId,
    })
    .returning();
  return {
    token: row!.token,
    householdId: row!.householdId,
    memberId: row!.memberId,
    createdAt: row!.createdAt.toISOString(),
  };
}

export async function getSession(token: string): Promise<Session | null> {
  const [row] = await db
    .select()
    .from(householdSessionsTable)
    .where(eq(householdSessionsTable.token, token));
  if (!row) return null;
  return {
    token: row.token,
    householdId: row.householdId,
    memberId: row.memberId,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function deleteSession(token: string): Promise<void> {
  await db
    .delete(householdSessionsTable)
    .where(eq(householdSessionsTable.token, token));
}
