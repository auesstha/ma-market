/**
 * PendingRatesList — Enhanced with v_pending_rate_lines view.
 * Shows all pending-rate sale lines grouped by invoice.
 * Allows rate finalization via fn_finalize_sale_line_rate RPC (admin/super_admin).
 * Falls back to v_pending_rates for compatibility with older migrations.
 */
import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

// ── Types ─────────────────────────────────────────────────────────────────────

interface PendingLine {
  id:                    string
  txn_no:                string
  sale_group_id:         string | null
  entry_date:            string
  party_id:              string
  party_name:            string | null
  party_phone:           string | null
  product_id:            string | null
  product_name:          string | null
  product_code:          string | null
  product_category:      string | null
  wire_size:             string | null
  qty_out_kg:            number
  estimated_rate:        number | null
  invoice_ref:           string | null
  days_pending:          number
  sibling_pending_count: number
  product_default_rate:  number
  last_shop_rate:        number | null
  // from v_pending_rates fallback
  qty_in_kg?:            number
  reference?:            string
}

const CAT_BN: Record<string, string> = {
  hot_dip: 'HOT DIP GI',
  electro: 'ELECTRO',
  ms_wire: 'MS WIRE',
  special: 'SPECIAL',
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function PendingRatesList() {
  const navigate     = useNavigate()
  const { profile }  = useAuth()
  const isAdmin      = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [rows,    setRows]    = useState<PendingLine[]>([])
  const [loading, setLoading] = useState(true)
  const [useNewView, setUseNewView] = useState(true)

  // ── Inline finalization state ─────────────────────────────────────────────
  const [editingId,  setEditingId]  = useState<string | null>(null)
  const [rateInput,  setRateInput]  = useState('')
  const [saving,     setSaving]     = useState(false)
  const [saveError,  setSaveError]  = useState<string | null>(null)

  // ── Filters ───────────────────────────────────────────────────────────────
  const [shopFilter, setShopFilter] = useState('')
  const [catFilter,  setCatFilter]  = useState('')

  const fetchData = useCallback(async () => {
    setLoading(true)

    if (useNewView) {
      const { data, error } = await supabase
        .from('v_pending_rate_lines')
        .select('*')
        .order('entry_date', { ascending: true })
        .order('party_name', { ascending: true })

      if (!error && data) {
        setRows(data as PendingLine[])
        setLoading(false)
        return
      }
      // Fallback: v_pending_rate_lines not yet deployed
      setUseNewView(false)
    }

    // Fallback to v_pending_rates (pre-008 migration)
    const { data: fallback } = await supabase
      .from('v_pending_rates')
      .select('*')
      .order('entry_date', { ascending: true })
    setRows(((fallback ?? []) as Record<string, unknown>[]).map(r => ({
      id:                    r.id as string,
      txn_no:                r.txn_no as string,
      sale_group_id:         null,
      entry_date:            r.entry_date as string,
      party_id:              '',
      party_name:            r.party_name as string | null,
      party_phone:           null,
      product_id:            null,
      product_name:          r.product_name as string | null,
      product_code:          r.product_code as string | null,
      product_category:      null,
      wire_size:             null,
      qty_out_kg:            Number(r.qty_out_kg ?? r.qty_in_kg ?? 0),
      estimated_rate:        null,
      invoice_ref:           r.reference as string | null,
      days_pending:          Number(r.days_pending ?? 0),
      sibling_pending_count: 0,
      product_default_rate:  0,
      last_shop_rate:        null,
    })))
    setLoading(false)
  }, [useNewView])

  useEffect(() => { fetchData() }, [fetchData])

  // ── Finalize rate ─────────────────────────────────────────────────────────
  async function handleFinalize(row: PendingLine) {
    const rateVal = parseFloat(rateInput)
    if (!rateVal || rateVal <= 0) { setSaveError('সঠিক রেট দিন'); return }
    setSaving(true)
    setSaveError(null)

    try {
      if (useNewView) {
        // Use atomic RPC with idempotency
        const { error: rpcErr } = await supabase.rpc('fn_finalize_sale_line_rate', {
          p_txn_id: row.id,
          p_rate:   rateVal,
          p_reason: `Manual finalization by ${profile?.full_name ?? profile?.email}`,
        })
        if (rpcErr) throw rpcErr
      } else {
        // Fallback: direct update
        const { error: updErr } = await supabase
          .from('transactions')
          .update({ rate: rateVal, rate_status: 'confirmed', updated_by: profile!.id, updated_at: new Date().toISOString() })
          .eq('id', row.id)
        if (updErr) throw updErr
        await supabase.from('audit_log').insert({
          performed_by: profile!.id,
          action: 'confirm_rate',
          target_table: 'transactions',
          target_id: row.id,
          old_value: { rate: null, rate_status: 'pending' },
          new_value: { rate: rateVal, rate_status: 'confirmed' },
        })
      }
      setEditingId(null)
      setRateInput('')
      fetchData()
    } catch (e: unknown) {
      setSaveError(e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ হয়েছে')
    } finally {
      setSaving(false)
    }
  }

  // ── Filtering ─────────────────────────────────────────────────────────────
  const filtered = rows.filter(r => {
    if (shopFilter && !(r.party_name ?? '').toLowerCase().includes(shopFilter.toLowerCase())) return false
    if (catFilter && r.product_category !== catFilter) return false
    return true
  })

  // ── Group by invoice ref ──────────────────────────────────────────────────
  const groups: Record<string, PendingLine[]> = {}
  for (const r of filtered) {
    const key = r.invoice_ref ?? r.txn_no
    if (!groups[key]) groups[key] = []
    groups[key].push(r)
  }

  const totalQty        = filtered.reduce((s, r) => s + Number(r.qty_out_kg ?? 0), 0)
  const uniqueShops     = new Set(filtered.map(r => r.party_id)).size
  const uniqueInvoices  = Object.keys(groups).length
  const categories      = [...new Set(rows.map(r => r.product_category).filter(Boolean))]

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-orange-700 text-white px-4 py-4 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate('/dashboard')} className="text-orange-200 active:text-white">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-bold">রেট বাকি</h1>
            <p className="text-xs text-orange-200">Rate Pending</p>
          </div>
          {!loading && rows.length > 0 && (
            <span className="bg-white text-orange-700 text-xs font-bold px-2.5 py-1 rounded-full">{rows.length}</span>
          )}
        </div>

        {/* Summary strip */}
        {!loading && rows.length > 0 && (
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white/15 rounded-xl px-3 py-2 text-xs">
              <p className="text-orange-200 mb-0.5">ইনভয়েস</p>
              <p className="font-black">{uniqueInvoices}টি</p>
            </div>
            <div className="bg-white/15 rounded-xl px-3 py-2 text-xs">
              <p className="text-orange-200 mb-0.5">দোকান</p>
              <p className="font-black">{uniqueShops}টি</p>
            </div>
            <div className="bg-white/15 rounded-xl px-3 py-2 text-xs">
              <p className="text-orange-200 mb-0.5">পরিমাণ</p>
              <p className="font-black">{totalQty.toLocaleString()} KG</p>
            </div>
          </div>
        )}
      </div>

      {/* Filters */}
      {rows.length > 0 && (
        <div className="bg-white border-b border-gray-100 px-4 py-2 space-y-2">
          <input type="search" placeholder="দোকানের নাম…" value={shopFilter}
            onChange={e => setShopFilter(e.target.value)}
            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-orange-400" />
          {categories.length > 1 && (
            <div className="flex gap-1 overflow-x-auto no-scrollbar">
              <button onClick={() => setCatFilter('')}
                className={`flex-shrink-0 px-3 py-1 rounded-full text-xs font-semibold ${!catFilter ? 'bg-orange-700 text-white' : 'bg-gray-100 text-gray-500'}`}>
                সব
              </button>
              {categories.map(c => (
                <button key={c!} onClick={() => setCatFilter(c!)}
                  className={`flex-shrink-0 px-3 py-1 rounded-full text-xs font-semibold ${catFilter === c ? 'bg-orange-700 text-white' : 'bg-gray-100 text-gray-500'}`}>
                  {CAT_BN[c!] ?? c}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* List */}
      <div className="px-4 py-3 space-y-4 pb-8">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-orange-700 border-t-transparent rounded-full animate-spin"/>
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            {rows.length === 0 ? (
              <>
                <p className="text-4xl mb-3">✅</p>
                <p className="text-sm font-medium text-green-600">সব রেট নিশ্চিত</p>
                <p className="text-xs mt-1">কোনো পেন্ডিং রেট নেই</p>
              </>
            ) : (
              <>
                <p className="text-4xl mb-3">🔍</p>
                <p className="text-sm">কোনো ফলাফল নেই</p>
              </>
            )}
          </div>
        ) : (
          Object.entries(groups).map(([invoiceRef, invoiceRows]) => (
            <div key={invoiceRef} className="bg-white rounded-2xl border border-orange-200 shadow-sm overflow-hidden">
              {/* Invoice header */}
              <div className="bg-orange-50 px-4 py-2.5 border-b border-orange-100 flex items-center justify-between">
                <div>
                  <p className="text-xs font-black text-orange-800">{invoiceRef}</p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {invoiceRows[0].party_name}
                    {invoiceRows[0].party_phone && ` · ${invoiceRows[0].party_phone}`}
                    {' · '}{formatDate(invoiceRows[0].entry_date)}
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-xs bg-orange-100 text-orange-700 font-bold px-2 py-0.5 rounded-full">
                    {invoiceRows.length}টি রেট বাকি
                  </span>
                  {invoiceRows[0].days_pending > 0 && (
                    <p className={`text-[10px] mt-0.5 font-semibold ${invoiceRows[0].days_pending > 7 ? 'text-red-500' : 'text-orange-500'}`}>
                      {invoiceRows[0].days_pending} দিন হয়েছে
                    </p>
                  )}
                </div>
              </div>

              {/* Lines */}
              {invoiceRows.map((row, i) => (
                <div key={row.id} className={i > 0 ? 'border-t border-gray-50' : ''}>
                  <div className="px-4 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm font-bold text-gray-800">
                            {row.product_name ?? `${row.product_code ?? row.txn_no}`}
                          </p>
                          {row.product_category && (
                            <span className="text-[10px] bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded-full font-semibold">
                              {CAT_BN[row.product_category] ?? row.product_category}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gray-500 mt-0.5">
                          {Number(row.qty_out_kg).toLocaleString()} KG
                          {row.estimated_rate && ` · আনু. ৳${row.estimated_rate}`}
                        </p>
                        {/* Rate suggestions */}
                        {isAdmin && !editingId && (
                          <div className="flex gap-2 mt-1.5 flex-wrap">
                            {row.last_shop_rate && (
                              <button onClick={() => { setEditingId(row.id); setRateInput(String(row.last_shop_rate)); setSaveError(null) }}
                                className="text-[10px] bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full font-semibold active:bg-blue-100">
                                শেষ রেট: ৳{row.last_shop_rate}
                              </button>
                            )}
                            {row.product_default_rate > 0 && (
                              <button onClick={() => { setEditingId(row.id); setRateInput(String(row.product_default_rate)); setSaveError(null) }}
                                className="text-[10px] bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full font-semibold active:bg-gray-200">
                                ডিফল্ট: ৳{row.product_default_rate}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                      {/* Confirm button */}
                      {isAdmin && editingId !== row.id && (
                        <button onClick={() => { setEditingId(row.id); setRateInput(row.last_shop_rate ? String(row.last_shop_rate) : ''); setSaveError(null) }}
                          className="flex-shrink-0 bg-orange-100 text-orange-700 text-xs font-bold px-3 py-1.5 rounded-xl active:bg-orange-200">
                          রেট দিন
                        </button>
                      )}
                      {!isAdmin && (
                        <span className="text-xs bg-gray-100 text-gray-400 px-2 py-1 rounded-xl">অ্যাডমিন প্রয়োজন</span>
                      )}
                    </div>

                    {/* Inline rate entry */}
                    {editingId === row.id && (
                      <div className="mt-3 bg-orange-50 rounded-xl p-3">
                        <div className="flex items-center gap-2 mb-1.5">
                          <p className="text-xs font-bold text-orange-800">রেট নিশ্চিত করুন (৳/KG)</p>
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="number"
                            inputMode="decimal"
                            value={rateInput}
                            onChange={e => setRateInput(e.target.value)}
                            placeholder="রেট লিখুন…"
                            autoFocus
                            className="flex-1 border-2 border-orange-300 rounded-xl px-3 py-2 text-sm font-black focus:outline-none focus:border-orange-500 bg-white"
                          />
                          <button onClick={() => handleFinalize(row)}
                            disabled={saving}
                            className="bg-orange-700 text-white text-xs font-black px-4 rounded-xl active:bg-orange-800 disabled:opacity-50">
                            {saving ? '…' : '✓ নিশ্চিত'}
                          </button>
                          <button onClick={() => { setEditingId(null); setSaveError(null) }}
                            className="bg-gray-100 text-gray-500 text-xs font-semibold px-3 rounded-xl">
                            বাতিল
                          </button>
                        </div>
                        {rateInput && parseFloat(rateInput) > 0 && (
                          <p className="text-xs text-orange-700 mt-1.5 font-semibold">
                            = {formatBDT(Number(row.qty_out_kg) * parseFloat(rateInput))}
                          </p>
                        )}
                        {saveError && (
                          <p className="text-xs text-red-600 mt-1.5">{saveError}</p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ))
        )}
      </div>
    </MobileLayout>
  )
}
