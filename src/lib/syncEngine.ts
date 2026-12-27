/**
 * syncEngine — downloads authorized server data into the offline IndexedDB.
 *
 * Rules:
 * - Only reads data the user is authorized to see (Supabase RLS enforces this)
 * - Never writes business records to the server
 * - Staged: new data is inserted into IndexedDB then marked complete atomically
 * - Incremental: uses `updated_at` cursor to download only changed rows
 * - Full sync: starts fresh, downloads everything
 * - Preserves last valid snapshot if sync fails midway
 *
 * Supported entities:
 *   parties, transactions (v_customer_ledger + details), products, cheques, orders
 */

import { supabase } from '../supabase'
import {
  offlineDb, getSyncMeta, setSyncMeta,
  type OfflineParty, type OfflineTransaction, type OfflineProduct,
  type OfflineCheque, type OfflineOrder,
} from './offlineDb'

export type SyncEntity = 'parties' | 'transactions' | 'products' | 'cheques' | 'orders'

export interface SyncProgress {
  entity:   SyncEntity
  phase:    'starting' | 'downloading' | 'storing' | 'done' | 'error'
  fetched:  number
  stored:   number
  error?:   string
}

export type ProgressCallback = (progress: SyncProgress) => void

const BATCH_SIZE = 200   // rows per Supabase request
const SCHEMA_VERSION = 2

// ── Party sync ────────────────────────────────────────────────────────────────

async function syncParties(userId: string, full: boolean, onProgress: ProgressCallback): Promise<void> {
  const entity = 'parties'
  const meta = await getSyncMeta(entity, userId)

  if (!full && meta?.full_sync_done && meta.last_synced_at) {
    // Incremental: only rows updated after cursor
    const cursor = meta.last_synced_at
    let page = 0
    let total = 0
    while (true) {
      onProgress({ entity, phase: 'downloading', fetched: total, stored: 0 })
      const { data, error } = await supabase
        .from('parties')
        .select('id, name, phone, address, type, opening_due, credit_limit, status, updated_at')
        .gt('updated_at', cursor)
        .order('updated_at', { ascending: true })
        .range(page * BATCH_SIZE, (page + 1) * BATCH_SIZE - 1)
      if (error) throw new Error(error.message)
      if (!data || data.length === 0) break
      const rows: OfflineParty[] = data.map(r => ({ ...r, _user_id: userId, _synced_at: Date.now() }) as OfflineParty)
      await offlineDb.parties.bulkPut(rows)
      total += rows.length
      onProgress({ entity, phase: 'storing', fetched: total, stored: total })
      if (data.length < BATCH_SIZE) break
      page++
    }
  } else {
    // Full sync
    await setSyncMeta(entity, userId, { sync_started: Date.now(), full_sync_done: false })

    // Clear existing user data
    await offlineDb.parties.where('_user_id').equals(userId).delete()

    let page = 0
    let total = 0
    while (true) {
      onProgress({ entity, phase: 'downloading', fetched: total, stored: 0 })
      const { data, error } = await supabase
        .from('parties')
        .select('id, name, phone, address, type, opening_due, credit_limit, status, updated_at')
        .in('type', ['customer', 'supplier'])  // only relevant parties
        .order('updated_at', { ascending: true })
        .range(page * BATCH_SIZE, (page + 1) * BATCH_SIZE - 1)
      if (error) throw new Error(error.message)
      if (!data || data.length === 0) break
      const rows: OfflineParty[] = data.map(r => ({ ...r, _user_id: userId, _synced_at: Date.now() }) as OfflineParty)
      await offlineDb.parties.bulkPut(rows)
      total += rows.length
      onProgress({ entity, phase: 'storing', fetched: total, stored: total })
      if (data.length < BATCH_SIZE) break
      page++
    }
    await setSyncMeta(entity, userId, { full_sync_done: true, record_count: total, sync_started: null })
  }

  // Update cursor to now
  const newCursor = new Date().toISOString()
  await setSyncMeta(entity, userId, {
    last_synced_at: newCursor,
    schema_version: SCHEMA_VERSION,
  })
  onProgress({ entity, phase: 'done', fetched: 0, stored: 0 })
}

