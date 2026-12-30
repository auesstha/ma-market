import { useNavigate, useLocation } from 'react-router'
import { useState, useEffect, useCallback, type ReactNode } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { supabase } from '../../supabase'
import { useTheme } from '../../contexts/ThemeContext'
import DesktopLayout from './DesktopLayout'
import NotificationCenter from '../NotificationCenter'
import GlobalSearch from '../GlobalSearch'
import WireCalculatorModal from '../calculator/WireCalculatorModal'

// ── Drawer nav structure ─────────────────────────────────────────
// module: which permission module gates this link (null = always visible)
// adminOnly: true = visible only to admin/super_admin
interface NavLink {
  label: string
  path: string
  icon: string
  module?: string        // hasAnyPermission(module) must be true
  adminOnly?: boolean    // role must be super_admin only
  adminOrSuper?: boolean // role must be admin or super_admin
}
interface NavSection {
  header: string
  links: NavLink[]
}

const DRAWER_SECTIONS: NavSection[] = [
  {
    header: 'ড্যাশবোর্ড',
    links: [
      { label: 'ড্যাশবোর্ড', path: '/dashboard', icon: '🏠' },
    ],
  },
  {
    header: 'এন্ট্রি',
    links: [
      { label: 'বিক্রয় এন্ট্রি',   path: '/entry/sales',          icon: '🛒', module: 'customers' },
      { label: 'বিক্রয় রিটার্ন',   path: '/entry/sales-return',   icon: '↩', module: 'customers' },
      { label: 'ক্যাশবুক এন্ট্রি',  path: '/entry',                icon: '💵', module: 'cashbook' },
    ],
  },
  {
    header: 'হিসাব',
    links: [
      { label: 'দোকান লেজার',      path: '/ledger/customers',      icon: '🏪', module: 'customers' },
      { label: 'বকেয়া আদায়',      path: '/ledger/recovery',       icon: '💰', module: 'customers' },
      { label: 'ক্যাশবুক',         path: '/ledger/cashbook',       icon: '📒', module: 'cashbook' },
      { label: 'পেন্ডিং রেট',      path: '/stock/pending-rates',   icon: '⏳', module: 'cashbook' },
      { label: 'রিটার্ন তালিকা',   path: '/returns',               icon: '↩', module: 'customers' },
    ],
  },
  {
    header: 'রিপোর্ট',
    links: [
      { label: 'ক্যাশবুক রিপোর্ট', path: '/ledger/cashbook-report', icon: '📊', module: 'cashbook' },
    ],
  },
  {
    header: 'পরিকল্পনা',
    links: [
      { label: 'দৈনিক পরিকল্পনা', path: '/planner',           icon: '🗺️', module: 'customers' },
      { label: 'প্রতিশ্রুতি',      path: '/planner/promises',  icon: '🤝', module: 'customers' },
      { label: 'সাপ্তাহিক সূচি',   path: '/planner/schedule',  icon: '📅', module: 'customers' },
      { label: 'চেক রেজিস্টার',    path: '/cheques',           icon: '🏦', module: 'customers' },
      { label: 'অর্ডার',           path: '/orders',            icon: '🛒', module: 'customers' },
    ],
  },
  {
    header: 'কাজ',
    links: [
      { label: 'আমার কাজ',          path: '/tasks',          icon: '✅' },
      { label: 'ক্যালেন্ডার',        path: '/tasks/calendar', icon: '📅' },
      { label: 'সব কাজ (অ্যাডমিন)', path: '/admin/tasks',    icon: '📋', adminOnly: true },
    ],
  },
  {
    header: 'বিশ্লেষণ',
    links: [
      { label: 'স্মার্ট ক্যালকুলেটর', path: '/calculator',          icon: '🧮' },
      { label: 'নিষ্ক্রিয় গ্রাহক',   path: '/customers/inactive',  icon: '⚠️', module: 'customers' },
    ],
  },
  {
    header: 'অ্যাডমিন',
    links: [
      { label: 'অনুমোদন কেন্দ্র',  path: '/admin/approvals', icon: '✅', adminOrSuper: true },
      { label: 'ব্যবহারকারী',      path: '/admin/users',   icon: '👥', adminOnly: true },
      { label: 'মাস্টার ডেটা',     path: '/admin/master',  icon: '🗂',  adminOnly: true },
      { label: 'হিসাব স্বাস্থ্য',  path: '/admin/doctor',         icon: '🏥', adminOnly: true },
      { label: 'সিস্টেম স্বাস্থ্য', path: '/admin/system-health', icon: '🩺', adminOnly: true },
      { label: 'ব্যাকআপ',          path: '/admin/backup',         icon: '📥', adminOnly: true },
      { label: 'নির্দেশিকা',       path: '/help',                 icon: '📖', adminOnly: true },
    ],
  },
]

