/**
 * StatementCanvas — dedicated off-screen statement renderer for image export.
 *
 * Rendered at a fixed width (560px default) and captured by html2canvas.
 * Never modifies any financial records.
 */

import { forwardRef } from 'react'
import { formatBDT } from '../../utils/formatBDT'
import { DEFAULT_BRAND } from '../print/PrintStatement'

// ── Types ──────────────────────────────────────────────────────────────────────

export type ColumnKey =
  | 'date' | 'txn_no' | 'entry_type' | 'product' | 'qty_kg' | 'unit'
  | 'rate' | 'gross' | 'discount' | 'net' | 'payment'
  | 'reference' | 'description' | 'debit' | 'credit' | 'running_balance'

export type SectionKey =
  | 'brand' | 'brand_subtitle' | 'contact_info' | 'shop_name' | 'shop_address' | 'shop_phone'
  | 'statement_title' | 'date_range' | 'opening_balance' | 'product_details'
  | 'total_qty' | 'total_sales' | 'total_collections' | 'total_discounts' | 'total_returns'
  | 'pending_cheques' | 'current_outstanding' | 'customer_advance' | 'notes'
  | 'signature_area' | 'footer' | 'generation_date'

export type VisibleCols  = Record<ColumnKey, boolean>
export type VisibleSects = Record<SectionKey, boolean>

export const DEFAULT_COLS: VisibleCols = {
  date: true, txn_no: true, entry_type: true, product: true,
  qty_kg: true, unit: false, rate: true, gross: false, discount: true,
  net: true, payment: false, reference: false, description: false,
  debit: false, credit: false, running_balance: true,
}

export const DEFAULT_SECTIONS: VisibleSects = {
  brand: true, brand_subtitle: true, contact_info: true,
  shop_name: true, shop_address: true, shop_phone: true,
  statement_title: true, date_range: true,
  opening_balance: true, product_details: true,
  total_qty: true, total_sales: true, total_collections: true,
  total_discounts: true, total_returns: true,
  pending_cheques: false, current_outstanding: true, customer_advance: true,
  notes: false, signature_area: false, footer: true, generation_date: true,
}

export interface StatementRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  entry_type_bn: string
  rate_status: string
  debit: number
  credit: number
  running_balance: number
  product_name: string | null
  product_code: string | null
  qty_kg: number | null
  rate: number | null
  discount: number | null
  payment_account: string | null
  reference: string | null
  description: string | null
}

export interface StatementCanvasProps {
  shopName: string
  shopPhone: string | null
  shopAddress: string | null
  reportTitle: string
  dateRangeLabel: string | null
  rows: StatementRow[]
  openingBalance: number | null
  totalBalance: number
  totalAdvance: number
  pendingChequeAmount: number | null
  pendingChequeCount: number | null
  cols: VisibleCols
  sects: VisibleSects
  notes: string
  width?: number
}

// ── Column definitions ──────────────────────────────────────────────────────

interface ColDef { key: ColumnKey; label: string; align: 'left' | 'right' | 'center'; flex?: number }

const ALL_COLS: ColDef[] = [
  { key: 'date',            label: 'তারিখ',          align: 'left',   flex: 2.2 },
  { key: 'txn_no',          label: 'ভাউচার',         align: 'left',   flex: 2.0 },
  { key: 'entry_type',      label: 'ধরন',             align: 'left',   flex: 1.8 },
  { key: 'product',         label: 'পণ্য',            align: 'left',   flex: 2.8 },
  { key: 'qty_kg',          label: 'পরিমাণ',         align: 'right',  flex: 1.6 },
  { key: 'unit',            label: 'একক',             align: 'center', flex: 1.0 },
  { key: 'rate',            label: 'রেট',             align: 'right',  flex: 1.6 },
  { key: 'gross',           label: 'মোট',             align: 'right',  flex: 1.8 },
  { key: 'discount',        label: 'ছাড়',             align: 'right',  flex: 1.4 },
  { key: 'net',             label: 'নিট',             align: 'right',  flex: 2.0 },
  { key: 'payment',         label: 'নগদ/ব্যাংক',     align: 'left',   flex: 2.0 },
  { key: 'reference',       label: 'রেফারেন্স',      align: 'left',   flex: 2.4 },
  { key: 'description',     label: 'বিবরণ',           align: 'left',   flex: 2.4 },
  { key: 'debit',           label: 'ডেবিট',           align: 'right',  flex: 1.8 },
  { key: 'credit',          label: 'ক্রেডিট',         align: 'right',  flex: 1.8 },
  { key: 'running_balance', label: 'ব্যালেন্স',       align: 'right',  flex: 2.2 },
]

