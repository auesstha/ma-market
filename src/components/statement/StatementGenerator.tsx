/**
 * StatementGenerator — the "হিসাব তৈরি ও পাঠান" modal.
 *
 * Opens as a bottom sheet on mobile.
 * Provides: preset selector, section toggles, column toggles,
 * live preview, PNG/JPG export, Web Share API, download fallback.
 *
 * Uses StatementCanvas for rendering; imageExport.ts for capture.
 * Never modifies any financial records.
 */

import { useState, useRef, useCallback, useMemo } from 'react'
import StatementCanvas, {
  DEFAULT_COLS,
  type VisibleCols, type VisibleSects, type StatementRow, type ColumnKey, type SectionKey,
} from './StatementCanvas'
import { captureElement, downloadBlob, shareFiles, buildFilename, type ImageFormat } from '../../utils/imageExport'

// ── Types ─────────────────────────────────────────────────────────────────────

interface LedgerRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  rate_status: string
  debit: number
  credit: number
  running_balance: number
}

interface TxnDetail {
  qty_out_kg: number | null
  qty_in_kg:  number | null
  rate:            number | null
  discount:        number | null
  payment_account: string | null
  product_name:    string | null
  product_code:    string | null
  reference:       string | null
}

interface PartyInfo {
  name: string
  phone: string | null
  address: string | null
}

export interface StatementGeneratorProps {
  party: PartyInfo
  rows: LedgerRow[]
  details: Record<string, TxnDetail>
  activeDates: { start: string; end: string } | null
  balance: number           // actual full-history outstanding
  openingBalance: number | null  // balance before date range
  pendingChequeAmount: number | null
  pendingChequeCount: number | null
  reportTitle: string
  onClose: () => void
}

// ── ENTRY_TYPE_BN ─────────────────────────────────────────────────────────────

const ENTRY_TYPE_BN: Record<string, string> = {
  sale:                 'বিক্রয়',
  customer_collection:  'আদায়',
  cash_sale_collection: 'নগদ আদায়',
  customer_advance:     'অগ্রিম',
  sales_discount:       'বিক্রয় ছাড়',
  sales_return:         'বিক্রয় ফেরত',
  opening_balance:      'প্রারম্ভিক',
}

// ── PRESETS ───────────────────────────────────────────────────────────────────

interface Preset {
  key: string
  label: string
  cols: Partial<VisibleCols>
  sects: Partial<VisibleSects>
}

