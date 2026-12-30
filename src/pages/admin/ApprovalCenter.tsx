import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { formatBDT } from '../../utils/formatBDT'

interface PendingTxn {
  id: string
  entry_type: string
  amount_input: number | null
  qty_in_kg: number | null
  qty_out_kg: number | null
  rate: number | null
  discount: number | null
  rate_status: string | null
  reference: string | null
  description: string | null
  entry_date: string
  created_by: string
  submitted_at: string | null
  creator_name: string | null
  creator_email: string | null
  party_name: string | null
  product_name: string | null
  product_size: string | null
  bundle_count: number | null
}

const ENTRY_TYPE_BN: Record<string, string> = {
  sale: 'বিক্রয়',
  purchase: 'ক্রয়',
  customer_collection: 'গ্রাহক আদায়',
  customer_advance: 'গ্রাহক অগ্রিম',
  purchase_payment: 'ক্রয় পরিশোধ',
  supplier_advance: 'সাপ্লায়ার অগ্রিম',
  expense: 'খরচ',
  maintenance_expense: 'রক্ষণাবেক্ষণ খরচ',
  wage_payment: 'মজুরি প্রদান',
  worker_advance: 'শ্রমিক অগ্রিম',
  worker_bonus: 'শ্রমিক বোনাস',
  worker_donation: 'শ্রমিক অনুদান',
  worker_advance_adjustment: 'শ্রমিক অগ্রিম সমন্বয়',
  outside_labour_payment: 'বাইরের শ্রম পরিশোধ',
  outside_labour_advance: 'বাইরের শ্রম অগ্রিম',
  job_work_payment: 'জব ওয়ার্ক পরিশোধ',
  job_work_issue: 'জব ওয়ার্ক ইস্যু',
  job_work_return: 'জব ওয়ার্ক ফেরত',
  material_issue: 'কাঁচামাল ইস্যু',
  loan_received: 'ঋণ গ্রহণ',
  loan_installment: 'ঋণ কিস্তি',
  sales_return: 'বিক্রয় ফেরত',
  sales_discount: 'বিক্রয় ছাড়',
  purchase_discount: 'ক্রয় ছাড়',
  other_receipt: 'অন্যান্য রশিদ',
  other_income: 'অন্যান্য আয়',
  other_payment: 'অন্যান্য পরিশোধ',
  other_expense: 'অন্যান্য খরচ',
  opening_balance: 'প্রারম্ভিক ব্যালেন্স',
}

function formatDate(dateStr: string): string {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return dateStr
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  return `${dd}/${mm}/${yyyy}`
}

function computeAmount(txn: PendingTxn): number {
  if (txn.amount_input != null) return txn.amount_input
  const qty = (txn.qty_in_kg ?? 0) + (txn.qty_out_kg ?? 0)
  if (qty && txn.rate) return qty * txn.rate
  return 0
}

