import Database from 'better-sqlite3'
import path from 'path'
import fs from 'fs'
import { WFDOOrder, WF1Batch, WF1Container } from './types'

const DATA_DIR = path.join(process.cwd(), 'data')
const DB_PATH = path.join(DATA_DIR, 'arl.db')

let _db: Database.Database | null = null

function getDb(): Database.Database {
  if (_db) return _db
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
  _db = new Database(DB_PATH)
  try {
    _db.pragma('journal_mode = WAL')
  } catch {
    // WAL mode may fail on some Linux container filesystems — default journal is fine
  }
  migrate(_db)
  return _db
}

function migrate(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS water_report_batches (
      id                 TEXT PRIMARY KEY,
      status             TEXT NOT NULL DEFAULT 'pending_review',
      received_at        TEXT NOT NULL,
      sender             TEXT NOT NULL,
      subject            TEXT,
      gmail_id           TEXT UNIQUE,
      source_format      TEXT NOT NULL DEFAULT 'excel',
      containers         TEXT NOT NULL DEFAULT '[]',
      container_count    INTEGER NOT NULL DEFAULT 0,
      reviewed_at        TEXT,
      sheets_written_at  TEXT
    );
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS delivery_orders (
      id                   TEXT PRIMARY KEY,
      status               TEXT NOT NULL DEFAULT 'pending_redaction',
      received_at          TEXT NOT NULL,
      sender               TEXT NOT NULL,
      subject              TEXT,
      gmail_id             TEXT UNIQUE,
      pdf_path             TEXT,
      container_number     TEXT,
      master_bl            TEXT,
      arrival_date         TEXT,
      consignee            TEXT,
      consignee_address    TEXT,
      cargo_description    TEXT,
      packages             TEXT,
      weight_kg            TEXT,
      weight_lb            TEXT,
      port_location        TEXT,
      seal_number          TEXT,
      nvo_name             TEXT,
      customer             TEXT NOT NULL DEFAULT '',
      carrier_email        TEXT,
      carrier_notes        TEXT,
      packing_list_attached INTEGER NOT NULL DEFAULT 0,
      processed_at         TEXT NOT NULL,
      sent_at              TEXT
    );
  `)
  // Add customer column to existing DBs that predate this migration
  try { db.exec(`ALTER TABLE delivery_orders ADD COLUMN customer TEXT NOT NULL DEFAULT ''`) } catch { /* already exists */ }
  // Add redacted_at column to existing DBs that predate this migration
  try { db.exec(`ALTER TABLE delivery_orders ADD COLUMN redacted_at TEXT`) } catch { /* already exists */ }

  db.exec(`
    CREATE TABLE IF NOT EXISTS eta_updates (
      id           TEXT PRIMARY KEY,
      gmail_id     TEXT UNIQUE,
      processed_at TEXT NOT NULL,
      subject      TEXT,
      sender       TEXT,
      updates      TEXT NOT NULL DEFAULT '[]'
    );
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS skipped_gmail_ids (
      gmail_id    TEXT NOT NULL,
      workflow    TEXT NOT NULL DEFAULT 'wfdo',
      skipped_at  TEXT NOT NULL,
      PRIMARY KEY (gmail_id, workflow)
    );
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS sheets_queue (
      id            TEXT PRIMARY KEY,
      batch_id      TEXT NOT NULL,
      sheet         TEXT NOT NULL,
      status        TEXT NOT NULL DEFAULT 'pending',
      retries       INTEGER NOT NULL DEFAULT 0,
      next_retry_at TEXT,
      error         TEXT,
      result        TEXT,
      created_at    TEXT NOT NULL,
      updated_at    TEXT NOT NULL
    );
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS poll_signals (
      id         TEXT PRIMARY KEY,
      poller     TEXT NOT NULL,
      created_at TEXT NOT NULL,
      processed  INTEGER NOT NULL DEFAULT 0
    );
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS watch_state (
      service    TEXT PRIMARY KEY,
      expires_at TEXT NOT NULL,
      history_id TEXT
    );
  `)
}

function rowToOrder(row: Record<string, unknown>): WFDOOrder {
  return {
    id: row.id as string,
    status: row.status as WFDOOrder['status'],
    receivedAt: row.received_at as string,
    sender: row.sender as string,
    subject: (row.subject as string) ?? '',
    gmailId: (row.gmail_id as string) ?? undefined,
    pdfPath: (row.pdf_path as string) ?? undefined,
    containerNumber: (row.container_number as string) ?? '',
    masterBL: (row.master_bl as string) ?? '',
    arrivalDate: (row.arrival_date as string) ?? '',
    consignee: (row.consignee as string) ?? '',
    consigneeAddress: (row.consignee_address as string) ?? '',
    cargoDescription: (row.cargo_description as string) ?? '',
    packages: (row.packages as string) ?? '',
    weightKg: (row.weight_kg as string) ?? '',
    weightLb: (row.weight_lb as string) ?? '',
    portLocation: (row.port_location as string) ?? '',
    sealNumber: (row.seal_number as string) ?? '',
    nvoName: (row.nvo_name as string) ?? '',
    customer: (row.customer as string) ?? '',
    carrierEmail: (row.carrier_email as string) ?? '',
    carrierNotes: (row.carrier_notes as string) ?? '',
    packingListAttached: Boolean(row.packing_list_attached),
    processedAt: row.processed_at as string,
    sentAt: (row.sent_at as string) ?? undefined,
    redactedAt: (row.redacted_at as string) ?? undefined,
  }
}

export function insertDOOrder(order: WFDOOrder): void {
  const db = getDb()
  db.prepare(`
    INSERT OR IGNORE INTO delivery_orders (
      id, status, received_at, sender, subject, gmail_id, pdf_path,
      container_number, master_bl, arrival_date, consignee, consignee_address,
      cargo_description, packages, weight_kg, weight_lb, port_location,
      seal_number, nvo_name, customer, carrier_email, carrier_notes,
      packing_list_attached, processed_at, sent_at
    ) VALUES (
      @id, @status, @receivedAt, @sender, @subject, @gmailId, @pdfPath,
      @containerNumber, @masterBL, @arrivalDate, @consignee, @consigneeAddress,
      @cargoDescription, @packages, @weightKg, @weightLb, @portLocation,
      @sealNumber, @nvoName, @customer, @carrierEmail, @carrierNotes,
      @packingListAttached, @processedAt, @sentAt
    )
  `).run({
    ...order,
    packingListAttached: order.packingListAttached ? 1 : 0,
    gmailId: order.gmailId ?? null,
    pdfPath: order.pdfPath ?? null,
    sentAt: order.sentAt ?? null,
    customer: order.customer ?? '',
  })
}

export function updateDOOrder(id: string, updates: Partial<WFDOOrder>): void {
  const db = getDb()
  const current = getDOOrder(id)
  if (!current) return
  const merged = { ...current, ...updates }
  db.prepare(`
    UPDATE delivery_orders SET
      status = @status,
      carrier_email = @carrierEmail,
      carrier_notes = @carrierNotes,
      container_number = @containerNumber,
      master_bl = @masterBL,
      arrival_date = @arrivalDate,
      consignee = @consignee,
      consignee_address = @consigneeAddress,
      cargo_description = @cargoDescription,
      packages = @packages,
      weight_kg = @weightKg,
      weight_lb = @weightLb,
      port_location = @portLocation,
      customer = @customer,
      sent_at = @sentAt
    WHERE id = @id
  `).run({
    id,
    status: merged.status,
    carrierEmail: merged.carrierEmail,
    carrierNotes: merged.carrierNotes,
    containerNumber: merged.containerNumber,
    masterBL: merged.masterBL,
    arrivalDate: merged.arrivalDate,
    consignee: merged.consignee,
    consigneeAddress: merged.consigneeAddress,
    cargoDescription: merged.cargoDescription,
    packages: merged.packages,
    weightKg: merged.weightKg,
    weightLb: merged.weightLb,
    portLocation: merged.portLocation,
    customer: merged.customer ?? '',
    sentAt: merged.sentAt ?? null,
  })
}

export function getDOOrder(id: string): WFDOOrder | undefined {
  const db = getDb()
  const row = db.prepare('SELECT * FROM delivery_orders WHERE id = ?').get(id) as Record<string, unknown> | undefined
  return row ? rowToOrder(row) : undefined
}

export function updateDORedactedAt(id: string): void {
  const db = getDb()
  db.prepare('UPDATE delivery_orders SET redacted_at = ? WHERE id = ?').run(new Date().toISOString(), id)
}

export function getAllDOOrders(): WFDOOrder[] {
  const db = getDb()
  const rows = db.prepare('SELECT * FROM delivery_orders ORDER BY received_at DESC').all() as Record<string, unknown>[]
  return rows.map(rowToOrder)
}

export function getPendingDOOrders(): WFDOOrder[] {
  const db = getDb()
  const rows = db.prepare(
    "SELECT * FROM delivery_orders WHERE status != 'sent' ORDER BY received_at DESC"
  ).all() as Record<string, unknown>[]
  return rows.map(rowToOrder)
}

export function gmailIdExists(gmailId: string): boolean {
  const db = getDb()
  const row = db.prepare('SELECT 1 FROM delivery_orders WHERE gmail_id = ?').get(gmailId)
  return Boolean(row)
}

// ---------------------------------------------------------------------------
// WF1 — Water Report Batches
// ---------------------------------------------------------------------------

function rowToBatch(row: Record<string, unknown>): WF1Batch {
  return {
    id: row.id as string,
    status: row.status as WF1Batch['status'],
    receivedAt: row.received_at as string,
    sender: row.sender as string,
    subject: (row.subject as string) ?? '',
    gmailId: (row.gmail_id as string) ?? undefined,
    sourceFormat: (row.source_format as WF1Batch['sourceFormat']) ?? 'excel',
    containers: JSON.parse((row.containers as string) ?? '[]') as WF1Container[],
    containerCount: row.container_count as number,
    reviewedAt: (row.reviewed_at as string) ?? undefined,
    sheetsWrittenAt: (row.sheets_written_at as string) ?? undefined,
  }
}

export function insertWF1Batch(batch: Omit<WF1Batch, 'containerCount'>): void {
  const db = getDb()
  db.prepare(`
    INSERT OR IGNORE INTO water_report_batches
      (id, status, received_at, sender, subject, gmail_id, source_format, containers, container_count)
    VALUES
      (@id, @status, @receivedAt, @sender, @subject, @gmailId, @sourceFormat, @containers, @containerCount)
  `).run({
    id: batch.id,
    status: batch.status,
    receivedAt: batch.receivedAt,
    sender: batch.sender,
    subject: batch.subject ?? null,
    gmailId: batch.gmailId ?? null,
    sourceFormat: batch.sourceFormat,
    containers: JSON.stringify(batch.containers),
    containerCount: batch.containers.length,
  })
}

export function updateWF1BatchStatus(
  id: string,
  status: WF1Batch['status'],
  extra?: { reviewedAt?: string; sheetsWrittenAt?: string }
): void {
  const db = getDb()
  db.prepare(`
    UPDATE water_report_batches
    SET status = @status, reviewed_at = @reviewedAt, sheets_written_at = @sheetsWrittenAt
    WHERE id = @id
  `).run({
    id,
    status,
    reviewedAt: extra?.reviewedAt ?? null,
    sheetsWrittenAt: extra?.sheetsWrittenAt ?? null,
  })
}

export function getWF1Batch(id: string): WF1Batch | undefined {
  const db = getDb()
  const row = db.prepare('SELECT * FROM water_report_batches WHERE id = ?').get(id) as Record<string, unknown> | undefined
  return row ? rowToBatch(row) : undefined
}

export function getPendingWF1Batches(): WF1Batch[] {
  const db = getDb()
  const rows = db.prepare(
    "SELECT * FROM water_report_batches WHERE status = 'pending_review' ORDER BY received_at DESC"
  ).all() as Record<string, unknown>[]
  return rows.map(rowToBatch)
}

export function getAllWF1Batches(): WF1Batch[] {
  const db = getDb()
  const rows = db.prepare('SELECT * FROM water_report_batches ORDER BY received_at DESC').all() as Record<string, unknown>[]
  return rows.map(rowToBatch)
}

export function wf1GmailIdExists(gmailId: string): boolean {
  const db = getDb()
  const row = db.prepare('SELECT 1 FROM water_report_batches WHERE gmail_id = ?').get(gmailId)
  return Boolean(row)
}

// ---------------------------------------------------------------------------
// ETA Updates
// ---------------------------------------------------------------------------

export function markGmailSkipped(gmailId: string, workflow: 'wfdo' | 'wf1' | 'eta' | 'team3'): void {
  const db = getDb()
  db.prepare('INSERT OR IGNORE INTO skipped_gmail_ids (gmail_id, workflow, skipped_at) VALUES (?, ?, ?)').run(gmailId, workflow, new Date().toISOString())
}

export function isGmailSkipped(gmailId: string, workflow: 'wfdo' | 'wf1' | 'eta' | 'team3'): boolean {
  const db = getDb()
  return Boolean(db.prepare('SELECT 1 FROM skipped_gmail_ids WHERE gmail_id = ? AND workflow = ?').get(gmailId, workflow))
}

export function etaUpdateGmailIdExists(gmailId: string): boolean {
  const db = getDb()
  const row = db.prepare('SELECT 1 FROM eta_updates WHERE gmail_id = ?').get(gmailId)
  return Boolean(row)
}

// ---------------------------------------------------------------------------
// Dashboard data
// ---------------------------------------------------------------------------

export interface DashboardData {
  lfdExpired: WF1Container[]
  lfdUrgent: WF1Container[]       // today or tomorrow
  lfdSoon: WF1Container[]         // 3–5 days
  lfdSafe: WF1Container[]         // 6+ days
  lfdUnknown: WF1Container[]      // no ETA or freeDays — LFD cannot be computed
  pendingWF1Count: number
  pendingDOCount: number
  readyDOCount: number
  weeklyArrivals: { date: string; containers: WF1Container[] }[]
  locationSummary: { location: string; count: number }[]
}

export function getDashboardData(): DashboardData {
  const db = getDb()

  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayStr = today.toISOString().slice(0, 10)
  const tomorrowStr = new Date(today.getTime() + 1 * 86400000).toISOString().slice(0, 10)
  const in5DaysStr = new Date(today.getTime() + 5 * 86400000).toISOString().slice(0, 10)
  const in7DaysStr = new Date(today.getTime() + 7 * 86400000).toISOString().slice(0, 10)

  // All approved batches newest-first; deduplicate containers by container# (keep latest)
  const rows = db.prepare(
    "SELECT received_at, containers FROM water_report_batches WHERE status = 'approved' ORDER BY received_at DESC"
  ).all() as { received_at: string; containers: string }[]

  const seen = new Set<string>()
  const allContainers: WF1Container[] = []

  for (const row of rows) {
    let containers: WF1Container[] = []
    try { containers = JSON.parse(row.containers) } catch { continue }
    for (const c of containers) {
      if (c.containerNumber && !seen.has(c.containerNumber)) {
        seen.add(c.containerNumber)
        allContainers.push(c)
      }
    }
  }

  const lfdExpired: WF1Container[] = []
  const lfdUrgent: WF1Container[] = []
  const lfdSoon: WF1Container[] = []
  const lfdSafe: WF1Container[] = []
  const lfdUnknown: WF1Container[] = []

  for (const c of allContainers) {
    if (!c.lfd) {
      lfdUnknown.push(c)
      continue
    }
    const lfd = c.lfd.slice(0, 10)
    if (lfd < todayStr) {
      lfdExpired.push(c)
    } else if (lfd <= tomorrowStr) {
      lfdUrgent.push(c)
    } else if (lfd <= in5DaysStr) {
      lfdSoon.push(c)
    } else {
      lfdSafe.push(c)
    }
  }

  const pendingWF1 = db.prepare(
    "SELECT COUNT(*) as cnt FROM water_report_batches WHERE status = 'pending_review'"
  ).get() as { cnt: number }

  const pendingDO = db.prepare(
    "SELECT COUNT(*) as cnt FROM delivery_orders WHERE status = 'pending_redaction'"
  ).get() as { cnt: number }

  const readyDO = db.prepare(
    "SELECT COUNT(*) as cnt FROM delivery_orders WHERE status = 'redacted'"
  ).get() as { cnt: number }

  const weeklyMap = new Map<string, WF1Container[]>()
  for (const c of allContainers) {
    if (!c.eta) continue
    const eta = c.eta.slice(0, 10)
    if (eta >= todayStr && eta <= in7DaysStr) {
      if (!weeklyMap.has(eta)) weeklyMap.set(eta, [])
      weeklyMap.get(eta)!.push(c)
    }
  }
  const weeklyArrivals = Array.from(weeklyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, containers]) => ({ date, containers }))

  const locationMap = new Map<string, number>()
  for (const c of allContainers) {
    const loc = c.destination || 'Unknown'
    locationMap.set(loc, (locationMap.get(loc) ?? 0) + 1)
  }
  const locationSummary = Array.from(locationMap.entries())
    .sort(([, a], [, b]) => b - a)
    .map(([location, count]) => ({ location, count }))

  return {
    lfdExpired,
    lfdUrgent,
    lfdSoon,
    lfdSafe,
    lfdUnknown,
    pendingWF1Count: pendingWF1.cnt,
    pendingDOCount: pendingDO.cnt,
    readyDOCount: readyDO.cnt,
    weeklyArrivals,
    locationSummary,
  }
}

export function getDataFingerprint(): string {
  const db = getDb()
  const wf1 = db.prepare(
    "SELECT COUNT(*) as cnt, COALESCE(MAX(received_at), '') as latest, SUM(CASE WHEN status='pending_review' THEN 1 ELSE 0 END) as pending FROM water_report_batches"
  ).get() as { cnt: number; latest: string; pending: number }
  const dos = db.prepare(
    "SELECT COUNT(*) as cnt, SUM(CASE WHEN status IN ('pending_redaction','redacted') THEN 1 ELSE 0 END) as active FROM delivery_orders"
  ).get() as { cnt: number; active: number }
  return `${wf1.cnt}:${wf1.latest}:${wf1.pending}:${dos.cnt}:${dos.active}`
}

// ---------------------------------------------------------------------------
// Sheets Write Queue (Phase 2)
// ---------------------------------------------------------------------------

export type SheetTarget = 'load_board' | 'master_list'
export type QueueStatus = 'pending' | 'writing' | 'done' | 'failed'

export interface SheetsQueueEntry {
  id: string
  batchId: string
  sheet: SheetTarget
  status: QueueStatus
  retries: number
  nextRetryAt?: string
  error?: string
  result?: string
  createdAt: string
  updatedAt: string
}

function rowToQueueEntry(row: Record<string, unknown>): SheetsQueueEntry {
  return {
    id: row.id as string,
    batchId: row.batch_id as string,
    sheet: row.sheet as SheetTarget,
    status: row.status as QueueStatus,
    retries: row.retries as number,
    nextRetryAt: (row.next_retry_at as string) ?? undefined,
    error: (row.error as string) ?? undefined,
    result: (row.result as string) ?? undefined,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  }
}

export function enqueueSheetWrite(batchId: string, sheet: SheetTarget): string {
  const db = getDb()
  const id = require('crypto').randomUUID() as string
  const now = new Date().toISOString()
  db.prepare(`
    INSERT INTO sheets_queue (id, batch_id, sheet, status, retries, created_at, updated_at)
    VALUES (@id, @batchId, @sheet, 'pending', 0, @now, @now)
  `).run({ id, batchId, sheet, now })
  return id
}

export function getSheetsSyncStatus(batchId: string): {
  loadBoard: SheetsQueueEntry | null
  masterList: SheetsQueueEntry | null
} {
  const db = getDb()
  const rows = db.prepare(
    'SELECT * FROM sheets_queue WHERE batch_id = ? ORDER BY created_at ASC'
  ).all(batchId) as Record<string, unknown>[]
  const entries = rows.map(rowToQueueEntry)
  return {
    loadBoard: entries.find((e) => e.sheet === 'load_board') ?? null,
    masterList: entries.find((e) => e.sheet === 'master_list') ?? null,
  }
}

export function claimNextSheetQueueEntry(): SheetsQueueEntry | null {
  const db = getDb()
  const now = new Date().toISOString()
  const row = db.prepare(`
    SELECT * FROM sheets_queue
    WHERE status = 'pending'
      AND (next_retry_at IS NULL OR next_retry_at <= ?)
    ORDER BY created_at ASC
    LIMIT 1
  `).get(now) as Record<string, unknown> | undefined
  if (!row) return null
  db.prepare(`
    UPDATE sheets_queue SET status = 'writing', updated_at = ? WHERE id = ?
  `).run(now, row.id as string)
  return rowToQueueEntry({ ...row, status: 'writing' })
}

export function markSheetQueueDone(id: string, result: string): void {
  const db = getDb()
  db.prepare(`
    UPDATE sheets_queue SET status = 'done', result = @result, error = NULL, updated_at = @now WHERE id = @id
  `).run({ id, result, now: new Date().toISOString() })
}

export function markSheetQueueFailed(id: string, error: string, currentRetries: number): void {
  const db = getDb()
  const MAX_RETRIES = 5
  const retries = currentRetries + 1
  const now = new Date().toISOString()
  if (retries >= MAX_RETRIES) {
    db.prepare(`
      UPDATE sheets_queue SET status = 'failed', retries = @retries, error = @error, updated_at = @now WHERE id = @id
    `).run({ id, retries, error, now })
  } else {
    const backoffSeconds = Math.min(30 * Math.pow(2, retries - 1), 300)
    const nextRetryDate = new Date(Date.now() + backoffSeconds * 1000)
    db.prepare(`
      UPDATE sheets_queue
      SET status = 'pending', retries = @retries, error = @error, next_retry_at = @nextRetry, updated_at = @now
      WHERE id = @id
    `).run({ id, retries, error, nextRetry: nextRetryDate.toISOString(), now })
  }
}

export function requeueFailedSheetWrites(batchId: string): void {
  const db = getDb()
  const now = new Date().toISOString()
  db.prepare(`
    UPDATE sheets_queue
    SET status = 'pending', retries = 0, error = NULL, next_retry_at = NULL, updated_at = @now
    WHERE batch_id = @batchId AND status = 'failed'
  `).run({ batchId, now })
}

export function setSheetsWrittenAt(batchId: string): void {
  const db = getDb()
  const all = db.prepare(
    "SELECT status FROM sheets_queue WHERE batch_id = ?"
  ).all(batchId) as { status: string }[]
  if (all.length === 0) return
  const allDone = all.every((r) => r.status === 'done')
  if (allDone) {
    db.prepare(`
      UPDATE water_report_batches SET sheets_written_at = ? WHERE id = ?
    `).run(new Date().toISOString(), batchId)
  }
}

// ---------------------------------------------------------------------------
// Poll Signals (Phase 3 — Gmail Push)
// ---------------------------------------------------------------------------

export type PollerName = 'wfdo' | 'wf1' | 'team3' | 'eta'

export function insertPollSignal(poller: PollerName): void {
  const db = getDb()
  const id = require('crypto').randomUUID() as string
  db.prepare(
    'INSERT INTO poll_signals (id, poller, created_at, processed) VALUES (?, ?, ?, 0)'
  ).run(id, poller, new Date().toISOString())
}

export function getPendingPollSignals(): { id: string; poller: PollerName }[] {
  const db = getDb()
  return db.prepare(
    'SELECT id, poller FROM poll_signals WHERE processed = 0 ORDER BY created_at ASC'
  ).all() as { id: string; poller: PollerName }[]
}

export function markPollSignalProcessed(id: string): void {
  const db = getDb()
  db.prepare('UPDATE poll_signals SET processed = 1 WHERE id = ?').run(id)
}

// ---------------------------------------------------------------------------
// Watch State (Phase 3 — Gmail Push registration)
// ---------------------------------------------------------------------------

export function getWatchExpiry(service: string): string | null {
  const db = getDb()
  const row = db.prepare('SELECT expires_at FROM watch_state WHERE service = ?').get(service) as { expires_at: string } | undefined
  return row?.expires_at ?? null
}

export function setWatchState(service: string, expiresAt: string, historyId?: string): void {
  const db = getDb()
  db.prepare(`
    INSERT INTO watch_state (service, expires_at, history_id)
    VALUES (@service, @expiresAt, @historyId)
    ON CONFLICT (service) DO UPDATE SET expires_at = @expiresAt, history_id = @historyId
  `).run({ service, expiresAt, historyId: historyId ?? null })
}

export function insertETAUpdate(record: {
  id: string
  gmailId: string
  subject: string
  sender: string
  updates: import('./claude').ETAUpdate[]
}): void {
  const db = getDb()
  db.prepare(`
    INSERT OR IGNORE INTO eta_updates (id, gmail_id, processed_at, subject, sender, updates)
    VALUES (@id, @gmailId, @processedAt, @subject, @sender, @updates)
  `).run({
    id: record.id,
    gmailId: record.gmailId,
    processedAt: new Date().toISOString(),
    subject: record.subject,
    sender: record.sender,
    updates: JSON.stringify(record.updates),
  })
}
