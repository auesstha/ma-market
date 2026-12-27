/**
 * InactiveCustomerAlert — দীর্ঘদিন মাল নেয়নি
 *
 * Detects customers who haven't purchased within their expected interval.
 * Uses actual purchase history to estimate typical interval per shop.
 * Does NOT infer current stock levels or financial creditworthiness.
 * Does NOT automatically contact customers.
 */

import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { formatBDT } from '../../utils/formatBDT'

// ── Types ─────────────────────────────────────────────────────────────────────

type InactivityClass =
  | 'new'           // <3 purchases — insufficient history
  | 'active'        // within expected interval
  | 'approaching'   // 80% of typical interval elapsed
  | 'overdue'       // past typical interval
  | 'long_inactive' // >60 days no purchase

interface CustomerActivity {
  party_id:          string
  party_name:        string
  party_phone?:      string
  last_sale_date:    string | null
  days_since_last:   number | null
  total_sales:       number
  typical_interval:  number | null   // median days between purchases
  next_expected:     string | null   // estimated date
  classification:    InactivityClass
  last_product:      string | null
  outstanding:       number
  last_collection_date: string | null
}

function daysBetween(d1: string, d2: string): number {
  return Math.round(Math.abs(new Date(d1).getTime() - new Date(d2).getTime()) / 86400000)
}

function today(): string {
  return new Date().toISOString().split('T')[0]
}

function formatDate(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}

const CLASS_CONFIG: Record<InactivityClass, { label: string; color: string; bg: string; icon: string; priority: number }> = {
  long_inactive: { label: 'দীর্ঘদিন অনুপস্থিত', color: 'text-red-700',    bg: 'bg-red-50 border-red-200',    icon: '🔴', priority: 0 },
  overdue:       { label: 'বাড়তি দেরি',         color: 'text-orange-700', bg: 'bg-orange-50 border-orange-200',icon: '🟠', priority: 1 },
  approaching:   { label: 'কাছাকাছি সময়',       color: 'text-yellow-700', bg: 'bg-yellow-50 border-yellow-200',icon: '🟡', priority: 2 },
  active:        { label: 'সক্রিয়',              color: 'text-green-700',  bg: 'bg-green-50 border-green-200', icon: '🟢', priority: 3 },
  new:           { label: 'নতুন গ্রাহক',          color: 'text-blue-700',   bg: 'bg-blue-50 border-blue-200',  icon: '🔵', priority: 4 },
}

// ── Component ─────────────────────────────────────────────────────────────────

interface InactiveCustomerAlertProps {
  /** If set, only show customers in this classification */
  filterClass?: InactivityClass
  /** Maximum number of customers to display */
  limit?: number
  /** Show compact card suitable for dashboard */
  compact?: boolean
}