// ── Tab modules for bottom-nav visibility ────────────────────────
const TAB_MODULES: Record<string, string[]> = {
  '/entry':           ['cashbook', 'production', 'workers_payroll', 'outside_labour', 'trips', 'bhatti'],
  '/ledger/cashbook': ['cashbook', 'suppliers', 'customers', 'loans'],
  '/stock/products':  ['stock', 'production', 'bhatti'],
  '/tasks':           [],
}

// ── Bottom-nav icons ─────────────────────────────────────────────
function IconPlus({ active }: { active: boolean }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill={active ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"
      className="w-[22px] h-[22px]">
      <circle cx="12" cy="12" r="9" fill={active ? 'currentColor' : 'none'} className={active ? 'opacity-15' : ''} />
      <path d="M12 8v8M8 12h8" />
    </svg>
  )
}

function IconBook({ active }: { active: boolean }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"
      className="w-[22px] h-[22px]">
      {active
        ? <><rect x="3" y="3" width="18" height="18" rx="3" fill="currentColor" fillOpacity="0.15" stroke="currentColor"/><path d="M9 7h6M9 11h6M9 15h4" /></>
        : <><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 7h6M9 11h6M9 15h4" /></>}
    </svg>
  )
}

function IconHome({ active }: { active: boolean }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"
      className="w-[22px] h-[22px]">
      {active
        ? <path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" fill="currentColor" fillOpacity="0.15"/>
        : <path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />}
    </svg>
  )
}

function IconTask({ active }: { active: boolean }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"
      className="w-[22px] h-[22px]">
      {active
        ? <><rect x="3" y="3" width="18" height="18" rx="3" fill="currentColor" fillOpacity="0.15" stroke="currentColor"/><path d="M8 12l2.5 2.5L16 9"/></>
        : <><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 12l2.5 2.5L16 9"/></>}
    </svg>
  )
}

function IconMenu({ active }: { active: boolean }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"
      className="w-[22px] h-[22px]">
      {active
        ? <><rect x="3" y="3" width="18" height="18" rx="3" fill="currentColor" fillOpacity="0.15" stroke="currentColor"/>
            <path d="M7 8h10M7 12h10M7 16h6"/></>
        : <><path d="M4 6h16M4 12h16M4 18h10"/></>}
    </svg>
  )
}

// ── Tab config ───────────────────────────────────────────────────
const TABS = [
  { path: '/entry',           label: 'এন্ট্রি',   Icon: IconPlus },
  { path: '/ledger/cashbook', label: 'ক্যাশবুক',  Icon: IconBook },
  { path: '/dashboard',       label: 'হোম',       Icon: IconHome },
  { path: '/tasks',           label: 'কাজ',       Icon: IconTask },
]

// Restricted navigation for Sales Entry Only staff
const STAFF_ONLY_DRAWER_SECTIONS: NavSection[] = [
  {
    header: 'ড্যাশবোর্ড',
    links: [
      { label: 'আমার ড্যাশবোর্ড', path: '/dashboard', icon: '🏠' },
    ],
  },
  {
    header: 'বিক্রয়',
    links: [
      { label: 'নতুন বিক্রয় এন্ট্রি', path: '/entry/sales',      icon: '🛒' },
      { label: 'দ্রুত বিক্রয়',         path: '/entry/quick-sale', icon: '⚡' },
      { label: 'আমার বিক্রয় এন্ট্রি',  path: '/my-sales',         icon: '📋' },
    ],
  },
  {
    header: 'অন্যান্য',
    links: [
      { label: 'আমার কাজ', path: '/tasks', icon: '✅' },
    ],
  },
]

interface Props { children: ReactNode }

