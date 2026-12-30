/**
 * RecoveryPlan.tsx
 * পুরনো বকেয়া আদায় পরিকল্পনা
 *
 * Flow:
 *  1. First visit — shows current outstanding customers, asks to "lock in" today's
 *     balances as the old-dues snapshot (creates recovery_plans rows).
 *  2. Subsequent visits — shows each customer's snapshot vs collected-since-cutoff,
 *     with a progress bar and quick-collect button.
 *  3. When collected >= old_balance the row auto-completes.
 */

import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'
import { useAuth } from '../../contexts/AuthContext'
import QuickCollectionModal from '../../components/customer/QuickCollectionModal'

// ── Types ─────────────────────────────────────────────────────────────────────

interface RecoveryPlan {
  id: string
  party_id: string
  party_name: string
  phone: string | null
  cutoff_date: string
  old_balance: number
  status: 'active' | 'completed'
  collected_since: number   // computed from transactions
  remaining: number         // old_balance - collected_since (floored at 0)
  current_balance: number   // live balance today
}

interface CustomerSnap {
  party_id: string
  party_name: string
  phone: string | null
  balance: number
}

interface QuickCollect {
  partyId: string
  partyName: string
  balance: number
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' })
}

function ProgressBar({ pct, completed }: { pct: number; completed: boolean }) {
  return (
    <div className="h-2 bg-gray-100 rounded-full overflow-hidden mt-2">
      <div
        className={`h-full rounded-full transition-all duration-500 ${completed ? 'bg-green-500' : pct > 60 ? 'bg-blue-500' : pct > 30 ? 'bg-amber-500' : 'bg-red-400'}`}
        style={{ width: `${Math.min(100, pct)}%` }}
      />
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function RecoveryPlan() {
  const navigate = useNavigate()
  const { profile } = useAuth()

  const [plans,         setPlans]         = useState<RecoveryPlan[]>([])
  const [snapshots,     setSnapshots]     = useState<CustomerSnap[]>([])  // for init screen
  const [loading,       setLoading]       = useState(true)
  const [initializing,  setInitializing]  = useState(false)
  const [filter,        setFilter]        = useState<'all' | 'active' | 'completed'>('active')
  const [quickCollect,  setQuickCollect]  = useState<QuickCollect | null>(null)
  const [error,         setError]         = useState<string | null>(null)

  // ── Load ──────────────────────────────────────────────────────────────────

  const load = useCallback(async () => {
    setLoading(true); setError(null)

    // 1. Fetch existing plans
    const { data: rawPlans, error: plErr } = await supabase
      .from('recovery_plans')
      .select('id, party_id, cutoff_date, old_balance, status, parties(name, phone)')
      .order('old_balance', { ascending: false })

    if (plErr) { setError(plErr.message); setLoading(false); return }

    if (!rawPlans || rawPlans.length === 0) {
      // No plan yet — load current outstanding to show on init screen
      const { data: summary } = await supabase
        .from('v_customer_summary')
        .select('party_id, party_name, phone, balance')
        .eq('status', 'active')
        .gt('balance', 0)
        .order('balance', { ascending: false })
      setSnapshots((summary ?? []).map(r => ({
        party_id:   r.party_id as string,
        party_name: r.party_name as string,
        phone:      r.phone as string | null,
        balance:    Number(r.balance),
      })))
      setPlans([])
      setLoading(false)
      return
    }

    // 2. Fetch collections since the earliest cutoff date
    const earliestCutoff = rawPlans.reduce(
      (min, p) => p.cutoff_date < min ? p.cutoff_date : min,
      rawPlans[0].cutoff_date,
    )
    const { data: txns } = await supabase
      .from('transactions')
      .select('party_id, amount_input, entry_date, entry_type')
      .in('entry_type', ['customer_collection', 'cash_sale_collection', 'customer_advance'])
      .gte('entry_date', earliestCutoff)
      .eq('is_deleted', false)

    // Sum collections per party
    const collMap: Record<string, number> = {}
    for (const t of txns ?? []) {
      if (!collMap[t.party_id]) collMap[t.party_id] = 0
      collMap[t.party_id] += Number(t.amount_input ?? 0)
    }

    // 3. Fetch current balances
    const partyIds = rawPlans.map(p => p.party_id)
    const { data: summary } = await supabase
      .from('v_customer_summary')
      .select('party_id, balance')
      .in('party_id', partyIds)

    const balMap: Record<string, number> = {}
    for (const s of summary ?? []) balMap[s.party_id as string] = Number(s.balance)

    // 4. Build combined rows
    const rows: RecoveryPlan[] = rawPlans.map(p => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const party = p.parties as any
      const collected = collMap[p.party_id] ?? 0
      const oldBal    = Number(p.old_balance)
      const remaining = Math.max(0, oldBal - collected)
      return {
        id:              p.id,
        party_id:        p.party_id,
        party_name:      party?.name ?? '—',
        phone:           party?.phone ?? null,
        cutoff_date:     p.cutoff_date,
        old_balance:     oldBal,
        status:          remaining === 0 ? 'completed' : (p.status as 'active' | 'completed'),
        collected_since: collected,
        remaining,
        current_balance: balMap[p.party_id] ?? 0,
      }
    })

    // Auto-complete rows where remaining = 0 in DB if not already
    for (const row of rows) {
      if (row.remaining === 0 && row.status === 'completed') {
        // Mark completed in DB silently
        await supabase
          .from('recovery_plans')
          .update({ status: 'completed', completed_at: new Date().toISOString() })
          .eq('id', row.id)
          .eq('status', 'active')
      }
    }

    setPlans(rows)
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  // ── Initialize plan ───────────────────────────────────────────────────────

  async function handleInitialize() {
    if (snapshots.length === 0) return
    setInitializing(true); setError(null)

    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
    const inserts = snapshots.map(s => ({
      party_id:    s.party_id,
      cutoff_date: today,
      old_balance: s.balance,
      status:      'active',
      created_by:  profile?.id,
    }))

    const { error: insErr } = await supabase
      .from('recovery_plans')
      .upsert(inserts, { onConflict: 'party_id' })

    if (insErr) { setError(insErr.message); setInitializing(false); return }
    setInitializing(false)
    load()
  }

  // ── Reset plan ────────────────────────────────────────────────────────────

  async function handleReset() {
    if (!confirm('পরিকল্পনা মুছে ফেলবেন? এটি পূর্বের সব অগ্রগতি রেকর্ড মুছে দেবে।')) return
    await supabase.from('recovery_plans').delete().neq('id', '00000000-0000-0000-0000-000000000000')
    load()
  }

  // ── Derived totals ────────────────────────────────────────────────────────

  const totalOld       = plans.reduce((s, p) => s + p.old_balance, 0)
  const totalCollected = plans.reduce((s, p) => s + p.collected_since, 0)
  const totalRemaining = plans.reduce((s, p) => s + p.remaining, 0)
  const overallPct     = totalOld > 0 ? Math.round((totalCollected / totalOld) * 100) : 0
  const completedCount = plans.filter(p => p.status === 'completed').length

  const filtered = plans.filter(p => {
    if (filter === 'active')    return p.status === 'active'
    if (filter === 'completed') return p.status === 'completed'
    return true
  }).sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1
    return b.remaining - a.remaining
  })

  // ── Render: init screen ───────────────────────────────────────────────────

  if (!loading && plans.length === 0) {
    return (
      <MobileLayout>
        <div className="bg-gradient-to-br from-indigo-700 to-indigo-900 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate(-1)} className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div>
              <h1 className="text-lg font-extrabold">পুরনো বকেয়া আদায়</h1>
              <p className="text-xs text-indigo-200">পুরনো হিসাব পরিষ্কার করুন</p>
            </div>
          </div>
        </div>

        <div className="px-4 py-4 space-y-4 pb-10">

          {snapshots.length === 0 ? (
            <div className="text-center py-16">
              <p className="text-4xl mb-3">✅</p>
              <p className="text-sm font-bold text-gray-600">কোনো বকেয়া নেই</p>
              <p className="text-xs text-gray-400 mt-1">সব ক্রেতার হিসাব পরিষ্কার</p>
            </div>
          ) : (
            <>
              {/* Intro card */}
              <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-4">
                <p className="text-sm font-bold text-indigo-800 mb-1">পরিকল্পনা কীভাবে কাজ করে</p>
                <ul className="space-y-1">
                  {[
                    'আজকের বকেয়া স্ন্যাপশট নেওয়া হবে',
                    'প্রতিটি ক্রেতার পুরনো বকেয়া আলাদাভাবে ট্র্যাক হবে',
                    'আদায় হওয়ার সাথে সাথে অগ্রগতি দেখা যাবে',
                    'পুরনো বকেয়া শেষ হলে সম্পন্ন চিহ্নিত হবে',
                  ].map((t, i) => <li key={i} className="text-xs text-indigo-700 flex gap-2"><span>→</span>{t}</li>)}
                </ul>
              </div>

              {/* Summary */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-sm font-bold text-gray-700">বকেয়া ক্রেতাসমূহ</p>
                  <span className="bg-indigo-100 text-indigo-700 text-xs font-bold px-2.5 py-1 rounded-full">{snapshots.length} জন</span>
                </div>
                <div className="bg-indigo-50 rounded-xl px-4 py-3 text-center">
                  <p className="text-xs text-indigo-500 mb-0.5">মোট পুরনো বকেয়া</p>
                  <p className="text-2xl font-black text-indigo-800">
                    {formatBDT(snapshots.reduce((s, r) => s + r.balance, 0))}
                  </p>
                </div>
              </div>

              {/* Customer list preview */}
              <div className="space-y-2">
                {snapshots.map(s => (
                  <div key={s.party_id} className="bg-white rounded-xl border border-gray-100 px-4 py-3 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-gray-800">{s.party_name}</p>
                      {s.phone && <p className="text-xs text-gray-400">{s.phone}</p>}
                    </div>
                    <p className="text-sm font-black text-blue-700">{formatBDT(s.balance)}</p>
                  </div>
                ))}
              </div>

              {error && (
                <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-xs text-red-700">{error}</div>
              )}

              {/* Initialize button */}
              <button
                onClick={handleInitialize}
                disabled={initializing}
                className="w-full bg-indigo-700 text-white font-bold py-4 rounded-2xl active:bg-indigo-800 disabled:opacity-50 flex items-center justify-center gap-2 text-sm shadow-lg"
              >
                {initializing && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
                {initializing ? 'পরিকল্পনা তৈরি হচ্ছে…' : '🚀 আজ থেকে আদায় পরিকল্পনা শুরু করুন'}
              </button>
            </>
          )}
        </div>
      </MobileLayout>
    )
  }

  // ── Render: main plan view ────────────────────────────────────────────────

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-br from-indigo-700 to-indigo-900 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)} className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-extrabold">পুরনো বকেয়া আদায়</h1>
            <p className="text-xs text-indigo-200">
              {plans[0]?.cutoff_date ? `${fmtDate(plans[0].cutoff_date)} থেকে` : ''}
              {completedCount > 0 && ` · ${completedCount}/${plans.length} সম্পন্ন`}
            </p>
          </div>
          <button onClick={handleReset} className="text-[10px] text-indigo-300 active:text-white px-2 py-1 rounded-lg bg-white/10">
            রিসেট
          </button>
        </div>

        {/* Overall progress */}
        {!loading && (
          <div className="bg-white/15 rounded-xl p-3 space-y-2">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div>
                <p className="text-[10px] text-indigo-200">পুরনো বকেয়া</p>
                <p className="text-sm font-black">{formatBDT(totalOld)}</p>
              </div>
              <div>
                <p className="text-[10px] text-indigo-200">আদায় হয়েছে</p>
                <p className="text-sm font-black text-green-300">{formatBDT(totalCollected)}</p>
              </div>
              <div>
                <p className="text-[10px] text-indigo-200">বাকি আছে</p>
                <p className="text-sm font-black text-amber-300">{formatBDT(totalRemaining)}</p>
              </div>
            </div>
            {/* Master progress bar */}
            <div>
              <div className="flex justify-between text-[10px] text-indigo-200 mb-1">
                <span>সামগ্রিক অগ্রগতি</span>
                <span>{overallPct}%</span>
              </div>
              <div className="h-2.5 bg-white/20 rounded-full overflow-hidden">
                <div
                  className="h-full bg-green-400 rounded-full transition-all duration-700"
                  style={{ width: `${overallPct}%` }}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Filter tabs */}
      <div className="bg-white border-b border-gray-100 px-4 py-2 flex gap-2">
        {([
          { k: 'active',    l: `চলমান (${plans.filter(p => p.status === 'active').length})` },
          { k: 'all',       l: `সব (${plans.length})` },
          { k: 'completed', l: `সম্পন্ন (${completedCount})` },
        ] as const).map(({ k, l }) => (
          <button key={k} onClick={() => setFilter(k)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
              filter === k ? 'bg-indigo-700 text-white' : 'bg-gray-100 text-gray-500'
            }`}
          >{l}</button>
        ))}
      </div>

      {/* List */}
      <div className="px-4 py-3 space-y-2 pb-10">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">{filter === 'completed' ? '✅' : '📋'}</p>
            <p className="text-sm">{filter === 'completed' ? 'এখনো কোনো আদায় সম্পন্ন হয়নি' : 'কোনো তালিকা নেই'}</p>
          </div>
        ) : filtered.map(p => {
          const pct       = p.old_balance > 0 ? Math.round((p.collected_since / p.old_balance) * 100) : 100
          const completed = p.status === 'completed'
          const hasNew    = p.current_balance > p.remaining  // new sales on top of old dues

          return (
            <div key={p.id}
              className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${
                completed ? 'border-green-200' : 'border-gray-100'
              }`}>

              {/* Card body */}
              <div className="px-4 pt-3 pb-2">
                <div className="flex items-start justify-between gap-2 mb-1">
                  {/* Name + phone */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        onClick={() => navigate(`/ledger/customer/${p.party_id}`)}
                        className="text-sm font-bold text-gray-800 truncate active:text-indigo-700"
                      >
                        {p.party_name}
                      </button>
                      {completed && (
                        <span className="text-[10px] bg-green-100 text-green-700 font-bold px-1.5 py-0.5 rounded-full">✓ সম্পন্ন</span>
                      )}
                    </div>
                    {p.phone && <p className="text-xs text-gray-400">{p.phone}</p>}
                  </div>

                  {/* Remaining amount */}
                  <div className="text-right flex-shrink-0">
                    <p className={`text-sm font-black ${completed ? 'text-green-600' : 'text-blue-700'}`}>
                      {completed ? '০' : formatBDT(p.remaining)}
                    </p>
                    <p className="text-[10px] text-gray-400">বাকি</p>
                  </div>
                </div>

                {/* Three figures */}
                <div className="grid grid-cols-3 gap-1 text-center mt-2 mb-1">
                  <div className="bg-gray-50 rounded-lg py-1.5">
                    <p className="text-[9px] text-gray-400">পুরনো বকেয়া</p>
                    <p className="text-xs font-bold text-gray-700">{formatBDT(p.old_balance)}</p>
                  </div>
                  <div className="bg-green-50 rounded-lg py-1.5">
                    <p className="text-[9px] text-green-500">আদায় হয়েছে</p>
                    <p className="text-xs font-bold text-green-700">{formatBDT(p.collected_since)}</p>
                  </div>
                  <div className={`rounded-lg py-1.5 ${completed ? 'bg-green-50' : 'bg-blue-50'}`}>
                    <p className="text-[9px] text-blue-400">বর্তমান বকেয়া</p>
                    <p className="text-xs font-bold text-blue-700">{formatBDT(Math.max(0, p.current_balance))}</p>
                  </div>
                </div>

                {/* Progress bar + % */}
                <div className="flex items-center gap-2 mt-1">
                  <div className="flex-1">
                    <ProgressBar pct={pct} completed={completed} />
                  </div>
                  <span className={`text-xs font-bold flex-shrink-0 w-9 text-right ${completed ? 'text-green-600' : 'text-gray-500'}`}>
                    {pct}%
                  </span>
                </div>

                {/* New sales note */}
                {hasNew && !completed && (
                  <p className="text-[10px] text-orange-500 mt-1">
                    ⚠ নতুন বিক্রয় যোগ হয়েছে — মোট বকেয়া পুরনোর চেয়ে বেশি
                  </p>
                )}
              </div>

              {/* Collect button */}
              {!completed && (
                <div className="border-t border-gray-100 px-4 py-2 flex items-center justify-between gap-3">
                  <button
                    onClick={() => navigate(`/ledger/customer/${p.party_id}`)}
                    className="text-xs text-gray-400 active:text-indigo-600"
                  >
                    লেজার দেখুন →
                  </button>
                  <button
                    onClick={() => setQuickCollect({ partyId: p.party_id, partyName: p.party_name, balance: p.current_balance })}
                    className="flex items-center gap-1.5 bg-indigo-700 text-white text-xs font-bold px-4 py-2 rounded-xl active:bg-indigo-800"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                    </svg>
                    আদায় করুন
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Quick Collection Modal */}
      {quickCollect && (
        <QuickCollectionModal
          partyId={quickCollect.partyId}
          partyName={quickCollect.partyName}
          currentBalance={quickCollect.balance}
          onClose={() => setQuickCollect(null)}
          onSuccess={() => { setQuickCollect(null); load() }}
        />
      )}
    </MobileLayout>
  )
}
