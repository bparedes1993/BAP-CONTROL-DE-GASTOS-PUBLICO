// Reutiliza los módulos de lógica probados de la versión 2 (cubiertos por `npm test`).
// Se cargan como scripts con efecto secundario y se exponen con tipos.
import "../../../finance-model.js";
import "../../../sync-client.js";
import "../../../backup-crypto.js";
import "../../../xlsx.js";
import "../../../advisor-model.js";
import type { Expense, FinanceRecord } from "./types";

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyFn = (...args: any[]) => any;

export interface FinanceModel {
  currency: (d: { currency?: string } | undefined) => "PEN" | "USD";
  analyze: (rows: FinanceRecord[], expenses: Expense[], period: string, day: string, currency?: string) => any;
  balance: (r: FinanceRecord, rows: FinanceRecord[], expenses: Expense[]) => number;
  project: (debt: any, extra: number) => any;
  round: (n: number) => number;
  validRecord: (r: FinanceRecord) => boolean;
  dueDate: AnyFn;
  cardDueDate: (date: string, cut: number, payDay: number) => string | null;
  scheduleItems: AnyFn;
  schedules: (debt: FinanceRecord, rows: FinanceRecord[], expenses: Expense[], period: string, day: string) => any[];
}

export interface SyncLib {
  isMeta: (row: { id: string }) => boolean;
  write: (db: IDBDatabase, store: string, rows: unknown[]) => Promise<void>;
  acknowledge: (db: IDBDatabase, store: string, sent: unknown) => Promise<void>;
  replaceWithCheckpoint: (db: IDBDatabase, store: string, userId: string | null, rows: unknown[]) => Promise<void>;
  checkpoint: (db: IDBDatabase, store: string, userId: string | null) => Promise<{ exported: string; rows: any[] } | undefined>;
  clearCheckpoint: (db: IDBDatabase, store: string, userId: string | null) => Promise<void>;
  pull: (opts: {
    db: IDBDatabase;
    store: string;
    userId: string;
    cloud: any;
    kind: "expenses" | "finance";
    active: () => boolean;
    merge: (row: any) => any;
  }) => Promise<void>;
  clearCursor: (db: IDBDatabase, store: string, userId: string) => Promise<void>;
}

export interface BackupLib {
  encrypt: (data: unknown, password: string) => Promise<unknown>;
  decrypt: (data: unknown, password: string) => Promise<any>;
}

export interface XlsxLib {
  create: (rows: Expense[]) => Blob;
  createTable: (headers: string[], rows: unknown[][], moneyColumns: number[], sheet: string, ...rest: unknown[]) => Blob;
}

const w = window as any;
export const Model: FinanceModel = w.BAP_FINANCE_MODEL;
export const Sync: SyncLib = w.BAP_SYNC;
export const Backup: BackupLib = w.BAP_BACKUP;
export const Xlsx: XlsxLib = w.BAP_XLSX;

export interface AdvisorScore { value: number; grade: string; factors: { key: string; name: string; points: number; max: number; note: string }[] }
export interface AdvisorLib {
  buildSnapshot: (input: { analysis: any; expenses: Expense[]; period: string; currency: string; model: FinanceModel }) => any;
  templatePlan: (snapshot: any, monthName: string) => string;
  unsupportedFigures: (text: string, snapshot: any) => string[];
  score: (snapshot: any) => AdvisorScore;
}
export const Advisor: AdvisorLib = w.BAP_ADVISOR_MODEL;

export interface CloudConfig {
  url?: string;
  publishableKey?: string;
  accountDeletion?: boolean;
  googleLoginEnabled?: boolean;
  supportWhatsApp?: string;
  supportEmail?: string;
  aiAdvisor?: boolean;
}
export const config: CloudConfig = w.BAP_CLOUD_CONFIG || {};
