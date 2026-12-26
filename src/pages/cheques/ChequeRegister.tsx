/**
 * ChequeRegister — list of all cheques with filters.
 * Status: received | deposited | cleared | bounced | replaced | cancelled | reversed
 * Derived: is_overdue, is_upcoming
 */
import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface ChequeRow {
  id: string
  party_id: string
  party_name: string
  party_phone: string | null
  cheque_no: string
  bank_name: string
  branch_name: string | null
  amount: number
  received_date: string
  cheque_date: string
  deposit_date: string | null
  cleared_date: string | null
  status: string
  notes: string | null
  is_overdue: boolean
  is_upcoming: boolean
  days_from_cheque_date: number
}

const STATUS_BN: Record<string, string> = {
  received:   'গৃহীত',
  deposited:  'জমা দেওয়া',
  cleared:    'নগদ গ্রহণ',
  bounced:    'বাউন্স',
  replaced:   'প্রতিস্থাপিত',
  cancelled:  'বাতিল',
  reversed:   'রিভার্স',
}

const STATUS_STYLE: Record<string, string> = {
  received:   'bg-blue-100 text-blue-700',
  deposited:  'bg-indigo-100 text-indigo-700',
  cleared:    'bg-green-100 text-green-700',
  bounced:    'bg-red-100 text-red-700',
  replaced:   'bg-gray-100 text-gray-600',
  cancelled:  'bg-gray-100 text-gray-400',
  reversed:   'bg-orange-100 text-orange-700',
}

type StatusFilter = 'all' | 'active' | 'overdue' | 'upcoming' | 'cleared' | 'bounced'

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

