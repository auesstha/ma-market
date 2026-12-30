import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'
import { useAuth } from '../../contexts/AuthContext'

interface PendingRow {
  id: string
  txn_no: string
  entry_date: string
  party_id: string
  party_name: string
  product_name: string | null
  product_code: string | null
  product_size: string | null
  entry_type: 'sale' | 'purchase'
  qty_kg: number
  created_by_name: string | null
  description: string | null
  newRate: string
  selected: boolean
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}
function fmtNum(n: number) {
  return n.toLocaleString('bn-BD', { maximumFractionDigits: 1 })
}

export default function PendingRatesAdmin() {
  const navigate = useNavigate()
  const { profile, isSuperAdmin, hasGrant } = useAuth()
  const canFinalize = isSuperAdmin || hasGrant('sales.finalize_rate')

  const [rows, setRows]       = useState<PendingRow[]>([])
  const [loading, setLoading] = useState(true)
  const [saving,  setSaving]  = useState(false)
  const [error,   setError]   = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [filterParty, setFilterParty] = useState('')
  const [filterType, setFilterType] = useState<'all' | 'sale' | 'purchase'>('all')

  const fetchRows = useCallback(async () => {
    setLoading(true); setError(null)
    const { data, error: err } = await supabase
      .from('transactions')
      .select(`
        id, txn_no, entry_date, entry_type, party_id,
        qty_in_kg, qty_out_kg, description,
        parties(name),
        products(name, code, size),
        created_by_profile:profiles!transactions_created_by_fkey(full_name)
      `)
      .in('entry_type', ['purchase', 'sale'])
      .eq('rate_status', 'pending')
      .eq('is_deleted', false)
      .order('entry_date', { ascending: true })
      .order('txn_no',     { ascending: true })

    if (err) { setError(err.message); setLoading(false); return }

    setRows(
      ((data ?? []) as unknown as {
        id: string; txn_no: string; entry_date: string
        entry_type: 'sale' | 'purchase'; party_id: string
        qty_in_kg: number; qty_out_kg: number; description: string | null
        parties: { name: string } | null
        products: { name: string; code: string; size: string | null } | null
        created_by_profile: { full_name: string | null } | null
      }[]).map(d => ({
        id:               d.id,
        txn_no:           d.txn_no,
        entry_date:       d.entry_date,
        entry_type:       d.entry_type,
        party_id:         d.party_id,
        party_name:       d.parties?.name ?? '—',
        product_name:     d.products?.name ?? null,
        product_code:     d.products?.code ?? null,
        product_size:     d.products?.size ?? null,
        qty_kg:           d.entry_type === 'sale' ? (d.qty_out_kg ?? 0) : (d.qty_in_kg ?? 0),
        created_by_name:  d.created_by_profile?.full_name ?? null,
        description:      d.description,
        newRate:          '',
        selected:         false,
      }))
    )
    setLoading(false)
  }, [])

  useEffect(() => { fetchRows() }, [fetchRows])

  function toggleRow(id: string) {
    if (!canFinalize) return
    setRows(r => r.map(row => row.id === id ? { ...row, selected: !row.selected } : row))
  }
  function updateRate(id: string, val: string) {
    setRows(r => r.map(row => row.id === id ? { ...row, newRate: val } : row))
  }
  function toggleAll() {
    if (!canFinalize) return
    const visible = filtered
    const allSelected = visible.every(r => r.selected)
    const ids = new Set(visible.map(r => r.id))
    setRows(r => r.map(row => ids.has(row.id) ? { ...row, selected: !allSelected } : row))
  }

  const filtered = rows.filter(r => {
    if (filterType !== 'all' && r.entry_type !== filterType) return false
    if (filterParty && !r.party_name.toLowerCase().includes(filterParty.toLowerCase())) return false
    return true
  })

  const selectedRows = rows.filter(r => r.selected)
  const readyToSave  = selectedRows.filter(r => r.newRate !== '' && !isNaN(Number(r.newRate)) && Number(r.newRate) > 0)

  async function handleFinalize() {
    if (readyToSave.length === 0 || !canFinalize) return
    setSaving(true); setError(null); setSuccess(null)

    for (const row of readyToSave) {
      const rate   = Number(row.newRate)
      const amount = row.qty_kg * rate
      const { error: upErr } = await supabase
        .from('transactions')
        .update({
          rate,
          amount_input: amount,
          rate_status:  'confirmed',
          updated_by:   profile?.id,
          updated_at:   new Date().toISOString(),
        })
        .eq('id', row.id)
      if (upErr) { setError(`${row.txn_no}: ${upErr.message}`); setSaving(false); return }
    }

    setSuccess(`${readyToSave.length}টি রেট সফলভাবে চূড়ান্ত করা হয়েছে`)
    setSaving(false)
    fetchRows()
  }

  const salesCount    = rows.filter(r => r.entry_type === 'sale').length
  const purchaseCount = rows.filter(r => r.entry_type === 'purchase').length
  const totalKg       = rows.reduce((s, r) => s + r.qty_kg, 0)

  return (
    <MobileLayout>

      {/* Header */}
      <div className="bg-amber-700 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-3">
          <button
            onClick={() => navigate(-1)}
            className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <p className="text-[10px] text-amber-200 uppercase tracking-widest font-semibold">অ্যাডমিন</p>
            <h1 className="text-lg font-extrabold">রেট নির্ধারণ করুন</h1>
          </div>
        </div>

        {/* Summary strip */}
        {!loading && (
          <div className="bg-white/15 rounded-xl px-4 py-2.5 grid grid-cols-3 gap-2 text-center">
            <div>
              <p className="text-[10px] text-amber-200">বিক্রয়</p>
              <p className="text-lg font-black">{salesCount}টি</p>
            </div>
            <div>
              <p className="text-[10px] text-amber-200">ক্রয়</p>
              <p className="text-lg font-black">{purchaseCount}টি</p>
            </div>
            <div>
              <p className="text-[10px] text-amber-200">মোট পরিমাণ</p>
              <p className="text-lg font-black">{fmtNum(totalKg)} কেজি</p>
            </div>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white border-b border-gray-100 px-4 py-2.5 space-y-2">
        <input
          type="text"
          placeholder="নাম দিয়ে খুঁজুন…"
          value={filterParty}
          onChange={e => setFilterParty(e.target.value)}
          className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
        />
        <div className="flex gap-2">
          {(['all', 'sale', 'purchase'] as const).map(t => (
            <button
              key={t}
              onClick={() => setFilterType(t)}
              className={`flex-1 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                filterType === t
                  ? 'bg-amber-700 text-white border-amber-700'
                  : 'bg-white text-gray-600 border-gray-200'
              }`}
            >
              {t === 'all' ? `সব (${rows.length})` : t === 'sale' ? `বিক্রয় (${salesCount})` : `ক্রয় (${purchaseCount})`}
            </button>
          ))}
        </div>
      </div>

      {/* Action bar */}
      {!loading && filtered.length > 0 && canFinalize && (
        <div className="bg-amber-50 border-b border-amber-100 px-4 py-2 flex items-center justify-between gap-3">
          <button onClick={toggleAll} className="text-xs text-amber-700 font-semibold underline">
            {filtered.every(r => r.selected) ? 'সব বাতিল করুন' : 'সব নির্বাচন করুন'}
          </button>
          {readyToSave.length > 0 && (
            <button
              onClick={handleFinalize}
              disabled={saving}
              className="bg-amber-700 text-white text-xs font-bold px-4 py-2 rounded-xl active:bg-amber-800 disabled:opacity-50"
            >
              {saving ? 'সংরক্ষণ হচ্ছে…' : `✓ ${readyToSave.length}টি রেট চূড়ান্ত করুন`}
            </button>
          )}
        </div>
      )}

      {!canFinalize && (
        <div className="mx-4 mt-3 bg-orange-50 border border-orange-200 rounded-xl px-4 py-3 text-xs text-orange-700">
          ⚠️ রেট চূড়ান্ত করার অনুমতি নেই। শুধুমাত্র দেখতে পারবেন।
        </div>
      )}

      {/* Success / error */}
      {success && (
        <div className="mx-4 mt-3 bg-green-50 border border-green-200 rounded-xl px-4 py-3 text-sm text-green-700 font-semibold">
          ✅ {success}
        </div>
      )}
      {error && (
        <div className="mx-4 mt-3 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700">
          ⚠️ {error}
        </div>
      )}

      {/* List */}
      <div className="px-4 py-3 space-y-2 pb-8">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-amber-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">✅</p>
            <p className="text-sm font-semibold text-gray-500">কোনো বাকি রেট নেই</p>
            <p className="text-xs mt-1">সব এন্ট্রির রেট চূড়ান্ত হয়েছে</p>
          </div>
        ) : filtered.map(row => (
          <div
            key={row.id}
            className={`bg-white rounded-2xl border shadow-sm overflow-hidden transition-all ${
              row.selected ? 'border-amber-400 ring-2 ring-amber-200' : 'border-gray-100'
            }`}
          >
            {/* Card header */}
            <div
              onClick={() => toggleRow(row.id)}
              className={`px-4 py-3 flex items-start gap-3 ${canFinalize ? 'cursor-pointer' : ''} ${row.selected ? 'bg-amber-50' : 'bg-gray-50'}`}
            >
              {canFinalize && (
                <div className={`w-5 h-5 rounded-md border-2 flex-shrink-0 mt-0.5 flex items-center justify-center ${
                  row.selected ? 'bg-amber-600 border-amber-600' : 'border-gray-300'
                }`}>
                  {row.selected && (
                    <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  )}
                </div>
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    row.entry_type === 'sale'
                      ? 'bg-blue-100 text-blue-700'
                      : 'bg-purple-100 text-purple-700'
                  }`}>
                    {row.entry_type === 'sale' ? 'বিক্রয়' : 'ক্রয়'}
                  </span>
                  {row.created_by_name && (
                    <span className="text-[10px] text-gray-400">এন্ট্রি: {row.created_by_name}</span>
                  )}
                </div>
                <p className="text-sm font-bold text-gray-800 truncate">{row.party_name}</p>
                {row.product_name && (
                  <p className="text-xs text-gray-500 truncate">
                    {row.product_name}
                    {row.product_size ? ` · সাইজ ${row.product_size}` : ''}
                    {row.product_code ? ` · ${row.product_code}` : ''}
                  </p>
                )}
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className="text-[10px] font-mono text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded-full">{row.txn_no}</span>
                  <span className="text-[10px] text-gray-400">{fmtDate(row.entry_date)}</span>
                  <span className="text-[10px] bg-amber-100 text-amber-700 font-bold px-1.5 py-0.5 rounded-full">রেট বাকি</span>
                </div>
              </div>
              <div className="text-right flex-shrink-0">
                <p className="text-sm font-black text-blue-800">{fmtNum(row.qty_kg)} কেজি</p>
              </div>
            </div>

            {/* Rate input */}
            {row.selected && canFinalize && (
              <div className="px-4 py-3 border-t border-amber-100 bg-white">
                <label className="block text-xs text-gray-500 mb-1.5 font-semibold">প্রতি কেজি রেট (৳)</label>
                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.newRate}
                    onChange={e => updateRate(row.id, e.target.value)}
                    placeholder="রেট লিখুন…"
                    className="flex-1 border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                    onClick={e => e.stopPropagation()}
                  />
                  {row.newRate && !isNaN(Number(row.newRate)) && Number(row.newRate) > 0 && (
                    <div className="text-right">
                      <p className="text-xs text-gray-400">মোট</p>
                      <p className="text-sm font-black text-green-700">{formatBDT(row.qty_kg * Number(row.newRate))}</p>
                    </div>
                  )}
                </div>
                {row.description && (
                  <p className="text-xs text-orange-600 mt-2 bg-orange-50 rounded-lg px-2 py-1">{row.description}</p>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </MobileLayout>
  )
}
