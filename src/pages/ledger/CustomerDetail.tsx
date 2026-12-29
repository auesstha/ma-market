import { useState, useEffect, useCallback, useMemo } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'
import { exportToExcel } from '../../utils/exportUtils'
import PrintStatement from '../../components/print/PrintStatement'
import EvidenceViewer from '../../components/evidence/EvidenceViewer'
import CustomerView from '../../components/customer/CustomerView'
import QuickCollectionModal from '../../components/customer/QuickCollectionModal'
import StatementGenerator from '../../components/statement/StatementGenerator'
import CustomerDiary from '../../components/customer/CustomerDiary'
import type { PrintColumn, PrintRow, SummaryItem } from '../../components/print/PrintStatement'

// ── Types ─────────────────────────────────────────────────────────────────────

interface LedgerRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  description: string | null
  rate_status: string
  debit: number
  credit: number
}

interface TxnDetail {
  qty_in_kg: number | null
  qty_out_kg: number | null
  rate: number | null
  discount: number | null
  bundle_count: number | null
  payment_account: string | null
  product_name: string | null
  product_code: string | null
  product_id: string | null
  reference: string | null
}

interface PartyInfo {
  name: string
  phone: string | null
  address: string | null
  opening_due: number
  credit_limit: number
}

type DatePreset = 'all' | 'today' | 'yesterday' | 'week' | 'month' | 'prev_month' | 'custom'

// ── Constants ─────────────────────────────────────────────────────────────────

const ENTRY_TYPE_BN: Record<string, string> = {
  sale:                 'বিক্রয়',
  customer_collection:  'আদায়',
  cash_sale_collection: 'নগদ আদায়',
  customer_advance:     'অগ্রিম',
  sales_discount:       'বিক্রয় ছাড়',
  sales_return:         'বিক্রয় ফেরত',
  opening_balance:      'প্রারম্ভিক',
}

const TYPE_STYLE: Record<string, { bg: string; text: string; border: string; accent: string; icon: string }> = {
  sale:                 { bg: 'bg-blue-50',   text: 'text-blue-700',   border: 'border-blue-200',   accent: 'bg-blue-500',   icon: '🛒' },
  customer_collection:  { bg: 'bg-green-50',  text: 'text-green-700',  border: 'border-green-200',  accent: 'bg-green-500',  icon: '💳' },
  cash_sale_collection: { bg: 'bg-green-50',  text: 'text-green-700',  border: 'border-green-200',  accent: 'bg-green-500',  icon: '💵' },
  customer_advance:     { bg: 'bg-teal-50',   text: 'text-teal-700',   border: 'border-teal-200',   accent: 'bg-teal-500',   icon: '💰' },
  sales_discount:       { bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200', accent: 'bg-purple-500', icon: '🏷️' },
  sales_return:         { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200', accent: 'bg-orange-500', icon: '↩️' },
  opening_balance:      { bg: 'bg-gray-50',   text: 'text-gray-600',   border: 'border-gray-200',   accent: 'bg-gray-400',   icon: '📂' },
}

const TXN_TYPE_GROUPS: { key: string; label: string; types: string[] }[] = [
  { key: 'sale',            label: 'বিক্রয়',   types: ['sale'] },
  { key: 'collection',      label: 'আদায়',     types: ['customer_collection', 'cash_sale_collection', 'customer_advance'] },
  { key: 'discount',        label: 'ছাড়',      types: ['sales_discount'] },
  { key: 'return',          label: 'ফেরত',     types: ['sales_return'] },
  { key: 'opening_balance', label: 'প্রারম্ভিক', types: ['opening_balance'] },
]

// ── Helpers ───────────────────────────────────────────────────────────────────

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}
function fmtMonth(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })
}
function fmtNum(n: number) {
  return n.toLocaleString('bn-BD', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}

function getPresetDates(preset: DatePreset): { start: string; end: string } | null {
  const today = todayDhaka()
  if (preset === 'today')   return { start: today, end: today }
  if (preset === 'yesterday') {
    const d = new Date(today); d.setDate(d.getDate() - 1)
    const y = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
    return { start: y, end: y }
  }
  if (preset === 'week') {
    const d = new Date(today)
    const day = d.getDay()
    // Week: Saturday–Friday
    const satOffset = (day + 1) % 7   // days since last Saturday
    const sat = new Date(d); sat.setDate(d.getDate() - satOffset)
    return {
      start: sat.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }),
      end: today,
    }
  }
  if (preset === 'month') {
    return { start: today.substring(0, 7) + '-01', end: today }
  }
  if (preset === 'prev_month') {
    const d = new Date(today)
    d.setDate(1); d.setMonth(d.getMonth() - 1)
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const lastDay = new Date(y, d.getMonth() + 1, 0).getDate()
    return { start: `${y}-${m}-01`, end: `${y}-${m}-${lastDay}` }
  }
  return null
}

