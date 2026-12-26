/**
 * BulkSaleMatrix — Table-based multi-size wire sales entry.
 * Shows all sizes in the selected category as rows.
 * Preserves entered values when switching categories.
 * Parent merges all category entries into a single invoice cart.
 */
import { useState, useEffect } from 'react'
import { formatBDT } from '../../utils/formatBDT'

interface Product {
  id: string; code: string; name: string; size: string | null
  category: string; display_order: number; default_rate: number
}

interface CartLine {
  uid: number
  productId: string
  productName: string
  size: string
  category: string
  qty: number
  rate: number | null
  discount: number
}

type Category = 'hot_dip' | 'electro' | 'ms_wire' | 'special'

const CAT_LABEL: Record<Category, string> = {
  hot_dip: 'HOT DIP GI', electro: 'ELECTRO', ms_wire: 'MS WIRE', special: 'SPECIAL'
}

// Per-row entry state for the matrix
interface RowEntry {
  qty:        string
  rate:       string
  ratePending: boolean
}

interface Props {
  productMap:    Record<Category, Product[]>
  category:      Category
  shopRates:     Record<string, number>    // productId → last confirmed rate
  existingLines: CartLine[]               // already in cart (from other categories)
  onLinesChange: (lines: CartLine[]) => void
}

let _uid = Date.now() + 10000

