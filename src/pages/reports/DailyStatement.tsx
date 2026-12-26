/**
 * DailyStatement — Daily Market Statement
 * Shows complete daily reconciliation: opening → movements → closing
 * Includes product supply list, collection breakdown, shop-wise summary.
 */
import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

// ── Types ──────────────────────────────────────────────────────────────────────

interface MarketDaily {
  report_date:                 string
  opening_receivables:         number
  opening_advances:            number
  gross_sales:                 number
  invoice_discounts:           number
  net_sales:                   number
  today_returns:               number
  collections_new_invoices:    number
  collections_previous:        number
  unallocated_advances_recv:   number
  collections_total:           number
  new_invoice_outstanding:     number
  net_receivable_movement:     number
  closing_receivables:         number
  closing_advances:            number
  shops_supplied:              number
  shops_paying:                number
  invoices_today:              number
}

interface SupplyRow {
  txn_no:       string
  reference:    string | null
  party_id:     string
  party_name:   string
  product_name: string | null
  qty_out_kg:   number
  rate:         number | null
  discount:     number
  net_amount:   number
  rate_status:  string
}

interface CollectionRow {
  txn_no:       string
  party_id:     string
  party_name:   string
  entry_type:   string
  amount:       number
  reference:    string | null
  description:  string | null
  is_new_invoice: boolean
}

