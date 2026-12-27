/**
 * WireCalculator — Universal Smart Wire Calculator for MA Market
 *
 * Fully offline capable. No server calls. Pure decimal math.
 * Supports 50 KG and 25 KG Hantar quotation basis selection.
 * Automatically converts between Hantar rate and per KG rate.
 * Supports bundle-based, Hantar-based, and direct KG quantity input.
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import { formatBDT } from '../../utils/formatBDT'

// ── Types ─────────────────────────────────────────────────────────────────────

type BasisKg   = 50 | 25
type RateMode  = 'hantar' | 'perkg'
type QtyMode   = 'kg' | 'bundle' | 'hantar'
type DiscMode  = 'none' | 'fixed' | 'pct' | 'per_kg' | 'per_hantar' | 'per_bundle'

interface BundleGroup {
  id: string
  count: string
  weight: string
}

interface CalcResult {
  perKgRate:    number | null
  rate25:       number | null
  rate50:       number | null
  totalKg:      number | null
  hantar50:     number | null
  hantar25:     number | null
  grossAmount:  number | null
  discount:     number | null
  netAmount:    number | null
  bundleKg:     number | null   // weight from bundles
  complBundles: number | null   // complete bundles (reverse)
  remLooseKg:   number | null   // remaining (reverse)
  // budget
  budgetKg:     number | null
  budgetBundles:number | null
  budgetRem:    number | null
}

const PREF_KEY = 'ma_calc_prefs'

function loadPrefs(): { basisKg: BasisKg; rateMode: RateMode } {
  try {
    const s = localStorage.getItem(PREF_KEY)
    if (s) {
      const p = JSON.parse(s)
      return {
        basisKg:  p.basisKg  === 25 ? 25 : 50,
        rateMode: p.rateMode === 'perkg' ? 'perkg' : 'hantar',
      }
    }
  } catch { /* ignore */ }
  return { basisKg: 50, rateMode: 'hantar' }
}

function savePrefs(basisKg: BasisKg, rateMode: RateMode) {
  try { localStorage.setItem(PREF_KEY, JSON.stringify({ basisKg, rateMode })) } catch { /* ignore */ }
}

/** Safe parse — returns null for empty/invalid */
function parse(s: string): number | null {
  if (!s.trim()) return null
  const n = parseFloat(s.replace(/,/g, ''))
  return isFinite(n) && n > 0 ? n : null
}

/** Round to 2 decimal places (financial) */
function r2(n: number): number {
  return Math.round(n * 100) / 100
}

function uid() {
  return Math.random().toString(36).slice(2)
}

// ── Component ─────────────────────────────────────────────────────────────────

interface WireCalculatorProps {
  onApplyRate?: (perKgRate: number, basisKg: BasisKg, rateMode: RateMode, hantarRate: number) => void
  compact?: boolean
}