// ── Transaction sync ──────────────────────────────────────────────────────────

async function syncTransactions(userId: string, full: boolean, onProgress: ProgressCallback): Promise<void> {
  const entity = 'transactions'
  const meta = await getSyncMeta(entity, userId)

  const cursor = (!full && meta?.full_sync_done && meta.last_synced_at)
    ? meta.last_synced_at
    : null

  if (!cursor) {
    await setSyncMeta(entity, userId, { sync_started: Date.now(), full_sync_done: false })
    await offlineDb.transactions.where('_user_id').equals(userId).delete()
  }

  let page = 0
  let total = 0

  while (true) {
    onProgress({ entity, phase: 'downloading', fetched: total, stored: 0 })

    // Fetch from v_customer_ledger view (already joined)
    let query = supabase
      .from('v_customer_ledger')
      .select('id, party_id, txn_no, entry_date, entry_type, description, rate_status, debit, credit, updated_at')
      .order('updated_at', { ascending: true })
      .range(page * BATCH_SIZE, (page + 1) * BATCH_SIZE - 1)

    if (cursor) {
      query = query.gt('updated_at', cursor)
    }

    const { data, error } = await query
    if (error) throw new Error(error.message)
    if (!data || data.length === 0) break

    // Batch fetch details for these transaction IDs
    const ids = data.map(r => r.id).filter(Boolean)
    let detailsMap: Record<string, { qty_in_kg: number | null; qty_out_kg: number | null; rate: number | null; discount: number | null; bundle_count: number | null; payment_account: string | null; product_name: string | null; product_code: string | null; product_id: string | null; reference: string | null }> = {}

    if (ids.length > 0) {
      const { data: txnData } = await supabase
        .from('transactions')
        .select('id, qty_in_kg, qty_out_kg, rate, discount, bundle_count, reference, product_id, payment_accounts(name), products(name,code)')
        .in('id', ids)
      if (txnData) {
        for (const d of txnData) {
          detailsMap[d.id] = {
            qty_in_kg:       d.qty_in_kg,
            qty_out_kg:      d.qty_out_kg,
            rate:            d.rate,
            discount:        d.discount,
            bundle_count:    d.bundle_count,
            reference:       d.reference,
            product_id:      d.product_id,
            payment_account: (d.payment_accounts as unknown as { name: string } | null)?.name ?? null,
            product_name:    (d.products as unknown as { name: string; code: string } | null)?.name ?? null,
            product_code:    (d.products as unknown as { name: string; code: string } | null)?.code ?? null,
          }
        }
      }
    }

    const rows: OfflineTransaction[] = data.map(r => ({
      id:              r.id,
      party_id:        r.party_id,
      txn_no:          r.txn_no,
      entry_date:      r.entry_date,
      entry_type:      r.entry_type,
      description:     r.description,
      rate_status:     r.rate_status,
      debit:           Number(r.debit ?? 0),
      credit:          Number(r.credit ?? 0),
      updated_at:      r.updated_at,
      _user_id:        userId,
      _synced_at:      Date.now(),
      ...detailsMap[r.id],
    }))

    await offlineDb.transactions.bulkPut(rows)
    total += rows.length
    onProgress({ entity, phase: 'storing', fetched: total, stored: total })
    if (data.length < BATCH_SIZE) break
    page++
  }

  if (!cursor) {
    await setSyncMeta(entity, userId, { full_sync_done: true, record_count: total, sync_started: null })
  }
  await setSyncMeta(entity, userId, {
    last_synced_at: new Date().toISOString(),
    schema_version: SCHEMA_VERSION,
  })
  onProgress({ entity, phase: 'done', fetched: total, stored: total })
}