// ── Helpers ──────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}
function fmtNum(n: number) {
  return n.toLocaleString('bn-BD', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}
function todayBn() {
  return new Date().toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' })
}

// Shorten reference codes: "SALE-20261116-0001" → "SALE-…-0001"
function shortRef(ref: string | null): string | null {
  if (!ref) return null
  if (ref.length <= 16) return ref
  const parts = ref.split('-')
  if (parts.length >= 3) return `${parts[0]}-${parts[parts.length - 1]}`
  return ref.substring(0, 14) + '…'
}

// ── Component ────────────────────────────────────────────────────────────────

const StatementCanvas = forwardRef<HTMLDivElement, StatementCanvasProps>(
  function StatementCanvas({
    shopName, shopPhone, shopAddress, reportTitle, dateRangeLabel,
    rows, openingBalance, totalBalance, totalAdvance, pendingChequeAmount, pendingChequeCount,
    cols, sects, notes, width = 560,
  }, ref) {
    const s = sects
    const c = cols

    const activeCols = ALL_COLS.filter(cd => c[cd.key])
    const totalFlexUnits = activeCols.reduce((sum, cd) => sum + (cd.flex ?? 1), 0)

    const totalSales      = rows.filter(r => r.entry_type === 'sale').reduce((sum, r) => sum + r.debit, 0)
    const totalCollected  = rows.filter(r => ['customer_collection','cash_sale_collection'].includes(r.entry_type)).reduce((sum, r) => sum + r.credit, 0)
    const totalDiscounts  = rows.filter(r => r.entry_type === 'sales_discount').reduce((sum, r) => sum + r.credit, 0)
    const totalReturns    = rows.filter(r => r.entry_type === 'sales_return').reduce((sum, r) => sum + r.credit, 0)
    const totalKg         = rows.reduce((sum, r) => sum + (r.qty_kg ?? 0), 0)

    const monthOf = (iso: string) => iso.substring(0, 7)

    // Summary cards to show
    type SummaryCard = { label: string; value: string; color: string; bg: string }
    const summaryCards: SummaryCard[] = []
    if (s.opening_balance && openingBalance !== null)
      summaryCards.push({ label: 'প্রারম্ভিক', value: formatBDT(Math.abs(openingBalance)) + (openingBalance > 0 ? ' পাওনা' : ' অগ্রিম'), color: '#1e40af', bg: '#dbeafe' })
    if (s.total_sales && totalSales > 0)
      summaryCards.push({ label: s.total_qty && totalKg > 0 ? `বিক্রয় (${fmtNum(totalKg)} কেজি)` : 'মোট বিক্রয়', value: formatBDT(totalSales), color: '#1e40af', bg: '#eff6ff' })
    if (s.total_collections && totalCollected > 0)
      summaryCards.push({ label: 'মোট আদায়', value: formatBDT(totalCollected), color: '#15803d', bg: '#f0fdf4' })
    if (s.total_discounts && totalDiscounts > 0)
      summaryCards.push({ label: 'বিক্রয় ছাড়', value: formatBDT(totalDiscounts), color: '#7c3aed', bg: '#faf5ff' })
    if (s.total_returns && totalReturns > 0)
      summaryCards.push({ label: 'ফেরত', value: formatBDT(totalReturns), color: '#c2410c', bg: '#fff7ed' })
    if (s.pending_cheques && pendingChequeAmount != null && pendingChequeAmount > 0)
      summaryCards.push({ label: `পেন্ডিং চেক (${pendingChequeCount}টি)`, value: formatBDT(pendingChequeAmount), color: '#4338ca', bg: '#eef2ff' })
    if (s.customer_advance && totalAdvance > 0)
      summaryCards.push({ label: 'অগ্রিম', value: formatBDT(totalAdvance), color: '#0f766e', bg: '#f0fdfa' })

    return (
      <div
        ref={ref}
        style={{
          width,
          backgroundColor: '#f8fafc',
          fontFamily: '"Noto Sans Bengali", "Noto Sans", Arial, sans-serif',
          fontSize: 12,
          color: '#111',
        }}
      >
        {/* ── HEADER ───────────────────────────────────────────────────────── */}
        <div
          id="statement-header"
          style={{
            background: 'linear-gradient(160deg, #0f2d5e 0%, #1a56a0 60%, #1e6ebf 100%)',
            padding: '20px 20px 16px',
            color: '#fff',
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          {/* Decorative circle */}
          <div style={{
            position: 'absolute', right: -30, top: -30,
            width: 120, height: 120,
            background: 'rgba(255,255,255,0.05)',
            borderRadius: '50%',
          }} />
          <div style={{
            position: 'absolute', right: 20, bottom: -20,
            width: 70, height: 70,
            background: 'rgba(255,255,255,0.04)',
            borderRadius: '50%',
          }} />

          {/* Brand */}
          {s.brand && (
            <div style={{ textAlign: 'center', marginBottom: 8 }}>
              <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: 1, color: '#fff' }}>{DEFAULT_BRAND.primary}</div>
              {s.brand_subtitle && (
                <div style={{ fontSize: 12, fontWeight: 600, color: '#93c5fd', marginTop: 2, letterSpacing: 0.5 }}>{DEFAULT_BRAND.secondary}</div>
              )}
            </div>
          )}

          {/* Divider */}
          <div style={{ height: 1, background: 'rgba(255,255,255,0.15)', margin: '10px 0' }} />

          {/* Shop info */}
          {s.shop_name && (
            <div style={{ textAlign: 'center', marginBottom: 8 }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: '#fff', letterSpacing: 0.3 }}>{shopName}</div>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 12, marginTop: 4, flexWrap: 'wrap' }}>
                {s.shop_phone && shopPhone && (
                  <span style={{ fontSize: 11, color: '#bfdbfe' }}>📞 {shopPhone}</span>
                )}
                {s.shop_address && shopAddress && (
                  <span style={{ fontSize: 11, color: '#bfdbfe' }}>📍 {shopAddress}</span>
                )}
              </div>
            </div>
          )}

          {/* Title pill */}
          {s.statement_title && (
            <div style={{ textAlign: 'center', marginTop: 8 }}>
              <div style={{
                display: 'inline-block',
                background: 'rgba(255,255,255,0.12)',
                border: '1px solid rgba(255,255,255,0.2)',
                borderRadius: 20,
                padding: '4px 16px',
                fontSize: 12,
                fontWeight: 700,
                color: '#e0f2fe',
              }}>
                {reportTitle}
              </div>
              {s.date_range && dateRangeLabel && (
                <div style={{ fontSize: 10, color: '#93c5fd', marginTop: 5 }}>📅 {dateRangeLabel}</div>
              )}
              {s.generation_date && (
                <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.35)', marginTop: 3 }}>তৈরি: {todayBn()}</div>
              )}
            </div>
          )}
        </div>

        {/* ── SUMMARY GRID ─────────────────────────────────────────────────── */}
        {summaryCards.length > 0 && (
          <div style={{
            padding: '12px 14px',
            background: '#fff',
            borderBottom: '2px solid #e2e8f0',
            display: 'flex',
            flexWrap: 'wrap',
            gap: 8,
          }}>
            {summaryCards.map((card, i) => (
              <div key={i} style={{
                flex: '1 1 auto',
                minWidth: summaryCards.length <= 2 ? '45%' : '28%',
                background: card.bg,
                borderRadius: 8,
                padding: '8px 10px',
                borderLeft: `3px solid ${card.color}`,
              }}>
                <div style={{ fontSize: 9, color: '#64748b', fontWeight: 600, marginBottom: 2 }}>{card.label}</div>
                <div style={{ fontSize: 13, fontWeight: 800, color: card.color }}>{card.value}</div>
              </div>
            ))}
          </div>
        )}

        {/* ── TRANSACTION TABLE ─────────────────────────────────────────────── */}
        {s.product_details && rows.length > 0 && activeCols.length > 0 && (
          <div style={{ background: '#fff', margin: '0' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
              <colgroup>
                {activeCols.map(cd => (
                  <col
                    key={cd.key}
                    style={{ width: `${((cd.flex ?? 1) / totalFlexUnits * 100).toFixed(1)}%` }}
                  />
                ))}
              </colgroup>
              <thead>
                <tr style={{ background: '#1e3a5f' }}>
                  {activeCols.map((cd, i) => (
                    <th
                      key={cd.key}
                      style={{
                        padding: '7px 6px',
                        textAlign: cd.align,
                        fontWeight: 700,
                        fontSize: 9.5,
                        color: '#e2e8f0',
                        borderRight: i < activeCols.length - 1 ? '1px solid rgba(255,255,255,0.08)' : 'none',
                        letterSpacing: 0.3,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {cd.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => {
                  const prevRow = idx > 0 ? rows[idx - 1] : null
                  const showDivider = !prevRow || monthOf(prevRow.entry_date) !== monthOf(row.entry_date)
                  const isPending = row.rate_status === 'pending'
                  const shade = idx % 2 === 1
                  const gross = row.qty_kg != null && row.rate != null ? row.qty_kg * row.rate : null
                  const isDebit = row.debit > 0
                  const owe = row.running_balance > 0

                  const rowBg = isPending
                    ? (shade ? '#fffbeb' : '#fefce8')
                    : (shade ? '#f8fafc' : '#fff')

                  return [
                    showDivider ? (
                      <tr key={`div-${row.id}`}>
                        <td
                          colSpan={activeCols.length}
                          style={{
                            background: '#1e3a5f',
                            color: '#93c5fd',
                            fontWeight: 700,
                            fontSize: 10,
                            padding: '4px 8px',
                            textAlign: 'center',
                            letterSpacing: 0.5,
                          }}
                        >
                          ── {new Date(row.entry_date).toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })} ──
                        </td>
                      </tr>
                    ) : null,
                    <tr key={row.id} style={{ background: rowBg }}>
                      {activeCols.map((cd, ci) => (
                        <td
                          key={cd.key}
                          style={{
                            padding: '5px 6px',
                            textAlign: cd.align,
                            borderBottom: `1px solid ${isPending ? '#fde68a' : '#f1f5f9'}`,
                            borderRight: ci < activeCols.length - 1 ? `1px solid ${isPending ? '#fde68a' : '#f1f5f9'}` : 'none',
                            fontSize: 10.5,
                            verticalAlign: 'middle',
                            overflow: 'hidden',
                            wordBreak: 'break-word',
                          }}
                        >
                          {renderCell(cd.key, row, gross, isDebit, owe)}
                        </td>
                      ))}
                    </tr>,
                  ]
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* ── CLOSING OUTSTANDING ───────────────────────────────────────────── */}
        {s.current_outstanding && (
          <div style={{
            margin: '12px 14px',
            background: totalBalance > 0 ? '#1e3a5f' : totalBalance < 0 ? '#14532d' : '#374151',
            borderRadius: 10,
            padding: '14px 16px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}>
            <div>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.6)', fontWeight: 600 }}>বর্তমান মোট বকেয়া</div>
              <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.4)', marginTop: 1 }}>সম্পূর্ণ ইতিহাস অনুযায়ী</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 20, fontWeight: 900, color: '#fff' }}>
                {totalBalance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(totalBalance))}
              </div>
              {totalBalance !== 0 && (
                <div style={{
                  fontSize: 10, fontWeight: 700,
                  color: totalBalance > 0 ? '#93c5fd' : '#86efac',
                  marginTop: 1,
                }}>
                  {totalBalance > 0 ? 'পাওনা' : 'অগ্রিম আছে'}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── NOTES ────────────────────────────────────────────────────────── */}
        {s.notes && notes && (
          <div style={{ margin: '8px 14px 0', background: '#fefce8', border: '1px solid #fde68a', borderRadius: 8, padding: '10px 12px', fontSize: 11 }}>
            <div style={{ fontWeight: 700, color: '#92400e', marginBottom: 4 }}>📝 নোট:</div>
            <div style={{ color: '#78350f', lineHeight: 1.6 }}>{notes}</div>
          </div>
        )}

        {/* ── SIGNATURE ────────────────────────────────────────────────────── */}
        {s.signature_area && (
          <div style={{ margin: '20px 14px 0', display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            {['প্রস্তুতকারীর স্বাক্ষর', 'অনুমোদনকারীর স্বাক্ষর', 'প্রাপকের স্বাক্ষর'].map(label => (
              <div key={label} style={{ flex: 1, textAlign: 'center' }}>
                <div style={{ height: 32 }} />
                <div style={{ borderTop: '1px solid #374151', paddingTop: 5, fontSize: 9, color: '#6b7280' }}>{label}</div>
              </div>
            ))}
          </div>
        )}

        {/* ── FOOTER ───────────────────────────────────────────────────────── */}
        {s.footer && (
          <div style={{
            textAlign: 'center',
            margin: '12px 0 0',
            padding: '10px 0',
            background: '#f1f5f9',
            borderTop: '1px solid #e2e8f0',
            fontSize: 9,
            color: '#94a3b8',
            lineHeight: 1.6,
          }}>
            {DEFAULT_BRAND.primary} · {DEFAULT_BRAND.secondary}<br />
            এই বিবৃতি MA Market সিস্টেম থেকে তৈরি।
          </div>
        )}
      </div>
    )
  }
)

export default StatementCanvas

// ── Cell renderer ─────────────────────────────────────────────────────────────

function renderCell(
  key: ColumnKey,
  row: StatementRow,
  gross: number | null,
  isDebit: boolean,
  owe: boolean,
): React.ReactNode {
  switch (key) {
    case 'date':
      return <span style={{ fontSize: 10 }}>{fmtDate(row.entry_date)}</span>

    case 'txn_no':
      return <span style={{ fontFamily: 'monospace', fontSize: 8.5, color: '#64748b' }}>{row.txn_no}</span>

    case 'entry_type':
      return (
        <span style={{ display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap' }}>
          <span>{row.entry_type_bn}</span>
          {row.rate_status === 'pending' && (
            <span style={{
              fontSize: 8, background: '#fef3c7', color: '#92400e',
              padding: '1px 4px', borderRadius: 3, fontWeight: 700,
            }}>রেট বাকি</span>
          )}
        </span>
      )

    case 'product':
      return row.product_name
        ? <span style={{ fontWeight: 600 }}>{row.product_name}{row.product_code ? <span style={{ color: '#94a3b8', fontWeight: 400 }}> ({row.product_code})</span> : ''}</span>
        : <span style={{ color: '#cbd5e1' }}>—</span>

    case 'qty_kg':
      return row.qty_kg != null && row.qty_kg > 0
        ? <span style={{ fontWeight: 600 }}>{fmtNum(row.qty_kg)}</span>
        : null

    case 'unit':
      return row.qty_kg != null && row.qty_kg > 0
        ? <span style={{ color: '#64748b', fontSize: 9 }}>KG</span>
        : null

    case 'rate':
      return row.rate_status === 'pending'
        ? <span style={{ color: '#d97706', fontSize: 9 }}>—</span>
        : row.rate != null
          ? <span style={{ fontWeight: 600 }}>{formatBDT(row.rate)}</span>
          : null

    case 'gross':
      return gross != null
        ? <span style={{ color: '#475569' }}>{formatBDT(gross)}</span>
        : null

    case 'discount':
      return row.discount != null && row.discount > 0
        ? <span style={{ color: '#7c3aed' }}>{formatBDT(row.discount)}</span>
        : null

    case 'net':
      return (
        <span style={{ fontWeight: 800, fontSize: 11, color: isDebit ? '#1d4ed8' : '#15803d' }}>
          {row.rate_status === 'pending'
            ? <span style={{ color: '#d97706', fontWeight: 600, fontSize: 9 }}>রেট বাকি</span>
            : formatBDT(isDebit ? row.debit : row.credit)
          }
        </span>
      )

    case 'payment':
      return row.payment_account
        ? <span style={{ color: '#0f766e', fontSize: 9.5 }}>{row.payment_account}</span>
        : null

    case 'reference':
      return row.reference
        ? <span style={{ fontFamily: 'monospace', fontSize: 8.5, color: '#64748b' }}>{shortRef(row.reference)}</span>
        : null

    case 'description':
      return row.description
        ? <span style={{ color: '#475569', fontSize: 9.5 }}>{row.description}</span>
        : null

    case 'debit':
      return row.debit > 0
        ? <span style={{ color: '#1d4ed8', fontWeight: 600 }}>{formatBDT(row.debit)}</span>
        : null

    case 'credit':
      return row.credit > 0
        ? <span style={{ color: '#15803d', fontWeight: 600 }}>{formatBDT(row.credit)}</span>
        : null

    case 'running_balance':
      return (
        <span style={{ fontWeight: 700, color: owe ? '#1d4ed8' : '#15803d' }}>
          {formatBDT(Math.abs(row.running_balance))}
          <span style={{ fontSize: 8, fontWeight: 600, marginLeft: 2, opacity: 0.7 }}>{owe ? 'পা' : 'অ'}</span>
        </span>
      )
  }
}
