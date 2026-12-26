import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'
import QuickCollectionModal from '../../components/customer/QuickCollectionModal'

interface ShopOutstanding {
  party_id: string
  party_name: string
  phone: string | null
  status: string
  credit_limit: number
  balance: number
  total_sales: number
  total_collections: number
  total_discounts: number
  total_returns: number
  last_sale_date: string | null
  last_collection_date: string | null
  days_since_collection: number | null
  days_since_sale: number | null
  pending_rate_count: number
  pending_rate_qty: number
  // cheque fields from v_shop_outstanding_full
  active_cheque_count: number
  pending_cheque_total: number
  bounced_cheque_count: number
  bounced_outstanding: number
  overdue_cheque_count: number
  upcoming_cheque_count: number
  // balance confirmation
  last_confirmed_date: string | null
  last_confirmation_status: string | null
  last_confirmed_balance: number | null
}

type SortKey = 'balance' | 'name' | 'last_collection' | 'last_sale' | 'days_no_collection'
type BalanceFilter = 'all' | 'owing' | 'advance' | 'settled' | 'over_limit' | 'overdue_cheque' | 'no_recent_collection'

interface QuickCollect {
  partyId: string
  partyName: string
  balance: number
}

function relativeDate(iso: string | null): string {
  if (!iso) return '—'
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)
  if (days === 0) return 'আজ'
  if (days === 1) return 'গতকাল'
  if (days < 7)  return `${days} দিন আগে`
  if (days < 30) return `${Math.floor(days / 7)} সপ্তাহ আগে`
  if (days < 365) return `${Math.floor(days / 30)} মাস আগে`
  return `${Math.floor(days / 365)} বছর আগে`
}

