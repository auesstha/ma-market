/**
 * QuickSaleForm — Ultra-fast mobile wire sales entry.
 * Mode A: Quick (category → size → qty/rate → cart)
 * Mode B: Matrix (table per category — BulkSaleMatrix component)
 *
 * Uses fn_save_sale_group RPC for atomic multi-line sale creation.
 */
import { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate, useLocation } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'
import { formatBDT } from '../../utils/formatBDT'
import BulkSaleMatrix from '../../components/sales/BulkSaleMatrix'

// ── Types ─────────────────────────────────────────────────────────────────────

interface Party  { id: string; name: string; phone: string | null; balance?: number }
interface Product {
  id: string; code: string; name: string; size: string | null
  category: string; display_order: number; default_rate: number
}
interface PayAccount { id: string; name: string; type: string }

interface CartLine {
  uid: number
  productId: string
  productName: string
  size: string
  category: string
  qty: number
  rate: number | null   // null = pending
  discount: number
}

type Category = 'hot_dip' | 'electro' | 'ms_wire' | 'special'
type SaleMode  = 'quick' | 'matrix'

const CAT_CONFIG: { key: Category; label: string; shortLabel: string; color: string; bg: string; border: string }[] = [
  { key: 'hot_dip',  label: 'HOT DIP GI',  shortLabel: 'GI',      color: 'text-blue-700',   bg: 'bg-blue-600',   border: 'border-blue-600' },
  { key: 'electro',  label: 'ELECTRO',      shortLabel: 'ELECTRO', color: 'text-indigo-700', bg: 'bg-indigo-600', border: 'border-indigo-600' },
  { key: 'ms_wire',  label: 'MS WIRE',      shortLabel: 'MS',      color: 'text-gray-700',   bg: 'bg-gray-600',   border: 'border-gray-600' },
  { key: 'special',  label: 'SPECIAL',      shortLabel: '22/24/25', color: 'text-purple-700', bg: 'bg-purple-600', border: 'border-purple-600' },
]

