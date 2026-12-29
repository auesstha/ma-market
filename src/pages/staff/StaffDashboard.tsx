/**
 * StaffDashboard — Restricted operational dashboard for Sales Entry Only staff.
 * Shows only own sales counts and quantities — NO financial totals, NO business-wide data.
 */
import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'

interface DashboardCounts {
  today_count:        number
  today_total_kg:     number
  yesterday_count:    number
  yesterday_total_kg: number
  pending_approval:   number
  approved_count:     number
  correction_needed:  number
  rejected_count:     number
  week_count:         number
  week_total_kg:      number
}

function dhakaDateFull() {
  return new Date().toLocaleDateString('bn-BD', {
    timeZone: 'Asia/Dhaka', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  })
}
function dhakaTime() {
  return new Date().toLocaleTimeString('bn-BD', {
    timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit',
  })
}
function greeting(name: string) {
  const h = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' })).getHours()
  const prefix = h < 12 ? 'সুপ্রভাত' : h < 17 ? 'শুভ অপরাহ্ন' : 'শুভ সন্ধ্যা'
  return `${prefix}, ${name}`
}
function fmtKg(kg: number) {
  if (kg === 0) return '০ KG'
  const bundles = Math.floor(kg / 50)
  const rem     = kg % 50
  if (bundles > 0 && rem > 0) return `${bundles} বান্ডেল + ${rem} KG`
  if (bundles > 0) return `${bundles} বান্ডেল`
  return `${rem} KG`
}
function toBn(n: number) {
  return String(Math.round(n)).replace(/[0-9]/g, d => '০১২৩৪৫৬৭৮৯'[+d])
}