export default function ChequeRegister() {
  const navigate = useNavigate()
  todayDhaka() // keep timezone helper loaded

  const [cheques,       setCheques]       = useState<ChequeRow[]>([])
  const [loading,       setLoading]       = useState(true)
  const [error,         setError]         = useState<string | null>(null)
  const [statusFilter,  setStatusFilter]  = useState<StatusFilter>('active')
  const [shopSearch,    setShopSearch]    = useState('')
  const [startDate,     setStartDate]     = useState('')
  const [endDate,       setEndDate]       = useState('')
  const [showFilters,   setShowFilters]   = useState(false)

  async function loadCheques() {
    setLoading(true); setError(null)
    const { data, error: err } = await supabase
      .from('v_cheques')
      .select('*')
      .order('cheque_date', { ascending: false })
    if (err) { setError(err.message); setLoading(false); return }
    setCheques((data ?? []) as ChequeRow[])
    setLoading(false)
  }

  useEffect(() => { loadCheques() }, [])

  // Client-side filter
  const filtered = cheques.filter(c => {
    // Status filter
    if (statusFilter === 'active') {
      if (!['received','deposited'].includes(c.status)) return false
    } else if (statusFilter === 'overdue') {
      if (!c.is_overdue) return false
    } else if (statusFilter === 'upcoming') {
      if (!c.is_upcoming) return false
    } else if (statusFilter === 'cleared') {
      if (c.status !== 'cleared') return false
    } else if (statusFilter === 'bounced') {
      if (c.status !== 'bounced') return false
    }
    // Shop search
    if (shopSearch && !c.party_name.toLowerCase().includes(shopSearch.toLowerCase())) return false
    // Date range (on cheque_date)
    if (startDate && c.cheque_date < startDate) return false
    if (endDate   && c.cheque_date > endDate)   return false
    return true
  })

  // Totals
  const activeTotal = filtered.reduce((s, c) => s + Number(c.amount ?? 0), 0)

  // Summary cards at the top
  const allActive   = cheques.filter(c => ['received','deposited'].includes(c.status))
  const allOverdue  = cheques.filter(c => c.is_overdue)
  const allUpcoming = cheques.filter(c => c.is_upcoming)
  const allBounced  = cheques.filter(c => c.status === 'bounced')

  return (
    <MobileLayout>

      {/* Header */}
      <div className="bg-gradient-to-br from-indigo-800 to-indigo-600 text-white px-4 pt-5 pb-4">
        <div className="flex items-center gap-3 mb-4">
          <button onClick={() => navigate(-1)} className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <p className="text-[10px] text-indigo-200 uppercase tracking-widest">রিপোর্ট</p>
            <h1 className="text-lg font-extrabold">চেক রেজিস্টার</h1>
          </div>
          <button
            onClick={() => navigate('/cheques/receive')}
            className="flex items-center gap-1.5 bg-white text-indigo-800 text-xs font-black px-3 py-2 rounded-full"
          >
            + চেক
          </button>
        </div>

        {/* Summary grid */}
        <div className="grid grid-cols-4 gap-2">
          <SummaryTile label="সক্রিয়" value={allActive.length}
            amount={allActive.reduce((s, c) => s + c.amount, 0)}
            onClick={() => setStatusFilter('active')} active={statusFilter === 'active'} />
          <SummaryTile label="মেয়াদ পার" value={allOverdue.length}
            amount={allOverdue.reduce((s, c) => s + c.amount, 0)}
            onClick={() => setStatusFilter('overdue')} active={statusFilter === 'overdue'} warn />
          <SummaryTile label="আসছে" value={allUpcoming.length}
            amount={allUpcoming.reduce((s, c) => s + c.amount, 0)}
            onClick={() => setStatusFilter('upcoming')} active={statusFilter === 'upcoming'} />
          <SummaryTile label="বাউন্স" value={allBounced.length}
            amount={allBounced.reduce((s, c) => s + c.amount, 0)}
            onClick={() => setStatusFilter('bounced')} active={statusFilter === 'bounced'} warn />
        </div>
      </div>

      {/* Filter bar */}
      <div className="bg-white border-b border-gray-100 px-3 py-2">
        <div className="flex gap-2">
          <input
            type="search" placeholder="দোকানের নাম…" value={shopSearch}
            onChange={e => setShopSearch(e.target.value)}
            className="flex-1 border border-gray-200 rounded-xl px-3 py-2 text-sm"
          />
          <button
            onClick={() => setShowFilters(p => !p)}
            className={`w-9 h-9 rounded-xl flex items-center justify-center ${showFilters || startDate || endDate ? 'bg-indigo-700 text-white' : 'bg-gray-100 text-gray-500'}`}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 4h18M7 8h10M11 12h2" />
            </svg>
          </button>
        </div>

        {showFilters && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)}
              className="border border-gray-200 rounded-xl px-3 py-2 text-xs" />
            <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)}
              className="border border-gray-200 rounded-xl px-3 py-2 text-xs" />
          </div>
        )}

        {/* Status tabs */}
        <div className="mt-2 flex gap-1.5 overflow-x-auto no-scrollbar">
          {([
            ['all','সব'], ['active','সক্রিয়'], ['overdue','মেয়াদ পার'],
            ['upcoming','আসছে'], ['cleared','নগদ গ্রহণ'], ['bounced','বাউন্স'],
          ] as [StatusFilter, string][]).map(([k, l]) => (
            <button key={k} onClick={() => setStatusFilter(k)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                statusFilter === k ? 'bg-indigo-700 text-white' : 'bg-gray-100 text-gray-500'
              }`}
            >{l}</button>
          ))}
        </div>
      </div>

      {/* Total bar */}
      {filtered.length > 0 && (
        <div className="bg-indigo-50 px-4 py-2.5 flex justify-between items-center border-b border-indigo-100">
          <span className="text-xs text-indigo-600 font-semibold">{filtered.length}টি চেক</span>
          <span className="text-sm font-black text-indigo-800">{formatBDT(activeTotal)}</span>
        </div>
      )}

      {/* List */}
      <div className="px-3 pt-3 pb-8 space-y-2">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-gray-400">লোড হচ্ছে…</p>
          </div>
        ) : error ? (
          <div className="text-center py-16">
            <p className="text-sm text-red-600 mb-3">{error}</p>
            <button onClick={loadCheques} className="px-4 py-2 bg-indigo-700 text-white text-xs rounded-xl">আবার চেষ্টা</button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📋</p>
            <p className="text-sm">কোনো চেক পাওয়া যায়নি</p>
          </div>
        ) : (
          filtered.map(c => {
            const isOverdue  = c.is_overdue
            const isUpcoming = c.is_upcoming
            const daysStr = Math.abs(c.days_from_cheque_date)

            return (
              <button
                key={c.id}
                className="w-full text-left bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden active:bg-gray-50"
                onClick={() => navigate(`/cheques/${c.id}`)}
              >
                {/* Top strip */}
                <div className={`px-4 py-2.5 flex items-center justify-between gap-3 ${
                  isOverdue ? 'bg-red-50' : isUpcoming ? 'bg-amber-50' : 'bg-gray-50'
                }`}>
                  <div className="flex items-center gap-2">
                    <span className="text-base">{isOverdue ? '⚠️' : isUpcoming ? '⏰' : '📄'}</span>
                    <div>
                      <p className="text-xs font-black text-gray-800">{c.party_name}</p>
                      {c.party_phone && <p className="text-[10px] text-gray-400">{c.party_phone}</p>}
                    </div>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STATUS_STYLE[c.status] ?? 'bg-gray-100 text-gray-600'}`}>
                    {STATUS_BN[c.status] ?? c.status}
                    {isOverdue  && ` · ${daysStr}দিন পার`}
                    {isUpcoming && ` · ${daysStr}দিনে`}
                  </span>
                </div>

                {/* Body */}
                <div className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <div>
                      <p className="text-sm font-bold text-gray-800">চেক #{c.cheque_no}</p>
                      <p className="text-xs text-gray-500 mt-0.5">{c.bank_name}{c.branch_name ? ` — ${c.branch_name}` : ''}</p>
                    </div>
                    <p className="text-lg font-black text-indigo-700">{formatBDT(c.amount)}</p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[10px] text-gray-500">
                    <span>গৃহীত: {fmtDate(c.received_date)}</span>
                    <span className={isOverdue ? 'text-red-600 font-bold' : isUpcoming ? 'text-amber-600 font-bold' : ''}>
                      চেক তারিখ: {fmtDate(c.cheque_date)}
                    </span>
                    {c.deposit_date && <span>জমা: {fmtDate(c.deposit_date)}</span>}
                    {c.cleared_date && <span className="text-green-600 font-semibold">ক্লিয়ার: {fmtDate(c.cleared_date)}</span>}
                  </div>
                  {c.notes && <p className="text-xs text-gray-400 mt-1 truncate">{c.notes}</p>}
                </div>
              </button>
            )
          })
        )}
      </div>
    </MobileLayout>
  )
}

function SummaryTile({ label, value, amount, onClick, active, warn }:
  { label: string; value: number; amount: number; onClick: () => void; active: boolean; warn?: boolean }) {
  return (
    <button onClick={onClick}
      className={`rounded-xl p-2.5 text-left transition-all ${
        active ? 'bg-white/30 border border-white/40' : 'bg-white/15'
      }`}
    >
      <p className="text-[9px] text-indigo-200 font-semibold mb-0.5">{label}</p>
      <p className={`text-base font-black ${warn && value > 0 ? 'text-red-200' : 'text-white'}`}>{value}</p>
      {amount > 0 && <p className="text-[9px] text-indigo-300 mt-0.5">{formatBDT(amount)}</p>}
    </button>
  )
}
