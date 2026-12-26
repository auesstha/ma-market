/**
 * ChequeReceive — record a cheque received from a shop.
 * Does NOT create any financial transaction (cheque ≠ money).
 * Collection is only created on fn_clear_cheque.
 */
import { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'

interface Party { id: string; name: string; phone: string | null }

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

const inputCls  = 'w-full border border-gray-200 rounded-xl px-4 py-3 text-sm bg-white focus:border-blue-400 focus:outline-none'
const labelCls  = 'block text-xs font-bold text-gray-500 mb-1.5'

export default function ChequeReceive() {
  const navigate      = useNavigate()
  const [params]      = useSearchParams()
  const { profile }   = useAuth()
  const online        = useOnline()
  const today         = todayDhaka()

  // ── Fields ────────────────────────────────────────────────────────────────
  const [partyId,       setPartyId]       = useState(params.get('customer') ?? '')
  const [chequeNo,      setChequeNo]      = useState('')
  const [bankName,      setBankName]      = useState('')
  const [branchName,    setBranchName]    = useState('')
  const [amount,        setAmount]        = useState('')
  const [receivedDate,  setReceivedDate]  = useState(today)
  const [chequeDate,    setChequeDate]    = useState('')
  const [invoiceRefs,   setInvoiceRefs]   = useState('')
  const [notes,         setNotes]         = useState('')

  // ── Lookup ────────────────────────────────────────────────────────────────
  const [parties,     setParties]     = useState<Party[]>([])
  const [partySearch, setPartySearch] = useState('')
  const [saving,      setSaving]      = useState(false)
  const [error,       setError]       = useState<string | null>(null)
  const [success,     setSuccess]     = useState(false)

  useEffect(() => {
    supabase.from('parties').select('id,name,phone').eq('type','customer').eq('status','active').order('name')
      .then(({ data }) => setParties((data ?? []) as Party[]))
  }, [])

  const filteredParties = partySearch
    ? parties.filter(p => p.name.toLowerCase().includes(partySearch.toLowerCase()) || (p.phone ?? '').includes(partySearch))
    : parties

  function validate() {
    if (!online) return 'ইন্টারনেট সংযোগ নেই'
    if (!partyId)     return 'দোকান নির্বাচন করুন'
    if (!chequeNo.trim()) return 'চেক নম্বর দিন'
    if (!bankName.trim()) return 'ব্যাংকের নাম দিন'
    if (!amount || parseFloat(amount) <= 0) return 'পরিমাণ সঠিকভাবে দিন'
    if (!receivedDate) return 'গ্রহণের তারিখ দিন'
    if (!chequeDate)   return 'চেকের তারিখ দিন'
    return null
  }

  async function handleSave() {
    const err = validate()
    if (err) { setError(err); return }
    if (!profile) return
    setSaving(true); setError(null)

    const { error: insertErr } = await supabase.from('cheques').insert({
      party_id:      partyId,
      cheque_no:     chequeNo.trim(),
      bank_name:     bankName.trim(),
      branch_name:   branchName.trim() || null,
      amount:        parseFloat(amount),
      received_date: receivedDate,
      cheque_date:   chequeDate,
      invoice_refs:  invoiceRefs.trim() || null,
      notes:         notes.trim() || null,
      status:        'received',
      created_by:    profile.id,
    })

    if (insertErr) { setError(insertErr.message); setSaving(false); return }

    setSuccess(true)
    setTimeout(() => navigate(partyId ? `/ledger/customer/${partyId}` : '/cheques'), 1400)
  }

  const partyName = parties.find(p => p.id === partyId)?.name ?? '—'

  return (
    <div className="min-h-screen bg-gray-50">

      {/* Header */}
      <div className="bg-gradient-to-br from-blue-800 to-blue-600 text-white px-4 pt-5 pb-5 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-1">
          <button onClick={() => navigate(-1)} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div>
            <p className="text-[10px] text-blue-200 uppercase tracking-widest">এন্ট্রি</p>
            <h1 className="text-lg font-extrabold">চেক গ্রহণ</h1>
          </div>
        </div>
        <p className="text-xs text-blue-300 mt-1 ml-12">চেক গ্রহণ ≠ নগদ প্রাপ্তি · ক্লিয়ারের পরে কালেকশন হবে</p>
      </div>

      {/* Success overlay */}
      {success && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/90">
          <div className="text-center">
            <div className="text-5xl mb-3">✅</div>
            <p className="text-xl font-black text-green-700">চেক রেকর্ড হয়েছে</p>
            <p className="text-sm text-gray-500 mt-1">{partyName}</p>
          </div>
        </div>
      )}

      <div className="px-4 pt-4 pb-10 space-y-4 max-w-lg mx-auto">

        {/* Error */}
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-2xl px-4 py-3 text-sm font-semibold text-red-700">
            ⚠️ {error}
          </div>
        )}

        {/* Customer section */}
        <div className="bg-white rounded-2xl border border-gray-100 p-4 space-y-3">
          <p className="text-xs font-black text-gray-500 uppercase tracking-wide">দোকান</p>
          <input type="search" placeholder="নাম বা নম্বর দিয়ে খুঁজুন…" value={partySearch}
            onChange={e => setPartySearch(e.target.value)} className={inputCls} />
          <select value={partyId} onChange={e => setPartyId(e.target.value)} className={inputCls}>
            <option value="">— দোকান নির্বাচন করুন —</option>
            {filteredParties.map(p => (
              <option key={p.id} value={p.id}>{p.name}{p.phone ? ` (${p.phone})` : ''}</option>
            ))}
          </select>
        </div>

        {/* Cheque details */}
        <div className="bg-white rounded-2xl border border-gray-100 p-4 space-y-3">
          <p className="text-xs font-black text-gray-500 uppercase tracking-wide">চেকের তথ্য</p>

          <div>
            <label className={labelCls}>চেক নম্বর <span className="text-red-500">*</span></label>
            <input value={chequeNo} onChange={e => setChequeNo(e.target.value)} placeholder="যেমন: 123456"
              className={inputCls} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>ব্যাংকের নাম <span className="text-red-500">*</span></label>
              <input value={bankName} onChange={e => setBankName(e.target.value)} placeholder="যেমন: Dutch Bangla"
                className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>শাখা (ঐচ্ছিক)</label>
              <input value={branchName} onChange={e => setBranchName(e.target.value)} placeholder="শাখার নাম"
                className={inputCls} />
            </div>
          </div>

          <div>
            <label className={labelCls}>পরিমাণ (৳) <span className="text-red-500">*</span></label>
            <input type="number" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0"
              className={inputCls} />
          </div>
        </div>

        {/* Dates */}
        <div className="bg-white rounded-2xl border border-gray-100 p-4 space-y-3">
          <p className="text-xs font-black text-gray-500 uppercase tracking-wide">তারিখ</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>গ্রহণের তারিখ <span className="text-red-500">*</span></label>
              <input type="date" value={receivedDate} onChange={e => setReceivedDate(e.target.value)}
                max={today} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>চেকের তারিখ <span className="text-red-500">*</span></label>
              <input type="date" value={chequeDate} onChange={e => setChequeDate(e.target.value)}
                className={inputCls} />
            </div>
          </div>
          {chequeDate && chequeDate < receivedDate && (
            <p className="text-[10px] text-orange-600 font-semibold">⚠️ চেকের তারিখ গ্রহণের আগে — নিশ্চিত করুন</p>
          )}
        </div>

        {/* Optional */}
        <div className="bg-white rounded-2xl border border-gray-100 p-4 space-y-3">
          <p className="text-xs font-black text-gray-500 uppercase tracking-wide">অতিরিক্ত (ঐচ্ছিক)</p>
          <div>
            <label className={labelCls}>চালান রেফারেন্স</label>
            <input value={invoiceRefs} onChange={e => setInvoiceRefs(e.target.value)}
              placeholder="যেমন: SALE-20261205-0001, SALE-20261210-0003"
              className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>নোট</label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
              placeholder="যেকোনো বিশেষ তথ্য…"
              className={inputCls + ' resize-none'} />
          </div>
        </div>

        {/* Disclaimer */}
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3">
          <p className="text-xs font-bold text-amber-700 mb-1">⚠️ গুরুত্বপূর্ণ</p>
          <ul className="text-xs text-amber-600 space-y-0.5 list-disc list-inside">
            <li>চেক গ্রহণ নগদ প্রাপ্তি নয়</li>
            <li>দোকানের বকেয়া এখনই পরিবর্তন হবে না</li>
            <li>ব্যাংক ক্লিয়ার হলে কালেকশন তৈরি হবে</li>
          </ul>
        </div>

        {/* Save button */}
        <button
          onClick={handleSave}
          disabled={saving || !online}
          className={`w-full py-4 rounded-2xl text-white text-sm font-black transition-opacity ${
            saving || !online ? 'opacity-50 bg-blue-700' : 'bg-blue-700 active:bg-blue-800'
          }`}
        >
          {saving ? 'সংরক্ষণ হচ্ছে…' : 'চেক রেকর্ড করুন'}
        </button>
      </div>
    </div>
  )
}
