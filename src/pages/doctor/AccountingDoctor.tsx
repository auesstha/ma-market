/**
 * AccountingDoctor — হিসাব স্বাস্থ্য পরীক্ষা
 *
 * MA Market specific financial health checks.
 * Uses deterministic SQL queries — no AI calculations.
 * Read-only: never modifies financial records.
 * Admin/Super Admin only.
 */

import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { formatBDT } from '../../utils/formatBDT'

// ── Types ─────────────────────────────────────────────────────────────────────

type Severity = 'critical' | 'warning' | 'info' | 'healthy'

interface CheckResult {
  id:          string
  category:    string
  severity:    Severity
  title:       string
  description: string
  count:       number
  amount?:     number
  details?:    FindingDetail[]
}

interface FindingDetail {
  txn_no?:     string
  party_name?: string
  date?:       string
  amount?:     number
  note?:       string
}

interface DoctorSummary {
  total_checked: number
  critical:      number
  warnings:      number
  infos:         number
  last_run:      Date
}

// ── Check definitions ─────────────────────────────────────────────────────────

const SEVERITY_CONFIG: Record<Severity, { color: string; bg: string; label: string; icon: string }> = {
  critical: { color: 'text-red-700',    bg: 'bg-red-50 border-red-200',    label: 'গুরুত্বপূর্ণ',  icon: '🚨' },
  warning:  { color: 'text-orange-700', bg: 'bg-orange-50 border-orange-200', label: 'সতর্কতা',    icon: '⚠️' },
  info:     { color: 'text-blue-700',   bg: 'bg-blue-50 border-blue-200',   label: 'তথ্য',         icon: 'ℹ️' },
  healthy:  { color: 'text-green-700',  bg: 'bg-green-50 border-green-200', label: 'সুস্থ',        icon: '✅' },
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function AccountingDoctor() {
  const navigate  = useNavigate()
  const { profile } = useAuth()
  const isAdmin   = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [checks,   setChecks]   = useState<CheckResult[]>([])
  const [summary,  setSummary]  = useState<DoctorSummary | null>(null)
  const [loading,  setLoading]  = useState(false)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [filter,   setFilter]   = useState<Severity | 'all'>('all')

  // ── Run all checks ──────────────────────────────────────────────────────────

  const runChecks = useCallback(async () => {
    setLoading(true)
    const results: CheckResult[] = []

    try {
      // ── 1. Duplicate transaction numbers ──────────────────────────────────
      {
        const { data } = await supabase
          .from('transactions')
          .select('txn_no')
          .eq('is_deleted', false)

        if (data) {
          const counts: Record<string, number> = {}
          data.forEach(r => { counts[r.txn_no] = (counts[r.txn_no] ?? 0) + 1 })
          const dupes = Object.entries(counts).filter(([, c]) => c > 1)

          results.push({
            id: 'dup_txn_no',
            category: 'ডুপ্লিকেট',
            severity: dupes.length > 0 ? 'critical' : 'healthy',
            title: 'ডুপ্লিকেট ভাউচার নম্বর',
            description: dupes.length > 0
              ? `${dupes.length}টি ভাউচার নম্বর একাধিকবার ব্যবহৃত হয়েছে`
              : 'সব ভাউচার নম্বর অনন্য',
            count: dupes.length,
            details: dupes.map(([txn_no, c]) => ({
              txn_no,
              note: `${c}বার ব্যবহৃত`,
            })),
          })
        }
      }

      // ── 2. Sales with missing parties ──────────────────────────────────────
      {
        const { data, count } = await supabase
          .from('transactions')
          .select('id, txn_no, entry_date, entry_type', { count: 'exact' })
          .in('entry_type', ['sale', 'customer_collection'])
          .is('party_id', null)
          .eq('is_deleted', false)

        const c = count ?? 0
        results.push({
          id: 'sale_no_party',
          category: 'অখণ্ড ডেটা',
          severity: c > 0 ? 'critical' : 'healthy',
          title: 'পার্টি ছাড়া বিক্রয়/আদায়',
          description: c > 0
            ? `${c}টি বিক্রয় বা আদায় লেনদেনে দোকানের নাম নেই`
            : 'সব বিক্রয় ও আদায়ে দোকানের নাম আছে',
          count: c,
          details: (data ?? []).map(r => ({
            txn_no: r.txn_no,
            date:   r.entry_date,
            note:   r.entry_type,
          })),
        })
      }

      // ── 3. Confirmed sales with zero/null rate ─────────────────────────────
      {
        const { data, count } = await supabase
          .from('transactions')
          .select('id, txn_no, entry_date, party_id, qty_out_kg', { count: 'exact' })
          .eq('entry_type', 'sale')
          .eq('rate_status', 'confirmed')
          .or('rate.is.null,rate.eq.0')
          .gt('qty_out_kg', 0)
          .eq('is_deleted', false)

        const c = count ?? 0
        results.push({
          id: 'confirmed_zero_rate',
          category: 'রেট',
          severity: c > 0 ? 'critical' : 'healthy',
          title: 'নিশ্চিত স্ট্যাটাসে রেট শূন্য',
          description: c > 0
            ? `${c}টি নিশ্চিত বিক্রয়ে রেট শূন্য বা ফাঁকা — আর্থিক লেজার ভুল হতে পারে`
            : 'নিশ্চিত স্ট্যাটাসের সব বিক্রয়ে রেট আছে',
          count: c,
          details: (data ?? []).slice(0, 10).map(r => ({
            txn_no: r.txn_no,
            date:   r.entry_date,
            note:   `${r.qty_out_kg} KG`,
          })),
        })
      }

      // ── 4. Pending rate deliveries treated as zero amount ─────────────────
      {
        const { data, count } = await supabase
          .from('transactions')
          .select('id, txn_no, entry_date, qty_out_kg, amount_input', { count: 'exact' })
          .eq('entry_type', 'sale')
          .eq('rate_status', 'pending')
          .gt('qty_out_kg', 0)
          .or('amount_input.is.null,amount_input.eq.0')
          .eq('is_deleted', false)

        const c = count ?? 0
        results.push({
          id: 'pending_rate_zero',
          category: 'পেন্ডিং রেট',
          severity: c > 0 ? 'info' : 'healthy',
          title: 'পেন্ডিং রেট — রেট এখনও নির্ধারিত হয়নি',
          description: c > 0
            ? `${c}টি ডেলিভারির রেট এখনো নির্ধারিত হয়নি। লেজারে এগুলো শূন্য মূল্যে দেখাবে।`
            : 'কোনো পেন্ডিং রেট ডেলিভারি নেই',
          count: c,
        })
      }

      // ── 5. Collections with no matching party ─────────────────────────────
      {
        const { data, count } = await supabase
          .from('transactions')
          .select('id, txn_no, entry_date, amount_input', { count: 'exact' })
          .in('entry_type', ['customer_collection', 'customer_advance'])
          .is('party_id', null)
          .eq('is_deleted', false)

        const c = count ?? 0
        results.push({
          id: 'coll_no_party',
          category: 'অখণ্ড ডেটা',
          severity: c > 0 ? 'warning' : 'healthy',
          title: 'পার্টি ছাড়া আদায়',
          description: c > 0
            ? `${c}টি আদায় এন্ট্রিতে দোকানের নাম নেই`
            : 'সব আদায়ে দোকানের নাম আছে',
          count: c,
        })
      }

      // ── 6. Soft-deleted transactions with large amounts ───────────────────
      {
        const { data, count } = await supabase
          .from('transactions')
          .select('id, txn_no, entry_date, entry_type, amount_input', { count: 'exact' })
          .eq('is_deleted', true)
          .gt('amount_input', 50000)

        const c = count ?? 0
        const totalAmt = (data ?? []).reduce((s, r) => s + (r.amount_input ?? 0), 0)
        results.push({
          id: 'large_deleted',
          category: 'মুছে দেওয়া',
          severity: c > 0 ? 'warning' : 'healthy',
          title: 'বড় অংকের মুছে দেওয়া লেনদেন',
          description: c > 0
            ? `${c}টি মুছে দেওয়া লেনদেন — মোট ৳${formatBDT(totalAmt)}`
            : 'বড় অংকের কোনো লেনদেন মুছে দেওয়া হয়নি',
          count: c,
          amount: totalAmt,
          details: (data ?? []).slice(0, 5).map(r => ({
            txn_no: r.txn_no,
            date:   r.entry_date,
            amount: r.amount_input,
          })),
        })
      }

      // ── 7. Negative amounts in positive-flow entry types ─────────────────
      {
        const { count } = await supabase
          .from('transactions')
          .select('id', { count: 'exact', head: true })
          .in('entry_type', ['sale', 'customer_collection'])
          .lt('amount_input', 0)
          .eq('is_deleted', false)

        const c = count ?? 0
        results.push({
          id: 'negative_sales',
          category: 'পরিমাণ',
          severity: c > 0 ? 'critical' : 'healthy',
          title: 'বিক্রয়/আদায়ে ঋণাত্মক পরিমাণ',
          description: c > 0
            ? `${c}টি বিক্রয় বা আদায়ে টাকার পরিমাণ ঋণাত্মক`
            : 'সব বিক্রয় ও আদায়ে পরিমাণ সঠিক',
          count: c,
        })
      }

      // ── 8. Transactions with both qty_in and qty_out non-zero ─────────────
      {
        const { count } = await supabase
          .from('transactions')
          .select('id', { count: 'exact', head: true })
          .gt('qty_in_kg', 0)
          .gt('qty_out_kg', 0)
          .eq('is_deleted', false)

        const c = count ?? 0
        results.push({
          id: 'both_qty',
          category: 'পরিমাণ',
          severity: c > 0 ? 'warning' : 'healthy',
          title: 'একই লেনদেনে আসা ও যাওয়া উভয় পরিমাণ',
          description: c > 0
            ? `${c}টি লেনদেনে qty_in এবং qty_out উভয়ই শূন্যের বেশি — সাধারণত সঠিক নয়`
            : 'কোনো লেনদেনে উভয় পরিমাণ একসাথে নেই',
          count: c,
        })
      }

      // ── 9. Customer notes without party linkage ───────────────────────────
      {
        const { count } = await supabase
          .from('customer_notes')
          .select('id', { count: 'exact', head: true })
          .is('party_id', null)

        const c = count ?? 0
        if (c > 0) {
          results.push({
            id: 'notes_no_party',
            category: 'CRM',
            severity: 'warning',
            title: 'পার্টি ছাড়া কাস্টমার নোট',
            description: `${c}টি কাস্টমার নোটে দোকানের নাম নেই`,
            count: c,
          })
        }
      }

      // ── 10. Very old unresolved pending rates (>60 days) ─────────────────
      {
        const cutoff = new Date()
        cutoff.setDate(cutoff.getDate() - 60)
        const cutoffStr = cutoff.toISOString().split('T')[0]

        const { data, count } = await supabase
          .from('transactions')
          .select('id, txn_no, entry_date, qty_out_kg', { count: 'exact' })
          .eq('entry_type', 'sale')
          .eq('rate_status', 'pending')
          .lt('entry_date', cutoffStr)
          .eq('is_deleted', false)

        const c = count ?? 0
        results.push({
          id: 'old_pending_rates',
          category: 'পেন্ডিং রেট',
          severity: c > 0 ? 'warning' : 'healthy',
          title: '৬০ দিনের বেশি পুরনো পেন্ডিং রেট',
          description: c > 0
            ? `${c}টি ডেলিভারির রেট ৬০ দিনেরও বেশি সময় ধরে নির্ধারিত হয়নি`
            : 'সব পেন্ডিং রেট ৬০ দিনের মধ্যে',
          count: c,
          details: (data ?? []).slice(0, 5).map(r => ({
            txn_no: r.txn_no,
            date:   r.entry_date,
            note:   `${r.qty_out_kg} KG`,
          })),
        })
      }

    } catch (err) {
      console.error('AccountingDoctor error:', err)
    }

    // Sort by severity
    const order: Record<Severity, number> = { critical: 0, warning: 1, info: 2, healthy: 3 }
    results.sort((a, b) => order[a.severity] - order[b.severity])

    setChecks(results)
    setSummary({
      total_checked: results.length,
      critical:  results.filter(r => r.severity === 'critical').length,
      warnings:  results.filter(r => r.severity === 'warning').length,
      infos:     results.filter(r => r.severity === 'info').length,
      last_run:  new Date(),
    })
    setLoading(false)
  }, [])

  useEffect(() => { if (isAdmin) runChecks() }, [isAdmin, runChecks])

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="text-4xl mb-3">🔒</div>
          <div className="text-gray-500 text-sm">শুধুমাত্র অ্যাডমিনের জন্য</div>
        </div>
      </div>
    )
  }

  const filtered = filter === 'all' ? checks : checks.filter(c => c.severity === filter)
  const hasIssues = (summary?.critical ?? 0) + (summary?.warnings ?? 0) > 0

  return (
    <div className="min-h-screen bg-gray-50 pb-10">
      {/* ── Header ──────────────────────────────────────────────────────── */}
      <div className="bg-white border-b border-gray-200 px-4 py-4 sticky top-0 z-20">
        <div className="max-w-2xl mx-auto flex items-center gap-3">
          <button
            onClick={() => navigate(-1)}
            className="w-9 h-9 rounded-xl bg-gray-100 flex items-center justify-center active:bg-gray-200"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <div className="font-semibold text-gray-800 text-sm">হিসাব স্বাস্থ্য পরীক্ষা</div>
            <div className="text-xs text-gray-400">Accounting Doctor</div>
          </div>
          <button
            onClick={runChecks}
            disabled={loading}
            className="px-4 py-2 bg-green-600 text-white text-xs rounded-xl font-medium disabled:opacity-60 active:bg-green-700"
          >
            {loading ? 'পরীক্ষা হচ্ছে…' : 'পুনরায় পরীক্ষা'}
          </button>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 pt-4 space-y-4">

        {/* ── Summary card ────────────────────────────────────────────── */}
        {summary && (
          <div className={`rounded-2xl border p-4 ${
            hasIssues ? 'bg-red-50 border-red-200' : 'bg-green-50 border-green-200'
          }`}>
            <div className="flex items-center gap-3 mb-3">
              <span className="text-2xl">{hasIssues ? '🏥' : '✅'}</span>
              <div>
                <div className={`font-semibold text-sm ${hasIssues ? 'text-red-800' : 'text-green-800'}`}>
                  {hasIssues ? 'সমস্যা পাওয়া গেছে' : 'হিসাব সুস্থ আছে'}
                </div>
                <div className={`text-xs ${hasIssues ? 'text-red-500' : 'text-green-500'}`}>
                  সর্বশেষ: {summary.last_run.toLocaleTimeString('bn-BD')}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="bg-white rounded-xl py-2">
                <div className="font-bold text-gray-700">{summary.total_checked}</div>
                <div className="text-xs text-gray-400">মোট পরীক্ষা</div>
              </div>
              <div className="bg-red-100 rounded-xl py-2">
                <div className="font-bold text-red-700">{summary.critical}</div>
                <div className="text-xs text-red-400">গুরুত্বপূর্ণ</div>
              </div>
              <div className="bg-orange-100 rounded-xl py-2">
                <div className="font-bold text-orange-700">{summary.warnings}</div>
                <div className="text-xs text-orange-400">সতর্কতা</div>
              </div>
              <div className="bg-blue-100 rounded-xl py-2">
                <div className="font-bold text-blue-700">{summary.infos}</div>
                <div className="text-xs text-blue-400">তথ্য</div>
              </div>
            </div>
          </div>
        )}

        {loading && (
          <div className="text-center py-12">
            <div className="w-8 h-8 border-4 border-green-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <div className="text-gray-500 text-sm">হিসাব পরীক্ষা করা হচ্ছে…</div>
          </div>
        )}

        {!loading && summary && (
          <>
            {/* Filter */}
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {(['all', 'critical', 'warning', 'info', 'healthy'] as const).map(f => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-all ${
                    filter === f
                      ? 'bg-green-600 text-white'
                      : 'bg-white text-gray-600 border border-gray-200'
                  }`}
                >
                  {f === 'all' ? 'সব' : SEVERITY_CONFIG[f].label}
                  {f !== 'all' && (
                    <span className="ml-1">({checks.filter(c => c.severity === f).length})</span>
                  )}
                </button>
              ))}
            </div>

            {/* Checks list */}
            <div className="space-y-2">
              {filtered.map(check => {
                const cfg = SEVERITY_CONFIG[check.severity]
                const isOpen = expanded === check.id

                return (
                  <div
                    key={check.id}
                    className={`rounded-2xl border ${cfg.bg} overflow-hidden`}
                  >
                    <button
                      onClick={() => setExpanded(isOpen ? null : check.id)}
                      className="w-full text-left px-4 py-3 flex items-start gap-3"
                    >
                      <span className="text-xl mt-0.5 flex-shrink-0">{cfg.icon}</span>
                      <div className="flex-1 min-w-0">
                        <div className={`font-semibold text-sm ${cfg.color}`}>{check.title}</div>
                        <div className="text-xs text-gray-500 mt-0.5 line-clamp-2">{check.description}</div>
                      </div>
                      {check.count > 0 && (
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full flex-shrink-0 ${
                          check.severity === 'critical' ? 'bg-red-200 text-red-800' :
                          check.severity === 'warning'  ? 'bg-orange-200 text-orange-800' :
                          'bg-blue-200 text-blue-800'
                        }`}>
                          {check.count}
                        </span>
                      )}
                    </button>

                    {isOpen && check.details && check.details.length > 0 && (
                      <div className="px-4 pb-4 border-t border-black/5">
                        <div className="text-xs text-gray-500 mb-2 mt-2">বিস্তারিত ({Math.min(check.details.length, 10)}টি)</div>
                        <div className="space-y-1.5">
                          {check.details.slice(0, 10).map((d, i) => (
                            <div key={i} className="bg-white/60 rounded-xl px-3 py-2 text-xs space-y-0.5">
                              {d.txn_no    && <div><span className="text-gray-400">ভাউচার: </span><span className="font-mono font-medium">{d.txn_no}</span></div>}
                              {d.party_name&& <div><span className="text-gray-400">দোকান: </span><span>{d.party_name}</span></div>}
                              {d.date      && <div><span className="text-gray-400">তারিখ: </span><span>{d.date}</span></div>}
                              {d.amount    && <div><span className="text-gray-400">পরিমাণ: </span><span className="font-semibold">৳{formatBDT(d.amount)}</span></div>}
                              {d.note      && <div className="text-gray-500">{d.note}</div>}
                            </div>
                          ))}
                        </div>

                        {/* Reminder: Doctor never modifies records */}
                        <div className="mt-3 text-xs text-gray-400 italic">
                          হিসাব ডাক্তার কোনো তথ্য পরিবর্তন করে না। সমস্যা সমাধানের জন্য অ্যাডমিন প্যানেলে যান।
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            {/* Healthy notice */}
            {!hasIssues && (
              <div className="text-center py-6">
                <div className="text-4xl mb-2">🎉</div>
                <div className="text-green-700 font-semibold">সব হিসাব ঠিকঠাক আছে</div>
                <div className="text-gray-400 text-xs mt-1">কোনো সমস্যা পাওয়া যায়নি</div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
