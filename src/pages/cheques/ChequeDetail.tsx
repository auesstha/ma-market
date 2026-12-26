/**
 * ChequeDetail — view a cheque's full history and manage its status.
 * Key actions:
 *   received  → Record Deposit | Cancel
 *   deposited → Mark as Cleared | Mark as Bounced
 *   bounced   → Re-deposit (create new deposit record) | Record Replacement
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
}

interface HistoryRow {
  id: string
  from_status: string | null
  to_status: string
  note: string | null
  changed_at: string
}

interface PaymentAccount { id: string; name: string }

const STATUS_BN: Record<string, string> = {
  received:  'গৃহীত', deposited: 'জমা দেওয়া', cleared: 'ক্লিয়ার',
  bounced:   'বাউন্স', replaced: 'প্রতিস্থাপিত', cancelled: 'বাতিল', reversed: 'রিভার্স',
}
const STATUS_COLOR: Record<string, string> = {
  received:  'bg-blue-100 text-blue-700', deposited: 'bg-indigo-100 text-indigo-700',
  cleared:   'bg-green-100 text-green-700', bounced:   'bg-red-100 text-red-700',
  replaced:  'bg-gray-100 text-gray-600',  cancelled: 'bg-gray-100 text-gray-400',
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

type Modal = null | 'deposit' | 'clear' | 'bounce' | 'cancel' | 'reverse'

export default function ChequeDetail() {
  const navigate    = useNavigate()
  const { id }      = useParams<{ id: string }>()
  const { profile } = useAuth()
  const today       = todayDhaka()
  const isSuperAdmin = profile?.role === 'super_admin'

  const [cheque,   setCheque]   = useState<Cheque | null>(null)
  const [history,  setHistory]  = useState<HistoryRow[]>([])
  const [accounts, setAccounts] = useState<PaymentAccount[]>([])
  const [loading,  setLoading]  = useState(true)
  const [error,    setError]    = useState<string | null>(null)
  const [modal,    setModal]    = useState<Modal>(null)
  const [saving,   setSaving]   = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  // Modal form fields
  const [depositDate,    setDepositDate]    = useState(today)
  const [clearedDate,    setClearedDate]    = useState(today)
  const [clearedAmount,  setClearedAmount]  = useState('')
  const [payAccountId,   setPayAccountId]   = useState('')
  const [bankRef,        setBankRef]        = useState('')
  const [bounceReason,   setBounceReason]   = useState('')
  const [actionNote,     setActionNote]     = useState('')

  async function load() {
    if (!id) return
    setLoading(true); setError(null)
    const [{ data: cd, error: ce }, { data: hd, error: he }] = await Promise.all([
      supabase.from('v_cheques').select('*').eq('id', id).single(),
      supabase.from('cheque_history').select('id,from_status,to_status,note,changed_at').eq('cheque_id', id).order('changed_at'),
      supabase.from('payment_accounts').select('id,name').eq('status','active').order('name').then(({ data }) => setAccounts((data ?? []) as PaymentAccount[])),
    ])
    if (ce) { setError(ce.message); setLoading(false); return }
    if (he) { setError(he.message); setLoading(false); return }
    if (cd) setCheque(cd as Cheque)
    if (hd) setHistory(hd as HistoryRow[])
    if (cd) setClearedAmount(String(cd.amount))
    setLoading(false)
  }

  useEffect(() => { load() }, [id])

  async function handleDeposit() {
    if (!cheque || !profile) return
    setSaving(true); setActionError(null)
    const { error: e } = await supabase.from('cheques').update({
      deposit_date: depositDate,
      status:       'deposited',
      updated_by:   profile.id,
      updated_at:   new Date().toISOString(),
    }).eq('id', cheque.id)
    if (!e) await supabase.from('cheque_history').insert({
      cheque_id: cheque.id, from_status: cheque.status, to_status: 'deposited',
      note: `ব্যাংকে জমা: ${depositDate}${actionNote ? ' — ' + actionNote : ''}`, changed_by: profile.id,
    })
    setSaving(false)
    if (e) { setActionError(e.message); return }
    setModal(null); load()
  }

  async function handleClear() {
    if (!cheque || !profile) return
    if (!payAccountId) { setActionError('পেমেন্ট অ্যাকাউন্ট নির্বাচন করুন'); return }
    if (!clearedDate)  { setActionError('ক্লিয়ারের তারিখ দিন'); return }
    const amount = parseFloat(clearedAmount)
    if (!amount || amount <= 0) { setActionError('পরিমাণ সঠিকভাবে দিন'); return }
    setSaving(true); setActionError(null)

    const { error: e } = await supabase.rpc('fn_clear_cheque', {
      p_cheque_id:          cheque.id,
      p_cleared_date:       clearedDate,
      p_cleared_amount:     amount,
      p_payment_account_id: payAccountId,
      p_bank_ref:           bankRef || null,
      p_notes:              actionNote || null,
      p_performed_by:       profile.id,
    })
    setSaving(false)
    if (e) { setActionError(e.message); return }
    setModal(null); load()
  }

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

  async function handleReverse() {
    if (!cheque || !profile || !isSuperAdmin) return
    if (!cheque.collection_txn_id) return
    setSaving(true); setActionError(null)

    // Soft-delete the original collection transaction
    const { error: e1 } = await supabase.from('transactions').update({
      is_deleted: true, deleted_by: profile.id, deleted_at: new Date().toISOString(),
    }).eq('id', cheque.collection_txn_id)

    if (e1) { setActionError(e1.message); setSaving(false); return }

    // Update cheque status
    const { error: e2 } = await supabase.from('cheques').update({
      status: 'reversed', updated_by: profile.id, updated_at: new Date().toISOString(),
    }).eq('id', cheque.id)

    if (e2) { setActionError(e2.message); setSaving(false); return }

    await supabase.from('cheque_history').insert({
      cheque_id: cheque.id, from_status: 'cleared', to_status: 'reversed',
      note: `ক্লিয়ারেন্স রিভার্স — ${actionNote || 'ব্যাংক কর্তৃক'}`, changed_by: profile.id,
    })

    setSaving(false); setModal(null); load()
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
          {cheque.is_overdue && (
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
            {cheque.deposit_date && <DateRow label="ব্যাংকে জমা" value={fmtDate(cheque.deposit_date)} />}
            {cheque.cleared_date && <DateRow label="ক্লিয়ারের তারিখ" value={fmtDate(cheque.cleared_date)} ok />}
            {cheque.follow_up_date && <DateRow label="ফলো-আপ" value={fmtDate(cheque.follow_up_date)} />}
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

        {/* Action buttons */}
        <div className="space-y-2">
          {cheque.status === 'received' && (
            <>
              <button onClick={() => setModal('deposit')}
                className="w-full py-3.5 bg-indigo-700 text-white text-sm font-black rounded-2xl active:bg-indigo-800">
                🏦 ব্যাংকে জমা দেওয়া হয়েছে
              </button>
              <button onClick={() => setModal('cancel')}
                className="w-full py-3.5 bg-gray-100 text-gray-600 text-sm font-semibold rounded-2xl active:bg-gray-200">
                বাতিল করুন
              </button>
            </>
          )}

          {cheque.status === 'deposited' && (
            <>
              <button onClick={() => setModal('clear')}
                className="w-full py-3.5 bg-green-700 text-white text-sm font-black rounded-2xl active:bg-green-800">
                ✅ চেক ক্লিয়ার হয়েছে — কালেকশন তৈরি করুন
              </button>
              <button onClick={() => setModal('bounce')}
                className="w-full py-3.5 bg-red-50 text-red-700 text-sm font-semibold rounded-2xl active:bg-red-100">
                ❌ ব্যাংক থেকে ফেরত (বাউন্স)
              </button>
            </>
          )}

          {cheque.status === 'bounced' && (
            <button onClick={() => setModal('deposit')}
              className="w-full py-3.5 bg-indigo-700 text-white text-sm font-black rounded-2xl active:bg-indigo-800">
              🔄 আবার জমা দিন
            </button>
          )}

          {cheque.status === 'cleared' && isSuperAdmin && (
            <button onClick={() => setModal('reverse')}
              className="w-full py-3.5 bg-orange-50 text-orange-700 text-sm font-semibold rounded-2xl border border-orange-200">
              ⚠️ ক্লিয়ারেন্স রিভার্স করুন (Super Admin)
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
                      {h.from_status && <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${STATUS_COLOR[h.from_status] ?? 'bg-gray-100 text-gray-500'}`}>{STATUS_BN[h.from_status] ?? h.from_status}</span>}
                      {h.from_status && <span className="text-[10px] text-gray-400">→</span>}
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${STATUS_COLOR[h.to_status] ?? 'bg-gray-100 text-gray-500'}`}>{STATUS_BN[h.to_status] ?? h.to_status}</span>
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
          <div className="bg-white w-full max-w-md rounded-t-3xl p-6 pb-8" onClick={e => e.stopPropagation()}>
            <div className="w-10 h-1 bg-gray-200 rounded-full mx-auto mb-5" />

            {actionError && (
              <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 mb-4 text-xs font-semibold text-red-700">
                ⚠️ {actionError}
              </div>
            )}

            {/* Deposit modal */}
            {modal === 'deposit' && (
              <>
                <h2 className="text-base font-black text-gray-800 mb-4">ব্যাংকে জমা</h2>
                <div className="space-y-3 mb-5">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1.5">জমার তারিখ</label>
                    <input type="date" value={depositDate} onChange={e => setDepositDate(e.target.value)}
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1.5">নোট (ঐচ্ছিক)</label>
                    <input value={actionNote} onChange={e => setActionNote(e.target.value)}
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm" />
                  </div>
                </div>
                <button onClick={handleDeposit} disabled={saving}
                  className="w-full py-3.5 bg-indigo-700 text-white text-sm font-black rounded-2xl disabled:opacity-50">
                  {saving ? 'সংরক্ষণ হচ্ছে…' : 'জমা রেকর্ড করুন'}
                </button>
              </>
            )}

            {/* Clear modal */}
            {modal === 'clear' && (
              <>
                <h2 className="text-base font-black text-gray-800 mb-1">চেক ক্লিয়ার — কালেকশন তৈরি</h2>
                <p className="text-xs text-green-700 bg-green-50 rounded-xl px-3 py-2 mb-4">
                  এই অ্যাকশন দোকানের বকেয়া কমাবে এবং ক্যাশবুকে কালেকশন তৈরি করবে।
                </p>
                <div className="space-y-3 mb-5">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1.5">ক্লিয়ারের তারিখ <span className="text-red-500">*</span></label>
                    <input type="date" value={clearedDate} onChange={e => setClearedDate(e.target.value)}
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1.5">প্রাপ্ত পরিমাণ (৳) <span className="text-red-500">*</span></label>
                    <input type="number" value={clearedAmount} onChange={e => setClearedAmount(e.target.value)}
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
                    <label className="block text-xs font-bold text-gray-500 mb-1.5">ব্যাংক রেফারেন্স (ঐচ্ছিক)</label>
                    <input value={bankRef} onChange={e => setBankRef(e.target.value)}
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1.5">নোট (ঐচ্ছিক)</label>
                    <input value={actionNote} onChange={e => setActionNote(e.target.value)}
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm" />
                  </div>
                </div>
                <button onClick={handleClear} disabled={saving}
                  className="w-full py-3.5 bg-green-700 text-white text-sm font-black rounded-2xl disabled:opacity-50">
                  {saving ? 'সংরক্ষণ হচ্ছে…' : '✅ কালেকশন তৈরি করুন'}
                </button>
              </>
            )}

            {/* Bounce modal */}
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

            {/* Cancel modal */}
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

            {/* Reverse modal (super admin only) */}
            {modal === 'reverse' && isSuperAdmin && (
              <>
                <h2 className="text-base font-black text-gray-800 mb-1">ক্লিয়ারেন্স রিভার্স</h2>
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
