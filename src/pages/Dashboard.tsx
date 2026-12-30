import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useNavigate } from 'react-router'
import MobileLayout from '../components/layout/MobileLayout'
import { supabase } from '../supabase'
import { formatBDT } from '../utils/formatBDT'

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

interface CashAccount { name: string; type: string; balance: number }

type DateFilter = 'today' | 'yesterday' | 'custom'

// ── Helpers ────────────────────────────────────────────────────────────────────
function dhakaDateFull() {
  return new Date().toLocaleDateString('bn-BD', {
    timeZone: 'Asia/Dhaka', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  })
}
function dhakaTime() {
  return new Date().toLocaleTimeString('bn-BD', { timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit' })
}
function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}
function greeting(name: string) {
  const h = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' })).getHours()
  const prefix = h < 12 ? 'সুপ্রভাত' : h < 17 ? 'শুভ অপরাহ্ন' : 'শুভ সন্ধ্যা'
  return `${prefix}, ${name}`
}
function roleBn(role: string) {
  if (role === 'super_admin') return 'অ্যাডমিন'
  if (role === 'admin') return 'অ্যাডমিন'
  return 'স্টাফ'
}

// ── Sub-components ─────────────────────────────────────────────────────────────
function ChevronRight() {
  return (
    <svg className="w-4 h-4 text-gray-300 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
    </svg>
  )
}
function SkeletonAmt() {
  return <div className="h-5 w-20 bg-white/20 rounded animate-pulse" />
}
function SkeletonAmtGray() {
  return <div className="h-5 w-20 bg-gray-100 rounded animate-pulse" />
}

interface AlertProps {
  icon: string; title: string; sub: string; badge?: string | number
  color: string; onClick: () => void
}
function AlertBanner({ icon, title, sub, badge, color, onClick }: AlertProps) {
  return (
    <button onClick={onClick} className={`w-full ${color} rounded-2xl px-4 py-3 flex items-center gap-3 press shadow-sm`}>
      <div className="w-8 h-8 bg-white/40 rounded-xl flex items-center justify-center flex-shrink-0 text-base">{icon}</div>
      <div className="flex-1 text-left min-w-0">
        <p className="text-xs font-bold leading-tight">{title}</p>
        <p className="text-[11px] opacity-70 leading-tight mt-0.5">{sub}</p>
      </div>
      {badge !== undefined && (
        <span className="bg-white/30 text-xs font-bold px-2 py-0.5 rounded-full flex-shrink-0">{badge}</span>
      )}
    </button>
  )
}

interface NavRowProps {
  icon: string; label: string; sub?: string; onClick: () => void; iconBg?: string
}
function NavRow({ icon, label, sub, onClick, iconBg = 'bg-gray-100' }: NavRowProps) {
  return (
    <button onClick={onClick} className="w-full px-4 py-3.5 flex items-center gap-3 active:bg-gray-50 text-left">
      <div className={`w-9 h-9 ${iconBg} rounded-xl flex items-center justify-center flex-shrink-0 text-lg`}>{icon}</div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-gray-800">{label}</p>
        {sub && <p className="text-xs text-gray-400">{sub}</p>}
      </div>
      <ChevronRight />
    </button>
  )
}

// ── Main Dashboard ─────────────────────────────────────────────────────────────
export default function Dashboard() {
  const { profile, signOut, hasPermission, isSuperAdmin } = useAuth()
  const navigate = useNavigate()
  const firstName = (profile?.full_name ?? profile?.email ?? '').split(' ')[0]

  const [marketDaily,  setMarketDaily]  = useState<MarketDaily | null>(null)
  const [cashAccts,    setCashAccts]    = useState<CashAccount[]>([])
  const [pendingRateCount,     setPendingRateCount]     = useState<number | null>(null)
  const [_pendingOrderCount, _setPendingOrderCount]    = useState<number | null>(null)
  const [myTaskCount,          setMyTaskCount]          = useState<number | null>(null)
  const [pendingApprovalCount, setPendingApprovalCount] = useState<number | null>(null)
  const [loading,      setLoading]      = useState(true)
  const [loadError,    setLoadError]    = useState<string | null>(null)
  const [lastRefreshed, setLastRefreshed] = useState<string | null>(null)
  const [openSections, setOpenSections] = useState<Set<string>>(new Set(['market','finance','actions']))

  // ── Date filter ─────────────────────────────────────────────────────────────
  const [dateFilter,  setDateFilter]  = useState<DateFilter>('today')
  const [customDate,  setCustomDate]  = useState('')

  function getQueryDate(): string | null {
    if (dateFilter === 'today') return null  // fn default = today (Asia/Dhaka)
    if (dateFilter === 'yesterday') {
      const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
      d.setDate(d.getDate() - 1)
      return d.toLocaleDateString('en-CA')
    }
    return customDate || null
  }

  function toggleSection(id: string) {
    setOpenSections(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  const loadDashboard = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      function q(builder: any): Promise<unknown> { return Promise.resolve(builder) }

      const qDate = getQueryDate()
      const rpcArgs = qDate ? { p_date: qDate } : {}

      const queries = [
        q(supabase.rpc('fn_market_daily', rpcArgs)),                                      // 0 market daily
        q(supabase.from('v_cash_position').select('name,type,balance').order('type')),    // 1 cash
        q(supabase.from('v_pending_rates').select('id', { count: 'exact', head: true })), // 2 pending rates
      ]

      // orders table not yet in schema — skip
      if (profile?.id) {
        queries.push(q(supabase.from('tasks').select('id', { count: 'exact', head: true })
          .eq('assigned_to', profile.id).eq('status', 'pending')))   // 3
      }

      // Pending approvals count — only relevant for admin/super_admin
      const isAdminUserQ = profile?.role === 'super_admin' || profile?.role === 'admin'
      if (isAdminUserQ) {
        queries.push(q(supabase.from('transactions').select('id', { count: 'exact', head: true })
          .eq('status', 'pending_approval').eq('is_deleted', false))) // 4 (or 3 if no tasks)
      }

      const results = await Promise.allSettled(queries)

      const mktRes  = results[0] as PromiseSettledResult<{ data: MarketDaily[] | null; error: Error | null }>
      const cashRes = results[1] as PromiseSettledResult<{ data: CashAccount[] | null; error: Error | null }>
      const rateRes = results[2] as PromiseSettledResult<{ count: number | null; error: Error | null }>

      // Cash accounts
      if (cashRes.status === 'fulfilled' && cashRes.value.data) {
        setCashAccts(cashRes.value.data)
      }

      // Pending rates
      if (rateRes.status === 'fulfilled') {
        setPendingRateCount(rateRes.value.count ?? 0)
      }

      // Tasks (index 3 when profile.id exists)
      const taskIdx = profile?.id ? 3 : -1
      if (taskIdx >= 0) {
        const taskResult = results[taskIdx]
        if (taskResult?.status === 'fulfilled') {
          const r = taskResult as PromiseSettledResult<{ count: number | null }>
          if (r.status === 'fulfilled') setMyTaskCount(r.value.count ?? 0)
        }
      }

      // Pending approvals (index 4 if tasks query ran, else 3)
      if (isAdminUserQ) {
        const approvalIdx = profile?.id ? 4 : 3
        const approvalResult = results[approvalIdx]
        if (approvalResult?.status === 'fulfilled') {
          const r = approvalResult as PromiseSettledResult<{ count: number | null }>
          if (r.status === 'fulfilled') setPendingApprovalCount(r.value.count ?? 0)
        }
      }

      // Market daily
      if (mktRes.status === 'fulfilled' && !mktRes.value.error) {
        const rows = mktRes.value.data
        if (rows && rows.length > 0) {
          const d = rows[0]
          setMarketDaily({
            report_date:               d.report_date,
            opening_receivables:       Number(d.opening_receivables       ?? 0),
            opening_advances:          Number(d.opening_advances          ?? 0),
            gross_sales:               Number(d.gross_sales               ?? 0),
            invoice_discounts:         Number(d.invoice_discounts         ?? 0),
            net_sales:                 Number(d.net_sales                 ?? 0),
            today_returns:             Number(d.today_returns             ?? 0),
            collections_new_invoices:  Number(d.collections_new_invoices  ?? 0),
            collections_previous:      Number(d.collections_previous      ?? 0),
            unallocated_advances_recv: Number(d.unallocated_advances_recv ?? 0),
            collections_total:         Number(d.collections_total         ?? 0),
            new_invoice_outstanding:   Number(d.new_invoice_outstanding   ?? 0),
            net_receivable_movement:   Number(d.net_receivable_movement   ?? 0),
            closing_receivables:       Number(d.closing_receivables       ?? 0),
            closing_advances:          Number(d.closing_advances          ?? 0),
            shops_supplied:            Number(d.shops_supplied            ?? 0),
            shops_paying:              Number(d.shops_paying              ?? 0),
            invoices_today:            Number(d.invoices_today            ?? 0),
          })
        }
      } else if (mktRes.status === 'fulfilled' && mktRes.value.error) {
        setLoadError(mktRes.value.error.message ?? 'ড্যাশবোর্ড লোড ব্যর্থ')
      }

      setLastRefreshed(dhakaTime())
    } catch (err) {
      console.error('[Dashboard]', err)
      setLoadError('সংযোগ ব্যর্থ হয়েছে। পুনরায় চেষ্টা করুন।')
    } finally {
      setLoading(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateFilter, customDate])

  useEffect(() => { loadDashboard() }, [loadDashboard])

  async function handleSignOut() {
    await signOut()
    navigate('/login', { replace: true })
  }

  // Permission checks
  const canCashbook  = hasPermission('cashbook',  'can_view')
  const canCustomers = hasPermission('customers', 'can_view')
  const canReports   = hasPermission('reports',   'can_view')
  const canAssets    = hasPermission('assets',    'can_view')

  const cashBal    = cashAccts.filter(a => a.type === 'cash').reduce((s, a) => s + a.balance, 0)
  const bankBal    = cashAccts.filter(a => a.type === 'bank').reduce((s, a) => s + a.balance, 0)
  const hasCashData = cashAccts.length > 0

  const md = marketDaily

  // ── Date filter label ───────────────────────────────────────────────────────
  const dateLabel = dateFilter === 'today' ? 'আজ'
    : dateFilter === 'yesterday' ? 'গতকাল'
    : customDate || 'কাস্টম'

  // ── Section toggle ──────────────────────────────────────────────────────────
  function SectionHeader({ id, label, icon }: { id: string; label: string; icon: string }) {
    const isOpen = openSections.has(id)
    return (
      <button onClick={() => toggleSection(id)}
        className="w-full flex items-center gap-2 px-0.5 mb-2 active:opacity-70">
        <span className="text-base">{icon}</span>
        <span className="text-xs font-bold text-gray-500 uppercase tracking-wider flex-1 text-left">{label}</span>
        <svg className={`w-3.5 h-3.5 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
    )
  }

  return (
    <MobileLayout>

      {/* ── HEADER ─────────────────────────────────────────────────────────── */}
      <div className="bg-green-800 text-white px-4 pt-5 pb-5">
        <div className="flex items-start justify-between mb-1">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 bg-white/20 rounded-2xl flex items-center justify-center font-black text-lg flex-shrink-0">🏪</div>
            <div>
              <p className="text-[10px] text-green-300 leading-none">MA Market</p>
              <p className="text-sm font-black leading-tight">বিজনেস কন্ট্রোল সেন্টার</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button onClick={loadDashboard} disabled={loading}
              className="w-8 h-8 bg-white/15 rounded-xl flex items-center justify-center active:bg-white/30 disabled:opacity-40 text-sm">
              {loading ? '⏳' : '↻'}
            </button>
            <button onClick={handleSignOut}
              className="w-8 h-8 bg-white/15 rounded-xl flex items-center justify-center active:bg-white/30">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
            </button>
          </div>
        </div>

        {/* Greeting */}
        <div className="mt-3 mb-3">
          <p className="text-base font-bold">{greeting(firstName)}</p>
          <div className="flex items-center gap-2 mt-0.5">
            <span className="text-[11px] text-green-300">{roleBn(profile?.role ?? '')}</span>
            <span className="text-green-500 text-[10px]">·</span>
            <span className="text-[11px] text-green-300">{dhakaDateFull()}</span>
          </div>
          {lastRefreshed && !loading && (
            <p className="text-[10px] text-green-400 mt-0.5">শেষ আপডেট: {lastRefreshed}</p>
          )}
        </div>

        {/* Cash + Bank */}
        {canCashbook && (
          <div className="grid grid-cols-2 gap-2">
            {cashAccts.filter(a => a.type === 'cash').map(a => (
              <button key={a.name} onClick={() => navigate('/ledger/cashbook')}
                className={`rounded-xl px-3 py-2.5 text-left press ${a.balance < 0 ? 'bg-red-600/40' : 'bg-white/15'}`}>
                <p className="text-[10px] text-green-200 leading-none truncate">{a.name}</p>
                <p className={`text-base font-black mt-0.5 ${a.balance < 0 ? 'text-red-200' : 'text-white'}`}>
                  {loading ? '—' : formatBDT(a.balance)}
                </p>
              </button>
            ))}
            {cashAccts.filter(a => a.type === 'bank').map(a => (
              <button key={a.name} onClick={() => navigate('/ledger/cashbook')}
                className={`rounded-xl px-3 py-2.5 text-left press ${a.balance < 0 ? 'bg-red-600/40' : 'bg-white/15'}`}>
                <p className="text-[10px] text-green-200 leading-none truncate">{a.name}</p>
                <p className={`text-base font-black mt-0.5 ${a.balance < 0 ? 'text-red-200' : 'text-white'}`}>
                  {loading ? '—' : formatBDT(a.balance)}
                </p>
              </button>
            ))}
            {!hasCashData && !loading && (
              <>
                <button onClick={() => navigate('/ledger/cashbook')} className="rounded-xl px-3 py-2.5 text-left press bg-white/15">
                  <p className="text-[10px] text-green-200 leading-none">মোট নগদ</p>
                  <p className="text-base font-black mt-0.5 text-white">{formatBDT(cashBal)}</p>
                </button>
                <button onClick={() => navigate('/ledger/cashbook')} className="rounded-xl px-3 py-2.5 text-left press bg-white/15">
                  <p className="text-[10px] text-green-200 leading-none">ব্যাংক</p>
                  <p className="text-base font-black mt-0.5 text-white">{formatBDT(bankBal)}</p>
                </button>
              </>
            )}
            {loading && !hasCashData && (
              <>
                <div className="bg-white/15 rounded-xl px-3 py-2.5"><SkeletonAmt /></div>
                <div className="bg-white/15 rounded-xl px-3 py-2.5"><SkeletonAmt /></div>
              </>
            )}
          </div>
        )}
      </div>

      {/* ── DATE FILTER ────────────────────────────────────────────────────── */}
      <div className="px-4 pt-3">
        <div className="flex gap-1.5 items-center">
          {(['today','yesterday'] as DateFilter[]).map(f => (
            <button key={f} onClick={() => setDateFilter(f)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                dateFilter === f ? 'bg-green-700 text-white' : 'bg-gray-100 text-gray-600 active:bg-gray-200'
              }`}>
              {f === 'today' ? 'আজ' : 'গতকাল'}
            </button>
          ))}
          <div className="flex items-center gap-1 ml-auto">
            <input
              type="date"
              value={customDate}
              max={todayDhaka()}
              onChange={e => { setCustomDate(e.target.value); setDateFilter('custom') }}
              className={`text-xs border rounded-xl px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-green-400 ${
                dateFilter === 'custom' ? 'border-green-500 bg-green-50 font-bold' : 'border-gray-200'
              }`}
            />
          </div>
        </div>
        {dateFilter !== 'today' && (
          <p className="text-[11px] text-green-700 font-semibold mt-1.5 ml-0.5">
            📅 {dateLabel} — এর ডেটা দেখাচ্ছে
          </p>
        )}
      </div>

      {/* ── ALERTS ─────────────────────────────────────────────────────────── */}
      <div className="px-4 pt-3 space-y-2">
        {loadError && (
          <div className="bg-red-50 border border-red-200 rounded-2xl px-4 py-3 flex items-start gap-3">
            <span className="text-lg flex-shrink-0">⚠️</span>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-red-800">ডেটা লোড ব্যর্থ হয়েছে</p>
              <p className="text-[11px] text-red-500 mt-0.5 break-words">{loadError}</p>
            </div>
            <button onClick={loadDashboard}
              className="flex-shrink-0 bg-red-600 text-white text-xs font-bold px-3 py-1.5 rounded-xl active:bg-red-700">
              পুনরায়
            </button>
          </div>
        )}

        {canCashbook && pendingRateCount !== null && pendingRateCount > 0 && (
          <AlertBanner icon="⏳" title={`${pendingRateCount}টি এন্ট্রির রেট বাকি`}
            sub="এখনই নিশ্চিত করুন" badge={pendingRateCount}
            color="bg-orange-100 text-orange-800 border border-orange-200"
            onClick={() => navigate('/stock/pending-rates')} />
        )}
        {myTaskCount !== null && myTaskCount > 0 && (
          <AlertBanner icon="✅" title={`${myTaskCount}টি কাজ বাকি আছে`}
            sub="কাজের তালিকা দেখুন" badge={myTaskCount}
            color="bg-blue-100 text-blue-800 border border-blue-200"
            onClick={() => navigate('/tasks')} />
        )}
        {/* orders feature not yet deployed */}
      </div>

      {/* ── BODY ───────────────────────────────────────────────────────────── */}
      <div className="px-4 py-4 space-y-5 pb-8">

        {/* ── Market Summary ──────────────────────────────────────────────── */}
        <section>
          <SectionHeader id="market" label="বাজার সারসংক্ষেপ" icon="📊" />
          {openSections.has('market') && (
            <div className="space-y-2.5">

              {/* 3-column top stats */}
              <div className="grid grid-cols-3 gap-2">
                {[
                  { label: 'মোট বিক্রয়',  value: md?.gross_sales           ?? 0, accent: 'text-teal-700',   path: '/ledger/cashbook' },
                  { label: 'মোট আদায়',    value: md?.collections_total     ?? 0, accent: 'text-green-700',  path: '/ledger/cashbook' },
                  { label: 'নতুন বাকি',    value: md?.new_invoice_outstanding?? 0, accent: 'text-red-700',    path: '/ledger/customers' },
                ].map(item => (
                  <button key={item.label} onClick={() => navigate(item.path)}
                    className="bg-white rounded-2xl p-3 shadow-sm border border-gray-100 press text-left">
                    <p className="text-[10px] text-gray-400 mb-1 leading-tight">{item.label}</p>
                    <div className={`text-sm font-bold ${item.accent}`}>
                      {loading ? <SkeletonAmtGray /> : formatBDT(item.value)}
                    </div>
                  </button>
                ))}
              </div>

              {/* Receivables movement card */}
              {isSuperAdmin && (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                  {/* Opening → Closing */}
                  <div className="grid grid-cols-2 divide-x divide-gray-100">
                    <button onClick={() => navigate('/reports/daily-statement')} className="px-4 py-3 text-center active:bg-gray-50">
                      <p className="text-[10px] text-gray-400 mb-0.5">প্রারম্ভিক বাকি</p>
                      {loading ? <SkeletonAmtGray /> : (
                        <p className="text-sm font-bold text-gray-700">{formatBDT(md?.opening_receivables ?? 0)}</p>
                      )}
                    </button>
                    <button onClick={() => navigate('/ledger/customers')} className="px-4 py-3 text-center active:bg-gray-50">
                      <p className="text-[10px] text-gray-400 mb-0.5">সমাপনী বাকি</p>
                      {loading ? <SkeletonAmtGray /> : (
                        <p className="text-sm font-bold text-teal-700">{formatBDT(md?.closing_receivables ?? 0)}</p>
                      )}
                    </button>
                  </div>

                  {/* Movement row */}
                  <div className="border-t border-gray-100 px-4 py-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <p className="text-xs text-gray-500">নেট পরিবর্তন</p>
                      {md && md.net_receivable_movement !== 0 && (
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                          md.net_receivable_movement > 0 ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'
                        }`}>
                          {md.net_receivable_movement > 0 ? '↑' : '↓'}
                        </span>
                      )}
                    </div>
                    {loading ? <SkeletonAmtGray /> : (
                      <p className={`text-sm font-bold ${(md?.net_receivable_movement ?? 0) >= 0 ? 'text-red-600' : 'text-green-600'}`}>
                        {(md?.net_receivable_movement ?? 0) >= 0 ? '+' : ''}{formatBDT(md?.net_receivable_movement ?? 0)}
                      </p>
                    )}
                  </div>

                  {/* Collections breakdown */}
                  <div className="border-t border-gray-100 divide-y divide-gray-50">
                    <div className="flex justify-between px-4 py-2">
                      <p className="text-[11px] text-gray-500">নতুন চালানে আদায়</p>
                      {loading ? <SkeletonAmtGray /> : (
                        <p className="text-xs font-semibold text-green-700">{formatBDT(md?.collections_new_invoices ?? 0)}</p>
                      )}
                    </div>
                    <div className="flex justify-between px-4 py-2">
                      <p className="text-[11px] text-gray-500">পুরনো বাকিতে আদায়</p>
                      {loading ? <SkeletonAmtGray /> : (
                        <p className="text-xs font-semibold text-green-700">{formatBDT(md?.collections_previous ?? 0)}</p>
                      )}
                    </div>
                    {(md?.invoice_discounts ?? 0) > 0 && (
                      <div className="flex justify-between px-4 py-2">
                        <p className="text-[11px] text-gray-500">ছাড়</p>
                        {loading ? <SkeletonAmtGray /> : (
                          <p className="text-xs font-semibold text-orange-600">− {formatBDT(md?.invoice_discounts ?? 0)}</p>
                        )}
                      </div>
                    )}
                    {(md?.today_returns ?? 0) > 0 && (
                      <div className="flex justify-between px-4 py-2">
                        <p className="text-[11px] text-gray-500">ফেরত ক্রেডিট</p>
                        {loading ? <SkeletonAmtGray /> : (
                          <p className="text-xs font-semibold text-orange-600">− {formatBDT(md?.today_returns ?? 0)}</p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Shop counts */}
                  <div className="border-t border-gray-100 bg-gray-50 grid grid-cols-3 divide-x divide-gray-200">
                    {[
                      { label: 'সরবরাহ', value: md?.shops_supplied ?? 0, unit: 'দোকান' },
                      { label: 'আদায়',   value: md?.shops_paying   ?? 0, unit: 'দোকান' },
                      { label: 'চালান',   value: md?.invoices_today ?? 0, unit: 'টি' },
                    ].map(item => (
                      <div key={item.label} className="px-2 py-2.5 text-center">
                        <p className="text-[10px] text-gray-400">{item.label}</p>
                        {loading ? (
                          <div className="h-4 w-8 bg-gray-100 rounded animate-pulse mx-auto mt-1" />
                        ) : (
                          <p className="text-sm font-bold text-gray-700">{item.value.toLocaleString('en-IN')}{item.unit}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Customer advances */}
              {isSuperAdmin && (md?.opening_advances ?? 0) > 0 && (
                <div className="bg-teal-50 border border-teal-200 rounded-2xl px-4 py-3 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-teal-700">দোকান অগ্রিম</p>
                    <p className="text-[11px] text-teal-500 mt-0.5">শুরু: {formatBDT(md?.opening_advances ?? 0)} → শেষ: {formatBDT(md?.closing_advances ?? 0)}</p>
                  </div>
                  <button onClick={() => navigate('/ledger/customers')} className="text-xs font-bold text-teal-700 active:opacity-70">
                    দেখুন →
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* ── Quick Actions ────────────────────────────────────────────────── */}
        {(() => {
          const isAdminUser = profile?.role === 'super_admin' || profile?.role === 'admin'
          const actions = [
            { key: 'approval', icon: '✅', label: 'অনুমোদন', path: '/admin/approvals', cond: isAdminUser, bg: 'bg-amber-700', badge: pendingApprovalCount ?? 0 },
            { key: 'planner', icon: '🗺️', label: 'দৈনিক পরিকল্পনা', path: '/planner',                                  cond: canCustomers, bg: 'bg-green-800', badge: 0 },
            { key: 'entry',   icon: '➕', label: 'এন্ট্রি সেন্টার', path: '/entry',                                   cond: true,         bg: 'bg-green-700', badge: 0 },
            { key: 'sales',   icon: '🛍️', label: 'বিক্রয়',          path: '/entry/sales',                             cond: canCustomers, bg: 'bg-teal-700',  badge: 0 },
            { key: 'collect', icon: '💵', label: 'ক্রেতা আদায়',     path: '/entry/cashbook?type=customer_collection', cond: canCustomers, bg: 'bg-emerald-700', badge: 0 },
            { key: 'expense', icon: '📤', label: 'ব্যয়',             path: '/entry/cashbook?type=expense',             cond: canCashbook,  bg: 'bg-rose-700',  badge: 0 },
            { key: 'order',   icon: '📋', label: 'নতুন অর্ডার',      path: '/orders/new',                             cond: canCustomers, bg: 'bg-purple-700', badge: 0 },
            { key: 'tasks',   icon: '✅', label: 'কাজের তালিকা',     path: '/tasks',                                  cond: true,         bg: 'bg-sky-700',   badge: 0 },
          ].filter(a => a.cond)

          if (actions.length === 0) return null
          return (
            <section>
              <SectionHeader id="actions" label="দ্রুত এক্সেস" icon="⚡" />
              {openSections.has('actions') && (
                <div className="grid grid-cols-3 gap-2">
                  {actions.map(a => (
                    <button key={a.key} onClick={() => navigate(a.path)}
                      className={`${a.bg} rounded-2xl px-2 py-3.5 flex flex-col items-center gap-1.5 shadow-sm active:opacity-85 press relative`}>
                      {a.badge > 0 && (
                        <span className="absolute top-2 right-2 bg-red-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded-full min-w-[16px] text-center leading-none">
                          {a.badge > 99 ? '99+' : a.badge}
                        </span>
                      )}
                      <span className="text-2xl leading-none">{a.icon}</span>
                      <span className="text-[11px] font-bold text-white leading-tight text-center">{a.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )
        })()}

        {/* ── Module Navigation Groups ─────────────────────────────────────── */}
        {(() => {
          interface NavGroup { id: string; icon: string; label: string; iconBg: string; cond: boolean; rows: { icon: string; label: string; sub: string; path: string; iconBg: string }[] }
          const groups: NavGroup[] = [
            {
              id: 'ledger', icon: '📒', label: 'হিসাব ও লেজার', iconBg: 'bg-green-50', cond: canCashbook || canCustomers,
              rows: [
                canCashbook  && { icon: '📒', label: 'ক্যাশবুক',      sub: 'সকল এন্ট্রি ও ব্যালেন্স', path: '/ledger/cashbook',     iconBg: 'bg-green-100' },
                canCustomers && { icon: '🛒', label: 'দোকান লেজার',   sub: 'পাওনা ও আদায়',             path: '/ledger/customers',    iconBg: 'bg-teal-100' },
                canCustomers && { icon: '📈', label: 'পেন্ডিং রেট',  sub: 'রেট নিশ্চিত করুন',          path: '/stock/pending-rates', iconBg: 'bg-orange-100' },
              ].filter(Boolean) as NavGroup['rows'],
            },
            {
              id: 'customers_orders', icon: '🛒', label: 'বিক্রয় ও অর্ডার', iconBg: 'bg-teal-50', cond: canCustomers,
              rows: [
                { icon: '📋', label: 'অর্ডার তালিকা', sub: 'বাজার অর্ডার', path: '/orders', iconBg: 'bg-teal-100' },
              ] as NavGroup['rows'],
            },
            {
              id: 'reports', icon: '📊', label: 'রিপোর্ট', iconBg: 'bg-purple-50', cond: canReports || canCashbook || canAssets || isSuperAdmin,
              rows: [
                isSuperAdmin && { icon: '📅', label: 'দৈনিক বিবৃতি', sub: 'বাজারের দৈনিক হিসাব', path: '/reports/daily-statement', iconBg: 'bg-green-100' },
                canCashbook  && { icon: '📒', label: 'ক্যাশবুক রিপোর্ট', sub: 'বিস্তারিত প্রিন্ট', path: '/ledger/cashbook-report', iconBg: 'bg-gray-100' },
                canAssets    && { icon: '🏗️', label: 'সম্পদ রেজিস্টার', sub: 'সম্পদ তালিকা',       path: '/reports/assets',         iconBg: 'bg-amber-100' },
              ].filter(Boolean) as NavGroup['rows'],
            },
            {
              id: 'admin', icon: '⚙️', label: 'সিস্টেম ব্যবস্থাপনা', iconBg: 'bg-gray-50', cond: isSuperAdmin,
              rows: [
                { icon: '🗂',  label: 'মাস্টার ডেটা',         sub: 'পণ্য, পার্টি, অ্যাকাউন্ট',      path: '/admin/master',       iconBg: 'bg-gray-100' },
                { icon: '📋', label: 'এন্ট্রি ব্যবস্থাপনা',  sub: 'সম্পাদনা, মুছুন, রেট',           path: '/admin/transactions', iconBg: 'bg-gray-100' },
                { icon: '👥', label: 'ব্যবহারকারী',           sub: 'অনুমোদন ও অনুমতি',               path: '/admin/users',        iconBg: 'bg-gray-100' },
                { icon: '🔍', label: 'ইন্টিগ্রিটি চেক',      sub: 'ডেটা যাচাই',                     path: '/admin/integrity',    iconBg: 'bg-gray-100' },
                { icon: '📜', label: 'অডিট লগ',               sub: 'সকল পরিবর্তনের ইতিহাস',          path: '/admin/audit-log',    iconBg: 'bg-gray-100' },
                { icon: '📥', label: 'ব্যাকআপ',               sub: 'ডেটা ডাউনলোড ও এক্সপোর্ট',      path: '/admin/backup',       iconBg: 'bg-gray-100' },
                { icon: '📅', label: 'বই বন্ধ তারিখ',         sub: 'বুকস ক্লোজড ব্যবস্থাপনা',       path: '/admin/books-closed', iconBg: 'bg-gray-100' },
              ] as NavGroup['rows'],
            },
          ]

          return groups
            .filter(g => g.cond && g.rows.length > 0)
            .map(g => (
              <section key={g.id}>
                <SectionHeader id={g.id} label={g.label} icon={g.icon} />
                {openSections.has(g.id) && (
                  <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden divide-y divide-gray-50">
                    {g.rows.map(r => (
                      <NavRow key={r.path} icon={r.icon} label={r.label} sub={r.sub} iconBg={r.iconBg} onClick={() => navigate(r.path)} />
                    ))}
                  </div>
                )}
              </section>
            ))
        })()}

        {/* Help */}
        {isSuperAdmin && (
          <button onClick={() => navigate('/help')}
            className="w-full bg-indigo-50 rounded-2xl px-4 py-3.5 flex items-center gap-3 press border border-indigo-100">
            <span className="text-2xl">📖</span>
            <div className="flex-1 text-left">
              <p className="text-sm font-semibold text-indigo-800">ব্যবহার নির্দেশিকা</p>
              <p className="text-xs text-indigo-500">সব ফিচারের ধাপে ধাপে গাইড</p>
            </div>
            <ChevronRight />
          </button>
        )}

        {/* Footer */}
        <div className="flex items-center justify-center pt-2 pb-2">
          <span className="text-[10px] text-gray-300">
            {roleBn(profile?.role ?? '')} · MA Market
            {lastRefreshed && ` · ${lastRefreshed}`}
          </span>
        </div>
      </div>
    </MobileLayout>
  )
}
