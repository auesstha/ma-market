/**
 * workingAccountsExport.ts
 * MA Market — Human-readable, formula-based Working Accounts Excel export.
 *
 * Produces a single .xlsx workbook with:
 *   - Names instead of UUIDs
 *   - Running-balance formulas in cash/bank sheets
 *   - Bengali headings throughout
 *   - Frozen header rows + auto column widths
 *   - Pre-calculated values from Supabase views
 */

import * as XLSX from 'xlsx'
import { supabase } from '../supabase'

// ── Bengali labels ────────────────────────────────────────────────────────────

const ENTRY_TYPE_BN: Record<string, string> = {
  sale:                       'বিক্রয়',
  purchase:                   'ক্রয়',
  customer_collection:        'গ্রাহক আদায়',
  customer_advance:           'গ্রাহক অগ্রিম',
  purchase_payment:           'সরবরাহকারী পেমেন্ট',
  supplier_advance:           'সরবরাহকারী অগ্রিম',
  wage_payment:               'মজুরি পরিশোধ',
  worker_advance:             'শ্রমিক অগ্রিম',
  worker_bonus:               'শ্রমিক বোনাস',
  worker_donation:            'শ্রমিক অনুদান',
  worker_advance_adjustment:  'অগ্রিম সমন্বয়',
  outside_labour_payment:     'বাইরের শ্রম পেমেন্ট',
  outside_labour_advance:     'বাইরের শ্রম অগ্রিম',
  expense:                    'খরচ',
  maintenance_expense:        'রক্ষণাবেক্ষণ খরচ',
  other_expense:              'অন্যান্য খরচ',
  other_payment:              'অন্যান্য পেমেন্ট',
  other_receipt:              'অন্যান্য প্রাপ্তি',
  other_income:               'অন্যান্য আয়',
  opening_balance:            'প্রারম্ভিক ব্যালেন্স',
  loan_received:              'ঋণ গ্রহণ',
  loan_installment:           'ঋণ কিস্তি',
  purchase_discount:          'ক্রয় বাট্টা',
  sales_discount:             'বিক্রয় বাট্টা',
  sales_return:               'বিক্রয় ফেরত',
  material_issue:             'কাঁচামাল ইস্যু',
  job_work_payment:           'জব ওয়ার্ক পেমেন্ট',
  job_work_issue:             'জব ওয়ার্ক ইস্যু',
  job_work_return:            'জব ওয়ার্ক ফেরত',
}

function txnLabel(type: string): string {
  return ENTRY_TYPE_BN[type] ?? type
}

function fmt(val: unknown): string {
  if (val == null) return ''
  if (val instanceof Date) return val.toLocaleDateString('en-CA')
  return String(val)
}

function num(val: unknown): number {
  const n = Number(val)
  return isNaN(n) ? 0 : n
}

// ── Options ───────────────────────────────────────────────────────────────────

export interface WorkingAccountsOptions {
  dateFrom?: string   // YYYY-MM-DD  — undefined = all history
  dateTo?:   string
}

// ── Sheet helpers ─────────────────────────────────────────────────────────────

type Row = (string | number | null)[]

/** Write a sheet: header row + data rows, freeze row 1, auto widths */
function makeSheet(wb: XLSX.WorkBook, sheetName: string, headers: string[], rows: Row[]): XLSX.WorkSheet {
  const aoa: (string | number | null)[][] = [headers, ...rows]
  const ws = XLSX.utils.aoa_to_sheet(aoa)

  // Freeze header row
  ws['!freeze'] = { xSplit: 0, ySplit: 1 }

  // Auto column widths
  const colWidths = headers.map((h, ci) => {
    const dataMax = rows.reduce((mx, r) => {
      const v = r[ci]
      return Math.max(mx, v != null ? String(v).length : 0)
    }, 0)
    return { wch: Math.min(45, Math.max(h.length + 2, dataMax + 1, 8)) }
  })
  ws['!cols'] = colWidths

  // Apply number format to numeric columns (heuristic: column contains numbers)
  const totalRows = aoa.length
  for (let ci = 0; ci < headers.length; ci++) {
    const h = headers[ci].toLowerCase()
    const isCurrency = h.includes('পরিমাণ') || h.includes('টাকা') || h.includes('ব্যালেন্স') ||
                       h.includes('বিল') || h.includes('মজুরি') || h.includes('দর') ||
                       h.includes('মূল্য') || h.includes('ক্রয়') || h.includes('বিক্রয়')
    const isQty      = h.includes('কেজি') || h.includes('পরিমাণ')
    if (isCurrency || isQty) {
      const col = XLSX.utils.encode_col(ci)
      for (let ri = 2; ri <= totalRows; ri++) {
        const addr = col + ri
        if (ws[addr] && ws[addr].t === 'n') {
          ws[addr].z = isCurrency ? '#,##0.00' : '#,##0.##'
        }
      }
    }
  }

  XLSX.utils.book_append_sheet(wb, ws, sheetName)
  return ws
}