export default function CustomerList() {
  const navigate = useNavigate()

  const [rows,         setRows]         = useState<ShopOutstanding[]>([])
  const [loading,      setLoading]      = useState(true)
  const [error,        setError]        = useState<string | null>(null)
  const [search,       setSearch]       = useState('')
  const [sort,         setSort]         = useState<SortKey>('balance')
  const [filter,       setFilter]       = useState<BalanceFilter>('all')
  const [quickCollect, setQuickCollect] = useState<QuickCollect | null>(null)

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    const { data, error: fetchErr } = await supabase
      .from('v_shop_outstanding_full')
      .select('*')
      .eq('status', 'active')
    if (fetchErr) {
      // Fall back to v_customer_summary if full view not yet deployed
      const { data: d2, error: e2 } = await supabase
        .from('v_customer_summary')
        .select('party_id,party_name,phone,status,credit_limit,balance')
        .eq('status', 'active')
      if (e2) { setError(e2.message); setLoading(false); return }
      setRows((d2 ?? []).map((r: Record<string, unknown>) => ({
        party_id: r.party_id as string,
        party_name: r.party_name as string,
        phone: r.phone as string | null,
        status: r.status as string,
        credit_limit: Number(r.credit_limit ?? 0),
        balance: Number(r.balance ?? 0),
        total_sales: 0, total_collections: 0, total_discounts: 0, total_returns: 0,
        last_sale_date: null, last_collection_date: null,
        days_since_collection: null, days_since_sale: null,
        pending_rate_count: 0, pending_rate_qty: 0,
        active_cheque_count: 0, pending_cheque_total: 0,
        bounced_cheque_count: 0, bounced_outstanding: 0,
        overdue_cheque_count: 0, upcoming_cheque_count: 0,
        last_confirmed_date: null, last_confirmation_status: null, last_confirmed_balance: null,
      })))
      setLoading(false)
      return
    }
    setRows((data ?? []).map((r: Record<string, unknown>) => ({
      party_id:              r.party_id as string,
      party_name:            r.party_name as string,
      phone:                 r.phone as string | null,
      status:                r.status as string,
      credit_limit:          Number(r.credit_limit ?? 0),
      balance:               Number(r.balance ?? 0),
      total_sales:           Number(r.total_sales ?? 0),
      total_collections:     Number(r.total_collections ?? 0),
      total_discounts:       Number(r.total_discounts ?? 0),
      total_returns:         Number(r.total_returns ?? 0),
      last_sale_date:        r.last_sale_date as string | null,
      last_collection_date:  r.last_collection_date as string | null,
      days_since_collection: r.days_since_collection != null ? Number(r.days_since_collection) : null,
      days_since_sale:       r.days_since_sale != null ? Number(r.days_since_sale) : null,
      pending_rate_count:    Number(r.pending_rate_count ?? 0),
      pending_rate_qty:      Number(r.pending_rate_qty ?? 0),
      active_cheque_count:   Number(r.active_cheque_count ?? 0),
      pending_cheque_total:  Number(r.pending_cheque_total ?? 0),
      bounced_cheque_count:  Number(r.bounced_cheque_count ?? 0),
      bounced_outstanding:   Number(r.bounced_outstanding ?? 0),
      overdue_cheque_count:  Number(r.overdue_cheque_count ?? 0),
      upcoming_cheque_count: Number(r.upcoming_cheque_count ?? 0),
      last_confirmed_date:   r.last_confirmed_date as string | null,
      last_confirmation_status: r.last_confirmation_status as string | null,
      last_confirmed_balance:   r.last_confirmed_balance != null ? Number(r.last_confirmed_balance) : null,
    })))
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  // ── Filter + sort ──────────────────────────────────────────────────────────
  const processed = rows
    .filter(r => {
      if (search) {
        const q = search.toLowerCase()
        if (!r.party_name.toLowerCase().includes(q) && !(r.phone ?? '').includes(q)) return false
      }
      if (filter === 'owing')               return r.balance > 0
      if (filter === 'advance')             return r.balance < 0
      if (filter === 'settled')             return r.balance === 0
      if (filter === 'over_limit')          return r.credit_limit > 0 && r.balance > r.credit_limit
      if (filter === 'overdue_cheque')      return r.overdue_cheque_count > 0 || r.bounced_cheque_count > 0
      if (filter === 'no_recent_collection') return r.balance > 0 && (r.days_since_collection == null || r.days_since_collection > 7)
      return true
    })
    .sort((a, b) => {
      if (sort === 'balance')             return Math.abs(b.balance) - Math.abs(a.balance)
      if (sort === 'last_collection')     return (b.last_collection_date ?? '').localeCompare(a.last_collection_date ?? '')
      if (sort === 'last_sale')           return (b.last_sale_date ?? '').localeCompare(a.last_sale_date ?? '')
      if (sort === 'days_no_collection') {
        const dA = a.days_since_collection ?? 9999
        const dB = b.days_since_collection ?? 9999
        return dB - dA
      }
      return a.party_name.localeCompare(b.party_name)
    })

  // ── Totals ─────────────────────────────────────────────────────────────────
  const totalReceivable  = rows.filter(r => r.balance > 0).reduce((s, r) => s + r.balance, 0)
  const totalAdvance     = rows.filter(r => r.balance < 0).reduce((s, r) => s - r.balance, 0)
  const overLimitCount   = rows.filter(r => r.credit_limit > 0 && r.balance > r.credit_limit).length
  const overdueChequeCount = rows.filter(r => r.overdue_cheque_count > 0 || r.bounced_cheque_count > 0).length
  const noRecentCount    = rows.filter(r => r.balance > 0 && (r.days_since_collection == null || r.days_since_collection > 7)).length

  // ── Filter chip definitions ────────────────────────────────────────────────
  const filterChips: { key: BalanceFilter; label: string; count?: number; alert?: boolean }[] = [
    { key: 'all',                label: 'সব' },
    { key: 'owing',              label: 'পাওনা',          count: rows.filter(r => r.balance > 0).length },
    { key: 'no_recent_collection', label: '৭দিন আদায় নেই', count: noRecentCount, alert: noRecentCount > 0 },
    { key: 'overdue_cheque',     label: 'চেক সমস্যা',     count: overdueChequeCount, alert: overdueChequeCount > 0 },
    { key: 'over_limit',         label: 'লিমিট অতিক্রম',  count: overLimitCount, alert: true },
    { key: 'advance',            label: 'অগ্রিম',          count: rows.filter(r => r.balance < 0).length },
    { key: 'settled',            label: 'পরিশোধিত' },
  ]

  return (
    <MobileLayout>
      {/* ── Header ── */}
      <div className="bg-gradient-to-r from-cyan-700 to-cyan-500 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate('/dashboard')}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
            </svg>
          </button>
          <h1 className="text-base font-bold flex-1">ক্রেতা</h1>
          {!loading && (
            <span className="bg-white/20 text-xs font-bold px-2.5 py-1 rounded-full">{rows.length}</span>
          )}
          <button onClick={() => navigate('/ledger/suppliers')}
            className="text-xs bg-white/15 px-3 py-1.5 rounded-full active:bg-white/30">
            সরবরাহকারী →
          </button>
        </div>

        {/* Summary strip */}
        {!loading && (
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white/15 rounded-xl px-3 py-2 text-xs">
              <p className="text-cyan-100 mb-0.5">মোট পাওনা</p>
              <p className="font-bold text-sm">{formatBDT(totalReceivable)}</p>
              <p className="text-cyan-200 text-[10px]">{rows.filter(r=>r.balance>0).length} ক্রেতা</p>
            </div>
            <div className={`rounded-xl px-3 py-2 text-xs ${overdueChequeCount > 0 ? 'bg-red-500/70' : 'bg-white/15'}`}>
              <p className={`mb-0.5 ${overdueChequeCount > 0 ? 'text-red-100' : 'text-cyan-100'}`}>চেক সমস্যা</p>
              <p className="font-bold text-sm">{overdueChequeCount}জন</p>
              {overLimitCount > 0 && <p className="text-red-200 text-[10px]">লিমিট: {overLimitCount}জন</p>}
            </div>
            <div className={`rounded-xl px-3 py-2 text-xs ${noRecentCount > 0 ? 'bg-amber-500/60' : 'bg-white/15'}`}>
              <p className={`mb-0.5 ${noRecentCount > 0 ? 'text-amber-100' : 'text-cyan-100'}`}>আদায় দরকার</p>
              <p className="font-bold text-sm">{noRecentCount}জন</p>
              {totalAdvance > 0 && <p className="text-cyan-200 text-[10px]">অগ্রিম: {formatBDT(totalAdvance)}</p>}
            </div>
          </div>
        )}
      </div>

      {/* ── Search + controls ── */}
      <div className="bg-white border-b border-gray-100 px-4 py-3 space-y-2 sticky top-[148px] z-10">
        <input type="search" placeholder="নাম বা ফোন…" value={search} onChange={e => setSearch(e.target.value)}
          className="w-full h-9 bg-gray-50 border border-gray-200 rounded-xl px-4 text-sm focus:outline-none focus:border-cyan-400" />

        <div className="flex gap-2 items-center">
          {/* Balance filter chips */}
          <div className="flex gap-1 flex-1 overflow-x-auto no-scrollbar">
            {filterChips.map(chip => (
              <button key={chip.key} onClick={() => setFilter(chip.key)}
                className={`flex-shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${
                  filter === chip.key
                    ? chip.alert ? 'bg-red-600 text-white' : 'bg-cyan-600 text-white'
                    : chip.alert && (chip.count ?? 0) > 0 ? 'bg-red-50 text-red-600' : 'bg-gray-100 text-gray-500'
                }`}>
                {chip.label}
                {chip.count !== undefined && chip.count > 0 && (
                  <span className={`text-[10px] font-black px-1 rounded-full ${
                    filter === chip.key ? 'bg-white/30 text-white' : chip.alert ? 'bg-red-100 text-red-700' : 'bg-gray-200 text-gray-600'
                  }`}>
                    {chip.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* Sort */}
          <select value={sort} onChange={e => setSort(e.target.value as SortKey)}
            className="text-xs border border-gray-200 rounded-xl px-2 py-1.5 bg-gray-50 text-gray-600 focus:outline-none flex-shrink-0">
            <option value="balance">বাকি অনুযায়ী</option>
            <option value="name">নাম অনুযায়ী</option>
            <option value="last_collection">শেষ আদায়</option>
            <option value="last_sale">শেষ বিক্রয়</option>
            <option value="days_no_collection">আদায় না হওয়া দিন</option>
          </select>
        </div>
      </div>

      {/* ── List ── */}
      <div className="px-4 py-3 space-y-2 pb-8">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-cyan-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="text-center py-16 px-4 text-red-500">
            <p className="text-sm font-medium mb-1">ডেটা লোড করা যায়নি</p>
            <p className="text-xs text-gray-400">{error}</p>
          </div>
        ) : processed.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🛒</p>
            <p className="text-sm">{search || filter !== 'all' ? 'কোনো ফলাফল নেই' : 'কোনো ক্রেতা নেই'}</p>
          </div>
        ) : (
          processed.map(r => {
            const owes      = r.balance > 0
            const advance   = r.balance < 0
            const settled   = r.balance === 0
            const overLimit = r.credit_limit > 0 && r.balance > r.credit_limit
            const usedPct   = r.credit_limit > 0 ? Math.min(100, (r.balance / r.credit_limit) * 100) : 0
            const hasOverdueCheque = r.overdue_cheque_count > 0 || r.bounced_cheque_count > 0
            const noCollection = owes && (r.days_since_collection == null || r.days_since_collection > 7)

            return (
              <div key={r.party_id}
                className={`bg-white rounded-2xl shadow-sm overflow-hidden border ${
                  overLimit ? 'border-red-200' : hasOverdueCheque ? 'border-amber-200' : 'border-gray-100'
                }`}>

                {/* Main row — tap to open detail */}
                <button
                  onClick={() => navigate(`/ledger/customer/${r.party_id}`)}
                  className="w-full text-left active:bg-gray-50 flex">

                  {/* Left accent strip */}
                  <div className={`w-1 flex-shrink-0 ${
                    overLimit ? 'bg-red-500' : hasOverdueCheque ? 'bg-amber-400' : owes ? 'bg-blue-400' : advance ? 'bg-orange-400' : 'bg-gray-200'
                  }`} />

                  <div className="flex-1 px-4 py-3">
                    <div className="flex items-start justify-between gap-2">
                      {/* Left */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm font-bold text-gray-800 truncate">{r.party_name}</p>
                          {overLimit && (
                            <span className="text-[10px] bg-red-100 text-red-700 font-bold px-1.5 py-0.5 rounded-full flex-shrink-0">
                              লিমিট অতিক্রম
                            </span>
                          )}
                          {r.bounced_cheque_count > 0 && (
                            <span className="text-[10px] bg-red-100 text-red-700 font-bold px-1.5 py-0.5 rounded-full flex-shrink-0">
                              {r.bounced_cheque_count}টি বাউন্স
                            </span>
                          )}
                          {r.overdue_cheque_count > 0 && r.bounced_cheque_count === 0 && (
                            <span className="text-[10px] bg-amber-100 text-amber-700 font-bold px-1.5 py-0.5 rounded-full flex-shrink-0">
                              {r.overdue_cheque_count}টি মেয়াদ পার
                            </span>
                          )}
                          {r.pending_rate_count > 0 && (
                            <span className="text-[10px] bg-orange-50 text-orange-600 font-bold px-1.5 py-0.5 rounded-full flex-shrink-0">
                              রেট বাকি
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                          {r.phone && (
                            <span className="text-xs text-gray-400">📞 {r.phone}</span>
                          )}
                          {r.last_collection_date ? (
                            <span className={`text-[10px] font-medium ${noCollection ? 'text-amber-600' : 'text-gray-400'}`}>
                              আদায়: {relativeDate(r.last_collection_date)}
                            </span>
                          ) : owes ? (
                            <span className="text-[10px] text-red-500 font-medium">কখনো আদায় হয়নি</span>
                          ) : null}
                        </div>

                        {/* Cheque summary row */}
                        {r.active_cheque_count > 0 && (
                          <div className="flex items-center gap-1.5 mt-1.5">
                            <span className="text-[10px] text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded-full font-semibold">
                              {r.active_cheque_count}টি চেক · {formatBDT(r.pending_cheque_total)}
                            </span>
                          </div>
                        )}

                        {/* Credit limit bar */}
                        {r.credit_limit > 0 && (
                          <div className="mt-2">
                            <div className="flex justify-between text-[10px] text-gray-400 mb-0.5">
                              <span>ক্রেডিট লিমিট</span>
                              <span>{formatBDT(r.balance)} / {formatBDT(r.credit_limit)}</span>
                            </div>
                            <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  overLimit ? 'bg-red-500' : usedPct > 80 ? 'bg-orange-500' : 'bg-green-500'
                                }`}
                                style={{ width: `${usedPct}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Right: balance */}
                      <div className="text-right flex-shrink-0">
                        <p className={`text-base font-black ${
                          owes ? 'text-blue-700' : advance ? 'text-orange-600' : 'text-gray-400'
                        }`}>
                          {settled ? '—' : formatBDT(Math.abs(r.balance))}
                        </p>
                        <p className={`text-[10px] mt-0.5 font-semibold ${
                          owes ? 'text-blue-400' : advance ? 'text-orange-400' : 'text-gray-400'
                        }`}>
                          {owes ? 'পাওনা' : advance ? 'অগ্রিম' : 'পরিশোধিত'}
                        </p>
                        <svg className="w-4 h-4 text-gray-300 mt-1 ml-auto" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7"/>
                        </svg>
                      </div>
                    </div>
                  </div>
                </button>

                {/* Quick Collection button — only show when there's something to collect */}
                {owes && (
                  <div className="border-t border-gray-100 px-4 py-2 flex justify-end">
                    <button
                      onClick={e => {
                        e.stopPropagation()
                        setQuickCollect({ partyId: r.party_id, partyName: r.party_name, balance: r.balance })
                      }}
                      className="flex items-center gap-1.5 bg-green-600 text-white text-xs font-bold px-3 py-1.5 rounded-xl active:bg-green-700">
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4"/>
                      </svg>
                      আদায়
                    </button>
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* Quick Collection Modal */}
      {quickCollect && (
        <QuickCollectionModal
          partyId={quickCollect.partyId}
          partyName={quickCollect.partyName}
          currentBalance={quickCollect.balance}
          onClose={() => setQuickCollect(null)}
          onSuccess={() => { setQuickCollect(null); fetchData() }}
        />
      )}
    </MobileLayout>
  )
}