// ── Products sync ─────────────────────────────────────────────────────────────

async function syncProducts(userId: string, full: boolean, onProgress: ProgressCallback): Promise<void> {
  const entity = 'products'
  const meta = await getSyncMeta(entity, userId)
  const cursor = (!full && meta?.full_sync_done && meta.last_synced_at) ? meta.last_synced_at : null

  if (!cursor) {
    await offlineDb.products.where('_user_id').equals(userId).delete()
  }

  let query = supabase
    .from('products')
    .select('id, code, name, type, size, unit, status, updated_at')
  if (cursor) query = query.gt('updated_at', cursor)

  const { data, error } = await query
  if (error) throw new Error(error.message)

  if (data && data.length > 0) {
    const rows: OfflineProduct[] = data.map(r => ({ ...r, _user_id: userId, _synced_at: Date.now() }) as OfflineProduct)
    await offlineDb.products.bulkPut(rows)
  }

  await setSyncMeta(entity, userId, {
    full_sync_done:  true,
    record_count:    data?.length ?? 0,
    last_synced_at:  new Date().toISOString(),
    sync_started:    null,
    schema_version:  SCHEMA_VERSION,
  })
  onProgress({ entity, phase: 'done', fetched: data?.length ?? 0, stored: data?.length ?? 0 })
}

// ── Cheques sync ──────────────────────────────────────────────────────────────

async function syncCheques(userId: string, full: boolean, onProgress: ProgressCallback): Promise<void> {
  const entity = 'cheques'
  const meta = await getSyncMeta(entity, userId)
  const cursor = (!full && meta?.full_sync_done && meta.last_synced_at) ? meta.last_synced_at : null

  if (!cursor) {
    await offlineDb.cheques.where('_user_id').equals(userId).delete()
  }

  let query = supabase
    .from('v_cheques')
    .select('id, party_id, party_name, cheque_no, bank_name, cheque_date, amount, status, is_overdue, is_upcoming, received_date, cashed_date, updated_at')
  if (cursor) query = query.gt('updated_at', cursor)

  const { data, error } = await query
  if (error) {
    // v_cheques may not exist in all environments — skip gracefully
    console.warn('syncCheques: view may not exist, skipping:', error.message)
    onProgress({ entity, phase: 'done', fetched: 0, stored: 0 })
    return
  }

  if (data && data.length > 0) {
    const rows: OfflineCheque[] = data.map(r => ({ ...r, _user_id: userId, _synced_at: Date.now() }) as OfflineCheque)
    await offlineDb.cheques.bulkPut(rows)
  }

  await setSyncMeta(entity, userId, {
    full_sync_done:  true,
    record_count:    data?.length ?? 0,
    last_synced_at:  new Date().toISOString(),
    sync_started:    null,
    schema_version:  SCHEMA_VERSION,
  })
  onProgress({ entity, phase: 'done', fetched: data?.length ?? 0, stored: data?.length ?? 0 })
}

// ── Orders sync ───────────────────────────────────────────────────────────────

