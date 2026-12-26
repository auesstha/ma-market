/**
 * ChequeDetail — view a cheque's full history and manage its status.
 *
 * Simplified workflow (spec 3):
 *   received  → Mark as Cashed (direct, no deposit step) | Cancel
 *   deposited → Mark as Cashed | Mark as Bounced  (legacy; deposit step removed from UI)
 *   bounced   → Recover by Cash (partial/full) | Recover by Replacement
 *   cleared   → Reverse (super_admin only)
 */
import { useState, useEffect } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { formatBDT } from '../../utils/formatBDT'

interface Cheque {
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
  follow_up_date: string | null
  status: string
  invoice_refs: string | null
  notes: string | null
  collection_txn_id: string | null
  is_overdue: boolean
  is_upcoming: boolean
  days_from_cheque_date: number
  recovered_total: number
  outstanding_amount: number
}

interface HistoryRow {
  id: string
  from_status: string | null
  to_status: string
  note: string | null
  changed_at: string
}

interface Recovery {
  id: string
  recovery_date: string
  amount: number
  payment_method: string
  note: string | null
}

interface PaymentAccount { id: string; name: string }

// In DB status is still 'cleared'; UI shows 'নগদ গ্রহণ'
const STATUS_BN: Record<string, string> = {
  received:  'গৃহীত',
  deposited: 'জমা দেওয়া',
  cleared:   'নগদ গ্রহণ',
  bounced:   'বাউন্স',
  replaced:  'প্রতিস্থাপিত',
  cancelled: 'বাতিল',
  reversed:  'রিভার্স',
}
const STATUS_COLOR: Record<string, string> = {
  received:  'bg-blue-100 text-blue-700',
  deposited: 'bg-indigo-100 text-indigo-700',
  cleared:   'bg-green-100 text-green-700',
  bounced:   'bg-red-100 text-red-700',
  replaced:  'bg-gray-100 text-gray-600',
  cancelled: 'bg-gray-100 text-gray-400',
  reversed:  'bg-orange-100 text-orange-700',
}

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}
function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}
function fmtTs(iso: string) {
  return new Date(iso).toLocaleString('bn-BD', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

type Modal = null | 'cash' | 'bounce' | 'cancel' | 'reverse' | 'recover'

export default function ChequeDetail() {
  const navigate     = useNavigate()
  const { id }       = useParams<{ id: string }>()
  const { profile }  = useAuth()
  const today        = todayDhaka()
  const isSuperAdmin = profile?.role === 'super_admin'

  const [cheque,    setCheque]    = useState<Cheque | null>(null)
  const [history,   setHistory]   = useState<HistoryRow[]>([])
  const [recoveries, setRecoveries] = useState<Recovery[]>([])
  const [accounts,  setAccounts]  = useState<PaymentAccount[]>([])
  const [loading,   setLoading]   = useState(true)
  const [error,     setError]     = useState<string | null>(null)
  const [modal,     setModal]     = useState<Modal>(null)
  const [saving,    setSaving]    = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  // Modal form fields — cash
  const [cashedDate,    setCashedDate]    = useState(today)
  const [cashedAmount,  setCashedAmount]  = useState('')
  const [payAccountId,  setPayAccountId]  = useState('')
  const [bankRef,       setBankRef]       = useState('')
  const [actionNote,    setActionNote]    = useState('')

  // Modal form fields — bounce
  const [bounceReason,  setBounceReason]  = useState('')

  // Modal form fields — recover
  const [recoverDate,   setRecoverDate]   = useState(today)
  const [recoverAmount, setRecoverAmount] = useState('')
  const [recoverAccId,  setRecoverAccId]  = useState('')
  const [recoverNote,   setRecoverNote]   = useState('')

  async function load() {
    if (!id) return
    setLoading(true); setError(null)
    const [chequeRes, histRes, recRes] = await Promise.all([
      supabase.from('v_cheques').select('*').eq('id', id).single(),
      supabase.from('cheque_history').select('id,from_status,to_status,note,changed_at').eq('cheque_id', id).order('changed_at'),
      supabase.from('cheque_recoveries').select('id,recovery_date,amount,payment_method,note').eq('cheque_id', id).order('recovery_date'),
    ])
    supabase.from('payment_accounts').select('id,name').eq('status','active').order('name')
      .then(({ data }) => setAccounts((data ?? []) as PaymentAccount[]))

    if (chequeRes.error) { setError(chequeRes.error.message); setLoading(false); return }
    if (histRes.error)   { setError(histRes.error.message);   setLoading(false); return }

    const c = chequeRes.data as Cheque
    setCheque(c)
    setHistory((histRes.data ?? []) as HistoryRow[])
    setRecoveries((recRes.data ?? []) as Recovery[])
    setCashedAmount(String(c.amount))
    setRecoverAmount(String(c.outstanding_amount > 0 ? c.outstanding_amount : c.amount))
    setLoading(false)
  }

  useEffect(() => { load() }, [id])

  function openModal(m: Modal) {
    setActionError(null)
    setActionNote('')
    setBounceReason('')
    setModal(m)
  }

  // ── Mark as Cashed (received or deposited → cleared) ──────────────────────
  async function handleCash() {
    if (!cheque || !profile) return
    if (!payAccountId) { setActionError('পেমেন্ট অ্যাকাউন্ট নির্বাচন করুন'); return }
    if (!cashedDate)   { setActionError('তারিখ দিন'); return }
    const amt = parseFloat(cashedAmount)
    if (!amt || amt <= 0) { setActionError('পরিমাণ সঠিকভাবে দিন'); return }
    setSaving(true); setActionError(null)

    const { error: e } = await supabase.rpc('fn_cash_cheque', {
      p_cheque_id:          cheque.id,
      p_cashed_date:        cashedDate,
      p_cashed_amount:      amt,
      p_payment_account_id: payAccountId,
      p_bank_ref:           bankRef || null,
      p_notes:              actionNote || null,
      p_performed_by:       profile.id,
    })
    setSaving(false)
    if (e) { setActionError(e.message); return }
    setModal(null); load()
  }

  // ── Bounce ─────────────────────────────────────────────────────────────────
  async function handleBounce() {
    if (!cheque || !profile) return
    setSaving(true); setActionError(null)
    const { error: e } = await supabase.rpc('fn_bounce_cheque', {
      p_cheque_id:    cheque.id,
      p_return_date:  today,
      p_reason:       bounceReason || null,
      p_performed_by: profile.id,
    })
    setSaving(false)
    if (e) { setActionError(e.message); return }
    setModal(null); load()
  }

  // ── Cancel ─────────────────────────────────────────────────────────────────
  async function handleCancel() {
    if (!cheque || !profile) return
    setSaving(true); setActionError(null)
    const { error: e } = await supabase.from('cheques').update({
      status: 'cancelled', updated_by: profile.id, updated_at: new Date().toISOString(),
    }).eq('id', cheque.id)
    if (!e) await supabase.from('cheque_history').insert({
      cheque_id: cheque.id, from_status: cheque.status, to_status: 'cancelled',
      note: actionNote || 'বাতিল করা হয়েছে', changed_by: profile.id,
    })
    setSaving(false)
    if (e) { setActionError(e.message); return }
    setModal(null); load()
  }

  // ── Reverse (super_admin) ──────────────────────────────────────────────────
  async function handleReverse() {
    if (!cheque || !profile || !isSuperAdmin) return
    if (!cheque.collection_txn_id) return
    setSaving(true); setActionError(null)

    const { error: e1 } = await supabase.from('transactions').update({
      is_deleted: true, deleted_by: profile.id, deleted_at: new Date().toISOString(),
    }).eq('id', cheque.collection_txn_id)
    if (e1) { setActionError(e1.message); setSaving(false); return }

    const { error: e2 } = await supabase.from('cheques').update({
      status: 'reversed', updated_by: profile.id, updated_at: new Date().toISOString(),
    }).eq('id', cheque.id)
    if (e2) { setActionError(e2.message); setSaving(false); return }

    await supabase.from('cheque_history').insert({
      cheque_id: cheque.id, from_status: 'cleared', to_status: 'reversed',
      note: `রিভার্স — ${actionNote || 'ব্যাংক কর্তৃক'}`, changed_by: profile.id,
    })
    setSaving(false); setModal(null); load()
  }

  // ── Recover by Cash ────────────────────────────────────────────────────────
  async function handleRecover() {
    if (!cheque || !profile) return
    if (!recoverAccId) { setActionError('পেমেন্ট অ্যাকাউন্ট নির্বাচন করুন'); return }
    const amt = parseFloat(recoverAmount)
    if (!amt || amt <= 0) { setActionError('পরিমাণ সঠিকভাবে দিন'); return }
    setSaving(true); setActionError(null)

    const { error: e } = await supabase.rpc('fn_recover_cheque_cash', {
      p_cheque_id:          cheque.id,
      p_recovery_date:      recoverDate,
      p_amount:             amt,
      p_payment_account_id: recoverAccId,
      p_payment_method:     'cash',
      p_note:               recoverNote || null,
      p_performed_by:       profile.id,
    })
    setSaving(false)
    if (e) { setActionError(e.message); return }
    setModal(null); load()
  }

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin" />
    </div>
  )
  if (error || !cheque) return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3 px-4">
      <p className="text-sm text-red-600">{error ?? 'চেক পাওয়া যায়নি'}</p>
      <button onClick={() => navigate(-1)} className="px-4 py-2 bg-indigo-700 text-white text-xs rounded-xl">ফিরে যান</button>
    </div>
  )

  const isCashable = cheque.status === 'received' || cheque.status === 'deposited'
  const outstanding = cheque.outstanding_amount ?? cheque.amount

  return (
    <div className="min-h-screen bg-gray-50">

      {/* Header */}
      <div className="bg-gradient-to-br from-indigo-800 to-indigo-600 text-white px-4 pt-5 pb-5 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)} className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <div className="flex items-center gap-2">
              <p className="text-lg font-extrabold">চেক #{cheque.cheque_no}</p>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STATUS_COLOR[cheque.status] ?? 'bg-gray-100 text-gray-600'}`}>
                {STATUS_BN[cheque.status] ?? cheque.status}
              </span>
            </div>
            <p className="text-xs text-indigo-200">{cheque.party_name} · {cheque.bank_name}</p>
          </div>
        </div>

        <div className="bg-white/15 rounded-2xl px-4 py-3 flex items-center justify-between">
          <div>
            <p className="text-xs text-indigo-200">পরিমাণ</p>
            <p className="text-2xl font-black">{formatBDT(cheque.amount)}</p>
          </div>
          {cheque.status === 'bounced' && outstanding > 0 && (
            <div className="text-right">
              <p className="text-xs text-red-300 font-semibold">বাকি আদায়</p>
              <p className="text-lg font-black text-red-200">{formatBDT(outstanding)}</p>
              {cheque.recovered_total > 0 && (
                <p className="text-[10px] text-indigo-300">রিকভার: {formatBDT(cheque.recovered_total)}</p>
              )}
            </div>
          )}
          {cheque.is_overdue && cheque.status !== 'bounced' && (
            <div className="text-right">
              <p className="text-xs text-red-300 font-bold">⚠️ মেয়াদ পার</p>
              <p className="text-[10px] text-red-300">{Math.abs(cheque.days_from_cheque_date)} দিন</p>
            </div>
          )}
        </div>
      </div>

      <div className="px-4 pt-4 pb-10 max-w-lg mx-auto space-y-4">

        {/* Dates card */}
        <div className="bg-white rounded-2xl border border-gray-100 p-4">
          <p className="text-xs font-black text-gray-500 uppercase tracking-wide mb-3">তারিখ</p>
          <div className="space-y-2">
            <DateRow label="গ্রহণের তারিখ" value={fmtDate(cheque.received_date)} />
            <DateRow label="চেকের তারিখ" value={fmtDate(cheque.cheque_date)}
              warn={cheque.is_overdue} note={cheque.is_overdue ? `${Math.abs(cheque.days_from_cheque_date)} দিন পার` : undefined} />
            {cheque.deposit_date  && <DateRow label="ব্যাংকে জমা" value={fmtDate(cheque.deposit_date)} />}
            {cheque.cleared_date  && <DateRow label="ক্যাশ গ্রহণ" value={fmtDate(cheque.cleared_date)} ok />}
            {cheque.follow_up_date && <DateRow label="ফলো-আপ"      value={fmtDate(cheque.follow_up_date)} />}
          </div>
        </div>

        {/* Details card */}
        <div className="bg-white rounded-2xl border border-gray-100 p-4">
          <p className="text-xs font-black text-gray-500 uppercase tracking-wide mb-3">বিস্তারিত</p>
          <div className="space-y-2">
            <InfoRow label="দোকান" value={cheque.party_name} />
            <InfoRow label="ব্যাংক" value={cheque.bank_name + (cheque.branch_name ? ` — ${cheque.branch_name}` : '')} />
            {cheque.invoice_refs && <InfoRow label="চালান রেফ" value={cheque.invoice_refs} />}
            {cheque.notes        && <InfoRow label="নোট"       value={cheque.notes} />}
          </div>
          <button
            onClick={() => navigate(`/ledger/customer/${cheque.party_id}`)}
            className="mt-3 w-full py-2.5 bg-blue-50 text-blue-700 text-xs font-bold rounded-xl"
          >
            দোকানের লেজার দেখুন →
          </button>
        </div>

        {/* Recovery history (bounced cheques) */}
        {recoveries.length > 0 && (
          <div className="bg-white rounded-2xl border border-gray-100 p-4">
            <p className="text-xs font-black text-gray-500 uppercase tracking-wide mb-3">রিকভারি ইতিহাস</p>
            <div className="space-y-2">
              {recoveries.map(r => (
                <div key={r.id} className="flex justify-between items-center py-1.5 border-b border-gray-50 last:border-0">
                  <div>
                    <p className="text-xs font-semibold text-gray-700">{fmtDate(r.recovery_date)}</p>
                    {r.note && <p className="text-[10px] text-gray-400">{r.note}</p>}
                  </div>
                  <span className="text-sm font-black text-green-700">+{formatBDT(r.amount)}</span>
                </div>
              ))}
              <div className="flex justify-between pt-1">
                <span className="text-xs text-gray-500">মোট রিকভার</span>
                <span className="text-sm font-black text-green-700">{formatBDT(cheque.recovered_total)}</span>
              </div>
            </div>
          </div>
        )}

        {/* Action buttons */}
        <div className="space-y-2">
          {isCashable && (
            <>
              <button onClick={() => openModal('cash')}
                className="w-full py-3.5 bg-green-700 text-white text-sm font-black rounded-2xl active:bg-green-800">
                💵 নগদ গ্রহণ — কালেকশন তৈরি করুন
              </button>
              <button onClick={() => openModal('bounce')}
                className="w-full py-3.5 bg-red-50 text-red-700 text-sm font-semibold rounded-2xl active:bg-red-100">
                ❌ বাউন্স হয়েছে
              </button>
              <button onClick={() => openModal('cancel')}
                className="w-full py-3.5 bg-gray-100 text-gray-600 text-sm font-semibold rounded-2xl active:bg-gray-200">
                বাতিল করুন
              </button>
            </>
          )}

          {cheque.status === 'bounced' && outstanding > 0 && (
            <button onClick={() => openModal('recover')}
              className="w-full py-3.5 bg-amber-600 text-white text-sm font-black rounded-2xl active:bg-amber-700">
              💰 নগদে আদায় করুন — {formatBDT(outstanding)} বাকি
            </button>
          )}

          {cheque.status === 'cleared' && isSuperAdmin && (
            <button onClick={() => openModal('reverse')}
              className="w-full py-3.5 bg-orange-50 text-orange-700 text-sm font-semibold rounded-2xl border border-orange-200">
              ⚠️ ক্যাশ রিভার্স করুন (Super Admin)
            </button>
          )}
        </div>

        {/* History */}
        {history.length > 0 && (
          <div className="bg-white rounded-2xl border border-gray-100 p-4">
            <p className="text-xs font-black text-gray-500 uppercase tracking-wide mb-3">ইতিহাস</p>
            <div className="space-y-2.5">
              {history.map(h => (
                <div key={h.id} className="flex gap-3 items-start">
                  <div className="w-1.5 h-1.5 mt-1.5 rounded-full bg-indigo-400 flex-shrink-0" />
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {h.from_status && h.from_status !== h.to_status && (
                        <>
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${STATUS_COLOR[h.from_status] ?? 'bg-gray-100 text-gray-500'}`}>
                            {STATUS_BN[h.from_status] ?? h.from_status}
                          </span>
                          <span className="text-[10px] text-gray-400">→</span>
                        </>
                      )}
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${STATUS_COLOR[h.to_status] ?? 'bg-gray-100 text-gray-500'}`}>
                        {STATUS_BN[h.to_status] ?? h.to_status}
                      </span>
                    </div>
                    {h.note && <p className="text-xs text-gray-500 mt-0.5">{h.note}</p>}
                    <p className="text-[10px] text-gray-400">{fmtTs(h.changed_at)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ── Action Modals ── */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={() => setModal(null)}>
          <div className="bg-white w-full max-w-md rounded-t-3xl p-6 pb-8 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="w-10 h-1 bg-gray-200 rounded-full mx-auto mb-5" />

            {actionError && (
              <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 mb-4 text-xs font-semibold text-red-700">
                ⚠️ {actionError}
              </div>
            )}

            {/* Mark as Cashed */}
            {modal === 'cash' && (
              <>
                <h2 className="text-base font-black text-gray-800 mb-1">নগদ গ্রহণ — কালেকশন তৈরি</h2>
                <p className="text-xs text-green-700 bg-green-50 rounded-xl px-3 py-2 mb-4">
                  এই অ্যাকশন দোকানের বকেয়া কমাবে এবং ক্যাশবুকে কালেকশন তৈরি করবে।
                </p>
                <div className="space-y-3 mb-5">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1.5">তারিখ <span className="text-red-500">*</span></label>
                    <input type="date" value={cashedDate} onChange={e => setCashedDate(e.target.value)}
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1.5">প্রাপ্ত পরিমাণ (৳) <span className="text-red-500">*</span></label>
                    <input type="number" value={cashedAmount} onChange={e => setCashedAmount(e.target.value)}
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1.5">পেমেন্ট অ্যাকাউন্ট <span className="text-red-500">*</span></label>
                    <select value={payAccountId} onChange={e => setPayAccountId(e.target.value)}
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm bg-white">
                      <option value="">— নির্বাচন করুন —</option>
                      {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1.5">ব্যাংক / রেফারেন্স (ঐচ্ছিক)</label>
                    <input value={bankRef} onChange={e => setBankRef(e.target.value)}
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1.5">নোট (ঐচ্ছিক)</label>
                    <input value={actionNote} onChange={e => setActionNote(e.target.value)}
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm" />
                  </div>
                </div>
                <button onClick={handleCash} disabled={saving}
                  className="w-full py-3.5 bg-green-700 text-white text-sm font-black rounded-2xl disabled:opacity-50">
                  {saving ? 'সংরক্ষণ হচ্ছে…' : '💵 কালেকশন তৈরি করুন'}
                </button>
              </>
            )}

            {/* Bounce */}
            {modal === 'bounce' && (
              <>
                <h2 className="text-base font-black text-gray-800 mb-4">বাউন্স রেকর্ড করুন</h2>
                <div className="space-y-3 mb-5">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1.5">কারণ</label>
                    <input value={bounceReason} onChange={e => setBounceReason(e.target.value)}
                      placeholder="যেমন: অপর্যাপ্ত ব্যালেন্স"
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm" />
                  </div>
                </div>
                <button onClick={handleBounce} disabled={saving}
                  className="w-full py-3.5 bg-red-600 text-white text-sm font-black rounded-2xl disabled:opacity-50">
                  {saving ? 'সংরক্ষণ হচ্ছে…' : '❌ বাউন্স রেকর্ড করুন'}
                </button>
              </>
            )}

            {/* Cancel */}
            {modal === 'cancel' && (
              <>
                <h2 className="text-base font-black text-gray-800 mb-4">চেক বাতিল করুন</h2>
                <div className="mb-5">
                  <label className="block text-xs font-bold text-gray-500 mb-1.5">কারণ</label>
                  <input value={actionNote} onChange={e => setActionNote(e.target.value)}
                    className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm" />
                </div>
                <button onClick={handleCancel} disabled={saving}
                  className="w-full py-3.5 bg-gray-700 text-white text-sm font-black rounded-2xl disabled:opacity-50">
                  {saving ? 'সংরক্ষণ হচ্ছে…' : 'বাতিল করুন'}
                </button>
              </>
            )}

            {/* Recover by Cash */}
            {modal === 'recover' && (
              <>
                <h2 className="text-base font-black text-gray-800 mb-1">নগদে আদায়</h2>
                <p className="text-xs text-amber-700 bg-amber-50 rounded-xl px-3 py-2 mb-4">
                  বাউন্স চেকের বিপরীতে নগদ কালেকশন রেকর্ড করুন। আংশিক আদায়ও করা যাবে।
                </p>
                <div className="space-y-3 mb-5">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1.5">তারিখ <span className="text-red-500">*</span></label>
                    <input type="date" value={recoverDate} onChange={e => setRecoverDate(e.target.value)}
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1.5">
                      পরিমাণ (৳) <span className="text-red-500">*</span>
                      <span className="ml-1 font-normal text-gray-400">বাকি: {formatBDT(outstanding)}</span>
                    </label>
                    <input type="number" value={recoverAmount} onChange={e => setRecoverAmount(e.target.value)}
                      max={outstanding}
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1.5">পেমেন্ট অ্যাকাউন্ট <span className="text-red-500">*</span></label>
                    <select value={recoverAccId} onChange={e => setRecoverAccId(e.target.value)}
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm bg-white">
                      <option value="">— নির্বাচন করুন —</option>
                      {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1.5">নোট (ঐচ্ছিক)</label>
                    <input value={recoverNote} onChange={e => setRecoverNote(e.target.value)}
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm" />
                  </div>
                </div>
                <button onClick={handleRecover} disabled={saving}
                  className="w-full py-3.5 bg-amber-600 text-white text-sm font-black rounded-2xl disabled:opacity-50">
                  {saving ? 'সংরক্ষণ হচ্ছে…' : '💰 আদায় রেকর্ড করুন'}
                </button>
              </>
            )}

            {/* Reverse (super_admin) */}
            {modal === 'reverse' && isSuperAdmin && (
              <>
                <h2 className="text-base font-black text-gray-800 mb-1">ক্যাশ রিভার্স</h2>
                <p className="text-xs text-orange-700 bg-orange-50 rounded-xl px-3 py-2 mb-4">
                  এই অ্যাকশন কালেকশন ট্র্যানজেকশন সফট-ডিলিট করবে এবং দোকানের বকেয়া পুনরুদ্ধার করবে।
                </p>
                <div className="mb-5">
                  <label className="block text-xs font-bold text-gray-500 mb-1.5">কারণ <span className="text-red-500">*</span></label>
                  <input value={actionNote} onChange={e => setActionNote(e.target.value)}
                    placeholder="রিভার্সের কারণ বিস্তারিত লিখুন"
                    className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm" />
                </div>
                <button onClick={handleReverse} disabled={saving || !actionNote}
                  className="w-full py-3.5 bg-orange-600 text-white text-sm font-black rounded-2xl disabled:opacity-50">
                  {saving ? 'সংরক্ষণ হচ্ছে…' : '⚠️ রিভার্স নিশ্চিত করুন'}
                </button>
              </>
            )}

            <button onClick={() => setModal(null)}
              className="mt-3 w-full py-3 bg-gray-100 text-gray-600 text-sm font-semibold rounded-2xl">
              বাতিল
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function DateRow({ label, value, warn, ok, note }:
  { label: string; value: string; warn?: boolean; ok?: boolean; note?: string }) {
  return (
    <div className="flex justify-between items-baseline">
      <span className="text-xs text-gray-500">{label}</span>
      <div className="text-right">
        <span className={`text-xs font-bold ${warn ? 'text-red-600' : ok ? 'text-green-700' : 'text-gray-800'}`}>{value}</span>
        {note && <span className="ml-1.5 text-[10px] text-red-500">{note}</span>}
      </div>
    </div>
  )
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-xs text-gray-500 flex-shrink-0">{label}</span>
      <span className="text-xs font-semibold text-gray-800 text-right">{value}</span>
    </div>
  )
}
