/**
 * PaymentPromises — Payment Promise Management
 * Records, tracks and manages shop payment promises.
 * Financial effect: NONE. Outstanding not changed by promises.
 */
import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'

function fmt(n: number) { return '৳' + Math.round(n).toLocaleString('en-IN') }
function todayDhaka() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }) }

const STATUS_BADGE: Record<string,string> = {
  pending:    'bg-yellow-100 text-yellow-700',
  fulfilled:  'bg-green-100 text-green-700',
  partial:    'bg-blue-100 text-blue-700',
  rescheduled:'bg-purple-100 text-purple-700',
  cancelled:  'bg-gray-100 text-gray-500',
}
const STATUS_LABEL: Record<string,string> = {
  pending:'অপেক্ষমান', fulfilled:'পূরণ হয়েছে', partial:'আংশিক',
  rescheduled:'পুনর্নির্ধারিত', cancelled:'বাতিল',
}
const METHOD_LABEL: Record<string,string> = {
  cash:'নগদ', cheque:'চেক', bank_transfer:'ব্যাংক',
  mobile_banking:'মোবাইল ব্যাংকিং', other:'অন্যান্য',
}

interface Promise_ {
  id: string; party_id: string; party_name: string
  promised_date: string; promised_amount: number
  payment_method: string | null; status: string
  fulfilled_amount: number; notes: string | null
  created_at: string
}

