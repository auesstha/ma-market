/**
 * QuickCollectionModal
 * Lightweight collection entry launched from CustomerList, CustomerDetail, or Dashboard.
 * Creates a canonical customer_collection transaction via fn_quick_collection RPC.
 */
import { useState, useEffect } from 'react'
import { supabase } from '../../supabase'
import { formatBDT } from '../../utils/formatBDT'

interface PaymentAccount {
  id: string
  name: string
  type: string
}

interface Props {
  partyId: string
  partyName: string
  currentBalance: number          // positive = owes us, negative = advance
  onClose: () => void
  onSuccess: () => void
}

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

export default function QuickCollectionModal({ partyId, partyName, currentBalance, onClose, onSuccess }: Props) {
  const [accounts,    setAccounts]    = useState<PaymentAccount[]>([])
  const [accountId,   setAccountId]   = useState('')
  const [amount,      setAmount]      = useState(currentBalance > 0 ? String(Math.round(currentBalance)) : '')
  const [date,        setDate]        = useState(todayDhaka())
  const [reference,   setReference]   = useState('')
  const [description, setDescription] = useState('')
  const [saving,      setSaving]      = useState(false)
  const [error,       setError]       = useState<string | null>(null)

  // Load payment accounts once
  useEffect(() => {
    supabase
      .from('payment_accounts')
      .select('id,name,type')
      .eq('status', 'active')
      .order('type')
      .then(({ data }) => {
        const accs = (data ?? []) as PaymentAccount[]
        setAccounts(accs)
        // Default to first cash account
        const cash = accs.find(a => a.type === 'cash')
        if (cash) setAccountId(cash.id)
      })
  }, [])

  const parsedAmount = parseFloat(amount) || 0
  const resultingBalance = currentBalance - parsedAmount

  async function handleSave() {
    if (!accountId)       { setError('পেমেন্ট অ্যাকাউন্ট বেছে নিন'); return }
    if (parsedAmount <= 0) { setError('সঠিক পরিমাণ দিন'); return }
    if (!date)            { setError('তারিখ দিন'); return }

    setSaving(true)
    setError(null)

    const { error: rpcErr } = await supabase.rpc('fn_quick_collection', {
      p_party_id:           partyId,
      p_amount:             parsedAmount,
      p_collection_date:    date,
      p_payment_account_id: accountId,
      p_reference:          reference || null,
      p_description:        description || null,
    })

    setSaving(false)
    if (rpcErr) {
      setError(rpcErr.message)
      return
    }
    onSuccess()
  }

  const owes    = currentBalance > 0
  const advance = currentBalance < 0

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50"
         onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="w-full max-w-md bg-white rounded-t-3xl shadow-xl animate-slide-up">

        {/* Handle bar */}
        <div className="flex justify-center pt-3 pb-1">
          <div className="w-10 h-1 bg-gray-300 rounded-full" />
        </div>

        {/* Header */}
        <div className="px-5 pb-3 pt-1 border-b border-gray-100">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs text-gray-400 font-medium">দ্রুত আদায়</p>
              <p className="text-base font-black text-gray-800">{partyName}</p>
            </div>
            <button onClick={onClose} className="w-8 h-8 bg-gray-100 rounded-full flex items-center justify-center active:bg-gray-200">
              <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Current balance pill */}
          <div className={`mt-2 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold ${
            owes ? 'bg-blue-50 text-blue-700' : advance ? 'bg-orange-50 text-orange-700' : 'bg-gray-50 text-gray-500'
          }`}>
            <span>বর্তমান:</span>
            <span className="font-black">
              {currentBalance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(currentBalance))}
              {owes && ' পাওনা'}
              {advance && ' অগ্রিম'}
            </span>
          </div>
        </div>

        {/* Form */}
        <div className="px-5 py-4 space-y-4">

          {/* Amount */}
          <div>
            <label className="text-xs font-semibold text-gray-500 mb-1.5 block">পরিমাণ (৳)</label>
            <input
              type="number"
              inputMode="decimal"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              placeholder="0"
              className="w-full text-2xl font-black text-gray-800 bg-gray-50 border-2 border-gray-200 focus:border-green-500 rounded-2xl px-4 py-3 outline-none transition-colors"
              autoFocus
            />
            {/* Quick amount buttons */}
            {currentBalance > 0 && (
              <div className="flex gap-2 mt-2">
                {[1000, 2000, 5000, Math.round(currentBalance)].filter((v, i, a) => v > 0 && a.indexOf(v) === i).slice(0, 4).map(v => (
                  <button key={v}
                    onClick={() => setAmount(String(v))}
                    className={`flex-1 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                      parseFloat(amount) === v
                        ? 'bg-green-600 text-white'
                        : 'bg-gray-100 text-gray-600 active:bg-gray-200'
                    }`}>
                    {v === Math.round(currentBalance) ? 'সম্পূর্ণ' : formatBDT(v)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Account + Date row */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-gray-500 mb-1.5 block">অ্যাকাউন্ট</label>
              <select
                value={accountId}
                onChange={e => setAccountId(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-gray-50 focus:outline-none focus:border-green-400"
              >
                <option value="">বেছে নিন…</option>
                {accounts.map(a => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-500 mb-1.5 block">তারিখ</label>
              <input
                type="date"
                value={date}
                onChange={e => setDate(e.target.value)}
                max={todayDhaka()}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-gray-50 focus:outline-none focus:border-green-400"
              />
            </div>
          </div>

          {/* Reference */}
          <div>
            <label className="text-xs font-semibold text-gray-500 mb-1.5 block">রেফারেন্স <span className="text-gray-300">(ঐচ্ছিক)</span></label>
            <input
              type="text"
              value={reference}
              onChange={e => setReference(e.target.value)}
              placeholder="ইনভয়েস নং, রসিদ নং…"
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-gray-50 focus:outline-none focus:border-green-400"
            />
          </div>

          {/* Notes */}
          <div>
            <label className="text-xs font-semibold text-gray-500 mb-1.5 block">নোট <span className="text-gray-300">(ঐচ্ছিক)</span></label>
            <input
              type="text"
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="বিবরণ…"
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-gray-50 focus:outline-none focus:border-green-400"
            />
          </div>

          {/* Balance preview */}
          {parsedAmount > 0 && (
            <div className={`rounded-2xl p-3 text-xs ${
              resultingBalance > 0 ? 'bg-blue-50' : resultingBalance < 0 ? 'bg-orange-50' : 'bg-green-50'
            }`}>
              <div className="flex justify-between items-center">
                <span className="text-gray-500">আদায়ের পরে</span>
                <span className={`text-sm font-black ${
                  resultingBalance > 0 ? 'text-blue-700'
                    : resultingBalance < 0 ? 'text-orange-600'
                    : 'text-green-700'
                }`}>
                  {resultingBalance === 0
                    ? '✓ পরিশোধিত'
                    : resultingBalance > 0
                      ? `${formatBDT(resultingBalance)} পাওনা`
                      : `${formatBDT(Math.abs(resultingBalance))} অগ্রিম`
                  }
                </span>
              </div>
            </div>
          )}

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-xs text-red-600">
              {error}
            </div>
          )}
        </div>

        {/* Save button */}
        <div className="px-5 pb-8 pt-2">
          <button
            onClick={handleSave}
            disabled={saving || parsedAmount <= 0 || !accountId}
            className="w-full py-4 bg-green-600 text-white text-sm font-black rounded-2xl active:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
          >
            {saving ? (
              <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <>
                <span>✓</span>
                <span>{formatBDT(parsedAmount)} আদায় নিশ্চিত করুন</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