let _uid = Date.now()
function uid() { return ++_uid }

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function QuickSaleForm() {
  const navigate       = useNavigate()
  const location       = useLocation()
  const { profile }    = useAuth()
  const online         = useOnline()
  const isAdmin        = profile?.role === 'super_admin' || profile?.role === 'admin'
  const today          = todayDhaka()

  // ── Pre-filled from router state (from CustomerList/Detail) ───────────────
  const prePartyId   = (location.state as { partyId?: string; partyName?: string } | null)?.partyId   ?? ''
  const prePartyName = (location.state as { partyId?: string; partyName?: string } | null)?.partyName ?? ''

  // ── Core state ────────────────────────────────────────────────────────────
  const [saleDate,    setSaleDate]    = useState(today)
  const [partyId,     setPartyId]     = useState(prePartyId)
  const [partySearch, setPartySearch] = useState(prePartyName)
  const [shopBalance, setShopBalance] = useState<number | null>(null)
  const [mode,        setMode]        = useState<SaleMode>('quick')
  const [category,    setCategory]    = useState<Category>('hot_dip')
  const [cart,        setCart]        = useState<CartLine[]>([])

  // ── Quick mode intermediate state ─────────────────────────────────────────
  const [selectedSize,     setSelectedSize]     = useState<string | null>(null)
  const [selectedProduct,  setSelectedProduct]  = useState<Product | null>(null)
  const [qty,              setQty]              = useState('')
  const [rate,             setRate]             = useState('')
  const [ratePending,      setRatePending]      = useState(false)
  const [rateSource,       setRateSource]       = useState<string | null>(null)
  const [discount,         setDiscount]         = useState('')
  const qtyRef = useRef<HTMLInputElement>(null)

  // ── Payment state ─────────────────────────────────────────────────────────
  const [payAccountId, setPayAccountId] = useState('')
  const [collected,    setCollected]    = useState('')
  const [notes,        setNotes]        = useState('')

  // ── Master data ───────────────────────────────────────────────────────────
  const [parties,     setParties]     = useState<Party[]>([])
  const [productMap,  setProductMap]  = useState<Record<Category, Product[]>>({ hot_dip: [], electro: [], ms_wire: [], special: [] })
  const [accounts,    setAccounts]    = useState<PayAccount[]>([])
  const [closedUpTo,  setClosedUpTo]  = useState<string | null>(null)
  const [shopRates,   setShopRates]   = useState<Record<string, number>>({})

  // ── UI state ─────────────────────────────────────────────────────────────
  const [showPartySearch, setShowPartySearch] = useState(!prePartyId)
  const [saving,          setSaving]          = useState(false)
  const [error,           setError]           = useState<string | null>(null)
  const [savedInvoice,    setSavedInvoice]    = useState<string | null>(null)

  // ── Load master data ──────────────────────────────────────────────────────
  useEffect(() => {
    async function load() {
      const [{ data: pArr }, { data: prArr }, { data: accArr }, { data: bcData }] = await Promise.all([
        supabase.from('parties').select('id,name,phone').eq('type', 'customer').eq('status', 'active').order('name'),
        supabase.from('products').select('id,code,name,size,category,display_order,default_rate')
          .not('category', 'is', null).eq('status', 'active').order('display_order'),
        supabase.from('payment_accounts').select('id,name,type').eq('status', 'active').order('type'),
        supabase.from('books_closed').select('closed_up_to').order('closed_up_to', { ascending: false }).limit(1).maybeSingle(),
      ])
      setParties((pArr ?? []) as Party[])
      const map: Record<Category, Product[]> = { hot_dip: [], electro: [], ms_wire: [], special: [] }
      for (const p of (prArr ?? []) as Product[]) {
        const cat = p.category as Category
        if (map[cat]) map[cat].push(p)
      }
      setProductMap(map)
      setAccounts((accArr ?? []) as PayAccount[])
      if (bcData) setClosedUpTo((bcData as { closed_up_to: string }).closed_up_to)
      // Default to first cash account
      const cashAcc = (accArr ?? []).find((a: Record<string, string>) => a.type === 'cash')
      if (cashAcc) setPayAccountId(cashAcc.id)
    }
    load()
  }, [])

  // ── Load shop-specific rates when party changes ───────────────────────────
  useEffect(() => {
    if (!partyId) { setShopRates({}); setShopBalance(null); return }
    supabase.from('shop_product_rates').select('product_id,rate').eq('party_id', partyId)
      .then(({ data }) => {
        const r: Record<string, number> = {}
        for (const row of (data ?? []) as { product_id: string; rate: number }[]) {
          r[row.product_id] = row.rate
        }
        setShopRates(r)
      })
    supabase.from('v_shop_outstanding').select('balance').eq('party_id', partyId).maybeSingle()
      .then(({ data }) => setShopBalance(data ? (data as { balance: number }).balance : null))
  }, [partyId])

  // ── When size is selected: load product + suggest rate ───────────────────
  const handleSizeSelect = useCallback((product: Product) => {
    setSelectedSize(product.size)
    setSelectedProduct(product)
    setQty('')
    setDiscount('')

    // Rate suggestion: shop-specific → product default → blank
    const shopRate = shopRates[product.id]
    if (shopRate) {
      setRate(String(shopRate))
      setRateSource('দোকানের শেষ রেট')
    } else if (product.default_rate > 0) {
      setRate(String(product.default_rate))
      setRateSource('ডিফল্ট রেট')
    } else {
      setRate('')
      setRateSource(null)
    }
    setRatePending(false)
    setTimeout(() => qtyRef.current?.focus(), 50)
  }, [shopRates])

  // ── Add current selection to cart ─────────────────────────────────────────
  function handleAddToCart() {
    if (!selectedProduct) return
    const qtyVal = parseFloat(qty)
    if (!qtyVal || qtyVal <= 0) { setError('পরিমাণ দিন'); return }
    if (isAdmin && !ratePending && (!rate || parseFloat(rate) <= 0)) { setError('রেট দিন অথবা "রেট পরে" বেছে নিন'); return }

    setCart(prev => [...prev, {
      uid:         uid(),
      productId:   selectedProduct.id,
      productName: selectedProduct.name,
      size:        selectedProduct.size ?? '',
      category,
      qty:         qtyVal,
      rate:        (!isAdmin || ratePending) ? null : parseFloat(rate),
      discount:    parseFloat(discount) || 0,
    }])
    setError(null)
    setSelectedSize(null)
    setSelectedProduct(null)
    setQty('')
    setRate('')
    setRatePending(false)
    setDiscount('')
  }

  // ── Remove cart line ──────────────────────────────────────────────────────
  function removeCartLine(lineUid: number) {
    setCart(prev => prev.filter(l => l.uid !== lineUid))
  }

  // ── Matrix mode: receive lines from BulkSaleMatrix ────────────────────────
  function handleMatrixLines(lines: CartLine[]) {
    setCart(lines)
  }

  // ── Totals ────────────────────────────────────────────────────────────────
  const confirmedLines = cart.filter(l => l.rate !== null)
  const pendingLines   = cart.filter(l => l.rate === null)
  const confirmedTotal = confirmedLines.reduce((s, l) => s + l.qty * (l.rate!) - l.discount, 0)
  const totalQty       = cart.reduce((s, l) => s + l.qty, 0)
  const collectedAmt   = parseFloat(collected) || 0

  // ── Balance preview ───────────────────────────────────────────────────────
  const currentBalance    = shopBalance ?? 0
  const balanceAfterSale  = currentBalance + confirmedTotal
  const balanceAfterColl  = balanceAfterSale - collectedAmt

  // ── Date guard ────────────────────────────────────────────────────────────
  const dateBlocked = !isAdmin && closedUpTo && saleDate <= closedUpTo

  // ── Save ──────────────────────────────────────────────────────────────────
  async function handleSave() {
    if (!partyId)         { setError('দোকান বেছে নিন'); return }
    if (cart.length === 0) { setError('অন্তত একটি পণ্য যোগ করুন'); return }
    if (dateBlocked)      { setError(`${closedUpTo} পর্যন্ত বই বন্ধ`); return }
    if (!online)          { setError('ইন্টারনেট সংযোগ নেই'); return }

    // Idempotency key: prevent duplicate on retry
    const ikey = `IK-${partyId.slice(0,8)}-${Date.now()}`

    setSaving(true)
    setError(null)

    const { data, error: rpcErr } = await supabase.rpc('fn_save_sale_group', {
      p_party_id:           partyId,
      p_sale_date:          saleDate,
      p_lines:              cart.map(l => ({
        product_id: l.productId,
        qty_kg:     l.qty,
        rate:       l.rate,
        discount:   l.discount,
      })),
      p_payment_account_id: collectedAmt > 0 ? payAccountId : null,
      p_received_amount:    collectedAmt > 0 ? collectedAmt : 0,
      p_description:        notes || null,
      p_idempotency_key:    ikey,
    })

    setSaving(false)
    if (rpcErr) { setError(rpcErr.message); return }

    setSavedInvoice(data as string)
    setCart([])
    setCollected('')
    setNotes('')
    setSelectedSize(null)
    setSelectedProduct(null)
  }

  // ── Party selection ───────────────────────────────────────────────────────
  const filteredParties = partySearch
    ? parties.filter(p =>
        p.name.toLowerCase().includes(partySearch.toLowerCase()) ||
        (p.phone ?? '').includes(partySearch)
      ).slice(0, 10)
    : parties.slice(0, 8)

  // ── Current category products ─────────────────────────────────────────────
  const catProducts = productMap[category] ?? []

  if (savedInvoice) {
    return (
      <div className="min-h-screen bg-green-50 flex flex-col items-center justify-center px-6 text-center">
        <div className="text-5xl mb-4">{isAdmin ? '✅' : '⏳'}</div>
        <p className="text-lg font-black text-green-800 mb-1">{isAdmin ? 'বিক্রয় সংরক্ষিত!' : 'অনুমোদনের অপেক্ষায়'}</p>
        <p className="text-sm text-green-600 mb-1">{savedInvoice}</p>
        {!isAdmin && <p className="text-xs text-amber-600 mb-6">অ্যাডমিন অনুমোদনের পরে লেজারে দেখাবে</p>}
        {isAdmin && <div className="mb-6" />}
        <div className="space-y-3 w-full max-w-xs">
          <button onClick={() => { setSavedInvoice(null); setShowPartySearch(false) }}
            className="w-full py-3.5 bg-green-600 text-white font-black rounded-2xl active:bg-green-700">
            + আরেকটি বিক্রয়
          </button>
          <button onClick={() => { setSavedInvoice(null); setShowPartySearch(true); setPartyId(''); setPartySearch('') }}
            className="w-full py-3.5 bg-white border border-green-200 text-green-700 font-semibold rounded-2xl">
            অন্য দোকানে যান
          </button>
          <button onClick={() => navigate('/ledger/customers')}
            className="w-full py-3.5 bg-gray-100 text-gray-600 font-semibold rounded-2xl">
            ক্রেতা তালিকা
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">

      {/* ── Header ── */}
      <div className="bg-gradient-to-r from-green-700 to-green-500 text-white px-4 pt-safe pt-4 pb-3 flex-shrink-0">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)}
            className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
            </svg>
          </button>
          <div className="flex-1">
            <p className="text-[10px] text-green-200 uppercase tracking-widest">বিক্রয় এন্ট্রি</p>
            <h1 className="text-base font-black">দ্রুত বিক্রয়</h1>
          </div>
          {/* Date */}
          <input type="date" value={saleDate}
            onChange={e => setSaleDate(e.target.value)}
            max={today}
            min={closedUpTo ? (() => { const d = new Date(closedUpTo); d.setDate(d.getDate()+1); return d.toLocaleDateString('en-CA') })() : undefined}
            className="bg-white/20 text-white text-xs rounded-xl px-2 py-1.5 border border-white/30 focus:outline-none focus:bg-white/30"
          />
        </div>

        {/* Party row */}
        {partyId && !showPartySearch ? (
          <button onClick={() => setShowPartySearch(true)}
            className="w-full bg-white/15 rounded-2xl px-4 py-2.5 text-left flex items-center justify-between active:bg-white/25">
            <div>
              <p className="text-xs text-green-200 font-medium">দোকান</p>
              <p className="font-black text-sm">{partySearch}</p>
            </div>
            <div className="text-right">
              {shopBalance !== null && (
                <p className={`text-xs font-bold ${shopBalance > 0 ? 'text-blue-200' : shopBalance < 0 ? 'text-orange-200' : 'text-green-200'}`}>
                  {shopBalance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(shopBalance)) + (shopBalance > 0 ? ' পাওনা' : ' অগ্রিম')}
                </p>
              )}
              <p className="text-[10px] text-green-300">পরিবর্তন করুন</p>
            </div>
          </button>
        ) : (
          <div className="relative">
            <input
              type="search"
              placeholder="দোকানের নাম বা ফোন…"
              value={partySearch}
              onChange={e => setPartySearch(e.target.value)}
              autoFocus={showPartySearch}
              className="w-full bg-white text-gray-800 rounded-2xl px-4 py-2.5 text-sm focus:outline-none"
            />
          </div>
        )}

        {/* Party dropdown */}
        {showPartySearch && filteredParties.length > 0 && (
          <div className="absolute left-0 right-0 mt-1 mx-4 z-20 bg-white rounded-2xl shadow-xl border border-gray-100 max-h-56 overflow-y-auto">
            {filteredParties.map(p => (
              <button key={p.id} onClick={() => {
                setPartyId(p.id); setPartySearch(p.name); setShowPartySearch(false)
              }} className="w-full text-left px-4 py-3 border-b border-gray-50 last:border-0 active:bg-green-50">
                <p className="text-sm font-semibold text-gray-800">{p.name}</p>
                {p.phone && <p className="text-xs text-gray-400">{p.phone}</p>}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Offline banner */}
      {!online && (
        <div className="bg-red-50 border-b border-red-100 px-4 py-2 text-xs text-red-600 font-semibold">
          ⚠️ ইন্টারনেট সংযোগ নেই — সংযোগ ফিরলে সংরক্ষণ করুন
        </div>
      )}

      {/* ── Mode toggle ── */}
      <div className="bg-white border-b border-gray-100 px-4 py-2 flex gap-2">
        {(['quick', 'matrix'] as SaleMode[]).map(m => (
          <button key={m} onClick={() => setMode(m)}
            className={`flex-1 py-2 rounded-xl text-xs font-black transition-colors ${
              mode === m ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-500'
            }`}>
            {m === 'quick' ? '⚡ দ্রুত' : '📊 ম্যাট্রিক্স'}
          </button>
        ))}
      </div>

      {/* ── Category tabs ── */}
      <div className="bg-white border-b border-gray-100 px-3 py-2 flex gap-2">
        {CAT_CONFIG.map(c => (
          <button key={c.key} onClick={() => { setCategory(c.key); setSelectedSize(null); setSelectedProduct(null) }}
            className={`flex-1 py-2 rounded-xl text-xs font-black transition-all ${
              category === c.key ? `${c.bg} text-white shadow-sm` : `bg-gray-50 ${c.color} border border-gray-200`
            }`}>
            {c.shortLabel}
            <span className="block text-[9px] font-semibold mt-0.5 opacity-70">
              {productMap[c.key]?.length ?? 0}টি
            </span>
          </button>
        ))}
      </div>

      {/* ── Scroll area ── */}
      <div className="flex-1 overflow-y-auto pb-48">

        {mode === 'matrix' ? (
          <BulkSaleMatrix
            productMap={productMap}
            category={category}
            shopRates={shopRates}
            existingLines={cart}
            onLinesChange={handleMatrixLines}
          />
        ) : (
          <>
            {/* Quick mode: size grid */}
            <div className="px-4 pt-4 pb-2">
              <p className="text-xs font-bold text-gray-400 mb-2">
                {CAT_CONFIG.find(c => c.key === category)?.label} — সাইজ বেছে নিন
              </p>
              <div className="grid grid-cols-4 gap-2">
                {catProducts.map(p => (
                  <button key={p.id}
                    onClick={() => handleSizeSelect(p)}
                    className={`py-3 rounded-2xl font-black text-sm transition-all ${
                      selectedSize === p.size
                        ? `${CAT_CONFIG.find(c=>c.key===category)?.bg} text-white shadow-md scale-105`
                        : 'bg-white border-2 border-gray-200 text-gray-700 active:bg-gray-50'
                    }`}>
                    {p.size}
                  </button>
                ))}
              </div>
            </div>

            {/* Qty / Rate input — appears when size selected */}
            {selectedProduct && (
              <div className="mx-4 mt-3 bg-white rounded-2xl border border-green-200 shadow-sm p-4">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-sm font-black text-gray-800">{selectedProduct.name}</p>
                  <button onClick={() => { setSelectedSize(null); setSelectedProduct(null) }}
                    className="text-gray-400 active:text-gray-600">✕</button>
                </div>

                {/* Rate pending toggle — admin only */}
                {isAdmin && (
                  <div className="flex items-center gap-2 mb-3">
                    <button onClick={() => setRatePending(p => !p)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                        ratePending ? 'bg-orange-100 text-orange-700' : 'bg-gray-100 text-gray-500'
                      }`}>
                      {ratePending ? '⏳ রেট পরে' : '💰 রেট এখন'}
                    </button>
                    {rateSource && !ratePending && (
                      <span className="text-[10px] text-gray-400 italic">{rateSource}</span>
                    )}
                  </div>
                )}

                {/* Staff: show pending notice */}
                {!isAdmin && (
                  <div className="flex items-center gap-2 mb-3 bg-orange-50 rounded-xl px-3 py-2">
                    <span className="text-orange-500 text-sm">⏳</span>
                    <span className="text-xs text-orange-700 font-semibold">রেট অ্যাডমিন নির্ধারণ করবেন</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-gray-500 font-semibold mb-1 block">পরিমাণ (KG)</label>
                    <input ref={qtyRef} type="number" inputMode="decimal"
                      value={qty} onChange={e => setQty(e.target.value)}
                      placeholder="0"
                      className="w-full text-xl font-black bg-gray-50 border-2 border-gray-200 focus:border-green-400 rounded-xl px-3 py-2.5 outline-none" />
                  </div>
                  {isAdmin && !ratePending && (
                    <div>
                      <label className="text-xs text-gray-500 font-semibold mb-1 block">রেট (৳/KG)</label>
                      <input type="number" inputMode="decimal"
                        value={rate} onChange={e => setRate(e.target.value)}
                        placeholder="0"
                        className="w-full text-xl font-black bg-gray-50 border-2 border-gray-200 focus:border-green-400 rounded-xl px-3 py-2.5 outline-none" />
                    </div>
                  )}
                </div>

                {/* Amount preview — admin only */}
                {isAdmin && qty && !ratePending && rate && (
                  <div className="mt-2 text-right text-sm text-green-700 font-black">
                    = {formatBDT(parseFloat(qty) * parseFloat(rate))}
                  </div>
                )}

                <button onClick={handleAddToCart}
                  className="mt-3 w-full py-3 bg-green-600 text-white font-black rounded-xl active:bg-green-700 text-sm">
                  + কার্টে যোগ করুন
                </button>
                {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
              </div>
            )}

            {/* Cart */}
            {cart.length > 0 && (
              <div className="mx-4 mt-4">
                <p className="text-xs font-bold text-gray-400 mb-2">কার্ট ({cart.length}টি পণ্য)</p>
                <div className="space-y-1.5">
                  {cart.map(l => (
                    <div key={l.uid} className={`bg-white rounded-xl border px-3 py-2.5 flex items-center gap-3 ${
                      l.rate === null ? 'border-orange-200' : 'border-gray-100'
                    }`}>
                      <div className="flex-1">
                        <p className="text-xs font-bold text-gray-800">{l.productName}</p>
                        <p className="text-[10px] text-gray-500">
                          {l.qty} KG
                          {l.rate !== null ? ` × ৳${l.rate} = ${formatBDT(l.qty * l.rate - l.discount)}` : ' — রেট পরে'}
                        </p>
                      </div>
                      {l.rate === null && (
                        <span className="text-[10px] bg-orange-100 text-orange-600 font-bold px-1.5 py-0.5 rounded-full">রেট বাকি</span>
                      )}
                      <button onClick={() => removeCartLine(l.uid)} className="text-gray-300 active:text-red-500 text-lg leading-none">×</button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {/* ── Payment + Save section (always visible) ── */}
        {cart.length > 0 && (
          <div className="mx-4 mt-4 bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-4">

            {/* Invoice summary */}
            <div className="space-y-1">
              {confirmedLines.length > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">নিশ্চিত বিক্রয়</span>
                  <span className="font-black text-green-700">{formatBDT(confirmedTotal)}</span>
                </div>
              )}
              {pendingLines.length > 0 && (
                <div className="flex justify-between text-xs">
                  <span className="text-orange-600">রেট বাকি ({pendingLines.length}টি)</span>
                  <span className="text-orange-600 font-semibold">{pendingLines.reduce((s,l) => s+l.qty, 0)} KG</span>
                </div>
              )}
              <div className="flex justify-between text-xs text-gray-400 border-t border-gray-100 pt-1 mt-1">
                <span>মোট পরিমাণ</span>
                <span className="font-semibold">{totalQty} KG</span>
              </div>
            </div>

            {/* Collection */}
            <div>
              <label className="text-xs font-bold text-gray-500 mb-1.5 block">এখনই আদায় (ঐচ্ছিক)</label>
              <div className="grid grid-cols-2 gap-2">
                <select value={payAccountId} onChange={e => setPayAccountId(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-gray-50 focus:outline-none focus:border-green-400">
                  {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <input type="number" inputMode="decimal"
                  value={collected} onChange={e => setCollected(e.target.value)}
                  placeholder="৳ 0"
                  className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-gray-50 focus:outline-none focus:border-green-400"
                />
              </div>
            </div>

            {/* Notes */}
            <div>
              <label className="text-xs font-bold text-gray-500 mb-1.5 block">নোট (ঐচ্ছিক)</label>
              <input type="text" value={notes} onChange={e => setNotes(e.target.value)}
                placeholder="বিবরণ…"
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-gray-50 focus:outline-none focus:border-green-400"
              />
            </div>

            {/* Balance preview */}
            <div className="bg-gray-50 rounded-xl p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-gray-500">বর্তমান বকেয়া</span>
                <span className="font-semibold text-gray-700">{formatBDT(currentBalance)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">+ বিক্রয়</span>
                <span className="font-semibold text-blue-700">+{formatBDT(confirmedTotal)}</span>
              </div>
              {collectedAmt > 0 && (
                <div className="flex justify-between">
                  <span className="text-gray-500">− আদায়</span>
                  <span className="font-semibold text-green-700">−{formatBDT(collectedAmt)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-gray-200 pt-1 mt-1">
                <span className="font-bold text-gray-700">নতুন বকেয়া</span>
                <span className={`font-black text-sm ${balanceAfterColl > 0 ? 'text-blue-700' : balanceAfterColl < 0 ? 'text-orange-600' : 'text-green-700'}`}>
                  {balanceAfterColl === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(balanceAfterColl))}
                  {balanceAfterColl > 0 ? ' পাওনা' : balanceAfterColl < 0 ? ' অগ্রিম' : ''}
                </span>
              </div>
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-xs text-red-600">{error}</div>
            )}
          </div>
        )}
      </div>

      {/* ── Sticky Save button ── */}
      {cart.length > 0 && (
        <div className="fixed left-0 right-0 bg-white border-t border-gray-100 px-4 py-3 bottom-[calc(58px+env(safe-area-inset-bottom))]">
          <button onClick={handleSave}
            disabled={saving || !partyId || !online}
            className="w-full py-4 bg-green-600 text-white font-black rounded-2xl active:bg-green-700 disabled:opacity-50 flex items-center justify-center gap-2 text-sm">
            {saving
              ? <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"/>
              : <>
                  <span>✓</span>
                  <span>
                    বিক্রয় সংরক্ষণ করুন
                    {confirmedTotal > 0 && ` — ${formatBDT(confirmedTotal)}`}
                    {pendingLines.length > 0 && ` + ${pendingLines.length}টি রেট বাকি`}
                  </span>
                </>
            }
          </button>
        </div>
      )}

      {/* ── Empty state: no cart items and no size selected ── */}
      {cart.length === 0 && !selectedProduct && mode === 'quick' && (
        <div className="flex-1 flex flex-col items-center justify-center text-gray-300 pb-20">
          <p className="text-5xl mb-3">🧺</p>
          <p className="text-sm">সাইজ বেছে নিন</p>
        </div>
      )}
    </div>
  )
}