// ── Individual sheet builders ─────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildPurchaseSheet(wb: XLSX.WorkBook, txns: Record<string, any>[]) {
  const rows = txns
    .filter(t => ['purchase', 'purchase_payment', 'supplier_advance', 'purchase_discount'].includes(t.entry_type))
    .map((t, i): Row => [
      i + 1,
      fmt(t.entry_date),
      t.txn_no ?? '',
      txnLabel(t.entry_type),
      t.party_name ?? '',
      t.product_name ?? t.material_name ?? '',
      num(t.qty_in_kg) || null,
      t.rate != null ? num(t.rate) : null,
      t.rate_status === 'pending' ? '⚠ অমীমাংসিত' : 'নিশ্চিত',
      num(t.gross_amount) || null,
      num(t.discount) || null,
      num(t.net_amount) || null,
      t.account_name ?? (t.payment_account_id ? '' : 'বাকি (ক্রেডিট)'),
      t.description ?? '',
    ])
  makeSheet(wb, 'ক্রয়_রেজিস্টার', [
    'ক্রমিক', 'তারিখ', 'ভাউচার নং', 'ধরন', 'সরবরাহকারী',
    'পণ্য/কাঁচামাল', 'পরিমাণ (কেজি)', 'দর ৳/কেজি', 'দরের অবস্থা',
    'মোট পরিমাণ ৳', 'ছাড় ৳', 'নিট পরিমাণ ৳', 'হিসাব', 'বিবরণ',
  ], rows)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildSalesSheet(wb: XLSX.WorkBook, txns: Record<string, any>[]) {
  const rows = txns
    .filter(t => ['sale', 'customer_collection', 'customer_advance', 'sales_discount', 'sales_return'].includes(t.entry_type))
    .map((t, i): Row => [
      i + 1,
      fmt(t.entry_date),
      t.txn_no ?? '',
      txnLabel(t.entry_type),
      t.party_name ?? '',
      t.product_name ?? '',
      num(t.qty_out_kg) || null,
      t.rate != null ? num(t.rate) : null,
      t.rate_status === 'pending' ? '⚠ অমীমাংসিত' : 'নিশ্চিত',
      num(t.gross_amount) || null,
      num(t.discount) || null,
      num(t.net_amount) || null,
      t.account_name ?? (t.payment_account_id ? '' : 'বাকি (ক্রেডিট)'),
      t.description ?? '',
    ])
  makeSheet(wb, 'বিক্রয়_রেজিস্টার', [
    'ক্রমিক', 'তারিখ', 'ভাউচার নং', 'ধরন', 'ক্রেতা',
    'পণ্য', 'পরিমাণ (কেজি)', 'দর ৳/কেজি', 'দরের অবস্থা',
    'মোট পরিমাণ ৳', 'ছাড় ৳', 'নিট পরিমাণ ৳', 'হিসাব', 'বিবরণ',
  ], rows)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildSupplierLedgerSheet(wb: XLSX.WorkBook, rows: Record<string, any>[]) {
  const data = rows.map((r, i): Row => [
    i + 1,
    r.party_name ?? '',
    fmt(r.entry_date),
    r.txn_no ?? '',
    txnLabel(r.entry_type),
    r.description ?? '',
    num(r.debit)  || null,
    num(r.credit) || null,
    num(r.running_balance),
  ])
  makeSheet(wb, 'সরবরাহকারী_লেজার', [
    'ক্রমিক', 'সরবরাহকারী', 'তারিখ', 'ভাউচার নং', 'ধরন', 'বিবরণ',
    'ডেবিট ৳', 'ক্রেডিট ৳', 'চলমান ব্যালেন্স ৳',
  ], data)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildCustomerLedgerSheet(wb: XLSX.WorkBook, rows: Record<string, any>[]) {
  const data = rows.map((r, i): Row => [
    i + 1,
    r.party_name ?? '',
    fmt(r.entry_date),
    r.txn_no ?? '',
    txnLabel(r.entry_type),
    r.description ?? '',
    num(r.debit)  || null,
    num(r.credit) || null,
    num(r.running_balance),
  ])
  makeSheet(wb, 'ক্রেতা_লেজার', [
    'ক্রমিক', 'ক্রেতা', 'তারিখ', 'ভাউচার নং', 'ধরন', 'বিবরণ',
    'ডেবিট ৳', 'ক্রেডিট ৳', 'চলমান ব্যালেন্স ৳',
  ], data)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildProductStockSheet(wb: XLSX.WorkBook, rows: Record<string, any>[]) {
  const data = rows.map((r, i): Row => [
    i + 1,
    r.product_name ?? '',
    r.product_code ?? '',
    r.product_type ?? '',
    r.size ?? '',
    num(r.opening_qty),
    num(r.purchase_in_kg),
    num(r.production_out_kg),
    num(r.bhatti_return_kg),
    num(r.sales_return_kg),
    num(r.production_in_kg),
    num(r.bhatti_sent_kg),
    num(r.sales_out_kg),
    num(r.factory_stock_kg),
    num(r.at_bhatti_kg),
    num(r.total_stock_kg),
    r.avg_purchase_rate != null ? num(r.avg_purchase_rate) : null,
    r.stock_value       != null ? num(r.stock_value)       : null,
  ])
  makeSheet(wb, 'পণ্য_মজুদ', [
    'ক্রমিক', 'পণ্যের নাম', 'কোড', 'ধরন', 'সাইজ',
    'প্রারম্ভিক (কেজি)', 'ক্রয় (কেজি)', 'উৎপাদন আউট (কেজি)', 'ভাট্টি ফেরত (কেজি)', 'বিক্রয় ফেরত (কেজি)',
    'উৎপাদন ইন (কেজি)', 'ভাট্টিতে পাঠানো (কেজি)', 'বিক্রয় (কেজি)',
    'কারখানা মজুদ (কেজি)', 'ভাট্টিতে (কেজি)', 'মোট মজুদ (কেজি)',
    'গড় ক্রয় দর ৳', 'মজুদ মূল্য ৳',
  ], data)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildPendingRatesSheet(wb: XLSX.WorkBook, rows: Record<string, any>[]) {
  const data = rows.map((r, i): Row => [
    i + 1,
    r.txn_no ?? '',
    fmt(r.entry_date),
    txnLabel(r.entry_type),
    r.party_name ?? '',
    r.product_name ?? '',
    num(r.qty_out_kg) || num(r.qty_in_kg) || null,
    r.rate != null ? num(r.rate) : null,
    num(r.days_pending),
    r.description ?? '',
    r.created_by_name ?? '',
  ])
  makeSheet(wb, 'অমীমাংসিত_দর', [
    'ক্রমিক', 'ভাউচার নং', 'তারিখ', 'ধরন', 'পক্ষ', 'পণ্য',
    'পরিমাণ (কেজি)', 'দর ৳', 'মুলতবি দিন', 'বিবরণ', 'প্রবেশকারী',
  ], data)
}


// ── Main export entry point ───────────────────────────────────────────────────

export async function exportWorkingAccounts(
  options: WorkingAccountsOptions = {},
  onProgress?: (msg: string) => void,
): Promise<void> {
  const log = (msg: string) => onProgress?.(msg)
  const { dateFrom, dateTo } = options

  const wb = XLSX.utils.book_new()

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function fetchView<T = Record<string, any>>(view: string, label: string, extraFilter?: (q: any) => any): Promise<T[]> {
    log(`📊 ${label}…`)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let q = supabase.from(view).select('*') as any
    if (dateFrom && dateTo && view !== 'v_dashboard' && view !== 'v_cash_position') {
      q = q.gte('entry_date', dateFrom).lte('entry_date', dateTo)
    }
    if (extraFilter) q = extraFilter(q)
    const { data, error } = await q
    if (error) { log(`⚠ ${label}: ${error.message}`); return [] }
    log(`✓ ${label}: ${(data ?? []).length} সারি`)
    return (data ?? []) as T[]
  }


// ── Fetch all data ──────────────────────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [cashbook, suppLedger, custLedger, productStock, pendingRates] = await Promise.all([
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fetchView<Record<string, any>>('v_cashbook',         'ক্যাশবুক', q => q.eq('is_deleted', false).order('entry_date', { ascending: true }).order('txn_no', { ascending: true })),
    fetchView('v_supplier_ledger', 'সরবরাহকারী লেজার'),
    fetchView('v_customer_ledger', 'ক্রেতা লেজার'),
    fetchView('v_product_stock',   'পণ্য মজুদ'),
    fetchView('v_pending_rates',   'অমীমাংসিত দর'),
  ])

  // ── Build sheets ────────────────────────────────────────────────────────────
  log('📝 শিট তৈরি হচ্ছে…')

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildPurchaseSheet(wb, cashbook as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildSalesSheet(wb, cashbook as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildSupplierLedgerSheet(wb, suppLedger as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildCustomerLedgerSheet(wb, custLedger as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildProductStockSheet(wb, productStock as Record<string, any>[])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildPendingRatesSheet(wb, pendingRates as Record<string, any>[])

  // ── Write file ──────────────────────────────────────────────────────────────
  const dateStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }).replace(/-/g, '')
  const rangeLabel = dateFrom ? `_${dateFrom}_to_${dateTo ?? 'now'}` : '_full'
  const fileName = `MA_Market_Hisab${rangeLabel}_${dateStr}.xlsx`

  log(`💾 ফাইল তৈরি হচ্ছে: ${fileName}`)
  XLSX.writeFile(wb, fileName)
  log(`✅ ডাউনলোড সম্পন্ন: ${fileName}`)
}