const PRESETS: Preset[] = [
  {
    key: 'supply_qty_rate',
    label: 'পণ্য সরবরাহ (পরিমাণ + রেট)',
    cols:  { date: true, product: true, qty_kg: true, rate: true, net: true },
    sects: { brand: true, brand_subtitle: true, shop_name: true, shop_phone: true, shop_address: true, statement_title: true, date_range: true, product_details: true, total_qty: true, total_sales: true, current_outstanding: false, footer: true, generation_date: true, opening_balance: false, total_collections: false, total_discounts: false, total_returns: false, pending_cheques: false, customer_advance: false, notes: false, signature_area: false, contact_info: true },
  },
  {
    key: 'supply_qty_only',
    label: 'পণ্য সরবরাহ (শুধু পরিমাণ)',
    cols:  { date: true, product: true, qty_kg: true, net: false, rate: false },
    sects: { brand: true, brand_subtitle: true, shop_name: true, shop_phone: true, shop_address: true, statement_title: true, date_range: true, product_details: true, total_qty: true, total_sales: false, current_outstanding: false, footer: true, generation_date: true, opening_balance: false, total_collections: false, total_discounts: false, total_returns: false, pending_cheques: false, customer_advance: false, notes: false, signature_area: false, contact_info: true },
  },
  {
    key: 'sales_statement',
    label: 'বিক্রয় স্টেটমেন্ট',
    cols:  { date: true, txn_no: true, entry_type: true, product: true, qty_kg: true, rate: true, gross: false, discount: true, net: true, running_balance: true },
    sects: { brand: true, brand_subtitle: true, shop_name: true, shop_phone: true, shop_address: true, statement_title: true, date_range: true, product_details: true, total_qty: true, total_sales: true, total_collections: false, total_discounts: true, total_returns: true, current_outstanding: true, opening_balance: true, footer: true, generation_date: true, pending_cheques: false, customer_advance: false, notes: false, signature_area: false, contact_info: true },
  },
  {
    key: 'collection_statement',
    label: 'আদায় স্টেটমেন্ট',
    cols:  { date: true, txn_no: true, entry_type: true, payment: true, net: true, running_balance: true },
    sects: { brand: true, brand_subtitle: true, shop_name: true, shop_phone: true, shop_address: true, statement_title: true, date_range: true, product_details: true, total_qty: false, total_sales: false, total_collections: true, total_discounts: false, total_returns: false, current_outstanding: true, opening_balance: true, footer: true, generation_date: true, pending_cheques: true, customer_advance: true, notes: false, signature_area: false, contact_info: true },
  },
  {
    key: 'outstanding_statement',
    label: 'বকেয়া স্টেটমেন্ট',
    cols:  { date: true, entry_type: true, net: true, running_balance: true },
    sects: { brand: true, brand_subtitle: true, shop_name: true, shop_phone: true, shop_address: true, statement_title: true, date_range: true, product_details: true, total_qty: false, total_sales: true, total_collections: true, total_discounts: true, total_returns: true, current_outstanding: true, opening_balance: true, footer: true, generation_date: true, pending_cheques: true, customer_advance: true, notes: false, signature_area: true, contact_info: true },
  },
  {
    key: 'full_ledger',
    label: 'সম্পূর্ণ লেজার',
    cols:  { date: true, txn_no: true, entry_type: true, product: true, qty_kg: true, rate: true, discount: true, net: true, payment: true, reference: true, description: false, running_balance: true },
    sects: { brand: true, brand_subtitle: true, shop_name: true, shop_phone: true, shop_address: true, statement_title: true, date_range: true, product_details: true, total_qty: true, total_sales: true, total_collections: true, total_discounts: true, total_returns: true, current_outstanding: true, opening_balance: true, footer: true, generation_date: true, pending_cheques: true, customer_advance: true, notes: false, signature_area: false, contact_info: true },
  },
]

function mergePreset(preset: Preset): { cols: VisibleCols; sects: VisibleSects } {
  // Start with all false for cols, all false for sects, then apply preset
  const cols: VisibleCols = {
    date: false, txn_no: false, entry_type: false, product: false, qty_kg: false, unit: false,
    rate: false, gross: false, discount: false, net: false, payment: false, reference: false,
    description: false, debit: false, credit: false, running_balance: false,
    ...preset.cols,
  }
  const sects: VisibleSects = {
    brand: false, brand_subtitle: false, contact_info: false, shop_name: false, shop_address: false,
    shop_phone: false, statement_title: false, date_range: false, opening_balance: false,
    product_details: false, total_qty: false, total_sales: false, total_collections: false,
    total_discounts: false, total_returns: false, pending_cheques: false, current_outstanding: false,
    customer_advance: false, notes: false, signature_area: false, footer: false, generation_date: false,
    ...preset.sects,
  }
  return { cols, sects }
}

// ── Column labels ─────────────────────────────────────────────────────────────

const COL_LABELS: Record<ColumnKey, string> = {
  date: 'তারিখ', txn_no: 'ভাউচার নং', entry_type: 'ধরন', product: 'পণ্য',
  qty_kg: 'পরিমাণ KG', unit: 'একক', rate: 'রেট', gross: 'মোট', discount: 'ছাড়',
  net: 'নিট', payment: 'নগদ/ব্যাংক', reference: 'রেফারেন্স', description: 'বিবরণ',
  debit: 'ডেবিট', credit: 'ক্রেডিট', running_balance: 'চলমান ব্যালেন্স',
}