function slugify(s: string) {
  return s.replace(/[^a-zA-Z0-9]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').substring(0, 30)
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function CustomerDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const { profile } = useAuth()
  const canSetRate = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [party,   setParty]   = useState<PartyInfo | null>(null)
  const [rows,    setRows]    = useState<LedgerRow[]>([])
  const [details, setDetails] = useState<Record<string, TxnDetail>>({})
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState<string | null>(null)

  // ── Filter state ─────────────────────────────────────────────────────────────
  const [datePreset,        setDatePreset]        = useState<DatePreset>('all')
  const [customStart,       setCustomStart]       = useState('')
  const [customEnd,         setCustomEnd]         = useState('')
  const [selectedTxnGroups, setSelectedTxnGroups] = useState<string[]>([])  // empty = all
  const [selectedProducts,  setSelectedProducts]  = useState<string[]>([])  // empty = all
  const [activeTab, setActiveTab] = useState<'ledger' | 'diary'>('ledger')
  const [showFilterPanel,        setShowFilterPanel]        = useState(false)
  const [showPrintDialog,        setShowPrintDialog]        = useState(false)
  const [showCustomerView,       setShowCustomerView]       = useState(false)
  const [showQuickCollect,       setShowQuickCollect]       = useState(false)
  const [showStatementGenerator, setShowStatementGenerator] = useState(false)
  const [checkedIds,        setCheckedIds]        = useState<Set<string>>(new Set())
  const [selectMode,        setSelectMode]        = useState(false)

  // ── Set Rate modal ────────────────────────────────────────────────────────
  const [rateModal, setRateModal] = useState<{
    txnId: string; txnNo: string; productName: string | null
    qty: number | null; currentRate: number | null; currentDiscount: number | null
    isPending: boolean
  } | null>(null)
  const [rateInput,     setRateInput]     = useState('')
  const [discountInput, setDiscountInput] = useState('')
  const [rateSaving,    setRateSaving]    = useState(false)
  const [rateError,     setRateError]     = useState<string | null>(null)

  function openRateModal(r: LedgerRow) {
    const det = details[r.id]
    setRateInput(det?.rate != null ? String(det.rate) : '')
    setDiscountInput(det?.discount != null && det.discount > 0 ? String(det.discount) : '')
    setRateError(null)
    setRateModal({
      txnId:           r.id,
      txnNo:           r.txn_no,
      productName:     det?.product_name ?? null,
      qty:             det?.qty_out_kg ?? null,
      currentRate:     det?.rate ?? null,
      currentDiscount: det?.discount ?? null,
      isPending:       r.rate_status === 'pending',
    })
  }

  async function handleSaveRate() {
    if (!rateModal || !profile) return
    const rate = parseFloat(rateInput)
    if (!rateInput || isNaN(rate) || rate <= 0) { setRateError('সঠিক রেট দিন'); return }
    setRateSaving(true); setRateError(null)
    try {
      const discount = parseFloat(discountInput) || 0
      const { error: upErr } = await supabase
        .from('transactions')
        .update({
          rate,
          discount,
          rate_status:  'confirmed',
          updated_by:   profile.id,
          updated_at:   new Date().toISOString(),
        })
        .eq('id', rateModal.txnId)
      if (upErr) throw upErr

      await supabase.from('audit_log').insert({
        performed_by: profile.id,
        action:       rateModal.isPending ? 'set_pending_rate' : 'correct_rate',
        target_table: 'transactions',
        target_id:    rateModal.txnId,
        old_value:    { rate: rateModal.currentRate, discount: rateModal.currentDiscount, rate_status: rateModal.isPending ? 'pending' : 'confirmed' },
        new_value:    { rate, discount, rate_status: 'confirmed' },
      })

      setRateModal(null)
      fetchData()
    } catch (e: unknown) {
      setRateError(e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ হয়েছে')
    } finally {
      setRateSaving(false)
    }
  }

  // ── Cheque summary for this shop ──────────────────────────────────────────
  const [chequeSummary, setChequeSummary] = useState<{
    pending: number; overdue: number; upcoming: number; count: number
  } | null>(null)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true); setError(null)

    const [{ data: partyData, error: partyErr }, { data: ledgerData, error: ledgerErr }] = await Promise.all([
      supabase.from('parties').select('name, phone, address, opening_due, credit_limit').eq('id', id).single(),
      supabase
        .from('v_customer_ledger')
        .select('id, txn_no, entry_date, entry_type, description, rate_status, debit, credit')
        .eq('party_id', id)
        .order('entry_date', { ascending: true })
        .order('txn_no',     { ascending: true }),
    ])

    if (partyErr)  { setError(partyErr.message);  setLoading(false); return }
    if (ledgerErr) { setError(ledgerErr.message); setLoading(false); return }
    if (partyData) setParty(partyData as PartyInfo)

    const fetchedRows = (ledgerData ?? []) as LedgerRow[]
    setRows(fetchedRows)

    const txnIds = fetchedRows.map(r => r.id).filter((id): id is string => !!id)
    if (txnIds.length > 0) {
      const { data: txnData } = await supabase
        .from('transactions')
        .select('id, qty_in_kg, qty_out_kg, rate, discount, bundle_count, reference, product_id, payment_accounts(name), products(name,code)')
        .in('id', txnIds)
      if (txnData) {
        const map: Record<string, TxnDetail> = {}
        for (const d of txnData) {
          map[d.id] = {
            qty_in_kg:       d.qty_in_kg,
            qty_out_kg:      d.qty_out_kg,
            rate:            d.rate,
            discount:        d.discount,
            bundle_count:    d.bundle_count,
            reference:       d.reference,
            product_id:      d.product_id ?? null,
            payment_account: (d.payment_accounts as unknown as { name: string } | null)?.name ?? null,
            product_name:    (d.products as unknown as { name: string; code: string } | null)?.name ?? null,
            product_code:    (d.products as unknown as { name: string; code: string } | null)?.code ?? null,
          }
        }
        setDetails(map)
      }
    }
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  // ── Load cheque summary for this shop ────────────────────────────────────
  useEffect(() => {
    if (!id) return
    supabase.from('v_cheques').select('amount,status,is_overdue,is_upcoming').eq('party_id', id)
      .in('status', ['received','deposited'])
      .then(({ data }) => {
        if (!data) return
        const rows = data as { amount: number; status: string; is_overdue: boolean; is_upcoming: boolean }[]
        setChequeSummary({
          pending:  rows.reduce((s, r) => s + r.amount, 0),
          overdue:  rows.filter(r => r.is_overdue).reduce((s, r) => s + r.amount, 0),
          upcoming: rows.filter(r => r.is_upcoming).reduce((s, r) => s + r.amount, 0),
          count:    rows.length,
        })
      })
  }, [id])

  // ── Running balance (full history) ──────────────────────────────────────────
  const rowsWithBalance = useMemo(() => {
    let running = 0
    return rows.map(r => {
      running += Number(r.debit ?? 0) - Number(r.credit ?? 0)
      return { ...r, running_balance: running }
    })
  }, [rows])

  // ── Derived totals (full history) ───────────────────────────────────────────
  const totalSales      = rows.filter(r => r.entry_type === 'sale').reduce((s, r) => s + Number(r.debit ?? 0), 0)
  const totalCollected  = rows.filter(r => r.entry_type === 'customer_collection' || r.entry_type === 'cash_sale_collection').reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const totalDiscounts  = rows.filter(r => r.entry_type === 'sales_discount').reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const totalAdvance    = rows.filter(r => r.entry_type === 'customer_advance').reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const totalDebit      = rows.reduce((s, r) => s + Number(r.debit  ?? 0), 0)
  const totalCredit     = rows.reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const balance         = totalDebit - totalCredit
  const totalKg         = Object.values(details).reduce((s, d) => s + Number(d.qty_out_kg ?? 0), 0)
  const creditLimit     = Number(party?.credit_limit ?? 0)
  const overLimit       = creditLimit > 0 && balance > creditLimit
  const usedPct         = creditLimit > 0 ? Math.min(100, (balance / creditLimit) * 100) : 0
  const datedRows       = rows.filter(r => r.entry_type !== 'opening_balance')
  const firstDate       = datedRows[0]?.entry_date ?? null
  const lastDate        = datedRows[datedRows.length - 1]?.entry_date ?? null

  // ── Available products (from details) ─────────────────────────────────────
  const availableProducts = useMemo(() => {
    const map = new Map<string, string>()
    for (const d of Object.values(details)) {
      if (d.product_id && d.product_name && !map.has(d.product_id)) {
        map.set(d.product_id, d.product_name + (d.product_code ? ` (${d.product_code})` : ''))
      }
    }
    return map
  }, [details])

  // ── Active filter dates ────────────────────────────────────────────────────
  const activeDates = useMemo(() => {
    if (datePreset === 'custom') {
      return customStart && customEnd ? { start: customStart, end: customEnd } : null
    }
    return getPresetDates(datePreset)
  }, [datePreset, customStart, customEnd])

  const hasDateFilter    = activeDates !== null
  const hasProductFilter = selectedProducts.length > 0
  const hasTxnFilter     = selectedTxnGroups.length > 0
  const hasAnyFilter     = hasDateFilter || hasProductFilter || hasTxnFilter

  // ── Allowed entry types from selected groups ───────────────────────────────
  const allowedTypes = useMemo(() => {
    if (selectedTxnGroups.length === 0) return null
    return selectedTxnGroups.flatMap(g => TXN_TYPE_GROUPS.find(x => x.key === g)?.types ?? [])
  }, [selectedTxnGroups])

  // ── Filtered rows ──────────────────────────────────────────────────────────
  const filteredRows = useMemo(() => {
    return rowsWithBalance.filter(r => {
      if (activeDates && r.entry_date < activeDates.start) return false
      if (activeDates && r.entry_date > activeDates.end)   return false
      if (allowedTypes && !allowedTypes.includes(r.entry_type)) return false
      if (hasProductFilter) {
        const det = details[r.id]
        if (!det?.product_id || !selectedProducts.includes(det.product_id)) return false
      }
      return true
    })
  }, [rowsWithBalance, activeDates, allowedTypes, hasProductFilter, selectedProducts, details])

  // ── Opening balance for date range ────────────────────────────────────────
  const openingBalanceForRange = useMemo(() => {
    if (!activeDates) return null
    const before = rowsWithBalance.filter(r => r.entry_date < activeDates.start)
    return before.length > 0 ? before[before.length - 1].running_balance : 0
  }, [rowsWithBalance, activeDates])

  // ── Filtered totals (from filteredRows, not full history) ─────────────────
  const filteredTotals = useMemo(() => {
    const sales      = filteredRows.filter(r => r.entry_type === 'sale').reduce((s, r) => s + Number(r.debit ?? 0), 0)
    const collected  = filteredRows.filter(r => ['customer_collection','cash_sale_collection'].includes(r.entry_type)).reduce((s, r) => s + Number(r.credit ?? 0), 0)
    const discounts  = filteredRows.filter(r => r.entry_type === 'sales_discount').reduce((s, r) => s + Number(r.credit ?? 0), 0)
    const advances   = filteredRows.filter(r => r.entry_type === 'customer_advance').reduce((s, r) => s + Number(r.credit ?? 0), 0)
    const returns    = filteredRows.filter(r => r.entry_type === 'sales_return').reduce((s, r) => s + Number(r.credit ?? 0), 0)
    const kg         = filteredRows.reduce((s, r) => s + Number(details[r.id]?.qty_out_kg ?? 0), 0)
    const invoices   = new Set(filteredRows.map(r => details[r.id]?.reference).filter(Boolean)).size
    const lines      = filteredRows.filter(r => r.entry_type === 'sale').length
    return { sales, collected, discounts, advances, returns, kg, invoices, lines }
  }, [filteredRows, details])

  // ── Report title ──────────────────────────────────────────────────────────
  const reportTitle = useMemo(() => {
    if (selectedTxnGroups.length === 1) {
      const map: Record<string, string> = {
        sale:            'পণ্য সরবরাহ বিবৃতি',
        collection:      'আদায় বিবৃতি',
        discount:        'ছাড় বিবৃতি',
        return:          'ফেরত বিবৃতি',
        opening_balance: 'প্রারম্ভিক ব্যালেন্স',
      }
      return map[selectedTxnGroups[0]] ?? 'ক্রেতা স্টেটমেন্ট'
    }
    if (hasProductFilter)                   return 'পণ্য সরবরাহ বিবৃতি'
    if (hasDateFilter && !hasTxnFilter)     return 'তারিখ-ভিত্তিক স্টেটমেন্ট'
    return 'ক্রেতা স্টেটমেন্ট'
  }, [selectedTxnGroups, hasProductFilter, hasDateFilter, hasTxnFilter])

  // ── Excel export ──────────────────────────────────────────────────────────
  function handleExcelExport() {
    const printSource = selectMode && checkedIds.size > 0
      ? filteredRows.filter(r => checkedIds.has(r.id))
      : filteredRows

    const data = printSource.map(r => {
      const det = details[r.id]
      const qty = det?.qty_out_kg ?? det?.qty_in_kg ?? null
      return {
        তারিখ:          r.entry_date,
        লেনদেন_নং:      r.txn_no,
        ধরন:            ENTRY_TYPE_BN[r.entry_type] ?? r.entry_type,
        পণ্য:           det?.product_name ?? '',
        কোড:            det?.product_code ?? '',
        পরিমাণ_কেজি:   qty ?? '',
        রেট:            det?.rate ?? '',
        মোট:            r.debit  > 0 ? r.debit  : '',
        ক্রেডিট:        r.credit > 0 ? r.credit : '',
        নগদ_ব্যাংক:    det?.payment_account ?? '',
        রেফারেন্স:      det?.reference ?? '',
        বিবরণ:          r.description ?? '',
        চলমান_ব্যালেন্স: r.running_balance,
      }
    })

    const partySlug   = slugify(party?.name ?? 'party')
    const dateRange   = activeDates ? `_${activeDates.start}_to_${activeDates.end}` : ''
    const productSlug = hasProductFilter && selectedProducts.length === 1
      ? '_' + slugify(availableProducts.get(selectedProducts[0]) ?? '')
      : ''
    exportToExcel(data, `MA_Market_${partySlug}${productSlug}${dateRange}`, 'লেজার')
  }

  // ── Print row source ──────────────────────────────────────────────────────
  const printSource = selectMode && checkedIds.size > 0
    ? filteredRows.filter(r => checkedIds.has(r.id))
    : filteredRows

  // ── Toggle helpers ────────────────────────────────────────────────────────
  function toggleTxnGroup(key: string) {
    setSelectedTxnGroups(prev => prev.includes(key) ? prev.filter(x => x !== key) : [...prev, key])
  }
  function toggleProduct(pid: string) {
    setSelectedProducts(prev => prev.includes(pid) ? prev.filter(x => x !== pid) : [...prev, pid])
  }
  function toggleCheck(id: string) {
    setCheckedIds(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  }
  function resetFilters() {
    setDatePreset('all'); setCustomStart(''); setCustomEnd('')
    setSelectedTxnGroups([]); setSelectedProducts([])
    setCheckedIds(new Set()); setSelectMode(false)
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <MobileLayout>

      {/* ── Scrollable header ── */}
      <div>

        {/* Title + summary */}
        <div className="bg-gradient-to-br from-blue-800 via-blue-700 to-blue-600 text-white px-4 pt-5 pb-4">

          {/* Back + name */}
          <div className="flex items-center gap-3 mb-4">
            <button
              onClick={() => navigate('/ledger/customers')}
              className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] text-blue-200 uppercase tracking-widest font-semibold mb-0.5">ক্রেতা স্টেটমেন্ট</p>
              <h1 className="text-lg font-extrabold truncate leading-tight">{party?.name ?? '…'}</h1>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                {party?.phone && (
                  <a href={`tel:${party.phone}`} className="text-xs text-blue-200 active:text-white">
                    📞 {party.phone}
                  </a>
                )}
                {party?.address && <span className="text-xs text-blue-200 truncate">📍 {party.address}</span>}
              </div>
            </div>
            {!loading && (
              <div className="flex items-center gap-1.5">
                {/* Statement Generator */}
                <button
                  onClick={() => setShowStatementGenerator(true)}
                  className="w-9 h-9 bg-green-500/70 rounded-full flex items-center justify-center active:bg-green-500/90 flex-shrink-0"
                  title="হিসাব তৈরি ও পাঠান"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
                  </svg>
                </button>
                {/* Customer View */}
                <button
                  onClick={() => setShowCustomerView(true)}
                  className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0"
                  title="দোকানদারকে দেখান"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                  </svg>
                </button>
                {/* Excel export */}
                <button
                  onClick={handleExcelExport}
                  className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0"
                  title="Excel ডাউনলোড"
                >
                  <svg className="w-4.5 h-4.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                </button>
                {/* Print */}
                <button
                  onClick={() => setShowPrintDialog(true)}
                  className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0"
                  title="প্রিন্ট করুন"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6v-8z" />
                  </svg>
                </button>
              </div>
            )}
          </div>

          {/* Balance hero */}
          {!loading && (
            <>
              <div className={`rounded-2xl p-4 mb-3 ${balance > 0 ? 'bg-blue-500/30 border border-blue-400/30' : balance < 0 ? 'bg-green-500/30 border border-green-400/30' : 'bg-white/10'}`}>
                <p className="text-xs text-blue-200 mb-1">বর্তমান বকেয়া</p>
                <p className={`text-3xl font-black tracking-tight ${balance > 0 ? 'text-blue-100' : balance < 0 ? 'text-green-200' : 'text-white'}`}>
                  {balance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(balance))}
                </p>
                <p className={`text-xs font-semibold mt-0.5 ${balance > 0 ? 'text-blue-300' : balance < 0 ? 'text-green-300' : 'text-blue-200'}`}>
                  {balance > 0 ? 'পাওনা' : balance < 0 ? 'অগ্রিম আছে' : ''}
                </p>
              </div>

              {/* 2×2 stat grid */}
              <div className="grid grid-cols-2 gap-2 mb-3">
                <StatTile label="মোট বিক্রয়"  value={formatBDT(totalSales)}     sub={totalKg > 0 ? `${fmtNum(totalKg)} কেজি` : undefined} color="text-blue-100" />
                <StatTile label="আদায়"         value={formatBDT(totalCollected)} color="text-green-200" />
                <StatTile label="বিক্রয় ছাড়"  value={totalDiscounts > 0 ? formatBDT(totalDiscounts) : '—'} color="text-purple-200" />
                <StatTile label="অগ্রিম"        value={totalAdvance > 0 ? formatBDT(totalAdvance) : '—'}    color="text-teal-200" />
              </div>

              {/* Meta row */}
              <div className="flex items-center justify-between text-[10px] text-blue-300 px-1">
                <span>{rows.length}টি লেনদেন</span>
                {firstDate && lastDate && (
                  <span>{fmtDate(firstDate)} – {fmtDate(lastDate)}</span>
                )}
              </div>
            </>
          )}
        </div>

        {/* Credit limit bar */}
        {!loading && creditLimit > 0 && (
          <div className={`px-4 py-2 border-b ${overLimit ? 'bg-red-50 border-red-200' : 'bg-white border-gray-100'}`}>
            {overLimit && (
              <p className="text-xs font-bold text-red-700 mb-1">⚠️ ক্রেডিট লিমিট অতিক্রম!</p>
            )}
            <div className="flex justify-between text-xs text-gray-500 mb-1">
              <span>ক্রেডিট ব্যবহার</span>
              <span className={overLimit ? 'text-red-600 font-bold' : ''}>{formatBDT(balance)} / {formatBDT(creditLimit)}</span>
            </div>
            <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${overLimit ? 'bg-red-500' : usedPct > 80 ? 'bg-orange-400' : 'bg-green-500'}`}
                style={{ width: `${usedPct}%` }}
              />
            </div>
          </div>
        )}

        {/* ── Quick Action Bar ── */}
        {!loading && (
          <div className="bg-white border-b border-gray-100 px-4 py-3">
            <div className="flex gap-2">
              <button
                onClick={() => navigate('/entry/quick-sale', { state: { partyId: id, partyName: party?.name } })}
                className="flex-1 flex flex-col items-center gap-1 bg-blue-50 text-blue-700 rounded-2xl py-2.5 active:bg-blue-100">
                <span className="text-lg">⚡</span>
                <span className="text-[10px] font-bold">বিক্রয়</span>
              </button>
              {balance > 0 && (
                <button
                  onClick={() => setShowQuickCollect(true)}
                  className="flex-1 flex flex-col items-center gap-1 bg-green-50 text-green-700 rounded-2xl py-2.5 active:bg-green-100 relative">
                  <span className="text-lg">💳</span>
                  <span className="text-[10px] font-bold">আদায়</span>
                  <span className="absolute top-1 right-2 text-[9px] bg-green-600 text-white px-1 rounded-full font-bold">
                    {formatBDT(balance)}
                  </span>
                </button>
              )}
              <button
                onClick={() => navigate('/cheques/receive', { state: { partyId: id, partyName: party?.name } })}
                className="flex-1 flex flex-col items-center gap-1 bg-indigo-50 text-indigo-700 rounded-2xl py-2.5 active:bg-indigo-100">
                <span className="text-lg">📄</span>
                <span className="text-[10px] font-bold">চেক</span>
              </button>
              <button
                onClick={() => navigate('/cheques', { state: { partyId: id } })}
                className="flex-1 flex flex-col items-center gap-1 bg-gray-50 text-gray-600 rounded-2xl py-2.5 active:bg-gray-100">
                <span className="text-lg">📊</span>
                <span className="text-[10px] font-bold">রিপোর্ট</span>
              </button>
              <button
                onClick={() => setShowStatementGenerator(true)}
                className="flex-1 flex flex-col items-center gap-1 bg-green-50 text-green-700 rounded-2xl py-2.5 active:bg-green-100">
                <span className="text-lg">📤</span>
                <span className="text-[10px] font-bold">পাঠান</span>
              </button>
            </div>
          </div>
        )}

        {/* ── Tab switcher ── */}
        <div className="bg-white border-b border-gray-200 px-4 pt-2 pb-0">
          <div className="flex gap-0">
            {[
              { key: 'ledger', label: 'লেজার' },
              { key: 'diary',  label: '📔 ডায়েরি' },
            ].map(tab => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key as 'ledger' | 'diary')}
                className={`px-5 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                  activeTab === tab.key
                    ? 'border-blue-700 text-blue-700'
                    : 'border-transparent text-gray-400 active:text-gray-600'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* ── Diary tab ── */}
        {activeTab === 'diary' && id && (
          <div className="px-4 pt-4 pb-24">
            <CustomerDiary partyId={id} />
          </div>
        )}

        {/* ── Filter bar ── */}
        <div className={`bg-white border-b border-gray-100${activeTab !== 'ledger' ? ' hidden' : ''}`}>

          {/* Quick txn-type chips + filter toggle */}
          <div className="px-3 py-2 flex items-center gap-2">
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar flex-1">
              {TXN_TYPE_GROUPS.map(g => (
                <button
                  key={g.key}
                  onClick={() => toggleTxnGroup(g.key)}
                  className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    selectedTxnGroups.includes(g.key) ? 'bg-blue-700 text-white shadow-sm' : 'bg-gray-100 text-gray-500 active:bg-gray-200'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
            <button
              onClick={() => setShowFilterPanel(p => !p)}
              className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                hasDateFilter || hasProductFilter ? 'bg-blue-700 text-white' : 'bg-gray-100 text-gray-500 active:bg-gray-200'
              }`}
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 4h18M7 8h10M11 12h2M9 16h6" />
              </svg>
            </button>
          </div>

          {/* Active filter badges */}
          {hasAnyFilter && (
            <div className="px-3 pb-2 flex flex-wrap gap-1.5 items-center">
              {activeDates && (
                <span className="text-[10px] bg-blue-100 text-blue-700 font-semibold px-2 py-0.5 rounded-full">
                  📅 {activeDates.start} → {activeDates.end}
                </span>
              )}
              {selectedProducts.map(pid => (
                <span key={pid} className="text-[10px] bg-green-100 text-green-700 font-semibold px-2 py-0.5 rounded-full">
                  🏷️ {availableProducts.get(pid) ?? pid}
                </span>
              ))}
              {filteredRows.length !== rows.length && (
                <span className="text-[10px] bg-orange-100 text-orange-700 font-semibold px-2 py-0.5 rounded-full">
                  {filteredRows.length}/{rows.length} রেকর্ড
                </span>
              )}
              <button onClick={resetFilters} className="text-[10px] text-red-500 font-semibold px-2 py-0.5 rounded-full bg-red-50">
                × ফিল্টার মুছুন
              </button>
            </div>
          )}

          {/* Expanded filter panel */}
          {showFilterPanel && (
            <div className="px-4 pb-4 pt-2 border-t border-gray-100 space-y-4">

              {/* Date presets */}
              <div>
                <p className="text-xs font-bold text-gray-500 mb-2">তারিখ ফিল্টার</p>
                <div className="flex flex-wrap gap-1.5">
                  {([
                    ['all',        'সব'],
                    ['today',      'আজ'],
                    ['yesterday',  'গতকাল'],
                    ['week',       'এই সপ্তাহ'],
                    ['month',      'এই মাস'],
                    ['prev_month', 'গত মাস'],
                    ['custom',     'কাস্টম'],
                  ] as [DatePreset, string][]).map(([k, l]) => (
                    <button
                      key={k}
                      onClick={() => setDatePreset(k)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                        datePreset === k ? 'bg-blue-700 text-white' : 'bg-gray-100 text-gray-600 active:bg-gray-200'
                      }`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                {datePreset === 'custom' && (
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-gray-500 mb-1">শুরুর তারিখ</label>
                      <input
                        type="date" value={customStart} onChange={e => setCustomStart(e.target.value)}
                        className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-gray-500 mb-1">শেষ তারিখ</label>
                      <input
                        type="date" value={customEnd} onChange={e => setCustomEnd(e.target.value)}
                        className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Product filter */}
              {availableProducts.size > 0 && (
                <div>
                  <p className="text-xs font-bold text-gray-500 mb-2">পণ্য ফিল্টার</p>
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from(availableProducts.entries()).map(([pid, pname]) => (
                      <button
                        key={pid}
                        onClick={() => toggleProduct(pid)}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                          selectedProducts.includes(pid) ? 'bg-green-700 text-white' : 'bg-gray-100 text-gray-600 active:bg-gray-200'
                        }`}
                      >
                        {pname}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Select mode toggle */}
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-gray-700">সিলেক্ট মোড</p>
                  <p className="text-[10px] text-gray-400">নির্দিষ্ট লেনদেন বেছে প্রিন্ট করুন</p>
                </div>
                <button
                  onClick={() => { setSelectMode(p => !p); setCheckedIds(new Set()) }}
                  className={`w-12 h-6 rounded-full transition-colors ${selectMode ? 'bg-blue-600' : 'bg-gray-200'} relative`}
                >
                  <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${selectMode ? 'translate-x-6' : 'translate-x-0.5'}`} />
                </button>
              </div>

              {selectMode && (
                <div className="flex gap-2">
                  <button
                    onClick={() => setCheckedIds(new Set(filteredRows.map(r => r.id)))}
                    className="flex-1 py-2 text-xs font-semibold bg-blue-50 text-blue-700 rounded-xl"
                  >
                    সব বাছাই ({filteredRows.length})
                  </button>
                  <button
                    onClick={() => setCheckedIds(new Set())}
                    className="flex-1 py-2 text-xs font-semibold bg-gray-100 text-gray-600 rounded-xl"
                  >
                    বাছাই মুছুন
                  </button>
                </div>
              )}

              {/* Close panel */}
              <button
                onClick={() => setShowFilterPanel(false)}
                className="w-full py-2.5 text-xs font-bold text-white bg-blue-700 rounded-xl"
              >
                ফিল্টার প্রয়োগ করুন
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ── Body ── */}
      <div className={`px-3 pt-3 pb-8 space-y-2${activeTab !== 'ledger' ? ' hidden' : ''}`}>

        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-gray-400">লোড হচ্ছে…</p>
          </div>

        ) : error ? (
          <div className="text-center py-16 px-4">
            <p className="text-3xl mb-3">⚠️</p>
            <p className="text-sm font-medium text-red-600 mb-1">ডেটা লোড করা যায়নি</p>
            <p className="text-xs text-gray-400">{error}</p>
            <button onClick={fetchData} className="mt-4 px-4 py-2 bg-blue-700 text-white text-xs rounded-xl">আবার চেষ্টা করুন</button>
          </div>

        ) : filteredRows.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📋</p>
            <p className="text-sm">{hasAnyFilter ? 'এই ফিল্টারে কোনো লেনদেন নেই' : 'কোনো লেনদেন নেই'}</p>
            {hasAnyFilter && (
              <button onClick={resetFilters} className="mt-3 px-4 py-2 bg-blue-700 text-white text-xs rounded-xl">ফিল্টার মুছুন</button>
            )}
          </div>

        ) : (
          <>
            {/* Pending cheque summary */}
            {chequeSummary && chequeSummary.count > 0 && (
              <button
                className="w-full text-left bg-indigo-50 rounded-2xl border border-indigo-200 px-4 py-3"
                onClick={() => navigate(`/cheques?customer=${id}`)}
              >
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-black text-indigo-700">📋 পেন্ডিং চেক ({chequeSummary.count}টি)</p>
                  <svg className="w-4 h-4 text-indigo-400" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </div>
                <div className="flex gap-3 flex-wrap">
                  <div>
                    <p className="text-[10px] text-indigo-400">মোট পেন্ডিং</p>
                    <p className="text-sm font-black text-indigo-700">{formatBDT(chequeSummary.pending)}</p>
                  </div>
                  {chequeSummary.overdue > 0 && (
                    <div>
                      <p className="text-[10px] text-red-400">মেয়াদ পার</p>
                      <p className="text-sm font-black text-red-600">{formatBDT(chequeSummary.overdue)}</p>
                    </div>
                  )}
                  {chequeSummary.upcoming > 0 && (
                    <div>
                      <p className="text-[10px] text-amber-400">আসছে (৭ দিন)</p>
                      <p className="text-sm font-black text-amber-600">{formatBDT(chequeSummary.upcoming)}</p>
                    </div>
                  )}
                  <div>
                    <p className="text-[10px] text-green-500">ক্লিয়ার হলে বকেয়া</p>
                    <p className="text-sm font-black text-green-700">{formatBDT(Math.max(0, balance - chequeSummary.pending))}</p>
                    <p className="text-[10px] text-green-400">প্রজেকশন (প্রকৃত নয়)</p>
                  </div>
                </div>
              </button>
            )}

            {/* Opening balance card for date range */}
            {hasDateFilter && openingBalanceForRange !== null && !hasProductFilter && (
              <div className="bg-gray-50 rounded-2xl border border-gray-200 px-4 py-3 flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-gray-500">প্রারম্ভিক ব্যালেন্স</p>
                  <p className="text-[10px] text-gray-400">{activeDates!.start} তারিখের আগে</p>
                </div>
                <div className="text-right">
                  <p className={`text-sm font-black ${openingBalanceForRange > 0 ? 'text-blue-700' : openingBalanceForRange < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                    {openingBalanceForRange === 0 ? 'শূন্য' : formatBDT(Math.abs(openingBalanceForRange))}
                  </p>
                  {openingBalanceForRange !== 0 && (
                    <p className={`text-[10px] font-semibold ${openingBalanceForRange > 0 ? 'text-blue-500' : 'text-green-500'}`}>
                      {openingBalanceForRange > 0 ? 'পাওনা' : 'অগ্রিম'}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Select mode summary */}
            {selectMode && checkedIds.size > 0 && (
              <div className="bg-blue-50 rounded-2xl border border-blue-200 px-4 py-2.5 flex items-center justify-between">
                <p className="text-xs font-semibold text-blue-700">{checkedIds.size}টি লেনদেন বাছাই করা</p>
                <button onClick={() => setShowPrintDialog(true)} className="text-xs font-bold text-white bg-blue-700 px-3 py-1 rounded-full">
                  প্রিন্ট
                </button>
              </div>
            )}

            {filteredRows.map((r, idx) => {
              const det      = details[r.id]
              const qty      = det?.qty_out_kg ?? det?.qty_in_kg ?? null
              const rate     = det?.rate ?? null
              const gross    = qty != null && rate != null ? qty * rate : null
              const discount = det?.discount ?? null
              const isDebit  = Number(r.debit) > 0
              const theyOwe  = r.running_balance > 0
              const style    = TYPE_STYLE[r.entry_type] ?? TYPE_STYLE.opening_balance
              const isChecked = checkedIds.has(r.id)

              const prevRow  = idx > 0 ? filteredRows[idx - 1] : null
              const showMonth = !prevRow || fmtMonth(prevRow.entry_date) !== fmtMonth(r.entry_date)

              return (
                <div key={r.id}>

                  {/* Month divider */}
                  {showMonth && (
                    <div className="flex items-center gap-2 pt-2 pb-1">
                      <div className="flex-1 h-px bg-gray-200" />
                      <span className="text-[10px] text-gray-400 font-semibold uppercase tracking-wide px-1">
                        {fmtMonth(r.entry_date)}
                      </span>
                      <div className="flex-1 h-px bg-gray-200" />
                    </div>
                  )}

                  {/* ── Transaction card ── */}
                  <div
                    className={`rounded-2xl border overflow-hidden shadow-sm ${style.border} bg-white ${isChecked ? 'ring-2 ring-blue-500' : ''}`}
                    onClick={selectMode ? () => toggleCheck(r.id) : undefined}
                  >
                    {/* Selection checkbox strip */}
                    {selectMode && (
                      <div className={`px-4 py-1.5 flex items-center gap-2 ${isChecked ? 'bg-blue-50' : 'bg-gray-50'}`}>
                        <div className={`w-4 h-4 rounded border-2 flex items-center justify-center flex-shrink-0 ${isChecked ? 'bg-blue-700 border-blue-700' : 'border-gray-300'}`}>
                          {isChecked && <svg className="w-2.5 h-2.5 text-white" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>}
                        </div>
                        <span className="text-[10px] font-semibold text-gray-500">{isChecked ? 'বাছাই করা হয়েছে' : 'বাছাই করুন'}</span>
                      </div>
                    )}

                    {/* Card header strip */}
                    <div className={`${style.bg} px-4 py-2.5 flex items-center justify-between gap-3`}>
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <span className="text-base">{style.icon}</span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center flex-wrap gap-1.5">
                            <span className={`text-xs font-bold ${style.text}`}>
                              {ENTRY_TYPE_BN[r.entry_type] ?? r.entry_type}
                            </span>
                            {r.rate_status === 'pending' && (
                              <span className="text-[9px] bg-amber-100 text-amber-700 font-bold px-1.5 py-0.5 rounded-full">রেট বাকি</span>
                            )}
                          </div>
                          <p className="text-[10px] text-gray-400 mt-0.5">{fmtDate(r.entry_date)}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {/* Set / Edit rate button — admin only, sale transactions only */}
                        {canSetRate && r.entry_type === 'sale' && !selectMode && (
                          r.rate_status === 'pending' ? (
                            <button
                              onClick={e => { e.stopPropagation(); openRateModal(r) }}
                              className="text-[10px] font-bold bg-amber-500 text-white px-2.5 py-1 rounded-full active:bg-amber-600"
                            >
                              রেট দিন
                            </button>
                          ) : (
                            <button
                              onClick={e => { e.stopPropagation(); openRateModal(r) }}
                              className="text-[10px] font-semibold text-gray-400 hover:text-gray-600 px-1.5 py-0.5 rounded-lg hover:bg-gray-100"
                              title="রেট সংশোধন করুন"
                            >
                              ✏️
                            </button>
                          )
                        )}
                        <p className="text-[10px] font-mono text-gray-400">{r.txn_no}</p>
                      </div>
                    </div>

                    {/* Card body */}
                    <div className="px-4 py-3 space-y-2.5">

                      {/* Product + qty row */}
                      {(det?.product_name || (qty != null && qty > 0)) && (
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            {det?.product_name && (
                              <p className="text-sm font-bold text-gray-800">
                                {det.product_name}
                                {det.product_code && <span className="text-gray-400 font-normal text-xs"> · {det.product_code}</span>}
                              </p>
                            )}
                            {det?.bundle_count != null && det.bundle_count > 0 && (
                              <p className="text-xs text-gray-400 mt-0.5">{fmtNum(det.bundle_count)}টি বান্ডেল</p>
                            )}
                          </div>
                          {qty != null && qty > 0 && (
                            <span className="flex-shrink-0 bg-blue-50 text-blue-700 text-xs font-bold px-3 py-1 rounded-full border border-blue-100">
                              {fmtNum(qty)} কেজি
                            </span>
                          )}
                        </div>
                      )}

                      {/* Calculation breakdown */}
                      <div className="bg-gray-50 rounded-xl px-3 py-2.5 space-y-1.5">
                        {gross != null && (
                          <CalcRow
                            label={`${fmtNum(qty!)} কেজি × ${formatBDT(rate!)}`}
                            value={formatBDT(gross)}
                            valueClass="text-gray-700"
                          />
                        )}
                        {discount != null && discount > 0 && (
                          <CalcRow label="ছাড়" value={`− ${formatBDT(discount)}`} valueClass="text-purple-600 font-semibold" />
                        )}
                        {(gross != null || discount != null) && (
                          <div className="border-t border-gray-200 pt-1.5 mt-1">
                            <CalcRow
                              label="নিট পরিমাণ"
                              value={formatBDT(isDebit ? r.debit : r.credit)}
                              valueClass={`font-black text-sm ${isDebit ? 'text-blue-700' : 'text-green-700'}`}
                              labelClass="font-semibold text-gray-700"
                            />
                          </div>
                        )}
                        {!(gross != null || (discount != null && discount > 0)) && (
                          <CalcRow
                            label={isDebit ? 'ডেবিট' : 'ক্রেডিট'}
                            value={formatBDT(isDebit ? r.debit : r.credit)}
                            valueClass={`font-black text-sm ${isDebit ? 'text-blue-700' : 'text-green-700'}`}
                            labelClass="font-semibold text-gray-700"
                          />
                        )}
                      </div>

                      {/* Payment + reference row */}
                      {(det?.payment_account || det?.reference || r.description) && (
                        <div className="flex flex-wrap gap-1.5">
                          {det?.payment_account && (
                            <span className="text-[10px] bg-green-50 text-green-700 font-semibold px-2.5 py-1 rounded-full border border-green-100">
                              💳 {det.payment_account}
                            </span>
                          )}
                          {det?.reference && (
                            <span className="text-[10px] bg-gray-100 text-gray-600 font-semibold px-2.5 py-1 rounded-full">
                              # {det.reference}
                            </span>
                          )}
                          {r.description && (
                            <span className="text-[10px] bg-blue-50 text-blue-700 px-2.5 py-1 rounded-full border border-blue-100 max-w-full truncate">
                              {r.description}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Evidence / documents */}
                      {r.id && !selectMode && (
                        <EvidenceViewer module="cashbook" recordId={r.id} className="mt-1" />
                      )}

                      {/* Running balance footer */}
                      <div className={`flex items-center justify-between pt-2 border-t ${theyOwe ? 'border-blue-100' : 'border-green-100'}`}>
                        <p className="text-[10px] text-gray-400">এই এন্ট্রির পর ব্যালেন্স</p>
                        <div className="text-right">
                          <span className={`text-sm font-black ${theyOwe ? 'text-blue-700' : 'text-green-700'}`}>
                            {formatBDT(Math.abs(r.running_balance))}
                          </span>
                          <span className={`ml-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${theyOwe ? 'bg-blue-100 text-blue-700' : 'bg-green-100 text-green-700'}`}>
                            {theyOwe ? 'পাওনা' : 'অগ্রিম'}
                          </span>
                        </div>
                      </div>

                    </div>
                  </div>
                </div>
              )
            })}

            {/* ── Closing summary card ── */}
            <div className={`rounded-2xl p-4 mt-2 border ${
              hasAnyFilter ? 'bg-indigo-50 border-indigo-200' :
              overLimit ? 'bg-red-50 border-red-200' : balance > 0 ? 'bg-blue-50 border-blue-200' : balance < 0 ? 'bg-green-50 border-green-200' : 'bg-gray-50 border-gray-200'
            }`}>
              <p className="text-xs text-gray-500 font-semibold mb-3">
                {hasAnyFilter ? 'ফিল্টার করা সারসংক্ষেপ' : 'সমাপনী হিসাব'}
              </p>
              <div className="space-y-1.5 mb-3">
                {filteredTotals.sales > 0 && (
                  <CalcRow label={`বিক্রয় (${filteredTotals.lines} লাইন)`} value={formatBDT(filteredTotals.sales)} valueClass="text-blue-700 font-bold" />
                )}
                {filteredTotals.kg > 0 && (
                  <CalcRow label="মোট কেজি" value={`${fmtNum(filteredTotals.kg)} কেজি`} valueClass="text-gray-600 font-semibold" />
                )}
                {filteredTotals.collected > 0 && (
                  <CalcRow label="আদায়" value={`− ${formatBDT(filteredTotals.collected)}`} valueClass="text-green-700 font-semibold" />
                )}
                {filteredTotals.discounts > 0 && (
                  <CalcRow label="বিক্রয় ছাড়" value={`− ${formatBDT(filteredTotals.discounts)}`} valueClass="text-purple-700 font-semibold" />
                )}
                {filteredTotals.advances > 0 && (
                  <CalcRow label="অগ্রিম" value={`− ${formatBDT(filteredTotals.advances)}`} valueClass="text-teal-700 font-semibold" />
                )}
                {filteredTotals.returns > 0 && (
                  <CalcRow label="ফেরত" value={`− ${formatBDT(filteredTotals.returns)}`} valueClass="text-orange-700 font-semibold" />
                )}
                {filteredTotals.invoices > 0 && (
                  <CalcRow label="চালান সংখ্যা" value={`${filteredTotals.invoices}টি`} valueClass="text-gray-600" />
                )}
              </div>

              {/* Closing balance for date range (only when no product filter) */}
              {hasDateFilter && !hasProductFilter && openingBalanceForRange !== null && (
                <div className="border-t border-indigo-200 pt-3 mb-3">
                  <div className="space-y-1.5">
                    <CalcRow label="প্রারম্ভিক" value={formatBDT(openingBalanceForRange)} valueClass={openingBalanceForRange > 0 ? 'text-blue-700 font-semibold' : 'text-green-700 font-semibold'} />
                    <CalcRow label="নিট পরিবর্তন" value={formatBDT(filteredTotals.sales - filteredTotals.collected - filteredTotals.discounts - filteredTotals.advances - filteredTotals.returns)} valueClass="text-gray-700 font-semibold" />
                  </div>
                </div>
              )}

              {/* Actual shop balance — always shown */}
              <div className={`border-t pt-3 flex items-center justify-between ${balance > 0 ? 'border-blue-200' : 'border-green-200'}`}>
                <div>
                  {hasAnyFilter && <p className="text-[10px] text-gray-400 mb-0.5">প্রকৃত মোট বকেয়া</p>}
                  <p className={`text-xl font-black ${balance > 0 ? 'text-blue-700' : balance < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                    {balance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(balance))}
                  </p>
                  <p className={`text-xs font-semibold ${balance > 0 ? 'text-blue-500' : balance < 0 ? 'text-green-500' : 'text-gray-400'}`}>
                    {balance > 0 ? 'পাওনা' : balance < 0 ? 'অগ্রিম আছে' : ''}
                  </p>
                </div>
                {totalKg > 0 && !hasProductFilter && (
                  <div className="text-right">
                    <p className="text-sm font-bold text-gray-700">{fmtNum(totalKg)} কেজি</p>
                    <p className="text-[10px] text-gray-400">মোট বিক্রয়</p>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* ── Customer View overlay ── */}
      {showCustomerView && party && (
        <CustomerView
          party={party}
          saleRows={filteredRows.filter(r => r.entry_type === 'sale')}
          details={details}
          activeDates={activeDates}
          onClose={() => setShowCustomerView(false)}
        />
      )}

      {/* ── Print Dialog ── */}
      {showPrintDialog && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={() => setShowPrintDialog(false)}>
          <div className="bg-white w-full max-w-md rounded-t-3xl p-6 pb-8 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="w-10 h-1 bg-gray-200 rounded-full mx-auto mb-5" />
            <h2 className="text-base font-black text-gray-800 mb-1">প্রিন্ট করুন</h2>
            <p className="text-xs text-gray-400 mb-5">{reportTitle} · {party?.name}</p>

            {/* Filter summary */}
            <div className="bg-gray-50 rounded-2xl p-4 mb-5 space-y-1.5">
              <PrintInfoRow label="রিপোর্ট" value={reportTitle} />
              <PrintInfoRow label="দোকান" value={party?.name ?? ''} />
              <PrintInfoRow
                label="তারিখ"
                value={activeDates ? `${activeDates.start} → ${activeDates.end}` : 'সব তারিখ'}
              />
              <PrintInfoRow
                label="পণ্য"
                value={hasProductFilter ? selectedProducts.map(pid => availableProducts.get(pid) ?? pid).join(', ') : 'সব পণ্য'}
              />
              <PrintInfoRow
                label="লেনদেনের ধরন"
                value={hasTxnFilter ? selectedTxnGroups.join(', ') : 'সব ধরন'}
              />
              <PrintInfoRow label="রেকর্ড" value={`${printSource.length}টি`} />
              {filteredTotals.sales > 0 && <PrintInfoRow label="বিক্রয়" value={formatBDT(filteredTotals.sales)} />}
              {filteredTotals.kg > 0  && <PrintInfoRow label="পরিমাণ" value={`${fmtNum(filteredTotals.kg)} কেজি`} />}
              <PrintInfoRow label="প্রকৃত বকেয়া" value={`${formatBDT(Math.abs(balance))} (${balance >= 0 ? 'পাওনা' : 'অগ্রিম'})`} />
            </div>

            {selectMode && checkedIds.size > 0 && (
              <p className="text-xs text-blue-700 font-semibold bg-blue-50 px-3 py-2 rounded-xl mb-4">
                {checkedIds.size}টি নির্বাচিত লেনদেন প্রিন্ট হবে
              </p>
            )}

            <div className="space-y-3">
              <button
                onClick={() => { setShowPrintDialog(false); setTimeout(() => window.print(), 100) }}
                className="w-full py-3.5 bg-blue-700 text-white text-sm font-black rounded-2xl active:bg-blue-800"
              >
                🖨️ প্রিন্ট করুন (ফিল্টার করা রেকর্ড)
              </button>
              <button
                onClick={handleExcelExport}
                className="w-full py-3.5 bg-green-700 text-white text-sm font-black rounded-2xl active:bg-green-800"
              >
                📊 Excel ডাউনলোড করুন
              </button>
              <button
                onClick={() => setShowPrintDialog(false)}
                className="w-full py-3.5 bg-gray-100 text-gray-700 text-sm font-semibold rounded-2xl"
              >
                বাতিল
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Print area (hidden on screen, shown on print) ── */}
      {!loading && party && (() => {
        const printKg = printSource.reduce((s, r) => s + Number(details[r.id]?.qty_out_kg ?? 0), 0)
        const printSales     = printSource.filter(r => r.entry_type === 'sale').reduce((s, r) => s + Number(r.debit ?? 0), 0)
        const printCollected = printSource.filter(r => ['customer_collection','cash_sale_collection'].includes(r.entry_type)).reduce((s, r) => s + Number(r.credit ?? 0), 0)
        const printDiscounts = printSource.filter(r => r.entry_type === 'sales_discount').reduce((s, r) => s + Number(r.credit ?? 0), 0)
        const printDebit     = printSource.reduce((s, r) => s + Number(r.debit ?? 0), 0)
        const printCredit    = printSource.reduce((s, r) => s + Number(r.credit ?? 0), 0)

        // Build filter description for header
        const filterDesc: string[] = []
        if (activeDates) filterDesc.push(`তারিখ: ${activeDates.start} → ${activeDates.end}`)
        if (hasProductFilter) filterDesc.push(`পণ্য: ${selectedProducts.map(pid => availableProducts.get(pid) ?? pid).join(', ')}`)
        if (hasTxnFilter) filterDesc.push(`ধরন: ${selectedTxnGroups.map(g => TXN_TYPE_GROUPS.find(x => x.key === g)?.label ?? g).join(', ')}`)
        if (selectMode && checkedIds.size > 0) filterDesc.push(`নির্বাচিত: ${checkedIds.size}টি রেকর্ড`)

        const printSummary: SummaryItem[] = [
          ...(filterDesc.length > 0 ? [{ label: 'প্রয়োগিত ফিল্টার', value: filterDesc.join(' | ') }] : []),
          ...(openingBalanceForRange !== null && hasDateFilter && !hasProductFilter ? [{ label: 'প্রারম্ভিক ব্যালেন্স', value: formatBDT(openingBalanceForRange) + (openingBalanceForRange > 0 ? ' (পাওনা)' : openingBalanceForRange < 0 ? ' (অগ্রিম)' : '') }] : []),
          { label: 'রেকর্ড সংখ্যা',    value: `${printSource.length}টি` },
          { label: 'বিক্রয়',           value: printSales > 0 ? formatBDT(printSales) : '—' },
          { label: 'আদায়',              value: printCollected > 0 ? formatBDT(printCollected) : '—' },
          { label: 'বিক্রয় ছাড়',       value: printDiscounts > 0 ? formatBDT(printDiscounts) : '—' },
          ...(printKg > 0 ? [{ label: 'মোট বিক্রয় (KG)', value: `${fmtNum(printKg)} কেজি` }] : []),
          {
            label: 'প্রকৃত মোট বকেয়া',
            value: balance === 0 ? 'পরিশোধিত' : `${formatBDT(Math.abs(balance))} (${balance > 0 ? 'পাওনা' : 'অগ্রিম'})`,
            highlight: true,
          },
        ]

        const printCols: PrintColumn[] = [
          { label: 'তারিখ',           align: 'left',   width: '8%'  },
          { label: 'TXN নং',          align: 'left',   width: '9%'  },
          { label: 'ধরন',             align: 'left',   width: '7%'  },
          { label: 'পণ্য / আইটেম',   align: 'left',   width: '10%' },
          { label: 'পরিমাণ KG',      align: 'right',  width: '7%'  },
          { label: 'রেট',             align: 'right',  width: '7%'  },
          { label: 'মোট পরিমাণ',     align: 'right',  width: '8%'  },
          { label: 'ছাড়',             align: 'right',  width: '6%'  },
          { label: 'নিট পরিমাণ',     align: 'right',  width: '8%'  },
          { label: 'নগদ/ব্যাংক',     align: 'right',  width: '8%'  },
          { label: 'রেফারেন্স',      align: 'left',   width: '7%'  },
          { label: 'বিবরণ',           align: 'left',   width: '9%'  },
          { label: 'চলমান ব্যালেন্স', align: 'right',  width: '8%'  },
          { label: 'অবস্থা',          align: 'center', width: '5%'  },
        ]

        const printRows: PrintRow[] = []
        let prevMonth = ''

        // Opening balance row for date range reports
        if (openingBalanceForRange !== null && hasDateFilter && !hasProductFilter && !hasProductFilter) {
          printRows.push({
            cells: [
              activeDates!.start,
              '—', 'প্রারম্ভিক', '—', null, null,
              openingBalanceForRange > 0 ? formatBDT(openingBalanceForRange) : null,
              null,
              openingBalanceForRange < 0 ? formatBDT(Math.abs(openingBalanceForRange)) : null,
              null, null, 'প্রারম্ভিক ব্যালেন্স',
              formatBDT(Math.abs(openingBalanceForRange)),
              openingBalanceForRange > 0 ? 'পাওনা' : 'অগ্রিম',
            ],
            bold: true,
          })
        }

        printSource.forEach((r, idx) => {
          const month = fmtMonth(r.entry_date)
          if (month !== prevMonth) {
            printRows.push({ cells: [month], divider: true })
            prevMonth = month
          }
          const det   = details[r.id]
          const qty   = det?.qty_out_kg ?? det?.qty_in_kg ?? null
          const rate  = det?.rate ?? null
          const gross = qty != null && rate != null ? qty * rate : null
          const disc  = det?.discount ?? null
          const isD   = Number(r.debit) > 0
          const owe   = r.running_balance > 0
          printRows.push({
            shade: idx % 2 === 0,
            cells: [
              fmtDate(r.entry_date),
              r.txn_no,
              ENTRY_TYPE_BN[r.entry_type] ?? r.entry_type,
              det?.product_name ? `${det.product_name}${det.product_code ? ` (${det.product_code})` : ''}` : null,
              qty != null && qty > 0 ? fmtNum(qty) : null,
              rate != null ? formatBDT(rate) : null,
              gross != null ? formatBDT(gross) : null,
              disc != null && disc > 0 ? formatBDT(disc) : null,
              formatBDT(isD ? r.debit : r.credit),
              det?.payment_account ?? null,
              det?.reference ?? null,
              r.description ?? null,
              formatBDT(Math.abs(r.running_balance)),
              owe ? 'পাওনা' : 'অগ্রিম',
            ],
          })
        })

        const printFooter = [
          hasAnyFilter ? 'ফিল্টার সমাপ্তি' : 'সমাপনী',
          '', '', '',
          printKg > 0 ? fmtNum(printKg) : '',
          '', formatBDT(printSales),
          printDiscounts > 0 ? formatBDT(printDiscounts) : '',
          formatBDT(printDebit),
          formatBDT(printCredit),
          '', '',
          formatBDT(Math.abs(balance)),
          balance > 0 ? 'পাওনা' : 'অগ্রিম',
        ]

        return (
          <PrintStatement
            title={reportTitle}
            partyName={party.name}
            partyPhone={party.phone}
            partyAddress={party.address}
            summaryItems={printSummary}
            columns={printCols}
            rows={printRows}
            footerCells={printFooter}
          />
        )
      })()}

      {/* ── Quick Collection Modal ── */}
      {showQuickCollect && party && id && (
        <QuickCollectionModal
          partyId={id}
          partyName={party.name}
          currentBalance={balance}
          onClose={() => setShowQuickCollect(false)}
          onSuccess={() => { setShowQuickCollect(false); fetchData() }}
        />
      )}

      {/* ── Set / Correct Rate Modal ── */}
      {rateModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50" onClick={() => setRateModal(null)}>
          <div className="bg-white w-full max-w-md rounded-t-3xl px-5 pt-5 pb-8 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="w-10 h-1 bg-gray-200 rounded-full mx-auto mb-4" />

            {/* Header */}
            <div className="flex items-start justify-between mb-4">
              <div>
                <h2 className="text-base font-black text-gray-800">
                  {rateModal.isPending ? 'রেট নির্ধারণ করুন' : 'রেট সংশোধন করুন'}
                </h2>
                <p className="text-xs text-gray-400 mt-0.5">{rateModal.txnNo}</p>
              </div>
              {rateModal.isPending && (
                <span className="text-[10px] bg-amber-100 text-amber-700 font-bold px-2 py-1 rounded-full">রেট বাকি</span>
              )}
            </div>

            {/* Transaction info */}
            <div className="bg-gray-50 rounded-2xl px-4 py-3 mb-4 space-y-1">
              {rateModal.productName && (
                <div className="flex justify-between">
                  <span className="text-xs text-gray-500">পণ্য</span>
                  <span className="text-xs font-semibold text-gray-800">{rateModal.productName}</span>
                </div>
              )}
              {rateModal.qty != null && rateModal.qty > 0 && (
                <div className="flex justify-between">
                  <span className="text-xs text-gray-500">পরিমাণ</span>
                  <span className="text-xs font-semibold text-gray-800">{rateModal.qty.toLocaleString()} কেজি</span>
                </div>
              )}
              {!rateModal.isPending && rateModal.currentRate != null && (
                <div className="flex justify-between">
                  <span className="text-xs text-gray-500">বর্তমান রেট</span>
                  <span className="text-xs font-semibold text-orange-600">{formatBDT(rateModal.currentRate)} / কেজি</span>
                </div>
              )}
              {rateModal.qty != null && rateModal.qty > 0 && parseFloat(rateInput) > 0 && (
                <div className="flex justify-between border-t border-gray-200 pt-1 mt-1">
                  <span className="text-xs text-gray-500">নিট বিল</span>
                  <span className="text-xs font-black text-green-700">
                    {formatBDT(rateModal.qty * parseFloat(rateInput) - (parseFloat(discountInput) || 0))}
                  </span>
                </div>
              )}
            </div>

            {/* Rate input */}
            <div className="mb-3">
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                নতুন রেট (৳/কেজি) <span className="text-red-500">*</span>
              </label>
              <input
                type="number" inputMode="decimal" placeholder="রেট লিখুন"
                value={rateInput}
                onChange={e => setRateInput(e.target.value)}
                autoFocus
                className="w-full border-2 border-gray-200 focus:border-green-500 rounded-xl px-4 py-3 text-lg font-bold text-gray-800 outline-none"
              />
            </div>

            {/* Discount input */}
            <div className="mb-4">
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">ছাড় (৳) — ঐচ্ছিক</label>
              <input
                type="number" inputMode="decimal" placeholder="০"
                value={discountInput}
                onChange={e => setDiscountInput(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm text-gray-700 outline-none focus:border-green-400"
              />
            </div>

            {rateError && (
              <div className="mb-3 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-sm text-red-700">{rateError}</div>
            )}

            <div className="flex gap-3">
              <button onClick={() => setRateModal(null)}
                className="flex-1 h-12 rounded-xl border-2 border-gray-200 text-gray-600 font-semibold text-sm">
                বাতিল
              </button>
              <button onClick={handleSaveRate} disabled={rateSaving}
                className="flex-1 h-12 rounded-xl bg-green-700 text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60 active:bg-green-800">
                {rateSaving
                  ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  : rateModal.isPending ? 'রেট সেভ করুন' : 'সংশোধন সেভ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Statement Generator (হিসাব তৈরি ও পাঠান) ── */}
      {showStatementGenerator && party && (
        <StatementGenerator
          party={party}
          rows={printSource}
          details={details}
          activeDates={activeDates}
          balance={balance}
          openingBalance={openingBalanceForRange}
          pendingChequeAmount={chequeSummary?.pending ?? null}
          pendingChequeCount={chequeSummary?.count ?? null}
          reportTitle={reportTitle}
          onClose={() => setShowStatementGenerator(false)}
        />
      )}
    </MobileLayout>
  )
}

// ── Sub-components ────────────────────────────────────────────────────────────

function StatTile({ label, value, sub, color = 'text-white' }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="bg-white/15 rounded-xl px-3 py-2.5">
      <p className="text-[10px] text-blue-200 mb-0.5">{label}</p>
      <p className={`text-sm font-black ${color}`}>{value}</p>
      {sub && <p className="text-[10px] text-blue-300 mt-0.5">{sub}</p>}
    </div>
  )
}

function CalcRow({ label, value, valueClass = 'text-gray-700', labelClass = 'text-gray-500' }: {
  label: string; value: string; valueClass?: string; labelClass?: string
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={`text-xs ${labelClass}`}>{label}</span>
      <span className={`text-xs text-right ${valueClass}`}>{value}</span>
    </div>
  )
}

function PrintInfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-xs text-gray-500">{label}</span>
      <span className="text-xs font-semibold text-gray-800 text-right max-w-[60%]">{value}</span>
    </div>
  )
}