export default function InactiveCustomerAlert({
  filterClass,
  limit = 50,
  compact = false,
}: InactiveCustomerAlertProps) {
  const navigate = useNavigate()
  const [customers, setCustomers] = useState<CustomerActivity[]>([])
  const [loading,   setLoading]   = useState(true)
  const [showClass, setShowClass] = useState<InactivityClass | 'all'>('all')
  const [thresholdDays, setThresholdDays] = useState(30)

  useEffect(() => { loadActivity() }, [])

  async function loadActivity() {
    setLoading(true)

    // Get all active customers
    const { data: parties } = await supabase
      .from('parties')
      .select('id, name, phone')
      .eq('type', 'customer')
      .eq('status', 'active')
      .order('name')

    if (!parties) { setLoading(false); return }

    // Get recent sales per customer (last 12 months)
    const cutoff = new Date()
    cutoff.setFullYear(cutoff.getFullYear() - 1)

    const { data: txns } = await supabase
      .from('transactions')
      .select('party_id, entry_date, entry_type, amount_input, qty_out_kg')
      .in('party_id', parties.map(p => p.id))
      .eq('entry_type', 'sale')
      .gte('entry_date', cutoff.toISOString().split('T')[0])
      .eq('is_deleted', false)
      .order('entry_date', { ascending: false })

    // Get latest collections
    const { data: colls } = await supabase
      .from('transactions')
      .select('party_id, entry_date')
      .in('party_id', parties.map(p => p.id))
      .in('entry_type', ['customer_collection', 'cash_sale_collection'])
      .eq('is_deleted', false)
      .order('entry_date', { ascending: false })

    // Get outstanding via customer ledger view (best effort)
    const { data: ledger } = await supabase
      .from('v_customer_ledger')
      .select('party_id, balance')
      .in('party_id', parties.map(p => p.id))

    const salesByParty: Record<string, typeof txns> = {}
    for (const t of txns ?? []) {
      if (!salesByParty[t.party_id]) salesByParty[t.party_id] = []
      salesByParty[t.party_id]!.push(t)
    }

    const lastCollByParty: Record<string, string> = {}
    for (const c of colls ?? []) {
      if (!lastCollByParty[c.party_id]) lastCollByParty[c.party_id] = c.entry_date
    }

    const outstandingByParty: Record<string, number> = {}
    for (const l of ledger ?? []) {
      outstandingByParty[l.party_id] = l.balance ?? 0
    }

    const todayStr = today()
    const result: CustomerActivity[] = []

    for (const party of parties) {
      const sales = (salesByParty[party.id] ?? []).sort((a, b) =>
        b.entry_date.localeCompare(a.entry_date)
      )

      const totalSales  = sales.length
      const lastSale    = sales[0]
      const lastSaleDate= lastSale?.entry_date ?? null
      const daysSince   = lastSaleDate ? daysBetween(lastSaleDate, todayStr) : null

      // Compute typical interval (median of gaps)
      let typicalInterval: number | null = null
      if (sales.length >= 3) {
        const gaps: number[] = []
        for (let i = 0; i < sales.length - 1; i++) {
          gaps.push(daysBetween(sales[i].entry_date, sales[i + 1].entry_date))
        }
        gaps.sort((a, b) => a - b)
        const mid = Math.floor(gaps.length / 2)
        typicalInterval = gaps.length % 2 === 0
          ? Math.round((gaps[mid - 1] + gaps[mid]) / 2)
          : gaps[mid]
      }

      // Classify
      let classification: InactivityClass
      if (totalSales < 3) {
        classification = 'new'
      } else if (daysSince === null || daysSince > 60) {
        classification = 'long_inactive'
      } else if (typicalInterval && daysSince > typicalInterval) {
        classification = 'overdue'
      } else if (typicalInterval && daysSince > typicalInterval * 0.8) {
        classification = 'approaching'
      } else {
        classification = 'active'
      }

      // Estimate next purchase
      let nextExpected: string | null = null
      if (lastSaleDate && typicalInterval) {
        const next = new Date(lastSaleDate)
        next.setDate(next.getDate() + typicalInterval)
        nextExpected = next.toISOString().split('T')[0]
      }

      result.push({
        party_id:          party.id,
        party_name:        party.name,
        party_phone:       party.phone ?? undefined,
        last_sale_date:    lastSaleDate,
        days_since_last:   daysSince,
        total_sales:       totalSales,
        typical_interval:  typicalInterval,
        next_expected:     nextExpected,
        classification,
        last_product:      null, // TODO: join product name if needed
        outstanding:       outstandingByParty[party.id] ?? 0,
        last_collection_date: lastCollByParty[party.id] ?? null,
      })
    }

    // Sort: inactive first, then by days_since desc
    result.sort((a, b) => {
      const pa = CLASS_CONFIG[a.classification].priority
      const pb = CLASS_CONFIG[b.classification].priority
      if (pa !== pb) return pa - pb
      return (b.days_since_last ?? 0) - (a.days_since_last ?? 0)
    })

    setCustomers(result)
    setLoading(false)
  }

  const targetClass = filterClass ?? (showClass === 'all' ? undefined : showClass)
  const filtered = customers.filter(c => !targetClass || c.classification === targetClass)
  const shown    = filtered.slice(0, limit)

  const counts = {
    long_inactive: customers.filter(c => c.classification === 'long_inactive').length,
    overdue:       customers.filter(c => c.classification === 'overdue').length,
    approaching:   customers.filter(c => c.classification === 'approaching').length,
    active:        customers.filter(c => c.classification === 'active').length,
    new:           customers.filter(c => c.classification === 'new').length,
  }

  if (loading) {
    return (
      <div className="py-8 text-center">
        <div className="w-7 h-7 border-3 border-green-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
        <div className="text-xs text-gray-400">বিশ্লেষণ করা হচ্ছে…</div>
      </div>
    )
  }

  if (compact) {
    // Compact dashboard view
    const inactiveCount = counts.long_inactive + counts.overdue
    if (inactiveCount === 0) return null

    return (
      <button
        onClick={() => navigate('/customers/inactive')}
        className="w-full bg-orange-50 border border-orange-200 rounded-2xl p-3 text-left"
      >
        <div className="flex items-center gap-2">
          <span className="text-xl">⚠️</span>
          <div>
            <div className="text-orange-800 font-semibold text-sm">
              {inactiveCount}টি দোকান দীর্ঘদিন মাল নেয়নি
            </div>
            <div className="text-orange-500 text-xs">
              {counts.long_inactive > 0 && `${counts.long_inactive}টি ৬০+ দিন `}
              {counts.overdue > 0 && `${counts.overdue}টি নির্ধারিত সময় পার`}
            </div>
          </div>
          <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-orange-400 ml-auto" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
        </div>
      </button>
    )
  }

  return (
    <div className="space-y-3">
      {/* Summary */}
      <div className="grid grid-cols-5 gap-1.5">
        {(['long_inactive', 'overdue', 'approaching', 'active', 'new'] as InactivityClass[]).map(cls => {
          const cfg = CLASS_CONFIG[cls]
          return (
            <button
              key={cls}
              onClick={() => setShowClass(showClass === cls ? 'all' : cls)}
              className={`rounded-xl p-2 text-center border transition-all ${
                showClass === cls ? cfg.bg : 'bg-white border-gray-100'
              }`}
            >
              <div className="text-lg">{cfg.icon}</div>
              <div className={`text-sm font-bold ${showClass === cls ? cfg.color : 'text-gray-700'}`}>
                {counts[cls]}
              </div>
              <div className="text-[9px] text-gray-400 leading-tight mt-0.5">{cfg.label}</div>
            </button>
          )
        })}
      </div>

      {/* Customer list */}
      <div className="space-y-2">
        {shown.map(c => {
          const cfg = CLASS_CONFIG[c.classification]
          return (
            <button
              key={c.party_id}
              onClick={() => navigate(`/ledger/customer/${c.party_id}`)}
              className={`w-full text-left rounded-2xl border p-3 ${cfg.bg} active:opacity-80`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span>{cfg.icon}</span>
                    <span className={`font-semibold text-sm ${cfg.color}`}>{c.party_name}</span>
                  </div>
                  <div className="text-xs text-gray-500 mt-1 space-y-0.5">
                    <div>সর্বশেষ: {formatDate(c.last_sale_date)}
                      {c.days_since_last !== null && ` (${c.days_since_last} দিন আগে)`}
                    </div>
                    {c.typical_interval && (
                      <div>সাধারণত: প্রতি {c.typical_interval} দিনে কেনেন</div>
                    )}
                    {c.next_expected && (
                      <div>পরবর্তী আনুমানিক: {formatDate(c.next_expected)}</div>
                    )}
                    {c.total_sales < 3 && (
                      <div className="text-blue-500">ইতিহাস অপ্রতুল ({c.total_sales}টি ক্রয়)</div>
                    )}
                  </div>
                </div>
                <div className="text-right flex-shrink-0">
                  {c.outstanding > 0 && (
                    <div className="text-orange-600 font-bold text-sm">৳{formatBDT(c.outstanding)}</div>
                  )}
                  <div className="text-xs text-gray-400">{c.total_sales}টি ক্রয়</div>
                </div>
              </div>
            </button>
          )
        })}
      </div>

      {filtered.length === 0 && (
        <div className="text-center py-8">
          <div className="text-3xl mb-2">🎉</div>
          <div className="text-gray-500 text-sm">এই শ্রেণিতে কোনো গ্রাহক নেই</div>
        </div>
      )}
    </div>
  )
}
