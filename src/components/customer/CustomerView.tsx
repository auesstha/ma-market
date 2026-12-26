/**
 * CustomerView — read-only mobile-friendly product supply statement
 * shown to the shop owner. Hides all internal/financial info by default.
 *
 * Usage:
 *   <CustomerView party={party} saleRows={filteredSaleRows} details={details}
 *     activeDates={activeDates} onClose={() => setShowCustomerView(false)} />
 */
import { useState } from 'react'
import { formatBDT } from '../../utils/formatBDT'
import { DEFAULT_BRAND } from '../print/PrintStatement'

// ── Types ─────────────────────────────────────────────────────────────────────

interface LedgerRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  debit: number
  credit: number
}

interface TxnDetail {
  qty_out_kg: number | null
  qty_in_kg: number | null
  rate: number | null
  discount: number | null
  bundle_count: number | null
  product_name: string | null
  product_code: string | null
  reference: string | null
}

interface PartyInfo {
  name: string
  phone: string | null
  address: string | null
}

interface Props {
  party: PartyInfo
  saleRows: LedgerRow[]          // only 'sale' entry_type rows, pre-filtered
  details: Record<string, TxnDetail>
  activeDates: { start: string; end: string } | null
  onClose: () => void
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}
function fmtNum(n: number) {
  return n.toLocaleString('bn-BD', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}

// Group sale rows by invoice reference
function groupByInvoice(rows: LedgerRow[], details: Record<string, TxnDetail>) {
  const groups = new Map<string, { date: string; rows: LedgerRow[] }>()
  for (const r of rows) {
    const ref = details[r.id]?.reference ?? r.txn_no
    if (!groups.has(ref)) groups.set(ref, { date: r.entry_date, rows: [] })
    groups.get(ref)!.rows.push(r)
  }
  return Array.from(groups.entries()).map(([ref, g]) => ({ ref, date: g.date, rows: g.rows }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function CustomerView({ party, saleRows, details, activeDates, onClose }: Props) {
  const [expandedInvoice, setExpandedInvoice] = useState<string | null>(null)

  const invoiceGroups = groupByInvoice(saleRows, details)

  // Totals
  const totalKg     = saleRows.reduce((s, r) => s + Number(details[r.id]?.qty_out_kg ?? 0), 0)
  const totalAmount = saleRows.reduce((s, r) => s + Number(r.debit ?? 0), 0)
  const today = new Date().toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' })

  return (
    <div className="fixed inset-0 z-50 bg-white flex flex-col overflow-hidden">

      {/* ── Operator close bar (top) ── */}
      <div className="bg-gray-800 text-white px-4 py-2 flex items-center justify-between flex-shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-gray-300">Customer View</span>
          <span className="text-[10px] text-gray-500">· {party.name}</span>
        </div>
        <button
          onClick={onClose}
          className="flex items-center gap-1.5 text-xs font-semibold text-white bg-red-600 px-3 py-1.5 rounded-full active:bg-red-700"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
          বন্ধ করুন
        </button>
      </div>

      {/* ── Scrollable content ── */}
      <div className="flex-1 overflow-y-auto">

        {/* Brand header */}
        <div className="bg-blue-900 text-white px-5 py-5 text-center">
          <h1 className="text-2xl font-black tracking-wide mb-0.5">{DEFAULT_BRAND.primary}</h1>
          <p className="text-sm font-bold text-blue-200">{DEFAULT_BRAND.secondary}</p>
          <div className="mt-3 h-px bg-blue-700" />
          <p className="mt-3 text-base font-extrabold">{party.name}</p>
          {party.phone   && <p className="text-xs text-blue-300 mt-0.5">📞 {party.phone}</p>}
          {party.address && <p className="text-xs text-blue-300 mt-0.5">📍 {party.address}</p>}
          {activeDates && (
            <div className="mt-2 inline-flex items-center gap-1.5 bg-blue-800 px-3 py-1 rounded-full">
              <span className="text-xs text-blue-200">📅</span>
              <span className="text-xs font-semibold text-blue-100">
                {activeDates.start} → {activeDates.end}
              </span>
            </div>
          )}
          <p className="text-[10px] text-blue-400 mt-2">মুদ্রণ তারিখ: {today}</p>
        </div>

        {/* Summary strip */}
        <div className="bg-blue-50 border-b border-blue-100 px-5 py-3 flex items-center justify-between">
          <div>
            <p className="text-xs text-blue-500 font-semibold">পণ্য সরবরাহ বিবৃতি</p>
            <p className="text-[10px] text-blue-400">{invoiceGroups.length}টি চালান · {saleRows.length}টি পণ্য লাইন</p>
          </div>
          <div className="text-right">
            <p className="text-lg font-black text-blue-800">{formatBDT(totalAmount)}</p>
            {totalKg > 0 && <p className="text-xs text-blue-500">{fmtNum(totalKg)} কেজি</p>}
          </div>
        </div>

        {/* Invoice groups */}
        <div className="px-4 pt-4 pb-8 space-y-3">

          {invoiceGroups.length === 0 ? (
            <div className="text-center py-16 text-gray-400">
              <p className="text-4xl mb-3">📦</p>
              <p className="text-sm">এই সময়ে কোনো সরবরাহ নেই</p>
            </div>
          ) : (
            invoiceGroups.map(({ ref, date, rows }) => {
              const invoiceTotal = rows.reduce((s, r) => s + Number(r.debit ?? 0), 0)
              const invoiceKg    = rows.reduce((s, r) => s + Number(details[r.id]?.qty_out_kg ?? 0), 0)
              const isExpanded   = expandedInvoice === ref

              return (
                <div key={ref} className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                  {/* Invoice header */}
                  <button
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 active:bg-gray-50"
                    onClick={() => setExpandedInvoice(isExpanded ? null : ref)}
                  >
                    <div className="text-left">
                      <p className="text-sm font-black text-gray-800"># {ref}</p>
                      <p className="text-xs text-gray-400 mt-0.5">{fmtDate(date)}</p>
                      {invoiceKg > 0 && <p className="text-xs text-blue-600 font-semibold mt-0.5">{fmtNum(invoiceKg)} কেজি</p>}
                    </div>
                    <div className="text-right flex items-center gap-2">
                      <div>
                        <p className="text-sm font-black text-blue-700">{formatBDT(invoiceTotal)}</p>
                        <p className="text-[10px] text-gray-400">{rows.length}টি পণ্য</p>
                      </div>
                      <svg
                        className={`w-4 h-4 text-gray-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                        fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                      </svg>
                    </div>
                  </button>

                  {/* Product rows */}
                  {isExpanded && (
                    <div className="border-t border-gray-100">
                      {rows.map((r, i) => {
                        const det      = details[r.id]
                        const qty      = det?.qty_out_kg ?? null
                        const rate     = det?.rate ?? null
                        const gross    = qty != null && rate != null ? qty * rate : null
                        const discount = det?.discount ?? null
                        return (
                          <div key={r.id} className={`px-4 py-3 ${i > 0 ? 'border-t border-gray-50' : ''}`}>
                            {/* Product name + qty */}
                            <div className="flex items-start justify-between gap-3 mb-2">
                              <div>
                                <p className="text-sm font-bold text-gray-800">
                                  {det?.product_name ?? '—'}
                                  {det?.product_code && <span className="text-gray-400 font-normal text-xs"> · {det.product_code}</span>}
                                </p>
                                {det?.bundle_count != null && det.bundle_count > 0 && (
                                  <p className="text-xs text-gray-400">{fmtNum(det.bundle_count)}টি বান্ডেল</p>
                                )}
                              </div>
                              {qty != null && qty > 0 && (
                                <span className="flex-shrink-0 bg-blue-50 text-blue-700 text-xs font-bold px-2.5 py-1 rounded-full">
                                  {fmtNum(qty)} কেজি
                                </span>
                              )}
                            </div>
                            {/* Rate calculation */}
                            <div className="bg-gray-50 rounded-xl px-3 py-2 space-y-1">
                              {gross != null && (
                                <div className="flex justify-between text-xs text-gray-500">
                                  <span>{fmtNum(qty!)} কেজি × {formatBDT(rate!)}</span>
                                  <span>{formatBDT(gross)}</span>
                                </div>
                              )}
                              {discount != null && discount > 0 && (
                                <div className="flex justify-between text-xs text-purple-600">
                                  <span>ছাড়</span>
                                  <span>− {formatBDT(discount)}</span>
                                </div>
                              )}
                              <div className="flex justify-between text-xs font-black text-blue-700 border-t border-gray-200 pt-1 mt-0.5">
                                <span>নিট পরিমাণ</span>
                                <span>{formatBDT(Number(r.debit))}</span>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })
          )}

          {/* Grand total */}
          {invoiceGroups.length > 0 && (
            <div className="bg-blue-900 text-white rounded-2xl p-4">
              <div className="flex items-center justify-between mb-2">
                <p className="text-sm font-bold">মোট সরবরাহ মূল্য</p>
                <p className="text-xl font-black">{formatBDT(totalAmount)}</p>
              </div>
              {totalKg > 0 && (
                <div className="flex items-center justify-between">
                  <p className="text-xs text-blue-300">মোট পরিমাণ</p>
                  <p className="text-sm font-bold text-blue-200">{fmtNum(totalKg)} কেজি</p>
                </div>
              )}
            </div>
          )}

          {/* Footer */}
          <p className="text-center text-[10px] text-gray-400 pt-2">
            {DEFAULT_BRAND.primary} · {DEFAULT_BRAND.secondary}<br />
            {today}
          </p>
        </div>
      </div>
    </div>
  )
}