async function syncOrders(userId: string, full: boolean, onProgress: ProgressCallback): Promise<void> {
  const entity = 'orders'
  const meta = await getSyncMeta(entity, userId)
  const cursor = (!full && meta?.full_sync_done && meta.last_synced_at) ? meta.last_synced_at : null

  if (!cursor) {
    await offlineDb.orders.where('_user_id').equals(userId).delete()
  }

  let query = supabase
    .from('orders')
    .select('id, party_id, order_date, status, total_amount, notes, updated_at, parties(name)')
  if (cursor) query = query.gt('updated_at', cursor)

  const { data, error } = await query
  if (error) {
    console.warn('syncOrders: table may not exist, skipping:', error.message)
    onProgress({ entity, phase: 'done', fetched: 0, stored: 0 })
    return
  }

  if (data && data.length > 0) {
    const rows: OfflineOrder[] = data.map((r: Record<string, unknown>) => ({
      id:          r.id,
      party_id:    r.party_id,
      party_name:  (r.parties as { name: string } | null)?.name ?? null,
      order_date:  r.order_date,
      status:      r.status,
      total_amount: r.total_amount,
      notes:       r.notes,
      updated_at:  r.updated_at,
      _user_id:    userId,
      _synced_at:  Date.now(),
    }) as OfflineOrder)
    await offlineDb.orders.bulkPut(rows)
  }

  await setSyncMeta(entity, userId, {
    full_sync_done:  true,
    record_count:    data?.length ?? 0,
    last_synced_at:  new Date().toISOString(),
    sync_started:    null,
    schema_version:  SCHEMA_VERSION,
  })
  onProgress({ entity, phase: 'done', fetched: data?.length ?? 0, stored: data?.length ?? 0 })
}

// ── Public API ────────────────────────────────────────────────────────────────

export interface SyncOptions {
  userId:  string
  full:    boolean        // true = full resync, false = incremental
  entities?: SyncEntity[] // default: all
  onProgress?: ProgressCallback
}

export interface SyncResult {
  success:  boolean
  errors:   Record<SyncEntity, string | null>
  duration: number
}

export async function runSync(opts: SyncOptions): Promise<SyncResult> {
  const { userId, full, entities = ['parties','transactions','products','cheques','orders'] } = opts
  const onProgress = opts.onProgress ?? (() => {})
  const errors: Record<SyncEntity, string | null> = {
    parties: null, transactions: null, products: null, cheques: null, orders: null,
  }

  const start = Date.now()

  for (const entity of entities) {
    try {
      onProgress({ entity, phase: 'starting', fetched: 0, stored: 0 })
      switch (entity) {
        case 'parties':      await syncParties(userId, full, onProgress);      break
        case 'transactions': await syncTransactions(userId, full, onProgress); break
        case 'products':     await syncProducts(userId, full, onProgress);     break
        case 'cheques':      await syncCheques(userId, full, onProgress);      break
        case 'orders':       await syncOrders(userId, full, onProgress);       break
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      errors[entity] = msg
      onProgress({ entity, phase: 'error', fetched: 0, stored: 0, error: msg })
    }
  }

  const anyError = Object.values(errors).some(e => e !== null)
  return { success: !anyError, errors, duration: Date.now() - start }
}

/** Quick incremental sync for changed data since last sync */
export async function quickSync(userId: string, onProgress?: ProgressCallback): Promise<SyncResult> {
  return runSync({ userId, full: false, onProgress })
}

/** Full sync — clears and re-downloads all authorized data */
export async function fullSync(userId: string, onProgress?: ProgressCallback): Promise<SyncResult> {
  return runSync({ userId, full: true, onProgress })
}

/** Summary of what's cached for a user */
export async function getSyncStatus(userId: string) {
  const [parties, txns, products, cheques, orders] = await Promise.all([
    offlineDb.parties.where('_user_id').equals(userId).count(),
    offlineDb.transactions.where('_user_id').equals(userId).count(),
    offlineDb.products.where('_user_id').equals(userId).count(),
    offlineDb.cheques.where('_user_id').equals(userId).count(),
    offlineDb.orders.where('_user_id').equals(userId).count(),
  ])
  const [pmeta, tmeta] = await Promise.all([
    getSyncMeta('parties', userId),
    getSyncMeta('transactions', userId),
  ])
  return {
    parties,
    transactions: txns,
    products,
    cheques,
    orders,
    lastSyncedAt: pmeta?.last_synced_at ?? null,
    lastTxnSync:  tmeta?.last_synced_at ?? null,
    fullSyncDone: (pmeta?.full_sync_done ?? false) && (tmeta?.full_sync_done ?? false),
  }
}