interface ShopSummary {
  party_id:   string
  party_name: string
  phone:      string | null
  sales:      number
  discounts:  number
  returns:    number
  collections: number
  net_movement: number
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}
function fmtDate(iso: string) {
  return new Date(iso + 'T00:00:00').toLocaleDateString('bn-BD', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}
function fmtNum(n: number) {
  return n.toLocaleString('en-IN', { maximumFractionDigits: 2 })
}


// ── Component ──────────────────────────────────────────────────────────────────

export default function DailyStatement() {
  const navigate  = useNavigate()
  const today     = todayDhaka()

  const [selectedDate, setSelectedDate]   = useState(today)
  const [summary,      setSummary]        = useState<MarketDaily | null>(null)
  const [supplyRows,   setSupplyRows]     = useState<SupplyRow[]>([])
  const [collections,  setCollections]    = useState<CollectionRow[]>([])
  const [shopSummary,  setShopSummary]    = useState<ShopSummary[]>([])
  const [loading,      setLoading]        = useState(true)
  const [error,        setError]          = useState<string | null>(null)
  const [activeTab,    setActiveTab]      = useState<'summary' | 'supply' | 'collections' | 'shops'>('summary')
  const [expandedInv,  setExpandedInv]    = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [mktResult, supplyResult, collResult] = await Promise.all([
        // Daily summary
        supabase.rpc('fn_market_daily', { p_date: selectedDate }),

        // Product supply list
        supabase.from('transactions')
          .select(`
            txn_no, reference, party_id, rate_status,
            qty_out_kg, rate, discount, amount_input,
            parties!inner(name, phone),
            products(name)
          `)
          .eq('entry_type', 'sale')
          .eq('entry_date', selectedDate)
          .eq('is_deleted', false)
          .order('reference')
          .order('created_at'),

        // Collections list
        supabase.from('transactions')
          .select(`
            txn_no, entry_type, reference, description, amount_input,
            party_id, parties!inner(name)
          `)
          .in('entry_type', ['customer_collection', 'customer_advance'])
          .eq('entry_date', selectedDate)
          .eq('is_deleted', false)
          .order('created_at'),
      ])

      // Parse summary
      if (mktResult.error) throw new Error(mktResult.error.message)
      const rows = (mktResult.data ?? []) as MarketDaily[]
      if (rows.length > 0) setSummary(rows[0])

      // Parse supply rows
      if (!supplyResult.error && supplyResult.data) {
        const mapped: SupplyRow[] = (supplyResult.data as Record<string, unknown>[]).map(r => {
          const qty   = Number(r.qty_out_kg ?? 0)
          const rate  = r.rate !== null ? Number(r.rate) : null
          const disc  = Number(r.discount ?? 0)
          const gross = rate !== null ? qty * rate : Number(r.amount_input ?? 0)
          const net   = gross - disc
          const party = r.parties as { name: string; phone: string | null }
          const prod  = r.products as { name: string } | null
          return {
            txn_no:       r.txn_no as string,
            reference:    r.reference as string | null,
            party_id:     r.party_id as string,
            party_name:   party.name,
            product_name: prod?.name ?? null,
            qty_out_kg:   qty,
            rate,
            discount:     disc,
            net_amount:   net,
            rate_status:  r.rate_status as string,
          }
        })
        setSupplyRows(mapped)
      }

      // Parse collection rows — need today's sale references to classify
      const todaySaleRefs = new Set(
        supplyResult.data
          ? (supplyResult.data as Record<string,unknown>[])
              .map(r => r.reference as string | null)
              .filter(Boolean)
          : []
      )

      if (!collResult.error && collResult.data) {
        const mapped: CollectionRow[] = (collResult.data as Record<string, unknown>[]).map(r => {
          const party = r.parties as { name: string }
          return {
            txn_no:         r.txn_no as string,
            party_id:       r.party_id as string,
            party_name:     party.name,
            entry_type:     r.entry_type as string,
            amount:         Number(r.amount_input ?? 0),
            reference:      r.reference as string | null,
            description:    r.description as string | null,
            is_new_invoice: r.reference !== null && todaySaleRefs.has(r.reference as string),
          }
        })
        setCollections(mapped)
      }

      // Build shop-wise summary from supply + collections
      const shopMap: Record<string, ShopSummary> = {}
      function ensureShop(id: string, name: string, phone?: string | null) {
        if (!shopMap[id]) shopMap[id] = { party_id: id, party_name: name, phone: phone ?? null, sales: 0, discounts: 0, returns: 0, collections: 0, net_movement: 0 }
      }
      ;(supplyResult.data as Record<string,unknown>[] ?? []).forEach(r => {
        const pid   = r.party_id as string
        const party = r.parties as { name: string; phone: string | null }
        ensureShop(pid, party.name)
        const qty  = Number(r.qty_out_kg ?? 0)
        const rate = Number(r.rate ?? 0)
        const disc = Number(r.discount ?? 0)
        shopMap[pid].sales     += qty * rate
        shopMap[pid].discounts += disc
      })
      ;(collResult.data as Record<string,unknown>[] ?? []).forEach(r => {
        const pid   = r.party_id as string
        const party = r.parties as { name: string }
        ensureShop(pid, party.name)
        shopMap[pid].collections += Number(r.amount_input ?? 0)
      })
      Object.values(shopMap).forEach(s => {
        s.net_movement = s.sales - s.discounts - s.returns - s.collections
      })
      setShopSummary(Object.values(shopMap).sort((a, b) => Math.abs(b.net_movement) - Math.abs(a.net_movement)))

    } catch (e) {
      setError(e instanceof Error ? e.message : 'লোড ব্যর্থ হয়েছে')
    } finally {
      setLoading(false)
    }
  }, [selectedDate])

  useEffect(() => { load() }, [load])

  // Group supply rows by invoice reference
  const invoiceGroups: Record<string, SupplyRow[]> = {}
  supplyRows.forEach(r => {
    const key = r.reference ?? r.txn_no
    if (!invoiceGroups[key]) invoiceGroups[key] = []
    invoiceGroups[key].push(r)
  })

  const md = summary

  // ── RENDER ─────────────────────────────────────────────────────────────────
  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-green-800 text-white px-4 pt-5 pb-4 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-base font-black">দৈনিক বাজার বিবৃতি</h1>
            <p className="text-xs text-green-300 mt-0.5">{md ? fmtDate(selectedDate) : '—'}</p>
          </div>
          <button onClick={load} disabled={loading}
            className="w-9 h-9 bg-white/15 rounded-xl flex items-center justify-center active:bg-white/30 disabled:opacity-40 text-sm">
            {loading ? '⏳' : '↻'}
          </button>
        </div>
        {/* Date picker */}
        <input type="date" value={selectedDate} max={today}
          onChange={e => setSelectedDate(e.target.value)}
          className="w-full border border-green-600 bg-white/10 rounded-xl px-3 py-2 text-sm text-white placeholder:text-green-300 focus:outline-none focus:ring-2 focus:ring-white/40" />
      </div>

      {/* Tabs */}
      <div className="flex border-b border-gray-200 bg-white sticky top-[108px] z-10">
        {([
          { key: 'summary',     label: 'সারসংক্ষেপ' },
          { key: 'supply',      label: `সরবরাহ (${Object.keys(invoiceGroups).length})` },
          { key: 'collections', label: `আদায় (${collections.length})` },
          { key: 'shops',       label: `দোকান (${shopSummary.length})` },
        ] as { key: typeof activeTab; label: string }[]).map(tab => (
          <button key={tab.key} onClick={() => setActiveTab(tab.key)}
            className={`flex-1 py-2.5 text-xs font-bold border-b-2 transition-colors ${
              activeTab === tab.key ? 'border-green-600 text-green-700' : 'border-transparent text-gray-400'
            }`}>
            {tab.label}
          </button>
        ))}
      </div>

      <div className="pb-10">
        {error && (
          <div className="mx-4 mt-4 bg-red-50 border border-red-200 rounded-2xl px-4 py-3 text-red-700 text-sm">{error}</div>
        )}
        {loading && (
          <div className="flex items-center justify-center py-20">
            <span className="w-8 h-8 border-4 border-green-600 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {/* ── SUMMARY TAB ──────────────────────────────────────────────────── */}
        {!loading && activeTab === 'summary' && md && (
          <div className="px-4 py-4 space-y-4">

            {/* Reconciliation table */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="bg-green-700 px-4 py-3">
                <p className="text-xs font-bold text-white uppercase tracking-wide">প্রারম্ভিক ব্যালেন্স</p>
              </div>
              <div className="divide-y divide-gray-50">
                <div className="flex justify-between px-4 py-3">
                  <p className="text-sm text-gray-600">প্রারম্ভিক বাকি (পাওনা)</p>
                  <p className="text-sm font-bold text-gray-800">{formatBDT(md.opening_receivables)}</p>
                </div>
                {md.opening_advances > 0 && (
                  <div className="flex justify-between px-4 py-3">
                    <p className="text-sm text-gray-600">প্রারম্ভিক অগ্রিম</p>
                    <p className="text-sm font-semibold text-teal-700">({formatBDT(md.opening_advances)})</p>
                  </div>
                )}
              </div>

              <div className="bg-green-50 px-4 py-2.5">
                <p className="text-xs font-bold text-green-700 uppercase tracking-wide">আজকের কার্যক্রম</p>
              </div>
              <div className="divide-y divide-gray-50">
                <div className="flex justify-between px-4 py-3">
                  <div>
                    <p className="text-sm text-gray-600">মোট বিক্রয় (পণ্য মূল্য)</p>
                    <p className="text-xs text-gray-400">{md.shops_supplied} দোকান · {md.invoices_today} চালান</p>
                  </div>
                  <p className="text-sm font-bold text-teal-700">+ {formatBDT(md.gross_sales)}</p>
                </div>
                {md.invoice_discounts > 0 && (
                  <div className="flex justify-between px-4 py-3">
                    <p className="text-sm text-gray-600">চালান ছাড়</p>
                    <p className="text-sm font-semibold text-orange-600">− {formatBDT(md.invoice_discounts)}</p>
                  </div>
                )}
                {md.today_returns > 0 && (
                  <div className="flex justify-between px-4 py-3">
                    <p className="text-sm text-gray-600">ফেরত ক্রেডিট</p>
                    <p className="text-sm font-semibold text-orange-600">− {formatBDT(md.today_returns)}</p>
                  </div>
                )}
                {md.invoice_discounts > 0 && (
                  <div className="flex justify-between px-4 py-2.5 bg-gray-50">
                    <p className="text-xs font-semibold text-gray-600">নেট বিক্রয়</p>
                    <p className="text-xs font-bold text-gray-800">{formatBDT(md.net_sales)}</p>
                  </div>
                )}
              </div>

              <div className="bg-blue-50 px-4 py-2.5">
                <p className="text-xs font-bold text-blue-700 uppercase tracking-wide">আদায়</p>
              </div>
              <div className="divide-y divide-gray-50">
                <div className="flex justify-between px-4 py-3">
                  <div>
                    <p className="text-sm text-gray-600">নতুন চালানে আদায়</p>
                    <p className="text-xs text-gray-400">আজকের চালানের বিপরীতে</p>
                  </div>
                  <p className="text-sm font-bold text-green-700">− {formatBDT(md.collections_new_invoices)}</p>
                </div>
                <div className="flex justify-between px-4 py-3">
                  <div>
                    <p className="text-sm text-gray-600">পুরনো বাকিতে আদায়</p>
                    <p className="text-xs text-gray-400">পূর্ববর্তী বকেয়ার বিপরীতে</p>
                  </div>
                  <p className="text-sm font-bold text-green-700">− {formatBDT(md.collections_previous)}</p>
                </div>
                {md.unallocated_advances_recv > 0 && (
                  <div className="flex justify-between px-4 py-3">
                    <p className="text-sm text-gray-600">অবণ্টিত অগ্রিম</p>
                    <p className="text-sm font-semibold text-teal-700">− {formatBDT(md.unallocated_advances_recv)}</p>
                  </div>
                )}
                <div className="flex justify-between px-4 py-2.5 bg-blue-50">
                  <p className="text-xs font-semibold text-blue-700">মোট আদায় ({md.shops_paying} দোকান)</p>
                  <p className="text-xs font-bold text-blue-700">− {formatBDT(md.collections_total)}</p>
                </div>
              </div>

              {/* Net movement */}
              <div className={`px-4 py-3.5 flex justify-between items-center ${md.net_receivable_movement >= 0 ? 'bg-red-50' : 'bg-green-50'}`}>
                <p className="text-sm font-bold text-gray-700">নেট পরিবর্তন</p>
                <p className={`text-base font-black ${md.net_receivable_movement >= 0 ? 'text-red-700' : 'text-green-700'}`}>
                  {md.net_receivable_movement >= 0 ? '+' : ''}{formatBDT(md.net_receivable_movement)}
                </p>
              </div>

              {/* New invoice outstanding */}
              <div className="border-t border-gray-100 px-4 py-3 flex justify-between">
                <div>
                  <p className="text-sm text-gray-600">নতুন চালানের অবশিষ্ট বাকি</p>
                  <p className="text-xs text-gray-400">({formatBDT(md.net_sales)} − {formatBDT(md.collections_new_invoices)})</p>
                </div>
                <p className="text-sm font-bold text-red-700">{formatBDT(md.new_invoice_outstanding)}</p>
              </div>

              {/* Closing */}
              <div className="bg-green-700 px-4 py-3.5">
                <div className="flex justify-between items-center">
                  <p className="text-sm font-bold text-white">সমাপনী বাকি (পাওনা)</p>
                  <p className="text-xl font-black text-white">{formatBDT(md.closing_receivables)}</p>
                </div>
                {md.closing_advances > 0 && (
                  <div className="flex justify-between items-center mt-1.5">
                    <p className="text-xs text-green-200">দোকান অগ্রিম</p>
                    <p className="text-sm font-bold text-green-200">({formatBDT(md.closing_advances)})</p>
                  </div>
                )}
              </div>
            </div>

            {/* Acceptance test verification box */}
            <div className="bg-gray-50 border border-gray-200 rounded-2xl px-4 py-3">
              <p className="text-xs font-bold text-gray-500 uppercase mb-2">গণনা যাচাই</p>
              <div className="space-y-1 text-xs text-gray-600">
                <div className="flex justify-between">
                  <span>প্রারম্ভিক</span>
                  <span className="font-mono">{formatBDT(md.opening_receivables)}</span>
                </div>
                <div className="flex justify-between">
                  <span>+ নেট বিক্রয়</span>
                  <span className="font-mono">{formatBDT(md.net_sales)}</span>
                </div>
                <div className="flex justify-between">
                  <span>− মোট আদায়</span>
                  <span className="font-mono">{formatBDT(md.collections_total)}</span>
                </div>
                {md.today_returns > 0 && (
                  <div className="flex justify-between">
                    <span>− ফেরত</span>
                    <span className="font-mono">{formatBDT(md.today_returns)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold border-t border-gray-200 pt-1 mt-1 text-gray-800">
                  <span>= সমাপনী</span>
                  <span className="font-mono">{formatBDT(md.opening_receivables + md.net_receivable_movement)}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── SUPPLY TAB ───────────────────────────────────────────────────── */}
        {!loading && activeTab === 'supply' && (
          <div className="py-3">
            {Object.keys(invoiceGroups).length === 0 ? (
              <p className="text-center text-gray-400 text-sm py-16">এই তারিখে কোনো সরবরাহ নেই</p>
            ) : (
              Object.entries(invoiceGroups).map(([inv, rows]) => {
                const isExpanded = expandedInv.has(inv)
                const totalAmt   = rows.reduce((s, r) => s + r.net_amount, 0)
                const totalKg    = rows.reduce((s, r) => s + r.qty_out_kg, 0)
                const shop       = rows[0]
                const hasDisc    = rows.some(r => r.discount > 0)
                return (
                  <div key={inv} className="mx-4 mb-3 bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                    {/* Invoice header */}
                    <button onClick={() => {
                      setExpandedInv(prev => {
                        const next = new Set(prev)
                        if (next.has(inv)) next.delete(inv); else next.add(inv)
                        return next
                      })
                    }} className="w-full flex items-center gap-3 px-4 py-3.5 active:bg-gray-50">
                      <div className="flex-1 text-left">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-bold text-gray-800">{shop.party_name}</p>
                          {rows.some(r => r.rate_status === 'pending') && (
                            <span className="text-[9px] font-bold bg-orange-100 text-orange-600 px-1.5 py-0.5 rounded-full">রেট বাকি</span>
                          )}
                        </div>
                        <p className="text-xs text-gray-400 mt-0.5">{inv} · {fmtNum(totalKg)} KG · {rows.length}টি পণ্য</p>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="text-sm font-bold text-teal-700">{formatBDT(totalAmt)}</p>
                        {hasDisc && <p className="text-[10px] text-orange-500">ছাড় সহ</p>}
                      </div>
                      <svg className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>

                    {/* Expanded product lines */}
                    {isExpanded && (
                      <div className="border-t border-gray-100">
                        {rows.map((r, i) => (
                          <div key={r.txn_no} className={`px-4 py-3 ${i > 0 ? 'border-t border-gray-50' : ''}`}>
                            <div className="flex justify-between items-start">
                              <div className="flex-1">
                                <p className="text-xs font-semibold text-gray-700">{r.product_name ?? '—'}</p>
                                <p className="text-[11px] text-gray-400 mt-0.5">
                                  {fmtNum(r.qty_out_kg)} KG
                                  {r.rate !== null && ` × ৳${fmtNum(r.rate)}/KG`}
                                  {r.rate_status === 'pending' && ' (রেট বাকি)'}
                                  {r.discount > 0 && ` − ছাড় ৳${fmtNum(r.discount)}`}
                                </p>
                              </div>
                              <p className={`text-xs font-bold ${r.rate_status === 'pending' ? 'text-orange-500' : 'text-teal-700'}`}>
                                {r.rate_status === 'pending' ? 'রেট বাকি' : formatBDT(r.net_amount)}
                              </p>
                            </div>
                          </div>
                        ))}
                        <div className="bg-green-50 px-4 py-2.5 flex justify-between items-center border-t border-green-100">
                          <div className="flex gap-3">
                            <button onClick={() => navigate(`/ledger/customer/${shop.party_id}`)}
                              className="text-xs font-bold text-green-700 active:opacity-70">
                              লেজার দেখুন →
                            </button>
                          </div>
                          <p className="text-sm font-black text-green-800">{formatBDT(totalAmt)}</p>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        )}

        {/* ── COLLECTIONS TAB ──────────────────────────────────────────────── */}
        {!loading && activeTab === 'collections' && (
          <div className="py-3 space-y-2 px-4">
            {collections.length === 0 ? (
              <p className="text-center text-gray-400 text-sm py-16">এই তারিখে কোনো আদায় নেই</p>
            ) : (
              <>
                {/* Total */}
                <div className="bg-green-700 rounded-2xl px-4 py-3 flex justify-between items-center">
                  <div>
                    <p className="text-xs text-green-200">মোট আদায়</p>
                    <p className="text-[11px] text-green-300 mt-0.5">
                      নতুন চালান: {formatBDT(md?.collections_new_invoices ?? 0)} ·
                      পুরনো: {formatBDT(md?.collections_previous ?? 0)}
                    </p>
                  </div>
                  <p className="text-xl font-black text-white">{formatBDT(md?.collections_total ?? 0)}</p>
                </div>

                {/* Collection rows */}
                {collections.map(c => (
                  <div key={c.txn_no} className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${c.is_new_invoice ? 'border-green-200' : 'border-gray-200'}`}>
                    <div className="flex items-center gap-3 px-4 py-3">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-sm flex-shrink-0 ${
                        c.entry_type === 'customer_advance' ? 'bg-teal-100' : c.is_new_invoice ? 'bg-green-100' : 'bg-blue-100'
                      }`}>
                        {c.entry_type === 'customer_advance' ? '💰' : '💵'}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-gray-800 truncate">{c.party_name}</p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                            c.entry_type === 'customer_advance' ? 'bg-teal-100 text-teal-700'
                            : c.is_new_invoice ? 'bg-green-100 text-green-700'
                            : 'bg-blue-100 text-blue-700'
                          }`}>
                            {c.entry_type === 'customer_advance' ? 'অগ্রিম'
                              : c.is_new_invoice ? 'নতুন চালান' : 'পুরনো বাকি'}
                          </span>
                          {c.reference && <span className="text-[10px] text-gray-400 truncate">{c.reference}</span>}
                        </div>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="text-sm font-bold text-green-700">{formatBDT(c.amount)}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        )}

        {/* ── SHOPS TAB ────────────────────────────────────────────────────── */}
        {!loading && activeTab === 'shops' && (
          <div className="py-3 px-4 space-y-2">
            {shopSummary.length === 0 ? (
              <p className="text-center text-gray-400 text-sm py-16">এই তারিখে কোনো লেনদেন নেই</p>
            ) : (
              shopSummary.map(s => (
                <div key={s.party_id} className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                  <div className="flex items-center gap-3 px-4 py-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-800">{s.party_name}</p>
                      {s.phone && <p className="text-xs text-gray-400">{s.phone}</p>}
                      <div className="flex flex-wrap gap-2 mt-1.5">
                        {s.sales > 0 && (
                          <span className="text-[11px] bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full font-semibold">
                            বিক্রয় {formatBDT(s.sales)}
                          </span>
                        )}
                        {s.collections > 0 && (
                          <span className="text-[11px] bg-green-50 text-green-700 px-2 py-0.5 rounded-full font-semibold">
                            আদায় {formatBDT(s.collections)}
                          </span>
                        )}
                        {s.discounts > 0 && (
                          <span className="text-[11px] bg-orange-50 text-orange-600 px-2 py-0.5 rounded-full font-semibold">
                            ছাড় {formatBDT(s.discounts)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className={`text-sm font-bold ${s.net_movement >= 0 ? 'text-red-600' : 'text-green-600'}`}>
                        {s.net_movement >= 0 ? '+' : ''}{formatBDT(s.net_movement)}
                      </p>
                      <p className="text-[10px] text-gray-400 mt-0.5">নেট পরিবর্তন</p>
                    </div>
                  </div>
                  <div className="border-t border-gray-50 px-4 py-2 flex justify-end">
                    <button onClick={() => navigate(`/ledger/customer/${s.party_id}`)}
                      className="text-xs font-bold text-green-700 active:opacity-70">
                      লেজার দেখুন →
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </MobileLayout>
  )
}
