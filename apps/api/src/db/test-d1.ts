import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

const MIGRATIONS = ["0000_initial.sql", "0001_resale_tables.sql"] as const;

/** In-memory SQLite with the real migrations behind the subset of D1 that drizzle uses, including atomic `batch`. */
export function createSqliteD1(): { d1: D1Database; count: (table: string) => number } {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of MIGRATIONS) {
    sqlite.exec(readFileSync(resolve(import.meta.dirname, "../../drizzle", file), "utf8"));
  }

  const makeStmt = (sql: string, params: readonly SQLInputValue[] = []) => ({
    bind(...values: SQLInputValue[]) {
      return makeStmt(sql, values);
    },
    async all() {
      return { results: sqlite.prepare(sql).all(...params), success: true, meta: {} };
    },
    async raw() {
      return sqlite
        .prepare(sql)
        .all(...params)
        .map((row) => Object.values(row));
    },
    runSync() {
      sqlite.prepare(sql).run(...params);
      return { results: [], success: true, meta: {} };
    },
    async run() {
      return this.runSync();
    },
    async first() {
      return sqlite.prepare(sql).get(...params) ?? null;
    },
  });

  const d1 = {
    prepare: (sql: string) => makeStmt(sql),
    async batch(statements: readonly ReturnType<typeof makeStmt>[]) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement.runSync());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  } as unknown as D1Database;
  const count = (table: string) =>
    Number(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.["n"]);
  return { d1, count };
}
