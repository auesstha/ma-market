/**
 * offlineDb — Dexie (IndexedDB) schema for MA Market offline read-only cache.
 *
 * Data is stored per authenticated user (userId prefix) so different users
 * on the same device cannot access each other's cached data.
 *
 * Schema version history:
 *   v1 — initial: parties, offline_transactions, products, cheques, sync_meta
 *   v2 — add orders, visit_plans, crm_notes
 */

import Dexie, { type Table } from 'dexie'

// ── Row types ─────────────────────────────────────────────────────────────────

export interface OfflineParty {
  id: string
  name: string
  phone: string | null
  address: string | null
  type: string
  opening_due: number
  credit_limit: number
  status: string
  updated_at: string
  _user_id: string   // owner user id (partition key)
  _synced_at: number // Date.now() when cached
}

export interface OfflineTransaction {
  id: string
  party_id: string
  txn_no: string
  entry_date: string
  entry_type: string
  description: string | null
  rate_status: string
  debit: number
  credit: number
  // from details join
  qty_in_kg:       number | null
  qty_out_kg:      number | null
  rate:            number | null
  discount:        number | null
  bundle_count:    number | null
  payment_account: string | null
  product_name:    string | null
  product_code:    string | null
  product_id:      string | null
  reference:       string | null
  updated_at:      string
  _user_id:        string
  _synced_at:      number
}

export interface OfflineProduct {
  id: string
  code: string
  name: string
  type: string
  size: string | null
  unit: string
  status: string
  updated_at: string
  _user_id:   string
  _synced_at: number
}

export interface OfflineCheque {
  id: string
  party_id:         string
  party_name:       string | null
  cheque_no:        string | null
  bank_name:        string | null
  cheque_date:      string | null
  amount:           number
  status:           string
  is_overdue:       boolean
  is_upcoming:      boolean
  received_date:    string | null
  cashed_date:      string | null
  updated_at:       string
  _user_id:         string
  _synced_at:       number
}

export interface OfflineOrder {
  id: string
  party_id:    string
  party_name:  string | null
  order_date:  string
  status:      string
  total_amount: number | null
  notes:       string | null
  updated_at:  string
  _user_id:    string
  _synced_at:  number
}

export interface SyncMeta {
  id: string            // e.g. 'parties|userId' or 'transactions|userId'
  _user_id: string
  entity:   string      // 'parties', 'transactions', etc.
  last_synced_at: string | null   // ISO timestamp — cursor for incremental sync
  record_count:  number
  sync_started:  number | null    // Date.now() — detect stuck syncs
  full_sync_done: boolean
  schema_version: number
}

// ── Database class ────────────────────────────────────────────────────────────

class MAMarketOfflineDB extends Dexie {
  parties!:      Table<OfflineParty>
  transactions!: Table<OfflineTransaction>
  products!:     Table<OfflineProduct>
  cheques!:      Table<OfflineCheque>
  orders!:       Table<OfflineOrder>
  sync_meta!:    Table<SyncMeta>

  constructor() {
    super('ma_market_offline_v1')

    this.version(1).stores({
      parties:      'id, _user_id, type, status, name, updated_at',
      transactions: 'id, _user_id, party_id, entry_date, entry_type, updated_at, [party_id+entry_date]',
      products:     'id, _user_id, type, status, updated_at',
      cheques:      'id, _user_id, party_id, status, cheque_date, updated_at',
      sync_meta:    'id, _user_id, entity',
    })

    this.version(2).stores({
      parties:      'id, _user_id, type, status, name, updated_at',
      transactions: 'id, _user_id, party_id, entry_date, entry_type, updated_at, [party_id+entry_date]',
      products:     'id, _user_id, type, status, updated_at',
      cheques:      'id, _user_id, party_id, status, cheque_date, updated_at',
      orders:       'id, _user_id, party_id, order_date, status, updated_at',
      sync_meta:    'id, _user_id, entity',
    })
  }
}

export const offlineDb = new MAMarketOfflineDB()

// ── SyncMeta helpers ──────────────────────────────────────────────────────────

export function metaKey(entity: string, userId: string) {
  return `${entity}|${userId}`
}

export async function getSyncMeta(entity: string, userId: string): Promise<SyncMeta | undefined> {
  return offlineDb.sync_meta.get(metaKey(entity, userId))
}

export async function setSyncMeta(entity: string, userId: string, patch: Partial<Omit<SyncMeta, 'id' | '_user_id' | 'entity'>>): Promise<void> {
  const key = metaKey(entity, userId)
  const existing = await offlineDb.sync_meta.get(key)
  await offlineDb.sync_meta.put({
    id:              key,
    _user_id:        userId,
    entity,
    last_synced_at:  null,
    record_count:    0,
    sync_started:    null,
    full_sync_done:  false,
    schema_version:  2,
    ...existing,
    ...patch,
  })
}

/** Remove all cached data for a specific user (called on logout) */
export async function clearUserData(userId: string): Promise<void> {
  await Promise.all([
    offlineDb.parties.where('_user_id').equals(userId).delete(),
    offlineDb.transactions.where('_user_id').equals(userId).delete(),
    offlineDb.products.where('_user_id').equals(userId).delete(),
    offlineDb.cheques.where('_user_id').equals(userId).delete(),
    offlineDb.orders.where('_user_id').equals(userId).delete(),
    offlineDb.sync_meta.where('_user_id').equals(userId).delete(),
  ])
}

/** Rough estimate of storage used */
export async function estimateStorageKB(): Promise<number> {
  try {
    if ('storage' in navigator && 'estimate' in navigator.storage) {
      const { usage } = await navigator.storage.estimate()
      return Math.round((usage ?? 0) / 1024)
    }
  } catch { /* ignore */ }
  return 0
}