export default function PaymentPromises() {
  const navigate = useNavigate()
  useAuth()

  const [promises, setPromises] = useState<Promise_[]>([])
  const [loading,  setLoading]  = useState(true)
  const [tab, setTab] = useState<'pending'|'today'|'overdue'|'all'>('pending')
  const [search, setSearch] = useState('')

  useEffect(() => { load() }, [tab])

  async function load() {
    setLoading(true)
    const today = todayDhaka()
    let q = supabase
      .from('payment_promises')
      .select('id,party_id,promised_date,promised_amount,payment_method,status,fulfilled_amount,notes,created_at,party:parties(name)')
      .order('promised_date')

    if (tab === 'pending')  q = q.in('status', ['pending','partial'])
    if (tab === 'today')    q = q.eq('promised_date', today).in('status', ['pending','partial'])
    if (tab === 'overdue')  q = q.lt('promised_date', today).in('status', ['pending','partial'])

    const { data } = await q.limit(200)
    setPromises((data ?? []).map((p: any) => ({ ...p, party_name: p.party?.name ?? '—' })))
    setLoading(false)
  }

  async function updateStatus(id: string, status: string) {
    await supabase.from('payment_promises').update({ status, updated_at: new Date().toISOString() }).eq('id', id)
    load()
  }

  const today = todayDhaka()
  const filtered = promises.filter(p =>
    !search || p.party_name.toLowerCase().includes(search.toLowerCase())
  )

  const totalPending   = promises.filter(p => p.status === 'pending').reduce((s,p) => s + p.promised_amount, 0)
  const overdueCount   = promises.filter(p => p.promised_date < today && p.status === 'pending').length
  const todayCount     = promises.filter(p => p.promised_date === today && p.status === 'pending').length

  return (
    <MobileLayout>
    <div className="min-h-screen bg-gray-50 pb-24">
      {/* Header */}
      <div className="bg-gradient-to-r from-amber-600 to-orange-600 px-4 pt-10 pb-5 text-white">
        <button onClick={() => navigate(-1)} className="text-amber-200 text-sm mb-2">← পরিকল্পনায় ফিরুন</button>
        <h1 className="text-xl font-bold">🤝 পেমেন্ট প্রতিশ্রুতি</h1>
        <p className="text-amber-100 text-xs mt-0.5">দোকানিদের পেমেন্টের প্রতিশ্রুতি ট্র্যাকিং</p>
        <div className="mt-3 bg-amber-800/40 rounded-xl p-3 text-xs">
          ⚠️ প্রতিশ্রুতি রেকর্ড করলে বকেয়া পরিবর্তন হয় না। প্রকৃত পেমেন্ট পেলে ক্যাশবুকে এন্ট্রি করুন।
        </div>
        <div className="grid grid-cols-3 gap-2 mt-3 text-center">
          <div className="bg-white/15 rounded-xl py-2">
            <div className="text-lg font-bold">{promises.filter(p=>p.status==='pending').length}</div>
            <div className="text-xs text-amber-100">অপেক্ষমান</div>
          </div>
          <div className="bg-white/15 rounded-xl py-2">
            <div className="text-lg font-bold text-red-200">{overdueCount}</div>
            <div className="text-xs text-amber-100">বিলম্বিত</div>
          </div>
          <div className="bg-white/15 rounded-xl py-2">
            <div className="text-sm font-bold">{fmt(totalPending)}</div>
            <div className="text-xs text-amber-100">মোট</div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex bg-white border-b border-gray-200">
        {(['today','pending','overdue','all'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`flex-1 py-2.5 text-xs font-semibold transition ${tab===t ? 'text-amber-700 border-b-2 border-amber-600' : 'text-gray-500'}`}>
            {t==='today' ? `আজ (${todayCount})` : t==='pending' ? 'বাকি' : t==='overdue' ? `বিলম্বিত (${overdueCount})` : 'সব'}
          </button>
        ))}
      </div>

      <div className="px-4 pt-4 space-y-3">
        <input type="text" value={search} onChange={e => setSearch(e.target.value)}
          placeholder="দোকানের নাম খুঁজুন..."
          className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm" />

        {loading ? <div className="text-center py-16 text-gray-400">লোড হচ্ছে...</div>
        : filtered.length === 0 ? (
          <div className="text-center py-12 text-gray-400">
            <div className="text-4xl mb-3">🤝</div>
            <p className="text-sm">কোনো প্রতিশ্রুতি নেই</p>
          </div>
        ) : filtered.map(p => (
          <div key={p.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm text-gray-900">{p.party_name}</span>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_BADGE[p.status]}`}>
                    {STATUS_LABEL[p.status]}
                  </span>
                  {p.promised_date < today && p.status === 'pending' && (
                    <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded-full">বিলম্বিত</span>
                  )}
                </div>
                <p className="text-sm font-bold text-amber-700 mt-1">{fmt(p.promised_amount)}</p>
                <div className="flex gap-3 text-xs text-gray-500 mt-0.5">
                  <span>📅 {p.promised_date}</span>
                  {p.payment_method && <span>💳 {METHOD_LABEL[p.payment_method] ?? p.payment_method}</span>}
                </div>
                {p.notes && <p className="text-xs text-gray-400 mt-1 italic">{p.notes}</p>}
              </div>
              <div className="flex flex-col gap-1 flex-shrink-0">
                <button onClick={() => navigate(`/ledger/customer/${p.party_id}`)}
                  className="text-xs bg-blue-50 text-blue-700 px-2.5 py-1.5 rounded-lg">লেজার</button>
                <button onClick={() => navigate(`/entry/cashbook?type=customer_collection&party=${p.party_id}`)}
                  className="text-xs bg-green-50 text-green-700 px-2.5 py-1.5 rounded-lg">সংগ্রহ</button>
              </div>
            </div>
            {/* Quick status actions */}
            {p.status === 'pending' && (
              <div className="flex gap-2 mt-3 pt-3 border-t border-gray-50">
                <button onClick={() => updateStatus(p.id, 'fulfilled')}
                  className="flex-1 text-xs bg-green-100 text-green-700 py-1.5 rounded-lg font-medium">✅ পূরণ হয়েছে</button>
                <button onClick={() => updateStatus(p.id, 'rescheduled')}
                  className="flex-1 text-xs bg-purple-100 text-purple-700 py-1.5 rounded-lg font-medium">📅 পুনর্নির্ধারণ</button>
                <button onClick={() => updateStatus(p.id, 'cancelled')}
                  className="flex-1 text-xs bg-gray-100 text-gray-600 py-1.5 rounded-lg font-medium">বাতিল</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
    </MobileLayout>
  )
}