export default function BulkSaleMatrix({ productMap, category, shopRates, existingLines, onLinesChange }: Props) {
  // Matrix state: keyed by productId
  const [entries, setEntries] = useState<Record<string, RowEntry>>({})

  // When category changes, pre-fill rates from shopRates or product defaults
  useEffect(() => {
    const products = productMap[category] ?? []
    setEntries(prev => {
      const next: Record<string, RowEntry> = {}
      for (const p of products) {
        if (prev[p.id]) {
          next[p.id] = prev[p.id]  // preserve existing entry
        } else {
          const shopRate = shopRates[p.id]
          const defRate  = p.default_rate
          next[p.id] = {
            qty:         '',
            rate:        shopRate ? String(shopRate) : defRate > 0 ? String(defRate) : '',
            ratePending: false,
          }
        }
      }
      return next
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, productMap])

  // Also update rates when shopRates change (after party selection)
  useEffect(() => {
    setEntries(prev => {
      const next = { ...prev }
      for (const [productId, rate] of Object.entries(shopRates)) {
        if (next[productId] && !next[productId].qty) {
          next[productId] = { ...next[productId], rate: String(rate) }
        }
      }
      return next
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shopRates])

  function update(productId: string, field: keyof RowEntry, value: string | boolean) {
    setEntries(prev => ({
      ...prev,
      [productId]: { ...prev[productId], [field]: value },
    }))
  }

  // Merge matrix entries into cart lines whenever entries change
  useEffect(() => {
    const products = productMap[category] ?? []
    const matrixLines: CartLine[] = []

    for (const p of products) {
      const e = entries[p.id]
      if (!e) continue
      const qty = parseFloat(e.qty) || 0
      if (qty <= 0) continue
      matrixLines.push({
        uid:         ++_uid,
        productId:   p.id,
        productName: p.name,
        size:        p.size ?? '',
        category,
        qty,
        rate:        e.ratePending ? null : (parseFloat(e.rate) || null),
        discount:    0,
      })
    }

    // Combine: lines from other categories + this category's matrix lines
    const otherLines = existingLines.filter(l => l.category !== category)
    onLinesChange([...otherLines, ...matrixLines])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, category])

  const products = productMap[category] ?? []

  // Totals for this category
  const confirmedTotal = products.reduce((s, p) => {
    const e = entries[p.id]
    if (!e || !e.qty) return s
    const qty  = parseFloat(e.qty) || 0
    const rate = parseFloat(e.rate) || 0
    return e.ratePending || !rate ? s : s + qty * rate
  }, 0)

  const pendingQty = products.reduce((s, p) => {
    const e = entries[p.id]
    if (!e || !e.qty) return s
    return (e.ratePending || !e.rate) ? s + (parseFloat(e.qty) || 0) : s
  }, 0)

  const filledCount = products.filter(p => {
    const e = entries[p.id]
    return e && parseFloat(e.qty) > 0
  }).length

  return (
    <div className="px-4 pt-4 pb-4">
      {/* Category header */}
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs font-bold text-gray-500">{CAT_LABEL[category]}</p>
        {filledCount > 0 && (
          <div className="flex items-center gap-3 text-xs">
            {confirmedTotal > 0 && <span className="font-bold text-green-700">{formatBDT(confirmedTotal)}</span>}
            {pendingQty > 0 && <span className="text-orange-600">{pendingQty} KG রেট বাকি</span>}
          </div>
        )}
      </div>

      {/* Matrix table */}
      <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden shadow-sm">
        {/* Header */}
        <div className="grid grid-cols-[48px_1fr_1fr_72px] gap-0 bg-gray-50 border-b border-gray-100">
          <div className="px-2 py-2 text-[10px] font-bold text-gray-400 text-center">SWG</div>
          <div className="px-2 py-2 text-[10px] font-bold text-gray-400">QTY (KG)</div>
          <div className="px-2 py-2 text-[10px] font-bold text-gray-400">RATE</div>
          <div className="px-2 py-2 text-[10px] font-bold text-gray-400 text-right">AMOUNT</div>
        </div>

        {products.length === 0 ? (
          <div className="text-center py-8 text-gray-400 text-xs">এই ক্যাটাগরিতে কোনো পণ্য নেই</div>
        ) : (
          products.map((p) => {
            const e      = entries[p.id] ?? { qty: '', rate: '', ratePending: false }
            const qty    = parseFloat(e.qty) || 0
            const rate   = parseFloat(e.rate) || 0
            const amount = !e.ratePending && qty > 0 && rate > 0 ? qty * rate : null
            const hasQty = qty > 0

            return (
              <div key={p.id}
                className={`grid grid-cols-[48px_1fr_1fr_72px] gap-0 border-b border-gray-50 last:border-0 ${
                  hasQty ? 'bg-green-50/30' : ''
                }`}>
                {/* Size label */}
                <div className={`flex items-center justify-center px-2 py-2 font-black text-sm ${
                  hasQty ? 'text-green-700' : 'text-gray-400'
                }`}>
                  {p.size}
                </div>

                {/* Qty input */}
                <div className="px-1 py-1.5">
                  <input
                    type="number"
                    inputMode="decimal"
                    value={e.qty}
                    onChange={ev => update(p.id, 'qty', ev.target.value)}
                    placeholder="—"
                    className={`w-full text-sm font-bold rounded-lg px-2 py-1.5 outline-none text-center ${
                      hasQty ? 'bg-green-100 text-green-800 border border-green-200' : 'bg-gray-50 text-gray-600 border border-gray-200 focus:border-green-300'
                    }`}
                  />
                </div>

                {/* Rate input or pending badge */}
                <div className="px-1 py-1.5">
                  {e.ratePending ? (
                    <button onClick={() => update(p.id, 'ratePending', false)}
                      className="w-full text-[10px] font-bold bg-orange-100 text-orange-600 rounded-lg py-1.5 px-1 text-center">
                      রেট পরে ✕
                    </button>
                  ) : (
                    <div className="flex gap-0.5">
                      <input
                        type="number"
                        inputMode="decimal"
                        value={e.rate}
                        onChange={ev => update(p.id, 'rate', ev.target.value)}
                        placeholder="—"
                        className={`flex-1 min-w-0 text-sm font-bold rounded-lg px-2 py-1.5 outline-none text-center ${
                          rate > 0 ? 'bg-blue-50 text-blue-800 border border-blue-200' : 'bg-gray-50 text-gray-600 border border-gray-200 focus:border-green-300'
                        }`}
                      />
                      {hasQty && (
                        <button onClick={() => update(p.id, 'ratePending', true)}
                          title="রেট পরে"
                          className="text-orange-400 active:text-orange-600 px-1 text-xs">
                          ⏳
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Amount */}
                <div className="flex items-center justify-end px-2 py-2">
                  {amount !== null ? (
                    <span className="text-xs font-black text-green-700">{formatBDT(amount)}</span>
                  ) : hasQty && e.ratePending ? (
                    <span className="text-[10px] text-orange-500 font-semibold">বাকি</span>
                  ) : (
                    <span className="text-[10px] text-gray-300">—</span>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Quick rate-clear actions */}
      {filledCount > 0 && (
        <div className="mt-3 flex gap-2">
          <button
            onClick={() => {
              setEntries(prev => {
                const next = { ...prev }
                for (const p of products) {
                  if (next[p.id] && parseFloat(next[p.id].qty) > 0) {
                    next[p.id] = { ...next[p.id], ratePending: false }
                  }
                }
                return next
              })
            }}
            className="flex-1 py-2 bg-blue-50 text-blue-700 text-xs font-bold rounded-xl active:bg-blue-100">
            সব রেট সেট
          </button>
          <button
            onClick={() => {
              setEntries(prev => {
                const next = { ...prev }
                for (const p of products) {
                  if (next[p.id] && parseFloat(next[p.id].qty) > 0) {
                    next[p.id] = { ...next[p.id], ratePending: true }
                  }
                }
                return next
              })
            }}
            className="flex-1 py-2 bg-orange-50 text-orange-700 text-xs font-bold rounded-xl active:bg-orange-100">
            সব রেট পরে
          </button>
          <button
            onClick={() => {
              setEntries(prev => {
                const next = { ...prev }
                for (const p of products) {
                  next[p.id] = { qty: '', rate: next[p.id]?.rate ?? '', ratePending: false }
                }
                return next
              })
            }}
            className="py-2 px-3 bg-gray-100 text-gray-500 text-xs font-bold rounded-xl active:bg-gray-200">
            ক্লিয়ার
          </button>
        </div>
      )}

      {/* Other categories' active lines summary */}
      {existingLines.filter(l => l.category !== category).length > 0 && (
        <div className="mt-4 bg-gray-50 rounded-xl px-3 py-2.5">
          <p className="text-[10px] text-gray-400 font-semibold mb-1.5">অন্য ক্যাটাগরি থেকে যোগ করা:</p>
          {(['hot_dip', 'electro', 'ms_wire', 'special'] as Category[])
            .filter(c => c !== category && existingLines.some(l => l.category === c))
            .map(c => {
              const cLines    = existingLines.filter(l => l.category === c)
              const cTotal    = cLines.reduce((s, l) => s + l.qty * (l.rate ?? 0), 0)
              const cPending  = cLines.filter(l => l.rate === null)
              return (
                <div key={c} className="flex justify-between text-xs text-gray-600 py-0.5">
                  <span>{CAT_LABEL[c]} ({cLines.length}টি)</span>
                  <span className="font-semibold">
                    {cTotal > 0 ? formatBDT(cTotal) : ''}
                    {cPending.length > 0 ? ` + ${cPending.length} বাকি` : ''}
                  </span>
                </div>
              )
            })
          }
        </div>
      )}
    </div>
  )
}