export default function MobileLayout({ children }: Props) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { profile, signOut, hasAnyPermission, isSalesEntryOnly } = useAuth()
  const { isDark, toggleTheme } = useTheme()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [isWide, setIsWide] = useState(() => window.innerWidth >= 1024)
  const [notifCount, setNotifCount] = useState(0)
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0)

  const handleUnreadChange = useCallback((count: number) => {
    setNotifCount(count)
  }, [])

  useEffect(() => {
    function onResize() { setIsWide(window.innerWidth >= 1024) }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Close drawer on route change
  useEffect(() => { setDrawerOpen(false) }, [pathname])

  const { isSuperAdmin } = useAuth()

  // Fetch pending approval count for admin/super_admin
  const isAdminUser = profile?.role === 'super_admin' || profile?.role === 'admin'
  useEffect(() => {
    if (!isAdminUser) return
    async function fetchPendingCount() {
      const { count } = await supabase
        .from('transactions')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending_approval')
        .eq('is_deleted', false)
      setPendingApprovalCount(count ?? 0)
    }
    fetchPendingCount()
    const channel = supabase.channel('pending-approval-badge')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions' }, fetchPendingCount)
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [isAdminUser])

  function tabVisible(path: string): boolean {
    if (path === '/dashboard') return true
    const modules = TAB_MODULES[path] ?? []
    if (modules.length === 0) return true  // tasks tab, always visible
    return modules.some(m => hasAnyPermission(m))
  }

  function linkVisible(link: NavLink): boolean {
    if (link.adminOnly) return isSuperAdmin        // super_admin only
    if (link.adminOrSuper) return isAdminUser      // admin or super_admin
    if (!link.module) return true
    return hasAnyPermission(link.module)
  }

  function isActive(path: string) {
    if (path === '/dashboard') return pathname === '/dashboard'
    return pathname.startsWith(path)
  }

  async function handleSignOut() {
    await signOut()
    navigate('/login', { replace: true })
  }

  // Desktop (≥1024px): ALL roles get the full-width sidebar layout
  if (isWide) {
    return <DesktopLayout>{children}</DesktopLayout>
  }

  const displayName = profile?.full_name ?? profile?.email ?? ''

  return (
    <div className={`min-h-screen ${isDark ? 'bg-gray-900' : 'bg-gray-50'}`}>
      <div className="w-full min-h-screen relative flex flex-col">

        {/* Scrollable content */}
        <div className="flex-1 pb-nav overflow-y-auto scroll-smooth">
          {children}
        </div>

        {/* Bottom nav */}
        <nav className={`fixed bottom-0 left-0 right-0 w-full z-50 nav-safe shadow-[0_-1px_12px_rgba(0,0,0,0.08)] border-t ${isDark ? 'bg-gray-900 border-gray-700' : 'bg-white border-gray-200'}`}>
          <div className="flex h-[58px]">
            {(isSalesEntryOnly
              ? [
                  { path: '/entry/sales',  label: 'বিক্রয়',    Icon: IconPlus },
                  { path: '/my-sales',     label: 'আমার',      Icon: IconBook },
                  { path: '/dashboard',    label: 'হোম',       Icon: IconHome },
                  { path: '/tasks',        label: 'কাজ',       Icon: IconTask },
                ]
              : TABS.filter(tab => tabVisible(tab.path))
            ).map(tab => {
              const active = isActive(tab.path)
              const isCenter = tab.path === '/dashboard'

              if (isCenter) {
                return (
                  <button key={tab.path} onClick={() => navigate(tab.path)}
                    className="flex-1 flex flex-col items-center justify-center gap-0.5 relative">
                    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-all duration-150 active:scale-90 ${
                      active ? 'bg-blue-700 text-white shadow-lg shadow-blue-200' : 'bg-blue-50 text-blue-700'
                    }`}>
                      <tab.Icon active={active} />
                    </div>
                  </button>
                )
              }

              return (
                <button key={tab.path} onClick={() => navigate(tab.path)}
                  className="flex-1 flex flex-col items-center justify-center gap-0.5 active:opacity-70 transition-opacity duration-100 relative">
                  <span className={`relative ${active ? 'text-blue-700' : 'text-gray-400'}`}>
                    <tab.Icon active={active} />
                    {tab.path === '/tasks' && notifCount > 0 && (
                      <span className="absolute -top-1 -right-1.5 w-4 h-4 bg-red-500 text-white text-[9px] font-bold rounded-full flex items-center justify-center leading-none">
                        {notifCount > 9 ? '9+' : notifCount}
                      </span>
                    )}
                  </span>
                  <span className={`text-[10px] font-semibold leading-none ${active ? 'text-blue-700' : 'text-gray-400'}`}>
                    {tab.label}
                  </span>
                  {active && <span className="absolute bottom-1.5 w-1 h-1 rounded-full bg-blue-700" />}
                </button>
              )
            })}

            {/* Notification bell button */}
            <button onClick={() => setNotifOpen(true)}
              className="flex-1 flex flex-col items-center justify-center gap-0.5 active:opacity-70 transition-opacity duration-100 relative">
              <span className="relative text-gray-400">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="w-[22px] h-[22px]">
                  <path d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6 6 0 10-12 0v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                </svg>
                {notifCount > 0 && (
                  <span className="absolute -top-1 -right-1.5 w-4 h-4 bg-red-500 text-white text-[9px] font-bold rounded-full flex items-center justify-center leading-none">
                    {notifCount > 9 ? '9+' : notifCount}
                  </span>
                )}
              </span>
              <span className="text-[10px] font-semibold leading-none text-gray-400">বিজ্ঞপ্তি</span>
            </button>

            {/* Menu (drawer) button — always last */}
            <button onClick={() => setDrawerOpen(true)}
              className="flex-1 flex flex-col items-center justify-center gap-0.5 active:opacity-70 transition-opacity duration-100">
              <span className={drawerOpen ? 'text-blue-700' : 'text-gray-400'}>
                <IconMenu active={drawerOpen} />
              </span>
              <span className={`text-[10px] font-semibold leading-none ${drawerOpen ? 'text-blue-700' : 'text-gray-400'}`}>
                মেনু
              </span>
            </button>
          </div>
        </nav>

        {/* ── Drawer overlay ───────────────────────────────── */}
        {drawerOpen && (
          <div className="fixed inset-0 z-[60] flex">
            {/* Backdrop */}
            <div className="absolute inset-0 bg-black/40" onClick={() => setDrawerOpen(false)} />

            {/* Panel — slides from left */}
            <aside className="relative w-[280px] max-w-[85vw] h-full bg-green-900 flex flex-col overflow-hidden shadow-2xl">
              {/* Brand */}
              <div className="px-4 pt-5 pb-4 border-b border-green-800 flex-shrink-0">
                <p className="text-[11px] italic text-yellow-400 leading-snug mb-2 text-center">
                  بِسْمِ اللهِ الرَّحْمٰنِ الرَّحِيْمِ
                </p>
                <div className="flex items-center gap-2.5">
                  <span className="text-2xl">🏪</span>
                  <div className="flex-1">
                    <p className="text-white font-bold text-base leading-tight">MA Market</p>
                    <p className="text-green-400 text-xs">মার্কেট লেজার</p>
                  </div>
                  {/* Theme toggle */}
                  <button
                    onClick={toggleTheme}
                    className="w-8 h-8 rounded-full bg-green-800 flex items-center justify-center active:bg-green-700"
                    title={isDark ? 'লাইট মোড' : 'ডার্ক মোড'}
                  >
                    {isDark
                      ? <svg className="w-4 h-4 text-yellow-300" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2.25a.75.75 0 01.75.75v2.25a.75.75 0 01-1.5 0V3a.75.75 0 01.75-.75zM7.5 12a4.5 4.5 0 119 0 4.5 4.5 0 01-9 0zM18.894 6.166a.75.75 0 00-1.06-1.06l-1.591 1.59a.75.75 0 101.06 1.061l1.591-1.59zM21.75 12a.75.75 0 01-.75.75h-2.25a.75.75 0 010-1.5H21a.75.75 0 01.75.75zM17.834 18.894a.75.75 0 001.06-1.06l-1.59-1.591a.75.75 0 10-1.061 1.06l1.59 1.591zM12 18a.75.75 0 01.75.75V21a.75.75 0 01-1.5 0v-2.25A.75.75 0 0112 18zM7.166 17.834a.75.75 0 00-1.06 1.06l1.59 1.591a.75.75 0 001.061-1.06l-1.59-1.591zM6 12a.75.75 0 01-.75.75H3a.75.75 0 010-1.5h2.25A.75.75 0 016 12zM6.166 6.166a.75.75 0 001.06-1.06L5.636 3.515a.75.75 0 00-1.06 1.06l1.59 1.591z"/></svg>
                      : <svg className="w-4 h-4 text-white" fill="currentColor" viewBox="0 0 24 24"><path fillRule="evenodd" d="M9.528 1.718a.75.75 0 01.162.819A8.97 8.97 0 009 6a9 9 0 009 9 8.97 8.97 0 003.463-.69.75.75 0 01.981.98 10.503 10.503 0 01-9.694 6.46c-5.799 0-10.5-4.701-10.5-10.5 0-4.368 2.667-8.112 6.46-9.694a.75.75 0 01.818.162z" clipRule="evenodd"/></svg>
                    }
                  </button>
                </div>

                {/* Search bar */}
                <button
                  onClick={() => { setDrawerOpen(false); setSearchOpen(true) }}
                  className="mt-3 w-full flex items-center gap-2 px-3 py-2 bg-green-800 rounded-xl text-green-300 text-sm"
                >
                  <svg className="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 15.803a7.5 7.5 0 0010.607 0z" />
                  </svg>
                  <span>লেনদেন, পার্টি, পণ্য খুঁজুন…</span>
                </button>
              </div>

              {/* Nav links — scrollable */}
              <nav className="flex-1 overflow-y-auto py-2 px-2">
                {(isSalesEntryOnly ? STAFF_ONLY_DRAWER_SECTIONS : DRAWER_SECTIONS).map(section => {
                  const visibleLinks = isSalesEntryOnly ? section.links : section.links.filter(linkVisible)
                  if (visibleLinks.length === 0) return null
                  return (
                    <div key={section.header}>
                      <p className="text-green-400 text-xs font-bold uppercase tracking-widest px-3 mb-1 mt-4 select-none">
                        {section.header}
                      </p>
                      {visibleLinks.map(link => {
                        const active = isActive(link.path)
                        return (
                          <button key={link.path}
                            onClick={() => { navigate(link.path); setDrawerOpen(false) }}
                            className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm rounded-lg transition-colors duration-100 ${
                              active
                                ? 'bg-green-700 text-white'
                                : 'text-green-200 active:bg-green-800 active:text-white'
                            }`}>
                            <span className="text-base w-5 text-center flex-shrink-0">{link.icon}</span>
                            <span className="text-left leading-tight flex-1">{link.label}</span>
                            {link.path === '/admin/approvals' && pendingApprovalCount > 0 && (
                              <span className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center">
                                {pendingApprovalCount > 99 ? '99+' : pendingApprovalCount}
                              </span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  )
                })}
                <div className="h-4" />
              </nav>

              {/* User info + sign out */}
              <div className="border-t border-green-800 px-3 py-3 flex-shrink-0">
                <div className="flex items-center gap-2.5 mb-2.5">
                  <div className="w-8 h-8 bg-green-700 rounded-full flex items-center justify-center flex-shrink-0">
                    <span className="text-sm text-white font-bold">
                      {displayName.charAt(0).toUpperCase() || '?'}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-white text-xs font-semibold truncate">{displayName}</p>
                    <p className="text-green-400 text-[10px] truncate">{profile?.email}</p>
                    <p className="text-green-500 text-[10px] mt-0.5 capitalize">
                      {profile?.role === 'admin'
                        ? 'অ্যাডমিন'
                        : isSalesEntryOnly
                          ? 'শুধু বিক্রয় এন্ট্রি'
                          : profile?.role === 'staff'
                            ? 'স্টাফ'
                            : 'ব্যবহারকারী'}
                    </p>
                  </div>
                </div>
                <button onClick={handleSignOut}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs text-green-300 active:bg-green-800 active:text-white rounded-lg transition-colors duration-100">
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                  </svg>
                  সাইন আউট
                </button>
              </div>
            </aside>

            {/* Tap-outside area (right of drawer) */}
            <div className="flex-1" onClick={() => setDrawerOpen(false)} />
          </div>
        )}

        {/* Notification Center */}
        <NotificationCenter
          open={notifOpen}
          onClose={() => setNotifOpen(false)}
          onUnreadChange={handleUnreadChange}
        />

        {/* Global Search */}
        <GlobalSearch
          open={searchOpen}
          onClose={() => setSearchOpen(false)}
        />

        {/* Wire Calculator FAB — hidden on calculator page itself */}
        {pathname !== '/calculator' && <WireCalculatorModal />}
      </div>
    </div>
  )
}
