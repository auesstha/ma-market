/**
 * MyStaffSalesList — Own sales list for Sales Entry Only staff.
 * Shows operational fields only: shop, product, qty, status.
 * No rates, no amounts, no financial totals.
 */
import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'

interface StaffSaleRow {
  id:               string
  entry_date:       string
  reference:        string
  party_id:         string
  party_name:       string
  product_id:       string
  product_name:     string
  product_size:     string | null
  product_type:     string
  qty_out_kg:       number
  bundle_count:     number
  description:      string | null
  created_at:       string
  submission_status: string
  approval_status:   string
  can_edit:          boolean
}

type DateFilter = 'today' | 'yesterday' | 'week' | 'custom'

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}
function yesterday() {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}
function weekStart() {
  const d = new Date()
  d.setDate(d.getDate() - 6)
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}
function toBn(n: number) {
  return String(Math.round(n)).replace(/[0-9]/g, d => '০১২৩৪৫৬৭৮৯'[+d])
}
function fmtKg(kg: number) {
  const bundles = Math.floor(kg / 50)
  const rem = kg % 50
  if (bundles > 0 && rem > 0) return `${bundles} বান্ডেল + ${rem} KG`
  if (bundles > 0) return `${bundles} বান্ডেল`
  return `${rem} KG`
}

const STATUS_LABEL: Record<string, string> = {
  pending:              'অনুমোদনের অপেক্ষায়',
  awaiting:             'অনুমোদনের অপেক্ষায়',
  approved:             'অনুমোদিত',
  correction_required:  'সংশোধন প্রয়োজন',
  rejected:             'প্রত্যাখ্যাত',
  cancelled:            'বাতিল',
}
const STATUS_COLOR: Record<string, string> = {
  pending:              'bg-orange-50 text-orange-700',
  awaiting:             'bg-orange-50 text-orange-700',
  approved:             'bg-green-50 text-green-700',
  correction_required:  'bg-yellow-50 text-yellow-700',
  rejected:             'bg-red-50 text-red-700',
  cancelled:            'bg-gray-100 text-gray-500',
}