export default function ApprovalCenter() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [txns, setTxns] = useState<PendingTxn[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null)

  async function fetchPending() {
    setLoading(true)
    setError(null)
    try {
      // Query without transaction_approvals join (table may not exist yet)
      const { data, error: err } = await supabase
        .from('transactions')
        .select(`
          id,
          entry_type,
          amount_input,
          qty_in_kg,
          qty_out_kg,
          rate,
          discount,
          rate_status,
          bundle_count,
          reference,
          description,
          entry_date,
          created_at,
          created_by,
          profiles!transactions_created_by_fkey (full_name, email),
          parties (name),
          products (name, size)
        `)
        .eq('status', 'pending_approval')
        .eq('is_deleted', false)
        .order('created_at', { ascending: false })

      if (err) throw err

      const mapped: PendingTxn[] = (data ?? []).map((row: any) => ({
        id: row.id,
        entry_type: row.entry_type,
        amount_input: row.amount_input,
        qty_in_kg: row.qty_in_kg,
        qty_out_kg: row.qty_out_kg,
        rate: row.rate,
        discount: row.discount ?? null,
        rate_status: row.rate_status ?? null,
        reference: row.reference ?? null,
        description: row.description ?? null,
        entry_date: row.entry_date,
        created_by: row.created_by,
        submitted_at: row.created_at ?? null,
        creator_name: row.profiles?.full_name ?? null,
        creator_email: row.profiles?.email ?? null,
        party_name: row.parties?.name ?? null,
        product_name: row.products?.name ?? null,
        product_size: row.products?.size ?? null,
        bundle_count: row.bundle_count ?? null,
      }))

      setTxns(mapped)
    } catch (err) {
      const msg = err instanceof Error ? err.message
        : (typeof err === 'object' && err !== null && 'message' in err)
          ? String((err as { message: unknown }).message)
          : JSON.stringify(err)
      // If status column missing, migrations haven't been run yet
      if (msg.includes('status') || msg.includes('column') || msg.includes('relation')) {
        setError('ডেটাবেজ মাইগ্রেশন এখনও চালানো হয়নি। Supabase SQL Editor-এ 016–023 মাইগ্রেশন ফাইলগুলো চালান।')
      } else {
        setError('লোড করতে সমস্যা হয়েছে: ' + msg)
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchPending()

    // Realtime subscription
    const channel = supabase
      .channel('pending-approvals')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'transactions',
        filter: 'status=eq.pending_approval',
      }, () => {
        fetchPending()
      })
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [])

  function showToast(msg: string, type: 'success' | 'error') {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 3000)
  }

  async function handleApprove(id: string) {
    setActionLoading(id + '_approve')
    try {
      const { error: err } = await supabase.rpc('approve_transaction', { p_txn_id: id })
      if (err) throw err
      setTxns(prev => prev.filter(t => t.id !== id))
      showToast('লেনদেন অনুমোদিত হয়েছে ✓', 'success')
    } catch (err) {
      showToast('অনুমোদন করতে সমস্যা: ' + (err instanceof Error ? err.message : (typeof err === 'object' && err !== null && 'message' in err) ? String((err as {message:unknown}).message) : JSON.stringify(err)), 'error')
    } finally {
      setActionLoading(null)
    }
  }

  async function handleReject(id: string) {
    setActionLoading(id + '_reject')
    try {
      const { error: err } = await supabase.rpc('reject_transaction', {
        p_txn_id: id,
        p_note: 'বাতিল',
      })
      if (err) throw err
      setTxns(prev => prev.filter(t => t.id !== id))
      showToast('লেনদেন বাতিল করা হয়েছে', 'success')
    } catch (err) {
      showToast('বাতিল করতে সমস্যা: ' + (err instanceof Error ? err.message : (typeof err === 'object' && err !== null && 'message' in err) ? String((err as {message:unknown}).message) : JSON.stringify(err)), 'error')
    } finally {
      setActionLoading(null)
    }
  }

  async function handleReturn(id: string) {
    const reason = window.prompt('সংশোধনের কারণ লিখুন (ঐচ্ছিক):') ?? 'সংশোধনের জন্য ফেরত'
    setActionLoading(id + '_return')
    try {
      const { error: err } = await supabase.rpc('return_for_correction', {
        p_txn_id: id,
        p_note: reason,
      })
      if (err) throw err
      setTxns(prev => prev.filter(t => t.id !== id))
      showToast('সংশোধনের জন্য ফেরত পাঠানো হয়েছে', 'success')
    } catch (err) {
      showToast('সমস্যা হয়েছে: ' + (err instanceof Error ? err.message : (typeof err === 'object' && err !== null && 'message' in err) ? String((err as {message:unknown}).message) : JSON.stringify(err)), 'error')
    } finally {
      setActionLoading(null)
    }
  }

  const isLoading = (id: string, action: string) => actionLoading === id + '_' + action

  // Admin and Super Admin only
  if (profile?.role !== 'super_admin' && profile?.role !== 'admin') {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center px-6">
        <div className="text-center">
          <p className="text-4xl mb-3">🔒</p>
          <p className="text-gray-500 text-sm">এই পৃষ্ঠায় প্রবেশের অনুমতি নেই</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Header */}
      <div className="bg-gradient-to-r from-green-600 to-green-500 px-4 pt-10 pb-4 flex-shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/admin/users')}
            className="text-white/80 hover:text-white p-1 -ml-1"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div>
            <h1 className="text-lg font-bold text-white">অনুমোদন কেন্দ্র</h1>
            {!loading && (
              <p className="text-xs text-green-100 mt-0.5">
                {txns.length} টি লেনদেন অপেক্ষায়
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <div className="w-7 h-7 border-3 border-green-600 border-t-transparent rounded-full animate-spin" />
            <span className="ml-3 text-sm text-gray-500">লোড হচ্ছে...</span>
          </div>
        ) : error ? (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>
        ) : txns.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mb-4">
              <svg className="w-8 h-8 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <p className="text-base font-semibold text-gray-700">কোনো অনুমোদনের অপেক্ষায় লেনদেন নেই</p>
            <p className="text-sm text-gray-400 mt-1">সব লেনদেন প্রক্রিয়া করা হয়েছে</p>
          </div>
        ) : (
          <div className="space-y-3">
            {txns.map(txn => {
              const qty = (txn.qty_out_kg ?? 0) > 0 ? txn.qty_out_kg : (txn.qty_in_kg ?? 0) > 0 ? txn.qty_in_kg : null
              const amount = computeAmount(txn)
              const typeBn = ENTRY_TYPE_BN[txn.entry_type] ?? txn.entry_type
              const creatorDisplay = txn.creator_name ?? txn.creator_email ?? 'অজানা'
              const submittedDate = txn.submitted_at ? formatDate(txn.submitted_at) : formatDate(txn.entry_date)
              const approvingThis = isLoading(txn.id, 'approve')
              const rejectingThis = isLoading(txn.id, 'reject')
              const isPending = txn.rate_status === 'pending'

              return (
                <div key={txn.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">

                  {/* ── Header strip ── */}
                  <div className="bg-amber-50 border-b border-amber-100 px-4 py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full whitespace-nowrap">{typeBn}</span>
                      {txn.reference && (
                        <span className="text-xs font-mono text-gray-600 truncate">{txn.reference}</span>
                      )}
                    </div>
                    <span className="text-xs text-gray-500 whitespace-nowrap flex-shrink-0">{submittedDate}</span>
                  </div>

                  <div className="px-4 py-3 space-y-2.5">
                    {/* Party */}
                    {txn.party_name && (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-gray-400 w-16 flex-shrink-0">দোকান</span>
                        <span className="text-sm font-bold text-gray-900">{txn.party_name}</span>
                      </div>
                    )}

                    {/* Product */}
                    {txn.product_name && (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-gray-400 w-16 flex-shrink-0">পণ্য</span>
                        <span className="text-sm font-semibold text-gray-800">
                          {txn.product_name}
                          {txn.product_size && <span className="text-gray-500 font-normal"> ({txn.product_size})</span>}
                        </span>
                      </div>
                    )}

                    {/* Qty + Rate + Amount row */}
                    <div className="grid grid-cols-3 gap-2 bg-gray-50 rounded-xl px-3 py-2.5">
                      <div className="text-center">
                        <p className="text-[10px] text-gray-400 mb-0.5">পরিমাণ (কেজি)</p>
                        <p className="text-sm font-bold text-gray-800">
                          {qty != null ? qty.toLocaleString('bn-BD') : '—'}
                        </p>
                      </div>
                      <div className="text-center border-x border-gray-200">
                        <p className="text-[10px] text-gray-400 mb-0.5">রেট</p>
                        <p className={`text-sm font-bold ${isPending ? 'text-orange-500' : 'text-gray-800'}`}>
                          {isPending ? 'বাকি' : txn.rate != null ? `৳${txn.rate.toLocaleString('bn-BD')}` : '—'}
                        </p>
                      </div>
                      <div className="text-center">
                        <p className="text-[10px] text-gray-400 mb-0.5">মোট</p>
                        <p className="text-sm font-bold text-blue-700">
                          {amount > 0 ? formatBDT(amount) : isPending ? '—' : '—'}
                        </p>
                      </div>
                    </div>

                    {/* Bundle count */}
                    {(txn.bundle_count ?? 0) > 0 && (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-gray-400 w-16 flex-shrink-0">হন্তার</span>
                        <span className="text-sm font-semibold text-gray-800">{txn.bundle_count} হন্তা</span>
                      </div>
                    )}

                    {/* Discount */}
                    {(txn.discount ?? 0) > 0 && (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-gray-400 w-16 flex-shrink-0">ছাড়</span>
                        <span className="text-sm text-red-600 font-semibold">− {formatBDT(txn.discount!)}</span>
                      </div>
                    )}

                    {/* Description */}
                    {txn.description && (
                      <div className="flex items-start gap-2">
                        <span className="text-[11px] text-gray-400 w-16 flex-shrink-0 mt-0.5">বিবরণ</span>
                        <span className="text-xs text-gray-600 leading-relaxed">{txn.description}</span>
                      </div>
                    )}

                    {/* Submitter */}
                    <div className="flex items-center gap-2 pt-0.5 border-t border-gray-100">
                      <span className="text-[11px] text-gray-400 w-16 flex-shrink-0">জমাকারী</span>
                      <span className="text-xs font-medium text-gray-700">{creatorDisplay}</span>
                    </div>
                  </div>

                  {/* ── Action buttons ── */}
                  <div className="flex gap-2 px-4 pb-4">
                    <button
                      onClick={() => handleApprove(txn.id)}
                      disabled={!!actionLoading}
                      className="flex-1 h-10 bg-green-500 text-white text-sm font-bold rounded-xl flex items-center justify-center disabled:opacity-50"
                    >
                      {approvingThis
                        ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        : '✓ অনুমোদন'
                      }
                    </button>
                    <button
                      onClick={() => handleReturn(txn.id)}
                      disabled={!!actionLoading}
                      className="flex-1 h-10 bg-orange-400 text-white text-sm font-bold rounded-xl flex items-center justify-center disabled:opacity-50"
                    >
                      {isLoading(txn.id, 'return')
                        ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        : '↩ সংশোধন'
                      }
                    </button>
                    <button
                      onClick={() => handleReject(txn.id)}
                      disabled={!!actionLoading}
                      className="flex-1 h-10 bg-red-500 text-white text-sm font-bold rounded-xl flex items-center justify-center disabled:opacity-50"
                    >
                      {rejectingThis
                        ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        : 'বাতিল করুন'
                      }
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Toast */}
      {toast && (
        <div className={`fixed bottom-6 inset-x-4 rounded-xl px-4 py-3 text-sm font-semibold text-white text-center shadow-lg z-50 ${
          toast.type === 'success' ? 'bg-green-600' : 'bg-red-600'
        }`}>
          {toast.msg}
        </div>
      )}
    </div>
  )
}