const SECT_LABELS: Record<SectionKey, string> = {
  brand: 'ব্র্যান্ড নাম', brand_subtitle: 'ব্র্যান্ড সাবটাইটেল', contact_info: 'যোগাযোগ তথ্য',
  shop_name: 'দোকানের নাম', shop_address: 'ঠিকানা', shop_phone: 'ফোন নম্বর',
  statement_title: 'রিপোর্টের শিরোনাম', date_range: 'তারিখ পরিসীমা',
  opening_balance: 'প্রারম্ভিক ব্যালেন্স', product_details: 'লেনদেন টেবিল',
  total_qty: 'মোট পরিমাণ', total_sales: 'মোট বিক্রয়', total_collections: 'মোট আদায়',
  total_discounts: 'বিক্রয় ছাড়', total_returns: 'ফেরত', pending_cheques: 'পেন্ডিং চেক',
  current_outstanding: 'বর্তমান বকেয়া', customer_advance: 'অগ্রিম',
  notes: 'নোট', signature_area: 'স্বাক্ষর এরিয়া', footer: 'ফুটার', generation_date: 'তৈরির তারিখ',
}

// ── Component ─────────────────────────────────────────────────────────────────

type TabKey = 'preset' | 'sections' | 'columns' | 'preview'

export default function StatementGenerator({
  party, rows, details, activeDates, balance,
  openingBalance, pendingChequeAmount, pendingChequeCount,
  reportTitle, onClose,
}: StatementGeneratorProps) {
  const [tab,         setTab]         = useState<TabKey>('preset')
  const [presetKey,   setPresetKey]   = useState<string>('sales_statement')
  const [cols,        setCols]        = useState<VisibleCols>(() => mergePreset(PRESETS.find(p => p.key === 'sales_statement')!).cols)
  const [sects,       setSects]       = useState<VisibleSects>(() => mergePreset(PRESETS.find(p => p.key === 'sales_statement')!).sects)
  const [format,      setFormat]      = useState<ImageFormat>('jpg')
  const [notes,       setNotes]       = useState('')
  const [exporting,   setExporting]   = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [shareSupported] = useState(() => !!navigator.share)

  const canvasRef = useRef<HTMLDivElement>(null)

  // Build StatementRow[] from LedgerRow + details
  const statementRows = useMemo<StatementRow[]>(() =>
    rows.map(r => {
      const det = details[r.id]
      return {
        id:             r.id,
        txn_no:         r.txn_no,
        entry_date:     r.entry_date,
        entry_type:     r.entry_type,
        entry_type_bn:  ENTRY_TYPE_BN[r.entry_type] ?? r.entry_type,
        rate_status:    r.rate_status,
        debit:          r.debit,
        credit:         r.credit,
        running_balance: r.running_balance,
        product_name:   det?.product_name ?? null,
        product_code:   det?.product_code ?? null,
        qty_kg:         det?.qty_out_kg ?? det?.qty_in_kg ?? null,
        rate:           det?.rate ?? null,
        discount:       det?.discount ?? null,
        payment_account: det?.payment_account ?? null,
        reference:      det?.reference ?? null,
        description:    null,  // description not in details currently
      }
    }),
  [rows, details])

  const totalAdvance = rows
    .filter(r => r.entry_type === 'customer_advance')
    .reduce((s, r) => s + r.credit, 0)

  const dateRangeLabel = activeDates
    ? `${activeDates.start} → ${activeDates.end}`
    : null

  function applyPreset(key: string) {
    const p = PRESETS.find(x => x.key === key)
    if (!p) return
    const merged = mergePreset(p)
    setPresetKey(key)
    setCols(merged.cols)
    setSects(merged.sects)
  }

  function toggleCol(k: ColumnKey) {
    setCols(prev => ({ ...prev, [k]: !prev[k] }))
    setPresetKey('custom')
  }

  function toggleSect(k: SectionKey) {
    setSects(prev => ({ ...prev, [k]: !prev[k] }))
    setPresetKey('custom')
  }

  const handleExport = useCallback(async (doShare: boolean) => {
    if (!canvasRef.current) return
    setExporting(true)
    setExportError(null)

    try {
      // Wait one frame for fonts/layout to settle
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))

      const headerEl = canvasRef.current.querySelector<HTMLElement>('#statement-header') ?? undefined
      const result = await captureElement(canvasRef.current, { format, quality: 'high' }, headerEl)

      const dateInfo = activeDates
        ? `${activeDates.start}_${activeDates.end}`
        : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })

      const filenames = result.blobs.map((_, i) =>
        buildFilename(
          party.name,
          PRESETS.find(p => p.key === presetKey)?.label ?? reportTitle,
          dateInfo,
          format,
          result.blobs.length > 1 ? i + 1 : undefined,
        )
      )

      if (doShare && shareSupported) {
        const shared = await shareFiles(result.blobs, filenames, reportTitle, `${party.name} - ${reportTitle}`)
        if (!shared) {
          // Fallback to download if share failed but wasn't cancelled
          result.blobs.forEach((blob, i) => downloadBlob(blob, filenames[i]))
        }
      } else {
        result.blobs.forEach((blob, i) => downloadBlob(blob, filenames[i]))
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'এক্সপোর্ট ব্যর্থ হয়েছে')
    } finally {
      setExporting(false)
    }
  }, [format, party, presetKey, reportTitle, activeDates, shareSupported])

  const TAB_LABELS: { key: TabKey; label: string }[] = [
    { key: 'preset',   label: 'প্রিসেট' },
    { key: 'sections', label: 'সেকশন' },
    { key: 'columns',  label: 'কলাম' },
    { key: 'preview',  label: 'প্রিভিউ' },
  ]

  return (
    <>
      {/* ── Off-screen canvas for image capture ─────────────────────────────── */}
      {/* Must be in DOM but off-screen (not display:none) for html2canvas */}
      <div
        style={{
          position: 'fixed',
          left: -9999,
          top: 0,
          pointerEvents: 'none',
          zIndex: -1,
          width: 560,
        }}
        aria-hidden="true"
      >
        <StatementCanvas
          ref={canvasRef}
          shopName={party.name}
          shopPhone={party.phone}
          shopAddress={party.address}
          reportTitle={reportTitle}
          dateRangeLabel={dateRangeLabel}
          rows={statementRows}
          openingBalance={openingBalance}
          totalBalance={balance}
          totalAdvance={totalAdvance}
          pendingChequeAmount={pendingChequeAmount}
          pendingChequeCount={pendingChequeCount}
          cols={cols}
          sects={sects}
          notes={notes}
          width={480}
        />
      </div>

      {/* ── Backdrop ──────────────────────────────────────────────────────────── */}
      <div
        className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center"
        onClick={onClose}
      >
        {/* ── Bottom sheet ─────────────────────────────────────────────────────── */}
        <div
          className="bg-white w-full max-w-lg rounded-t-3xl shadow-2xl flex flex-col"
          style={{ maxHeight: '90vh' }}
          onClick={e => e.stopPropagation()}
        >
          {/* Handle bar */}
          <div className="flex-shrink-0 pt-3 pb-2 px-5">
            <div className="w-10 h-1 bg-gray-200 rounded-full mx-auto mb-3" />
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-black text-gray-800">হিসাব তৈরি ও পাঠান</h2>
                <p className="text-xs text-gray-400 mt-0.5">{party.name} · {rows.length}টি রেকর্ড</p>
              </div>
              <button
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center active:bg-gray-200"
              >
                <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          {/* Tab bar */}
          <div className="flex-shrink-0 flex border-b border-gray-100 px-4 gap-1">
            {TAB_LABELS.map(t => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`flex-1 py-2.5 text-xs font-bold rounded-t-xl transition-colors ${
                  tab === t.key ? 'bg-blue-700 text-white' : 'text-gray-500 active:bg-gray-50'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Tab content */}
          <div className="flex-1 overflow-y-auto px-4 py-4">

            {/* ── Preset tab ── */}
            {tab === 'preset' && (
              <div className="space-y-3">
                <p className="text-xs text-gray-500 font-semibold">রিপোর্টের ধরন বেছে নিন</p>
                {PRESETS.map(p => (
                  <button
                    key={p.key}
                    onClick={() => applyPreset(p.key)}
                    className={`w-full text-left rounded-2xl border px-4 py-3 transition-colors ${
                      presetKey === p.key
                        ? 'bg-blue-700 border-blue-600 text-white'
                        : 'bg-gray-50 border-gray-200 text-gray-700 active:bg-gray-100'
                    }`}
                  >
                    <p className="text-sm font-bold">{p.label}</p>
                  </button>
                ))}

                {/* Format selector */}
                <div className="pt-2">
                  <p className="text-xs text-gray-500 font-semibold mb-2">ছবির ফরম্যাট</p>
                  <div className="flex gap-2">
                    {(['jpg', 'png'] as ImageFormat[]).map(f => (
                      <button
                        key={f}
                        onClick={() => setFormat(f)}
                        className={`flex-1 py-2.5 rounded-xl text-xs font-bold border transition-colors ${
                          format === f ? 'bg-blue-700 text-white border-blue-700' : 'bg-gray-50 text-gray-600 border-gray-200'
                        }`}
                      >
                        {f.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ── Sections tab ── */}
            {tab === 'sections' && (
              <div className="space-y-2">
                <div className="flex gap-2 mb-3">
                  <button
                    onClick={() => setSects(Object.fromEntries(Object.keys(sects).map(k => [k, true])) as VisibleSects)}
                    className="flex-1 py-2 text-xs font-semibold bg-blue-50 text-blue-700 rounded-xl"
                  >সব দেখান</button>
                  <button
                    onClick={() => setSects(Object.fromEntries(Object.keys(sects).map(k => [k, false])) as VisibleSects)}
                    className="flex-1 py-2 text-xs font-semibold bg-gray-100 text-gray-600 rounded-xl"
                  >সব লুকান</button>
                </div>
                {(Object.keys(sects) as SectionKey[]).map(k => (
                  <label key={k} className="flex items-center justify-between py-2.5 px-3 rounded-xl bg-gray-50 cursor-pointer">
                    <span className="text-sm text-gray-700">{SECT_LABELS[k]}</span>
                    <div
                      onClick={() => toggleSect(k)}
                      className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer ${sects[k] ? 'bg-blue-700' : 'bg-gray-300'}`}
                    >
                      <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${sects[k] ? 'translate-x-5' : 'translate-x-0.5'}`} />
                    </div>
                  </label>
                ))}
              </div>
            )}

            {/* ── Columns tab ── */}
            {tab === 'columns' && (
              <div className="space-y-2">
                <div className="flex gap-2 mb-3">
                  <button
                    onClick={() => setCols(Object.fromEntries(Object.keys(cols).map(k => [k, true])) as VisibleCols)}
                    className="flex-1 py-2 text-xs font-semibold bg-blue-50 text-blue-700 rounded-xl"
                  >সব দেখান</button>
                  <button
                    onClick={() => setCols(Object.fromEntries(Object.keys(cols).map(k => [k, false])) as VisibleCols)}
                    className="flex-1 py-2 text-xs font-semibold bg-gray-100 text-gray-600 rounded-xl"
                  >সব লুকান</button>
                  <button
                    onClick={() => setCols(DEFAULT_COLS)}
                    className="flex-1 py-2 text-xs font-semibold bg-green-50 text-green-700 rounded-xl"
                  >ডিফল্ট</button>
                </div>
                {(Object.keys(cols) as ColumnKey[]).map(k => (
                  <label key={k} className="flex items-center justify-between py-2.5 px-3 rounded-xl bg-gray-50 cursor-pointer">
                    <span className="text-sm text-gray-700">{COL_LABELS[k]}</span>
                    <div
                      onClick={() => toggleCol(k)}
                      className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer ${cols[k] ? 'bg-blue-700' : 'bg-gray-300'}`}
                    >
                      <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${cols[k] ? 'translate-x-5' : 'translate-x-0.5'}`} />
                    </div>
                  </label>
                ))}

                {/* Notes field */}
                <div className="pt-2">
                  <label className="block text-xs font-bold text-gray-500 mb-1.5">গ্রাহকের জন্য নোট (ঐচ্ছিক)</label>
                  <textarea
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    rows={3}
                    placeholder="কাস্টমার-ফেসিং নোট লিখুন…"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm resize-none"
                  />
                </div>
              </div>
            )}

            {/* ── Preview tab ── */}
            {tab === 'preview' && (
              <div>
                <p className="text-xs text-gray-500 mb-3 font-semibold">লাইভ প্রিভিউ (রপ্তানি এই মতো দেখাবে)</p>
                <div
                  className="border border-gray-200 rounded-2xl overflow-hidden"
                  style={{ transform: 'scale(0.63)', transformOrigin: 'top left', width: '159%' }}
                >
                  <StatementCanvas
                    shopName={party.name}
                    shopPhone={party.phone}
                    shopAddress={party.address}
                    reportTitle={reportTitle}
                    dateRangeLabel={dateRangeLabel}
                    rows={statementRows}
                    openingBalance={openingBalance}
                    totalBalance={balance}
                    totalAdvance={totalAdvance}
                    pendingChequeAmount={pendingChequeAmount}
                    pendingChequeCount={pendingChequeCount}
                    cols={cols}
                    sects={sects}
                    notes={notes}
                    width={560}
                  />
                </div>
              </div>
            )}
          </div>

          {/* ── Action bar ────────────────────────────────────────────────────── */}
          <div className="flex-shrink-0 px-4 pb-6 pt-3 border-t border-gray-100 space-y-2">
            {exportError && (
              <p className="text-xs text-red-600 font-semibold text-center bg-red-50 rounded-xl px-3 py-2">{exportError}</p>
            )}

            {exporting ? (
              <div className="flex items-center justify-center gap-3 py-3">
                <div className="w-5 h-5 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
                <span className="text-sm font-semibold text-gray-600">ছবি তৈরি হচ্ছে…</span>
              </div>
            ) : (
              <>
                {shareSupported ? (
                  <button
                    onClick={() => handleExport(true)}
                    className="w-full py-3.5 bg-green-700 text-white text-sm font-black rounded-2xl active:bg-green-800 flex items-center justify-center gap-2"
                  >
                    <span>📤</span>
                    <span>শেয়ার করুন (WhatsApp / অন্যান্য)</span>
                  </button>
                ) : null}
                <button
                  onClick={() => handleExport(false)}
                  className="w-full py-3.5 bg-blue-700 text-white text-sm font-black rounded-2xl active:bg-blue-800 flex items-center justify-center gap-2"
                >
                  <span>⬇️</span>
                  <span>ছবি ডাউনলোড করুন ({format.toUpperCase()})</span>
                </button>
                {!shareSupported && (
                  <p className="text-[10px] text-gray-400 text-center">
                    ডাউনলোডের পরে WhatsApp/Messenger থেকে ছবি সংযুক্ত করুন
                  </p>
                )}
              </>
            )}

            <button
              onClick={onClose}
              className="w-full py-3 bg-gray-100 text-gray-600 text-sm font-semibold rounded-2xl active:bg-gray-200"
            >
              বাতিল
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