export default function MyStaffSalesList() {
  const navigate = useNavigate()
  const [params]  = useSearchParams()

  const [rows, setRows]           = useState<StaffSaleRow[]>([])
  const [loading, setLoading]     = useState(true)
  const [dateFilter, setDateFilter] = useState<DateFilter>('week')
  const [statusFilter, setStatusFilter] = useState<string>(params.get('status') ?? '')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo]     = useState(todayDhaka())

  function getDateRange(): { from: string | null; to: string | null } {
    const t = todayDhaka()
    if (dateFilter === 'today')     return { from: t, to: t }
    if (dateFilter === 'yesterday') return { from: yesterday(), to: yesterday() }
    if (dateFilter === 'week')      return { from: weekStart(), to: t }
    return {
      from: customFrom || null,
      to:   customTo   || null,
    }
  }

  const load = useCallback(async () => {
    setLoading(true)
    const { from, to } = getDateRange()
    const { data, error } = await supabase.rpc('fn_get_my_sales_operational', {
      p_limit:     200,
      p_offset:    0,
      p_date_from: from,
      p_date_to:   to,
      p_status:    statusFilter || null,
    })
    if (!error && data) setRows(data as StaffSaleRow[])
    setLoading(false)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateFilter, statusFilter, customFrom, customTo])

  useEffect(() => { load() }, [load])

  return (
    <MobileLayout>
      <div className="min-h-screen bg-gray-50 pb-28">

        {/* Header */}
        <div className="bg-green-700 text-white px-4 py-4 sticky top-0 z-10">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate('/dashboard')} className="text-white/70 active:text-white">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <h1 className="text-lg font-bold flex-1">আমার বিক্রয় এন্ট্রি</h1>
            <button
              onClick={() => navigate('/entry/sales')}
              className="bg-white/20 text-white text-xs font-bold px-3 py-1.5 rounded-xl active:bg-white/30"
            >
              + নতুন
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="px-4 py-3 bg-white border-b border-gray-100 space-y-2">
          {/* Date filter chips */}
          <div className="flex gap-2 overflow-x-auto pb-1">
            {(['today','yesterday','week','custom'] as DateFilter[]).map(f => (
              <button
                key={f}
                onClick={() => setDateFilter(f)}
                className={`flex-shrink-0 text-xs font-semibold px-3 py-1.5 rounded-full transition-colors ${
                  dateFilter === f ? 'bg-green-700 text-white' : 'bg-gray-100 text-gray-600'
                }`}
              >
                {{ today: 'আজ', yesterday: 'গতকাল', week: 'সপ্তাহ', custom: 'কাস্টম' }[f]}
              </button>
            ))}
          </div>

          {dateFilter === 'custom' && (
            <div className="flex gap-2">
              <input type="date" value={customFrom} onChange={e => setCustomFrom(e.target.value)}
                className="flex-1 text-xs border border-gray-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-green-400" />
              <span className="text-gray-400 self-center">—</span>
              <input type="date" value={customTo} onChange={e => setCustomTo(e.target.value)}
                className="flex-1 text-xs border border-gray-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-green-400" />
            </div>
          )}

          {/* Status filter */}
          <div className="flex gap-2 overflow-x-auto pb-1">
            {[
              { key: '',                   label: 'সব' },
              { key: 'pending',            label: 'অপেক্ষায়' },
              { key: 'approved',           label: 'অনুমোদিত' },
              { key: 'correction_required',label: 'সংশোধন' },
              { key: 'rejected',           label: 'প্রত্যাখ্যাত' },
            ].map(s => (
              <button
                key={s.key}
                onClick={() => setStatusFilter(s.key)}
                className={`flex-shrink-0 text-xs font-semibold px-3 py-1.5 rounded-full transition-colors ${
                  statusFilter === s.key ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* List */}
        <div className="px-4 pt-3 space-y-2">
          {loading && (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="bg-white rounded-2xl border border-gray-200 p-4 space-y-2">
                <div className="h-4 bg-gray-100 rounded w-3/4 animate-pulse" />
                <div className="h-3 bg-gray-100 rounded w-1/2 animate-pulse" />
              </div>
            ))
          )}

          {!loading && rows.length === 0 && (
            <div className="text-center py-16">
              <p className="text-4xl mb-3">📭</p>
              <p className="text-sm text-gray-500">এই সময়কালে কোনো এন্ট্রি নেই</p>
              <button
                onClick={() => navigate('/entry/sales')}
                className="mt-4 bg-green-700 text-white text-sm font-bold px-6 py-2.5 rounded-xl active:bg-green-800"
              >
                নতুন বিক্রয় এন্ট্রি করুন
              </button>
            </div>
          )}

          {!loading && rows.map(row => (
            <SaleCard key={row.id} row={row} />
          ))}
        </div>
      </div>
    </MobileLayout>
  )
}

function SaleCard({ row }: { row: StaffSaleRow }) {
  const kg = row.qty_out_kg
  const bundles = row.bundle_count
  const statusKey = row.approval_status?.toLowerCase() ?? 'pending'

  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
      {/* Card header */}
      <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
        <div>
          <p className="text-xs font-mono text-gray-400">{row.reference ?? '—'}</p>
          <p className="text-sm font-bold text-gray-800 mt-0.5">{row.party_name}</p>
        </div>
        <div className="text-right">
          <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${STATUS_COLOR[statusKey] ?? 'bg-gray-100 text-gray-500'}`}>
            {STATUS_LABEL[statusKey] ?? statusKey}
          </span>
          <p className="text-xs text-gray-400 mt-1">{row.entry_date}</p>
        </div>
      </div>

      {/* Product info */}
      <div className="px-4 py-3">
        <p className="text-sm font-semibold text-gray-800">{row.product_name}</p>
        {row.product_size && (
          <p className="text-xs text-gray-400 mt-0.5">সাইজ: {row.product_size}</p>
        )}
        <div className="flex items-center gap-3 mt-2">
          <div className="bg-green-50 rounded-lg px-2.5 py-1.5">
            <p className="text-xs text-green-600 font-semibold">{fmtKg(kg)}</p>
          </div>
          {bundles > 0 && (
            <p className="text-xs text-gray-500">{toBn(bundles)} বান্ডেল</p>
          )}
        </div>
        {row.description && (
          <p className="text-xs text-gray-400 mt-2 italic">"{row.description}"</p>
        )}
      </div>
    </div>
  )
}
