import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2";
import { getMysqlPool } from "./localDatabase";
import { MAX_PAPER_POSITIONS, type PaperTrade, type PaperStrategy } from "./paperTrade";

const ledgerNames = {
  stoch98: { file: "paper-trades.json", table: "app_paper_trades" },
  "early-volume": { file: "paper-trades-early-volume.json", table: "app_paper_trades_early_volume" },
} as const;
let queue = Promise.resolve();
const schemas: Partial<Record<PaperStrategy, Promise<unknown>>> = {};

async function database(strategy: PaperStrategy) {
  const pool = getMysqlPool();
  schemas[strategy] ??= pool.query(`CREATE TABLE IF NOT EXISTS ${ledgerNames[strategy].table} (
    id CHAR(36) PRIMARY KEY, securityId VARCHAR(16) NOT NULL, symbol VARCHAR(80) NOT NULL,
    entry DOUBLE NOT NULL, stop DOUBLE NOT NULL, quantity BIGINT NOT NULL,
    capital DOUBLE NOT NULL, riskPercent DOUBLE NOT NULL, openedAt CHAR(24) NOT NULL,
    exitPrice DOUBLE NULL, closedAt CHAR(24) NULL
  ) ENGINE=InnoDB`).catch(error => { delete schemas[strategy]; throw error; });
  await schemas[strategy];
  return pool;
}

async function readLocal(file: string): Promise<PaperTrade[]> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

function updateLocal(file: string, change: (trades: PaperTrade[]) => void) {
  const task = queue.then(async () => {
    const trades = await readLocal(file);
    change(trades);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, JSON.stringify(trades));
      await fs.rename(temporary, file);
    } finally {
      await fs.rm(temporary, { force: true });
    }
  });
  queue = task.catch(() => {});
  return task;
}

export async function listPaperTrades(strategy: PaperStrategy = "stoch98"): Promise<PaperTrade[]> {
  const file = path.join(process.cwd(), ".data", ledgerNames[strategy].file);
  if (!process.env.DATABASE_URL) return (await readLocal(file)).reverse();
  const [rows] = await (await database(strategy)).query<(PaperTrade & RowDataPacket)[]>(
    `SELECT * FROM ${ledgerNames[strategy].table} ORDER BY openedAt DESC, id DESC`,
  );
  return rows;
}

export async function openPaperTrade(trade: PaperTrade, strategy: PaperStrategy = "stoch98") {
  const file = path.join(process.cwd(), ".data", ledgerNames[strategy].file);
  if (!process.env.DATABASE_URL) {
    let inserted = false;
    await updateLocal(file, trades => {
      if (trades.some(existing => existing.id === trade.id) ||
          trades.filter(existing => existing.closedAt === null).length >= MAX_PAPER_POSITIONS) return;
      trades.push(trade);
      inserted = true;
    });
    return inserted;
  }
  const connection = await (await database(strategy)).getConnection();
  const lockName = `${ledgerNames[strategy].table}:open`;
  try {
    // Serialize the count and insert across workers sharing the MySQL ledger.
    const [[lock]] = await connection.query<(RowDataPacket & { acquired: number | null })[]>(
      "SELECT GET_LOCK(?, 5) AS acquired", [lockName],
    );
    if (lock.acquired !== 1) throw new Error("Could not acquire the Paper Trade entry lock");
    const [[{ openCount }]] = await connection.query<(RowDataPacket & { openCount: number })[]>(
      `SELECT COUNT(*) AS openCount FROM ${ledgerNames[strategy].table} WHERE closedAt IS NULL`,
    );
    if (openCount >= MAX_PAPER_POSITIONS) return false;
    await connection.execute(
      `INSERT INTO ${ledgerNames[strategy].table} (id, securityId, symbol, entry, stop, quantity, capital, riskPercent, openedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [trade.id, trade.securityId, trade.symbol, trade.entry, trade.stop, trade.quantity, trade.capital, trade.riskPercent, trade.openedAt],
    );
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ER_DUP_ENTRY") return false;
    throw error;
  } finally {
    try {
      await connection.query("SELECT RELEASE_LOCK(?)", [lockName]);
      connection.release();
    } catch {
      connection.destroy();
    }
  }
}

export async function closePaperTrade(id: string, exitPrice: number, closedAt = new Date().toISOString(), strategy: PaperStrategy = "stoch98") {
  const file = path.join(process.cwd(), ".data", ledgerNames[strategy].file);
  if (!process.env.DATABASE_URL) return updateLocal(file, trades => {
    const trade = trades.find(trade => trade.id === id);
    if (trade?.closedAt === null) Object.assign(trade, { exitPrice, closedAt });
  });
  await (await database(strategy)).execute(
    `UPDATE ${ledgerNames[strategy].table} SET exitPrice = ?, closedAt = ? WHERE id = ? AND closedAt IS NULL`,
    [exitPrice, closedAt, id],
  );
}