export default function StaffDashboard() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [counts, setCounts] = useState<DashboardCounts | null>(null)
  const [loading, setLoading] = useState(true)
  const [time, setTime] = useState(dhakaTime())

  // Live clock
  useEffect(() => {
    const id = setInterval(() => setTime(dhakaTime()), 60000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    supabase.rpc('fn_get_my_sales_dashboard_counts').then(({ data }) => {
      if (data?.[0]) setCounts(data[0] as DashboardCounts)
      setLoading(false)
    })
  }, [])

  const name = profile?.full_name ?? profile?.email ?? 'ব্যবহারকারী'

  return (
    <MobileLayout>
      <div className="min-h-screen bg-gray-50 pb-28">

        {/* Header */}
        <div className="bg-green-700 text-white px-4 pt-safe pb-5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-green-200">{dhakaDateFull()}</span>
            <span className="text-xs text-green-200">{time}</span>
          </div>
          <h1 className="text-xl font-black">{greeting(name)}</h1>
          <p className="text-xs text-green-200 mt-0.5">শুধু বিক্রয় এন্ট্রি · রেট ছাড়া</p>
        </div>

        {/* Quick actions */}
        <div className="px-4 -mt-3 grid grid-cols-2 gap-3 mb-4">
          <button
            onClick={() => navigate('/entry/sales')}
            className="bg-white rounded-2xl shadow-sm border border-green-100 p-4 flex flex-col items-center gap-2 active:scale-95 transition-transform"
          >
            <div className="w-12 h-12 bg-green-100 rounded-xl flex items-center justify-center text-2xl">🛒</div>
            <span className="text-sm font-bold text-gray-800">নতুন বিক্রয়</span>
            <span className="text-xs text-gray-400">স্মার্ট ফর্ম</span>
          </button>
          <button
            onClick={() => navigate('/entry/quick-sale')}
            className="bg-white rounded-2xl shadow-sm border border-blue-100 p-4 flex flex-col items-center gap-2 active:scale-95 transition-transform"
          >
            <div className="w-12 h-12 bg-blue-100 rounded-xl flex items-center justify-center text-2xl">⚡</div>
            <span className="text-sm font-bold text-gray-800">দ্রুত বিক্রয়</span>
            <span className="text-xs text-gray-400">কুইক ফর্ম</span>
          </button>
        </div>

        {/* Today stats */}
        <div className="px-4 mb-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="bg-gray-50 px-4 py-2.5 border-b border-gray-100">
              <p className="text-xs font-bold text-gray-500 uppercase">আজকের সারাংশ</p>
            </div>
            <div className="grid grid-cols-2 divide-x divide-gray-100">
              <div className="px-4 py-4">
                <p className="text-xs text-gray-400 mb-1">আজকের এন্ট্রি</p>
                {loading
                  ? <div className="h-6 w-12 bg-gray-100 rounded animate-pulse" />
                  : <p className="text-2xl font-black text-green-700">{toBn(counts?.today_count ?? 0)}</p>}
                <p className="text-xs text-gray-400 mt-0.5">টি চালান</p>
              </div>
              <div className="px-4 py-4">
                <p className="text-xs text-gray-400 mb-1">আজকের পরিমাণ</p>
                {loading
                  ? <div className="h-6 w-20 bg-gray-100 rounded animate-pulse" />
                  : <p className="text-lg font-black text-green-700">{counts ? fmtKg(counts.today_total_kg) : '—'}</p>}
              </div>
            </div>
            <div className="border-t border-gray-100 grid grid-cols-2 divide-x divide-gray-100">
              <div className="px-4 py-3">
                <p className="text-xs text-gray-400 mb-1">গতকালের এন্ট্রি</p>
                {loading
                  ? <div className="h-5 w-10 bg-gray-100 rounded animate-pulse" />
                  : <p className="text-lg font-bold text-gray-700">{toBn(counts?.yesterday_count ?? 0)}</p>}
                <p className="text-xs text-gray-400 mt-0.5">টি চালান</p>
              </div>
              <div className="px-4 py-3">
                <p className="text-xs text-gray-400 mb-1">এই সপ্তাহ</p>
                {loading
                  ? <div className="h-5 w-16 bg-gray-100 rounded animate-pulse" />
                  : <p className="text-lg font-bold text-gray-700">{counts ? fmtKg(counts.week_total_kg) : '—'}</p>}
              </div>
            </div>
          </div>
        </div>

        {/* Approval status */}
        <div className="px-4 mb-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="bg-gray-50 px-4 py-2.5 border-b border-gray-100">
              <p className="text-xs font-bold text-gray-500 uppercase">অনুমোদনের অবস্থা</p>
            </div>
            <div className="divide-y divide-gray-100">
              <StatusRow
                label="অনুমোদনের অপেক্ষায়"
                count={counts?.pending_approval ?? 0}
                loading={loading}
                color="text-orange-600"
                bg="bg-orange-50"
                onClick={() => navigate('/my-sales?status=pending')}
              />
              <StatusRow
                label="অনুমোদিত"
                count={counts?.approved_count ?? 0}
                loading={loading}
                color="text-green-700"
                bg="bg-green-50"
                onClick={() => navigate('/my-sales?status=approved')}
              />
              <StatusRow
                label="সংশোধন প্রয়োজন"
                count={counts?.correction_needed ?? 0}
                loading={loading}
                color="text-yellow-700"
                bg="bg-yellow-50"
                onClick={() => navigate('/my-sales?status=correction_required')}
              />
              <StatusRow
                label="প্রত্যাখ্যাত"
                count={counts?.rejected_count ?? 0}
                loading={loading}
                color="text-red-600"
                bg="bg-red-50"
                onClick={() => navigate('/my-sales?status=rejected')}
              />
            </div>
          </div>
        </div>

        {/* My sales shortcut */}
        <div className="px-4">
          <button
            onClick={() => navigate('/my-sales')}
            className="w-full bg-white border border-gray-200 rounded-2xl shadow-sm px-4 py-4 flex items-center justify-between active:bg-gray-50 transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-blue-50 rounded-xl flex items-center justify-center text-xl">📋</div>
              <div className="text-left">
                <p className="text-sm font-bold text-gray-800">আমার সব বিক্রয়</p>
                <p className="text-xs text-gray-400">সম্পূর্ণ তালিকা দেখুন</p>
              </div>
            </div>
            <svg className="w-5 h-5 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>

      </div>
    </MobileLayout>
  )
}

interface StatusRowProps {
  label: string
  count: number
  loading: boolean
  color: string
  bg: string
  onClick: () => void
}
function StatusRow({ label, count, loading, color, bg, onClick }: StatusRowProps) {
  return (
    <button
      onClick={onClick}
      className="w-full px-4 py-3 flex items-center justify-between active:bg-gray-50 transition-colors"
    >
      <span className="text-sm text-gray-700">{label}</span>
      {loading
        ? <div className="h-5 w-8 bg-gray-100 rounded animate-pulse" />
        : count > 0
          ? <span className={`${bg} ${color} text-xs font-bold px-2.5 py-1 rounded-full`}>{toBn(count)}</span>
          : <span className="text-xs text-gray-300 font-semibold">০</span>}
    </button>
  )
}