export default function WireCalculator({ onApplyRate, compact = false }: WireCalculatorProps) {
  const prefs = loadPrefs()

  // ── Core state ─────────────────────────────────────────────────────────────
  const [basisKg,  setBasisKg]  = useState<BasisKg>(prefs.basisKg)
  const [rateMode, setRateMode] = useState<RateMode>(prefs.rateMode)
  const [rateInput, setRateInput] = useState('')

  // ── Quantity ───────────────────────────────────────────────────────────────
  const [qtyMode,   setQtyMode]   = useState<QtyMode>('bundle')
  const [directKg,  setDirectKg]  = useState('')
  const [hantarCnt, setHantarCnt] = useState('')
  const [looseKg,   setLooseKg]   = useState('')

  // Bundle
  const [singleBundleWeight, setSingleBundleWeight] = useState('25')  // default 25 KG bundles
  const [bundleCount,        setBundleCount]         = useState('')

  // Mixed bundles (advanced)
  const [showMixed,  setShowMixed]  = useState(false)
  const [mixGroups,  setMixGroups]  = useState<BundleGroup[]>([
    { id: uid(), count: '', weight: '' },
  ])

  // ── Discount ──────────────────────────────────────────────────────────────
  const [discMode,  setDiscMode]  = useState<DiscMode>('none')
  const [discInput, setDiscInput] = useState('')

  // ── Budget ────────────────────────────────────────────────────────────────
  const [showBudget, setShowBudget] = useState(false)
  const [budgetInput, setBudgetInput] = useState('')

  // ── UI state ──────────────────────────────────────────────────────────────
  const [showDetail, setShowDetail] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)

  // Save prefs when changed
  useEffect(() => { savePrefs(basisKg, rateMode) }, [basisKg, rateMode])

  // ── Calculations ───────────────────────────────────────────────────────────

  const calc = useCallback((): CalcResult => {
    const empty: CalcResult = {
      perKgRate: null, rate25: null, rate50: null,
      totalKg: null, hantar50: null, hantar25: null,
      grossAmount: null, discount: null, netAmount: null,
      bundleKg: null, complBundles: null, remLooseKg: null,
      budgetKg: null, budgetBundles: null, budgetRem: null,
    }

    // ── Rate ──────────────────────────────────────────────────────
    const rateRaw = parse(rateInput)
    let perKgRate: number | null = null

    if (rateRaw !== null) {
      if (rateMode === 'hantar') {
        perKgRate = r2(rateRaw / basisKg)
      } else {
        perKgRate = r2(rateRaw)
      }
    }

    const rate25 = perKgRate !== null ? r2(perKgRate * 25) : null
    const rate50 = perKgRate !== null ? r2(perKgRate * 50) : null

    // ── Quantity ──────────────────────────────────────────────────
    let totalKg: number | null = null
    let bundleKg: number | null = null
    let complBundles: number | null = null
    let remLooseKg: number | null = null

    if (qtyMode === 'kg') {
      totalKg = parse(directKg)

    } else if (qtyMode === 'hantar') {
      const hCount = parse(hantarCnt)
      if (hCount !== null) {
        const hBase = basisKg
        const fromHantar = r2(hCount * hBase)
        const loose = parse(looseKg) ?? 0
        totalKg = r2(fromHantar + loose)
      }

    } else {
      // bundle mode
      if (showMixed) {
        // mixed groups
        let groupTotal = 0
        let valid = true
        for (const g of mixGroups) {
          const c = parse(g.count)
          const w = parse(g.weight)
          if (c === null || w === null) { valid = false; break }
          groupTotal += c * w
        }
        if (valid) {
          const loose = parse(looseKg) ?? 0
          bundleKg = r2(groupTotal)
          totalKg  = r2(groupTotal + loose)
        }
      } else {
        // single bundle type
        const bCount  = parse(bundleCount)
        const bWeight = parse(singleBundleWeight)
        if (bCount !== null && bWeight !== null) {
          bundleKg = r2(bCount * bWeight)
          const loose = parse(looseKg) ?? 0
          totalKg  = r2(bundleKg + loose)

          // reverse calc
          if (bWeight > 0) {
            complBundles = Math.floor(totalKg! / bWeight)
            remLooseKg   = r2(totalKg! - complBundles * bWeight)
          }
        }
      }
    }

    const hantar50 = totalKg !== null ? r2(totalKg / 50) : null
    const hantar25 = totalKg !== null ? r2(totalKg / 25) : null

    // ── Value ─────────────────────────────────────────────────────
    const grossAmount = (totalKg !== null && perKgRate !== null)
      ? r2(totalKg * perKgRate)
      : null

    // ── Discount ──────────────────────────────────────────────────
    let discountAmt: number | null = null
    const discRaw = parse(discInput)

    if (discMode !== 'none' && discRaw !== null && grossAmount !== null) {
      if (discMode === 'fixed') {
        discountAmt = discRaw
      } else if (discMode === 'pct') {
        discountAmt = r2(grossAmount * discRaw / 100)
      } else if (discMode === 'per_kg' && totalKg !== null) {
        discountAmt = r2(discRaw * totalKg)
      } else if (discMode === 'per_hantar' && hantar50 !== null) {
        const hCount = basisKg === 50 ? hantar50 : hantar25
        if (hCount !== null) discountAmt = r2(discRaw * hCount)
      } else if (discMode === 'per_bundle') {
        const bc = parse(bundleCount)
        if (bc !== null) discountAmt = r2(discRaw * bc)
      }
    }

    const netAmount = (grossAmount !== null)
      ? r2(grossAmount - (discountAmt ?? 0))
      : null

    // ── Budget ────────────────────────────────────────────────────
    let budgetKg: number | null = null
    let budgetBundles: number | null = null
    let budgetRem: number | null = null

    const budget = parse(budgetInput)
    if (budget !== null && perKgRate !== null && perKgRate > 0 && showBudget) {
      budgetKg = r2(budget / perKgRate)
      const bw = parse(singleBundleWeight)
      if (bw && bw > 0) {
        budgetBundles = Math.floor(budgetKg / bw)
        budgetRem     = r2(budget - budgetBundles * bw * perKgRate)
      }
    }

    return {
      perKgRate, rate25, rate50,
      totalKg, hantar50, hantar25,
      grossAmount, discount: discountAmt, netAmount,
      bundleKg, complBundles, remLooseKg,
      budgetKg, budgetBundles, budgetRem,
    }
  }, [
    basisKg, rateMode, rateInput,
    qtyMode, directKg, hantarCnt, looseKg,
    singleBundleWeight, bundleCount,
    showMixed, mixGroups,
    discMode, discInput,
    showBudget, budgetInput,
  ])

  const result = calc()

  // ── Copy helpers ──────────────────────────────────────────────────────────

  async function copyText(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      setTimeout(() => setCopied(null), 1500)
    } catch { /* ignore */ }
  }

  function copyResult(key: string) {
    const { perKgRate, rate25, rate50, totalKg, netAmount, grossAmount } = result
    const lines: string[] = []

    if (rateInput) {
      lines.push(`রেট (${basisKg} KG হন্তর): ${rateInput}`)
    }
    if (perKgRate)   lines.push(`প্রতি KG রেট: ৳${perKgRate}`)
    if (rate25)      lines.push(`২৫ KG হন্তর: ৳${rate25}`)
    if (rate50)      lines.push(`৫০ KG হন্তর: ৳${rate50}`)
    if (totalKg)     lines.push(`মোট ওজন: ${totalKg} KG`)
    if (grossAmount) lines.push(`মোট মূল্য: ৳${formatBDT(grossAmount)}`)
    if (result.discount) lines.push(`ছাড়: ৳${formatBDT(result.discount)}`)
    if (netAmount)   lines.push(`নিট মূল্য: ৳${formatBDT(netAmount)}`)

    const map: Record<string, string> = {
      perkg:   perKgRate   ? `${perKgRate}` : '',
      rate25:  rate25      ? `${rate25}`    : '',
      rate50:  rate50      ? `${rate50}`    : '',
      totalkg: totalKg     ? `${totalKg}`   : '',
      amount:  netAmount   ? `${netAmount}` : (grossAmount ? `${grossAmount}` : ''),
      all:     lines.join('\n'),
    }
    if (map[key]) copyText(map[key], key)
  }

  // ── Handle basis switch with equiv rate preservation ──────────────────────

  function switchBasis(newBasis: BasisKg) {
    if (newBasis === basisKg) return
    // If a hantar rate is entered, convert the displayed rate to equiv in new basis
    if (rateMode === 'hantar' && rateInput.trim()) {
      const perKg = result.perKgRate
      if (perKg !== null) {
        const newRate = r2(perKg * newBasis)
        setRateInput(String(newRate))
      }
    }
    setBasisKg(newBasis)
  }

  // ── Render ────────────────────────────────────────────────────────────────

  const r = result

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">

      {/* ── Basis Selection ─────────────────────────────────────────────── */}
      <div className="bg-green-600 px-4 pt-4 pb-3">
        <div className="flex items-center justify-between mb-3">
          <span className="text-white font-semibold text-base">স্মার্ট ক্যালকুলেটর</span>
          <span className="text-green-200 text-xs">হন্তরের হিসাব</span>
        </div>

        <div className="flex gap-2">
          {([50, 25] as BasisKg[]).map(b => (
            <button
              key={b}
              onClick={() => switchBasis(b)}
              className={`flex-1 py-2.5 rounded-xl font-bold text-sm transition-all ${
                basisKg === b
                  ? 'bg-white text-green-700 shadow-md'
                  : 'bg-green-700 text-green-100 border border-green-500'
              }`}
            >
              {b === 50 ? '৫০ KG হন্তর' : '২৫ KG হন্তর'}
            </button>
          ))}
        </div>
      </div>

      <div className="p-4 space-y-4">

        {/* ── Rate Section ──────────────────────────────────────────────── */}
        <div>
          {/* Rate mode toggle */}
          <div className="flex gap-1 bg-gray-100 rounded-xl p-1 mb-2">
            {(['hantar', 'perkg'] as RateMode[]).map(m => (
              <button
                key={m}
                onClick={() => {
                  // convert current input when switching mode
                  if (rateInput.trim() && result.perKgRate !== null) {
                    const perKg = result.perKgRate
                    if (m === 'hantar') setRateInput(String(r2(perKg * basisKg)))
                    else                setRateInput(String(perKg))
                  }
                  setRateMode(m)
                }}
                className={`flex-1 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  rateMode === m ? 'bg-white text-green-700 shadow-sm' : 'text-gray-500'
                }`}
              >
                {m === 'hantar' ? `হন্তর রেট (${basisKg} KG)` : 'প্রতি KG রেট'}
              </button>
            ))}
          </div>

          <div className="relative">
            <input
              type="number"
              inputMode="decimal"
              value={rateInput}
              onChange={e => setRateInput(e.target.value)}
              placeholder={rateMode === 'hantar' ? `${basisKg} KG দরে দাম লিখুন` : 'প্রতি KG দাম লিখুন'}
              className="w-full px-4 py-3 text-lg font-semibold border-2 border-gray-200 rounded-xl focus:border-green-500 focus:outline-none pr-14"
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 font-medium">৳</span>
          </div>

          {/* Converted rates */}
          {r.perKgRate !== null && (
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {[
                { label: 'প্রতি KG', value: r.perKgRate, key: 'perkg' },
                { label: '২৫ KG',   value: r.rate25,    key: 'rate25' },
                { label: '৫০ KG',   value: r.rate50,    key: 'rate50' },
              ].map(({ label, value, key }) => (
                <button
                  key={key}
                  onClick={() => copyResult(key)}
                  className="bg-green-50 border border-green-200 rounded-xl py-2 px-2 text-center active:bg-green-100"
                >
                  <div className="text-green-700 font-bold text-sm">
                    {copied === key ? '✓ কপি' : `৳${value?.toLocaleString('bn-BD') ?? '—'}`}
                  </div>
                  <div className="text-green-500 text-xs">{label}</div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* ── Quantity Section ──────────────────────────────────────────── */}
        <div>
          <div className="flex gap-1 bg-gray-100 rounded-xl p-1 mb-2">
            {([
              { k: 'bundle', l: 'বান্ডিল' },
              { k: 'kg',     l: 'সরাসরি KG' },
              { k: 'hantar', l: 'হন্তর সংখ্যা' },
            ] as { k: QtyMode; l: string }[]).map(({ k, l }) => (
              <button
                key={k}
                onClick={() => setQtyMode(k)}
                className={`flex-1 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  qtyMode === k ? 'bg-white text-green-700 shadow-sm' : 'text-gray-500'
                }`}
              >
                {l}
              </button>
            ))}
          </div>

          {/* Bundle mode */}
          {qtyMode === 'bundle' && !showMixed && (
            <div className="space-y-2">
              {/* Bundle weight shortcuts */}
              <div className="flex gap-1.5">
                <span className="text-xs text-gray-500 self-center whitespace-nowrap">প্রতি বান্ডিল:</span>
                {['25', '50'].map(w => (
                  <button
                    key={w}
                    onClick={() => setSingleBundleWeight(w)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                      singleBundleWeight === w
                        ? 'bg-green-600 text-white border-green-600'
                        : 'bg-white text-gray-600 border-gray-200'
                    }`}
                  >
                    {w} KG
                  </button>
                ))}
                <input
                  type="number"
                  inputMode="decimal"
                  value={singleBundleWeight}
                  onChange={e => setSingleBundleWeight(e.target.value)}
                  placeholder="কেজি"
                  className="flex-1 px-2 py-1.5 text-xs border border-gray-200 rounded-lg focus:border-green-400 focus:outline-none min-w-0"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">বান্ডিল সংখ্যা</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={bundleCount}
                    onChange={e => setBundleCount(e.target.value)}
                    placeholder="কতটি বান্ডিল"
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl focus:border-green-500 focus:outline-none text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">অতিরিক্ত খোলা মাল</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={looseKg}
                    onChange={e => setLooseKg(e.target.value)}
                    placeholder="KG"
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl focus:border-green-500 focus:outline-none text-sm font-semibold"
                  />
                </div>
              </div>
              <button
                onClick={() => setShowMixed(true)}
                className="text-xs text-green-600 underline"
              >
                + মিশ্র বান্ডিল যোগ করুন
              </button>
            </div>
          )}

          {/* Mixed bundle mode */}
          {qtyMode === 'bundle' && showMixed && (
            <div className="space-y-2">
              {mixGroups.map((g, i) => (
                <div key={g.id} className="flex gap-2 items-center">
                  <input
                    type="number" inputMode="numeric"
                    value={g.count}
                    onChange={e => setMixGroups(gs => gs.map((x, j) => j === i ? { ...x, count: e.target.value } : x))}
                    placeholder="সংখ্যা"
                    className="w-20 px-2 py-2 border border-gray-200 rounded-lg text-sm focus:border-green-500 focus:outline-none"
                  />
                  <span className="text-gray-400 text-xs">×</span>
                  <input
                    type="number" inputMode="decimal"
                    value={g.weight}
                    onChange={e => setMixGroups(gs => gs.map((x, j) => j === i ? { ...x, weight: e.target.value } : x))}
                    placeholder="KG/বান্ডিল"
                    className="flex-1 px-2 py-2 border border-gray-200 rounded-lg text-sm focus:border-green-500 focus:outline-none"
                  />
                  <span className="text-gray-500 text-xs w-16 text-right">
                    {(parse(g.count) !== null && parse(g.weight) !== null)
                      ? `= ${r2(parse(g.count)! * parse(g.weight)!)} KG`
                      : '= ?'}
                  </span>
                  {mixGroups.length > 1 && (
                    <button
                      onClick={() => setMixGroups(gs => gs.filter((_, j) => j !== i))}
                      className="text-red-400 text-lg leading-none"
                    >×</button>
                  )}
                </div>
              ))}
              <div className="flex gap-2">
                <button
                  onClick={() => setMixGroups(gs => [...gs, { id: uid(), count: '', weight: '' }])}
                  className="text-xs text-green-600 underline"
                >+ আরও গ্রুপ</button>
                <button
                  onClick={() => { setShowMixed(false); setMixGroups([{ id: uid(), count: '', weight: '' }]) }}
                  className="text-xs text-gray-400 underline"
                >সাধারণ মোড</button>
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">অতিরিক্ত খোলা মাল</label>
                <input
                  type="number" inputMode="decimal"
                  value={looseKg}
                  onChange={e => setLooseKg(e.target.value)}
                  placeholder="KG"
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl focus:border-green-500 focus:outline-none text-sm font-semibold"
                />
              </div>
            </div>
          )}

          {/* Direct KG mode */}
          {qtyMode === 'kg' && (
            <input
              type="number" inputMode="decimal"
              value={directKg}
              onChange={e => setDirectKg(e.target.value)}
              placeholder="মোট ওজন (KG)"
              className="w-full px-4 py-3 text-lg font-semibold border-2 border-gray-200 rounded-xl focus:border-green-500 focus:outline-none"
            />
          )}

          {/* Hantar count mode */}
          {qtyMode === 'hantar' && (
            <div className="space-y-2">
              <div className="relative">
                <input
                  type="number" inputMode="decimal"
                  value={hantarCnt}
                  onChange={e => setHantarCnt(e.target.value)}
                  placeholder={`হন্তর সংখ্যা (${basisKg} KG ভিত্তিক)`}
                  className="w-full px-4 py-3 text-lg font-semibold border-2 border-gray-200 rounded-xl focus:border-green-500 focus:outline-none pr-20"
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 text-xs">হন্তর</span>
              </div>
              <input
                type="number" inputMode="decimal"
                value={looseKg}
                onChange={e => setLooseKg(e.target.value)}
                placeholder="অতিরিক্ত খোলা মাল (KG)"
                className="w-full px-3 py-2.5 border border-gray-200 rounded-xl focus:border-green-500 focus:outline-none text-sm"
              />
            </div>
          )}
        </div>

        {/* ── Result Summary ────────────────────────────────────────────── */}
        {(r.totalKg !== null || r.perKgRate !== null) && (
          <div className="bg-green-50 border border-green-200 rounded-2xl p-4 space-y-3">

            {r.totalKg !== null && (
              <div className="grid grid-cols-3 gap-2 text-center border-b border-green-200 pb-3">
                <div>
                  <div className="text-green-700 font-bold text-base">{r.totalKg} KG</div>
                  <div className="text-green-500 text-xs">সর্বমোট ওজন</div>
                </div>
                <div>
                  <div className="text-green-700 font-bold text-base">{r.hantar50} হন্তর</div>
                  <div className="text-green-500 text-xs">৫০ KG হন্তর</div>
                </div>
                <div>
                  <div className="text-green-700 font-bold text-base">{r.hantar25} হন্তর</div>
                  <div className="text-green-500 text-xs">২৫ KG হন্তর</div>
                </div>
              </div>
            )}

            {r.grossAmount !== null && (
              <div className="text-center">
                {r.discount ? (
                  <>
                    <div className="text-gray-500 text-sm line-through">৳{formatBDT(r.grossAmount)}</div>
                    <div className="text-red-600 text-xs">ছাড়: ৳{formatBDT(r.discount)}</div>
                    <div className="text-green-700 font-bold text-2xl">৳{formatBDT(r.netAmount!)}</div>
                    <div className="text-green-500 text-xs">নিট মূল্য</div>
                  </>
                ) : (
                  <>
                    <div className="text-green-700 font-bold text-2xl">৳{formatBDT(r.grossAmount)}</div>
                    <div className="text-green-500 text-xs">মোট মালের মূল্য</div>
                  </>
                )}
              </div>
            )}

            {/* Reverse bundle calc */}
            {r.complBundles !== null && qtyMode === 'bundle' && showDetail && (
              <div className="text-xs text-gray-500 border-t border-green-200 pt-2">
                <span className="font-medium">{r.complBundles}</span> বান্ডিল ({singleBundleWeight} KG) + {r.remLooseKg} KG বাকি
              </div>
            )}

            {/* Detail toggle */}
            <button
              onClick={() => setShowDetail(v => !v)}
              className="w-full text-xs text-green-600 py-1"
            >
              {showDetail ? '▲ কম দেখান' : '▼ বিস্তারিত দেখান'}
            </button>

            {showDetail && (
              <div className="text-xs text-gray-600 space-y-1 border-t border-green-200 pt-2">
                {r.perKgRate && <div className="flex justify-between"><span>প্রতি KG রেট</span><span className="font-medium">৳{r.perKgRate}</span></div>}
                {r.rate25    && <div className="flex justify-between"><span>২৫ KG হন্তর রেট</span><span className="font-medium">৳{r.rate25}</span></div>}
                {r.rate50    && <div className="flex justify-between"><span>৫০ KG হন্তর রেট</span><span className="font-medium">৳{r.rate50}</span></div>}
                {qtyMode === 'bundle' && r.bundleKg && (
                  <div className="flex justify-between"><span>বান্ডিলের ওজন</span><span className="font-medium">{r.bundleKg} KG</span></div>
                )}
                {parse(looseKg) && (
                  <div className="flex justify-between"><span>অতিরিক্ত খোলা</span><span className="font-medium">{parse(looseKg)} KG</span></div>
                )}
                {r.totalKg && r.perKgRate && (
                  <div className="flex justify-between text-green-600 font-medium border-t border-green-100 pt-1">
                    <span>{r.totalKg} × ৳{r.perKgRate}</span>
                    <span>৳{r.grossAmount?.toLocaleString()}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ── Discount Section ──────────────────────────────────────────── */}
        <div>
          <button
            onClick={() => setDiscMode(m => m === 'none' ? 'fixed' : 'none')}
            className="text-xs text-green-600 font-medium flex items-center gap-1"
          >
            <span>{discMode !== 'none' ? '▾' : '▸'}</span>
            ছাড় যোগ করুন
          </button>

          {discMode !== 'none' && (
            <div className="mt-2 space-y-2">
              <div className="flex gap-1 flex-wrap">
                {([
                  { k: 'fixed',      l: 'নির্দিষ্ট টাকা' },
                  { k: 'pct',        l: 'শতাংশ (%)' },
                  { k: 'per_kg',     l: '/KG' },
                  { k: 'per_hantar', l: `/হন্তর` },
                  { k: 'per_bundle', l: '/বান্ডিল' },
                ] as { k: DiscMode; l: string }[]).map(({ k, l }) => (
                  <button
                    key={k}
                    onClick={() => setDiscMode(k)}
                    className={`px-2 py-1 rounded-lg text-xs border transition-all ${
                      discMode === k ? 'bg-green-600 text-white border-green-600' : 'bg-white text-gray-600 border-gray-200'
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="number" inputMode="decimal"
                  value={discInput}
                  onChange={e => setDiscInput(e.target.value)}
                  placeholder={discMode === 'pct' ? 'শতাংশ লিখুন' : 'ছাড়ের পরিমাণ'}
                  className="flex-1 px-3 py-2.5 border border-gray-200 rounded-xl focus:border-green-500 focus:outline-none text-sm"
                />
                <button
                  onClick={() => { setDiscMode('none'); setDiscInput('') }}
                  className="px-3 py-2.5 text-gray-400 border border-gray-200 rounded-xl text-xs"
                >বাদ</button>
              </div>
            </div>
          )}
        </div>

        {/* ── Budget Section ────────────────────────────────────────────── */}
        <div>
          <button
            onClick={() => setShowBudget(v => !v)}
            className="text-xs text-green-600 font-medium flex items-center gap-1"
          >
            <span>{showBudget ? '▾' : '▸'}</span>
            বাজেট হিসাব
          </button>

          {showBudget && (
            <div className="mt-2 space-y-2">
              <div className="relative">
                <input
                  type="number" inputMode="numeric"
                  value={budgetInput}
                  onChange={e => setBudgetInput(e.target.value)}
                  placeholder="মোট বাজেট (টাকা)"
                  className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:border-green-500 focus:outline-none text-sm font-semibold pr-10"
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400">৳</span>
              </div>
              {r.budgetKg !== null && r.perKgRate !== null && (
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-sm space-y-1">
                  <div className="flex justify-between">
                    <span className="text-blue-700">সর্বোচ্চ কিনতে পারবেন</span>
                    <span className="text-blue-700 font-bold">{r.budgetKg} KG</span>
                  </div>
                  {r.budgetBundles !== null && (
                    <div className="flex justify-between text-xs text-blue-500">
                      <span>= {r.budgetBundles} বান্ডিল ({singleBundleWeight} KG ভিত্তিক)</span>
                      {r.budgetRem !== null && r.budgetRem > 0 && <span>বাকি ৳{formatBDT(r.budgetRem)}</span>}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── Quick Copy Actions ────────────────────────────────────────── */}
        {(r.perKgRate !== null || r.netAmount !== null) && (
          <div className="border-t border-gray-100 pt-3">
            <div className="text-xs text-gray-400 mb-2">দ্রুত কপি</div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { key: 'perkg',   label: `KG রেট: ৳${r.perKgRate ?? '—'}` },
                { key: 'rate25',  label: `২৫ KG: ৳${r.rate25 ?? '—'}` },
                { key: 'rate50',  label: `৫০ KG: ৳${r.rate50 ?? '—'}` },
                { key: 'totalkg', label: `${r.totalKg ?? '—'} KG` },
                { key: 'amount',  label: `৳${formatBDT(r.netAmount ?? r.grossAmount ?? 0)}` },
                { key: 'all',     label: 'সম্পূর্ণ কপি' },
              ].map(({ key, label }) => (
                <button
                  key={key}
                  onClick={() => copyResult(key)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs border transition-all ${
                    copied === key
                      ? 'bg-green-600 text-white border-green-600'
                      : 'bg-gray-50 text-gray-600 border-gray-200 active:bg-gray-100'
                  }`}
                >
                  {copied === key ? '✓' : label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ── Apply to form ─────────────────────────────────────────────── */}
        {onApplyRate && r.perKgRate !== null && (
          <button
            onClick={() => onApplyRate(
              r.perKgRate!,
              basisKg,
              rateMode,
              rateMode === 'hantar' ? (parse(rateInput) ?? r.perKgRate! * basisKg) : r.perKgRate! * basisKg,
            )}
            className="w-full bg-green-600 text-white py-3 rounded-xl font-semibold text-sm active:bg-green-700"
          >
            এই রেটটি ফর্মে প্রয়োগ করুন
          </button>
        )}

        {/* ── Reset ─────────────────────────────────────────────────────── */}
        <button
          onClick={() => {
            setRateInput('')
            setDirectKg('')
            setBundleCount('')
            setLooseKg('')
            setHantarCnt('')
            setDiscMode('none')
            setDiscInput('')
            setBudgetInput('')
            setMixGroups([{ id: uid(), count: '', weight: '' }])
            setShowMixed(false)
          }}
          className="w-full text-xs text-gray-400 py-2 border border-gray-100 rounded-xl active:bg-gray-50"
        >
          রিসেট করুন
        </button>
      </div>
    </div>
  )
}
