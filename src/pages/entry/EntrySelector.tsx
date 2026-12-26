import { useState, useEffect, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { formatBDT } from '../../utils/formatBDT'
import MobileLayout from '../../components/layout/MobileLayout'

// ── Permission module map ──────────────────────────────────────────────────────
type EntryKey = string

const ENTRY_MODULE: Record<EntryKey, string> = {
  // Sales & customers
  sale:                        'customers',
  smart_sales:                 'customers',
  customer_collection:         'customers',
  customer_advance:            'customers',
  sales_discount:              'customers',
  sales_return:                'customers',
  new_order:                   'customers',
  order_list:                  'customers',
  // Purchase & suppliers
  purchase:                    'suppliers',
  smart_purchase:              'suppliers',
  purchase_payment:            'suppliers',
  supplier_advance:            'suppliers',
  purchase_discount:           'suppliers',
  // Cashbook / expense
  expense:                     'cashbook',
  maintenance_expense:         'cashbook',
  other_expense:               'cashbook',
  other_payment:               'cashbook',
  other_receipt:               'cashbook',
  other_income:                'cashbook',
  opening_balance:             'cashbook',
  job_work_payment:            'cashbook',
  // Workers & payroll
  wage_payment:                'workers_payroll',
  worker_advance:              'workers_payroll',
  worker_bonus:                'workers_payroll',
  worker_donation:             'workers_payroll',
  worker_advance_adjustment:   'workers_payroll',
  daily_attendance:            'workers_payroll',
  weekly_attendance:           'workers_payroll',
  wage_bill:                   'workers_payroll',
  // Outside labour
  outside_labour:              'outside_labour',
  outside_labour_payment:      'outside_labour',
  outside_labour_advance:      'outside_labour',
  // Production & stock
  production:                  'production',
  material_purchase:           'stock',
  material_issue:              'stock',
  physical_count:              'stock',
  job_work_issue:              'production',
  job_work_return:             'production',
  // Loans & investor
  loan_received:               'loans',
  loan_installment:            'loans',
  investor_capital_receipt:    'loans',
  investor_return_payment:     'loans',
  investor_capital_refund:     'loans',
  // Trips & bhatti
  trip:                        'trips',
  bhatti:                      'bhatti',
}

interface EntryItem {
  key: EntryKey
  label: string
  labelEn: string
  aliases: string[]       // Bengali/English search aliases
  path: string
  icon: string
  module: string
  color?: string          // bg for quick card
  textColor?: string
}

// ── All entry items ───────────────────────────────────────────────────────────
const ALL_ENTRIES: EntryItem[] = [
  // A: বিক্রয়
  { key: 'smart_sales',          label: 'পণ্য বিক্রয়',                labelEn: 'Smart Sales',           aliases: ['বিক্রয়','sales','sale','বিক্রি','invoice'], path: '/entry/sales',                      icon: '🛍️', module: 'customers', color: 'bg-green-700',  textColor: 'text-white' },
  { key: 'new_order',            label: 'নতুন অর্ডার',                 labelEn: 'New Order',              aliases: ['order','অর্ডার'],                            path: '/orders/new',                       icon: '📋', module: 'customers' },
  { key: 'order_list',           label: 'অর্ডার তালিকা',               labelEn: 'Order List',             aliases: ['order list','অর্ডার তালিকা'],                path: '/orders',                           icon: '📃', module: 'customers' },
  { key: 'sales_return',         label: 'বিক্রয় ফেরত',                labelEn: 'Sales Return',           aliases: ['return','ফেরত'],                             path: '/entry/sales-return',               icon: '↩️', module: 'customers' },
  // B: টাকা গ্রহণ / রসিদ
  { key: 'customer_collection',  label: 'দোকান আদায়',                 labelEn: 'Shop Collection',       aliases: ['collection','আদায়','receive','ক্রেতা'],     path: '/entry/cashbook?type=customer_collection', icon: '💵', module: 'customers', color: 'bg-emerald-600', textColor: 'text-white' },
  { key: 'customer_advance',     label: 'দোকান অগ্রিম',                labelEn: 'Shop Advance',          aliases: ['advance','অগ্রিম','ক্রেতা'],                 path: '/entry/cashbook?type=customer_advance',    icon: '⬆️', module: 'customers' },
  { key: 'other_income',         label: 'অন্যান্য আয়',                labelEn: 'Other Income',          aliases: ['income','আয়'],                               path: '/entry/cashbook?type=other_income',        icon: '📈', module: 'cashbook' },
  { key: 'other_receipt',        label: 'অন্যান্য রসিদ',               labelEn: 'Other Receipt',         aliases: ['receipt','রসিদ'],                            path: '/entry/cashbook?type=other_receipt',       icon: '🧾', module: 'cashbook' },
  // C: পরিশোধ ও খরচ
  { key: 'expense',              label: 'ব্যয়',                        labelEn: 'Expense',               aliases: ['খরচ','expense','ব্যয়'],                      path: '/entry/cashbook?type=expense',             icon: '📤', module: 'cashbook',  color: 'bg-rose-600',   textColor: 'text-white' },
  { key: 'maintenance_expense',  label: 'রক্ষণাবেক্ষণ ব্যয়',          labelEn: 'Maintenance',           aliases: ['maintenance','মেরামত','রক্ষণাবেক্ষণ'],      path: '/entry/cashbook?type=maintenance_expense', icon: '🔧', module: 'cashbook' },
  { key: 'other_expense',        label: 'অন্যান্য ব্যয়',               labelEn: 'Other Expense',         aliases: ['other expense','অন্যান্য'],                  path: '/entry/cashbook?type=other_expense',       icon: '🗂️', module: 'cashbook' },
  { key: 'other_payment',        label: 'অন্যান্য পরিশোধ',             labelEn: 'Other Payment',         aliases: ['other payment'],                             path: '/entry/cashbook?type=other_payment',       icon: '💳', module: 'cashbook' },
  // D: সমন্বয় ও বিশেষ এন্ট্রি
  { key: 'sales_discount',       label: 'বিক্রয় ছাড়',                labelEn: 'Sales Discount',        aliases: ['sales discount','ছাড়'],                      path: '/entry/cashbook?type=sales_discount',      icon: '🎫', module: 'customers' },
  { key: 'opening_balance',      label: 'প্রারম্ভিক ব্যালেন্স',        labelEn: 'Opening Balance',       aliases: ['opening','প্রারম্ভিক','balance'],            path: '/entry/cashbook?type=opening_balance',     icon: '🗄️', module: 'cashbook' },
]

// ── Quick entry keys (shown as prominent top cards) ───────────────────────────
const QUICK_ENTRY_KEYS = [
  'smart_sales',
  'customer_collection',
  'expense',
  'new_order',
  'sales_return',
  'sales_discount',
]

// ── Accordion category definitions ───────────────────────────────────────────
interface AccordionCat {
  id: string
  label: string
  icon: string
  iconBg: string
  keys: EntryKey[]
}

const ACCORDION_CATS: AccordionCat[] = [
  {
    id: 'sales',
    label: 'বিক্রয়',
    icon: '🛍️',
    iconBg: 'bg-green-100',
    keys: ['smart_sales','new_order','order_list','sales_return','sales_discount'],
  },
  {
    id: 'receipts',
    label: 'টাকা গ্রহণ / রসিদ',
    icon: '💵',
    iconBg: 'bg-emerald-100',
    keys: ['customer_collection','customer_advance','other_income','other_receipt'],
  },
  {
    id: 'payments',
    label: 'পরিশোধ ও খরচ',
    icon: '📤',
    iconBg: 'bg-red-100',
    keys: ['expense','maintenance_expense','other_expense','other_payment'],
  },
  {
    id: 'adjustments',
    label: 'সমন্বয় ও বিশেষ এন্ট্রি',
    icon: '⚖️',
    iconBg: 'bg-purple-100',
    keys: ['opening_balance'],
  },
]

const ENTRY_MAP = Object.fromEntries(ALL_ENTRIES.map(e => [e.key, e])) as Record<string, EntryItem>

function dhakaDate(): string {
  return new Date().toLocaleDateString('bn-BD', {
    timeZone: 'Asia/Dhaka',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

const LS_OPEN_KEY = 'ec_open_cats'
const LS_FAV_KEY_PREFIX = 'ec_favs_'
const LS_RECENT_KEY_PREFIX = 'ec_recent_'

function loadOpenCats(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(LS_OPEN_KEY) ?? '[]')) } catch { return new Set() }
}
function saveOpenCats(s: Set<string>) {
  localStorage.setItem(LS_OPEN_KEY, JSON.stringify([...s]))
}
function loadFavs(uid: string): string[] {
  try { return JSON.parse(localStorage.getItem(LS_FAV_KEY_PREFIX + uid) ?? '[]') } catch { return [] }
}
function saveFavs(uid: string, favs: string[]) {
  localStorage.setItem(LS_FAV_KEY_PREFIX + uid, JSON.stringify(favs))
}
function loadRecent(uid: string): string[] {
  try { return JSON.parse(localStorage.getItem(LS_RECENT_KEY_PREFIX + uid) ?? '[]') } catch { return [] }
}
function pushRecent(uid: string, key: string) {
  const prev = loadRecent(uid).filter(k => k !== key)
  localStorage.setItem(LS_RECENT_KEY_PREFIX + uid, JSON.stringify([key, ...prev].slice(0, 5)))
}

export default function EntrySelector() {
  const navigate = useNavigate()
  const { profile, hasPermission } = useAuth()
  const uid = profile?.id ?? 'guest'
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [cashPos, setCashPos] = useState<{ name: string; type: string; balance: number }[]>([])
  const [search, setSearch] = useState('')
  const [openCats, setOpenCats] = useState<Set<string>>(() => loadOpenCats())
  const [favKeys, setFavKeys] = useState<string[]>(() => loadFavs(uid))
  const [recentKeys, setRecentKeys] = useState<string[]>(() => loadRecent(uid))
  const [favEditMode, setFavEditMode] = useState(false)
  const [, setExpandedAccordion] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    supabase
      .from('v_cash_position')
      .select('name, type, balance')
      .order('type')
      .then(({ data }) => { if (data) setCashPos(data as { name: string; type: string; balance: number }[]) })
  }, [])

  // Permission filter
  function canUse(key: EntryKey): boolean {
    if (isAdmin) return true
    const mod = ENTRY_MODULE[key] ?? 'cashbook'
    return hasPermission(mod, 'can_create')
  }

  // Navigate and track recent
  function go(item: EntryItem) {
    pushRecent(uid, item.key)
    setRecentKeys(loadRecent(uid))
    navigate(item.path)
  }

  // Toggle open category
  function toggleCat(id: string) {
    const next = new Set(openCats)
    if (next.has(id)) next.delete(id); else next.add(id)
    setOpenCats(next)
    saveOpenCats(next)
  }

  // Toggle favourite
  function toggleFav(key: string) {
    const next = favKeys.includes(key) ? favKeys.filter(k => k !== key) : [...favKeys, key].slice(0, 8)
    setFavKeys(next)
    saveFavs(uid, next)
  }

  // Filtered search results
  const searchResults = useMemo(() => {
    if (!search.trim()) return []
    const q = search.toLowerCase().trim()
    return ALL_ENTRIES.filter(e => {
      if (!canUse(e.key)) return false
      return (
        e.label.includes(q) ||
        e.labelEn.toLowerCase().includes(q) ||
        e.aliases.some(a => a.toLowerCase().includes(q))
      )
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, isAdmin])

  // Quick cards (permission-filtered)
  const quickEntries = useMemo(
    () => QUICK_ENTRY_KEYS.map(k => ENTRY_MAP[k]).filter(Boolean).filter(e => canUse(e.key)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isAdmin]
  )

  // Favourite items (filter removed permissions)
  const favItems = useMemo(
    () => favKeys.map(k => ENTRY_MAP[k]).filter(Boolean).filter(e => canUse(e.key)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [favKeys, isAdmin]
  )

  // Recent items (filter removed permissions)
  const recentItems = useMemo(
    () => recentKeys.map(k => ENTRY_MAP[k]).filter(Boolean).filter(e => canUse(e.key)).slice(0, 5),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recentKeys, isAdmin]
  )

  // Cash + bank
  const cashBal  = cashPos.filter(a => a.type === 'cash').reduce((s, a) => s + a.balance, 0)
  const bankBal  = cashPos.filter(a => a.type === 'bank').reduce((s, a) => s + a.balance, 0)
  const hasCashPerm = isAdmin || hasPermission('cashbook', 'can_view')

  // Quick card colors
  const QUICK_COLORS: Record<string, string> = {
    smart_sales:       'bg-green-700',
    smart_purchase:    'bg-red-700',
    expense:           'bg-rose-600',
    customer_collection: 'bg-emerald-600',
    purchase_payment:  'bg-orange-600',
    production:        'bg-teal-700',
    daily_attendance:  'bg-blue-700',
    new_order:         'bg-indigo-600',
    wage_payment:      'bg-slate-700',
  }

  const QUICK_ICONS: Record<string, string> = {
    smart_sales: '🛍️', smart_purchase: '🛒', expense: '📤',
    customer_collection: '💵', purchase_payment: '💸', production: '🏭',
    daily_attendance: '📅', new_order: '📋', wage_payment: '💰',
  }

  return (
    <MobileLayout>
      <div className="min-h-screen bg-gray-100">

        {/* ── Header ───────────────────────────────────────────────────────── */}
        <div className="bg-green-800 text-white px-4 pt-4 pb-4 sticky top-0 z-20 shadow-lg">
          {/* Brand row */}
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 bg-white/20 rounded-xl flex items-center justify-center font-black text-sm">🏪</div>
              <div>
                <p className="text-xs text-green-200 leading-none">MA Market</p>
                <p className="text-sm font-black leading-tight">স্মার্ট এন্ট্রি সেন্টার</p>
              </div>
            </div>
            <button
              onClick={() => navigate('/dashboard')}
              className="w-9 h-9 bg-white/15 rounded-xl flex items-center justify-center active:bg-white/30 text-xs"
              title="হোম"
            >
              🏠
            </button>
          </div>

          {/* Date */}
          <p className="text-green-200 text-[11px] mb-2">{dhakaDate()}</p>

          {/* Cash position */}
          {hasCashPerm && cashPos.length > 0 && (
            <div className="grid grid-cols-2 gap-2 mb-3">
              <div className={`rounded-xl px-3 py-2 ${cashBal < 0 ? 'bg-red-500/40' : 'bg-white/15'}`}>
                <p className="text-green-200 text-[10px] leading-none">হাতে নগদ</p>
                <p className={`text-sm font-black mt-0.5 ${cashBal < 0 ? 'text-red-200' : 'text-white'}`}>
                  {formatBDT(cashBal)}
                </p>
                {cashBal < 0 && <p className="text-[9px] text-red-300 mt-0.5">নগদ ঘাটতি</p>}
              </div>
              <div className={`rounded-xl px-3 py-2 ${bankBal < 0 ? 'bg-red-500/40' : 'bg-white/15'}`}>
                <p className="text-green-200 text-[10px] leading-none">ব্যাংক</p>
                <p className={`text-sm font-black mt-0.5 ${bankBal < 0 ? 'text-red-200' : 'text-white'}`}>
                  {formatBDT(bankBal)}
                </p>
                {bankBal < 0 && <p className="text-[9px] text-red-300 mt-0.5">ঘাটতি</p>}
              </div>
            </div>
          )}

          {/* Search bar */}
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">🔍</span>
            <input
              ref={searchRef}
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="কোন এন্ট্রি নিতে চান? খুঁজুন…"
              className="w-full bg-white text-gray-800 rounded-xl pl-9 pr-4 py-2.5 text-sm focus:outline-none placeholder-gray-400 shadow-sm"
            />
          </div>
        </div>

        {/* ── Search Results ────────────────────────────────────────────────── */}
        {search.trim() && (
          <div className="px-4 pt-3 pb-2 space-y-1.5">
            <p className="text-xs font-semibold text-gray-500 mb-2">অনুসন্ধান ফলাফল</p>
            {searchResults.length === 0 ? (
              <div className="bg-white rounded-2xl p-5 text-center text-gray-400 text-sm shadow-sm">কোনো এন্ট্রি পাওয়া যায়নি</div>
            ) : (
              searchResults.map(e => (
                <button key={e.key} onClick={() => go(e)}
                  className="w-full bg-white rounded-xl px-4 py-3 flex items-center gap-3 shadow-sm active:bg-gray-50 text-left">
                  <span className="text-xl w-8 text-center">{e.icon}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-800">{e.label}</p>
                    <p className="text-xs text-gray-400">{e.labelEn}</p>
                  </div>
                  <svg className="w-4 h-4 text-gray-300 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                </button>
              ))
            )}
          </div>
        )}

        {!search.trim() && (
          <div className="px-4 pt-4 pb-6 space-y-5">

            {/* ── Favourites ───────────────────────────────────────────────── */}
            {favItems.length > 0 && (
              <section>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">★ প্রিয় এন্ট্রি</p>
                  <button onClick={() => setFavEditMode(m => !m)}
                    className="text-xs text-blue-600 font-semibold active:opacity-70">
                    {favEditMode ? 'সম্পন্ন' : 'সম্পাদনা'}
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {favItems.map(e => (
                    <div key={e.key} className="relative">
                      <button onClick={() => { if (!favEditMode) go(e) }}
                        className="w-full bg-white rounded-2xl px-2 py-3 shadow-sm active:bg-gray-50 flex flex-col items-center gap-1 text-center">
                        <span className="text-2xl">{e.icon}</span>
                        <span className="text-[11px] font-semibold text-gray-700 leading-tight">{e.label}</span>
                      </button>
                      {favEditMode && (
                        <button onClick={() => toggleFav(e.key)}
                          className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-red-500 rounded-full text-white flex items-center justify-center text-[11px] font-bold shadow">
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* ── Recent ───────────────────────────────────────────────────── */}
            {recentItems.length > 0 && (
              <section>
                <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">🕐 সাম্প্রতিক</p>
                <div className="flex gap-2 overflow-x-auto scrollbar-none pb-1">
                  {recentItems.map(e => (
                    <button key={e.key} onClick={() => go(e)}
                      className="flex-shrink-0 bg-white rounded-xl px-3 py-2.5 shadow-sm active:bg-gray-50 flex flex-col items-center gap-1 w-20">
                      <span className="text-xl">{e.icon}</span>
                      <span className="text-[10px] font-semibold text-gray-600 leading-tight text-center">{e.label}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* ── Quick Entry Grid ──────────────────────────────────────────── */}
            {quickEntries.length > 0 && (
              <section>
                <div className="flex items-center justify-between mb-2.5">
                  <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">⚡ দ্রুত এন্ট্রি</p>
                  <button onClick={() => setFavEditMode(m => !m)}
                    className="text-xs text-gray-400 active:opacity-70">প্রিয়তে যোগ করুন</button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {quickEntries.map(e => {
                    const bg = QUICK_COLORS[e.key] ?? 'bg-gray-700'
                    const icon = QUICK_ICONS[e.key] ?? e.icon
                    const isFav = favKeys.includes(e.key)
                    return (
                      <div key={e.key} className="relative">
                        <button
                          onClick={() => { if (!favEditMode) go(e) }}
                          className={`w-full ${bg} rounded-2xl px-2 py-3.5 flex flex-col items-center gap-1.5 shadow-md active:opacity-85 text-center`}
                        >
                          <span className="text-2xl leading-none">{icon}</span>
                          <span className="text-[11px] font-bold text-white leading-tight">{e.label}</span>
                        </button>
                        {favEditMode && (
                          <button onClick={() => toggleFav(e.key)}
                            className={`absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shadow ${isFav ? 'bg-yellow-400 text-gray-900' : 'bg-gray-300 text-gray-600'}`}>
                            ★
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            {/* ── Accordion Categories ─────────────────────────────────────── */}
            <section>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2.5">সকল এন্ট্রি বিভাগ</p>
              <p className="text-[11px] text-gray-400 mb-3">বিভাগে ক্লিক করলে সংশ্লিষ্ট অপশন খুলবে।</p>
              <div className="space-y-2">
                {ACCORDION_CATS.map(cat => {
                  const items = cat.keys.map(k => ENTRY_MAP[k]).filter(Boolean).filter(e => canUse(e.key))
                  if (items.length === 0) return null
                  const isOpen = openCats.has(cat.id)
                  return (
                    <div key={cat.id} className="bg-white rounded-2xl shadow-sm overflow-hidden">
                      {/* Category header */}
                      <button
                        onClick={() => toggleCat(cat.id)}
                        className="w-full px-4 py-3.5 flex items-center gap-3 active:bg-gray-50"
                      >
                        <div className={`w-9 h-9 ${cat.iconBg} rounded-xl flex items-center justify-center text-xl flex-shrink-0`}>
                          {cat.icon}
                        </div>
                        <div className="flex-1 text-left min-w-0">
                          <p className="text-sm font-bold text-gray-800">{cat.label}</p>
                          <p className="text-[11px] text-gray-400">{items.length}টি অপশন</p>
                        </div>
                        <svg
                          className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-90' : ''}`}
                          fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                        </svg>
                      </button>

                      {/* Expanded items */}
                      {isOpen && (
                        <div className="border-t border-gray-100 px-3 py-2 grid grid-cols-2 gap-1.5">
                          {items.map(e => (
                            <button key={e.key}
                              onClick={() => { go(e); setExpandedAccordion(cat.id) }}
                              className="bg-gray-50 hover:bg-gray-100 active:bg-gray-200 rounded-xl px-3 py-3 flex items-center gap-2.5 text-left transition-colors"
                            >
                              <span className="text-lg flex-shrink-0">{e.icon}</span>
                              <span className="text-xs font-semibold text-gray-700 leading-tight">{e.label}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>

          </div>
        )}

        {/* Invisible spacer for bottom nav */}
        <div className="h-4" />
      </div>
    </MobileLayout>
  )
}
