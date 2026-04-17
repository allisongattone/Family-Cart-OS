import {
  index,
  integer,
  jsonb,
  pgTable,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";

export const householdsTable = pgTable(
  "households",
  {
    id: varchar("id").primaryKey(),
    code: varchar("code").notNull().unique(),
    data: jsonb("data").notNull(),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index("IDX_households_code").on(table.code)],
);

export const householdSessionsTable = pgTable(
  "household_sessions",
  {
    token: varchar("token").primaryKey(),
    householdId: varchar("household_id")
      .notNull()
      .references(() => householdsTable.id, { onDelete: "cascade" }),
    memberId: varchar("member_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("IDX_household_sessions_household").on(table.householdId)],
);

export type HouseholdRow = typeof householdsTable.$inferSelect;
export type HouseholdSessionRow = typeof householdSessionsTable.$inferSelect;
