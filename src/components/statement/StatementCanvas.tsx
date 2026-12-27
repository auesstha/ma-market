/**
 * StatementCanvas — dedicated off-screen statement renderer for image export.
 *
 * This component renders in a fixed-width div that is positioned off-screen
 * (not display:none — html2canvas cannot capture hidden elements).
 * The parent mounts it, waits for fonts/images to load, then captures it.
 *
 * It is completely separate from the live screen UI and PrintStatement.
 * All visibility is controlled by the VisibleCols and VisibleSections config.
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
  // from details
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
  totalBalance: number         // actual shop outstanding (always full history)
  totalAdvance: number
  pendingChequeAmount: number | null
  pendingChequeCount: number | null
  cols: VisibleCols
  sects: VisibleSects
  notes: string
  /** Width in px for the canvas (default 480) */
  width?: number
}

// ── Column definitions ──────────────────────────────────────────────────────

interface ColDef { key: ColumnKey; label: string; align: 'left' | 'right' | 'center' }

const ALL_COLS: ColDef[] = [
  { key: 'date',            label: 'তারিখ',          align: 'left'   },
  { key: 'txn_no',          label: 'ভাউচার',         align: 'left'   },
  { key: 'entry_type',      label: 'ধরন',             align: 'left'   },
  { key: 'product',         label: 'পণ্য',            align: 'left'   },
  { key: 'qty_kg',          label: 'পরিমাণ KG',      align: 'right'  },
  { key: 'unit',            label: 'একক',             align: 'center' },
  { key: 'rate',            label: 'রেট',             align: 'right'  },
  { key: 'gross',           label: 'মোট',             align: 'right'  },
  { key: 'discount',        label: 'ছাড়',             align: 'right'  },
  { key: 'net',             label: 'নিট',             align: 'right'  },
  { key: 'payment',         label: 'নগদ/ব্যাংক',     align: 'left'   },
  { key: 'reference',       label: 'রেফারেন্স',      align: 'left'   },
  { key: 'description',     label: 'বিবরণ',           align: 'left'   },
  { key: 'debit',           label: 'ডেবিট',           align: 'right'  },
  { key: 'credit',          label: 'ক্রেডিট',         align: 'right'  },
  { key: 'running_balance', label: 'চলমান ব্যালেন্স', align: 'right'  },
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

// ── Component ────────────────────────────────────────────────────────────────

const StatementCanvas = forwardRef<HTMLDivElement, StatementCanvasProps>(
  function StatementCanvas({
    shopName, shopPhone, shopAddress, reportTitle, dateRangeLabel,
    rows, openingBalance, totalBalance, totalAdvance, pendingChequeAmount, pendingChequeCount,
    cols, sects, notes, width = 480,
  }, ref) {
    const s = sects
    const c = cols

    const activeCols = ALL_COLS.filter(cd => c[cd.key])
    const totalSales      = rows.filter(r => r.entry_type === 'sale').reduce((sum, r) => sum + r.debit, 0)
    const totalCollected  = rows.filter(r => ['customer_collection','cash_sale_collection'].includes(r.entry_type)).reduce((sum, r) => sum + r.credit, 0)
    const totalDiscounts  = rows.filter(r => r.entry_type === 'sales_discount').reduce((sum, r) => sum + r.credit, 0)
    const totalReturns    = rows.filter(r => r.entry_type === 'sales_return').reduce((sum, r) => sum + r.credit, 0)
    const totalKg         = rows.reduce((sum, r) => sum + (r.qty_kg ?? 0), 0)

    // Group by month for dividers
    const monthOf = (iso: string) => iso.substring(0, 7)

    return (
      <div
        ref={ref}
        style={{
          width,
          backgroundColor: '#fff',
          fontFamily: '"Noto Sans Bengali", "Noto Sans", Arial, sans-serif',
          fontSize: 12,
          color: '#111',
        }}
      >
        {/* ── HEADER (also used as chunk header) ───────────────────────────── */}
        <div
          id="statement-header"
          style={{
            background: 'linear-gradient(135deg, #1e3a5f 0%, #1a56a0 100%)',
            padding: '16px 16px 12px',
            color: '#fff',
          }}
        >
          {/* Brand */}
          {s.brand && (
            <div style={{ textAlign: 'center', marginBottom: 6 }}>
              <div style={{ fontSize: 20, fontWeight: 900, letterSpacing: 1 }}>{DEFAULT_BRAND.primary}</div>
              {s.brand_subtitle && (
                <div style={{ fontSize: 13, fontWeight: 700, color: '#93c5fd', marginTop: 2 }}>{DEFAULT_BRAND.secondary}</div>
              )}
            </div>
          )}

          {/* Shop info */}
          {s.shop_name && (
            <div style={{ textAlign: 'center', marginTop: 10 }}>
              <div style={{ fontSize: 15, fontWeight: 800 }}>{shopName}</div>
              {s.shop_phone && shopPhone && (
                <div style={{ fontSize: 11, color: '#93c5fd', marginTop: 2 }}>📞 {shopPhone}</div>
              )}
              {s.shop_address && shopAddress && (
                <div style={{ fontSize: 11, color: '#93c5fd', marginTop: 1 }}>📍 {shopAddress}</div>
              )}
            </div>
          )}

          {/* Title + date range */}
          <div style={{ marginTop: 10, borderTop: '1px solid rgba(255,255,255,0.2)', paddingTop: 8, textAlign: 'center' }}>
            {s.statement_title && (
              <div style={{ fontSize: 13, fontWeight: 700, color: '#bfdbfe' }}>{reportTitle}</div>
            )}
            {s.date_range && dateRangeLabel && (
              <div style={{ fontSize: 11, color: '#93c5fd', marginTop: 2 }}>📅 {dateRangeLabel}</div>
            )}
            {s.generation_date && (
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', marginTop: 4 }}>তৈরি: {todayBn()}</div>
            )}
          </div>
        </div>

        {/* ── SUMMARY STRIP ────────────────────────────────────────────────── */}
        <div style={{ background: '#f0f7ff', borderBottom: '1px solid #bfdbfe', padding: '10px 12px' }}>
          {s.opening_balance && openingBalance !== null && (
            <SummaryRow label="প্রারম্ভিক ব্যালেন্স" value={formatBDT(Math.abs(openingBalance)) + (openingBalance > 0 ? ' (পাওনা)' : ' (অগ্রিম)')} />
          )}
          {s.total_sales && totalSales > 0 && (
            <SummaryRow label={`মোট বিক্রয়${s.total_qty && totalKg > 0 ? ` (${fmtNum(totalKg)} কেজি)` : ''}`} value={formatBDT(totalSales)} />
          )}
          {s.total_collections && totalCollected > 0 && (
            <SummaryRow label="মোট আদায়" value={formatBDT(totalCollected)} color="#15803d" />
          )}
          {s.total_discounts && totalDiscounts > 0 && (
            <SummaryRow label="বিক্রয় ছাড়" value={formatBDT(totalDiscounts)} color="#7c3aed" />
          )}
          {s.total_returns && totalReturns > 0 && (
            <SummaryRow label="ফেরত" value={formatBDT(totalReturns)} color="#c2410c" />
          )}
          {s.pending_cheques && pendingChequeAmount != null && pendingChequeAmount > 0 && (
            <SummaryRow label={`পেন্ডিং চেক (${pendingChequeCount}টি)`} value={formatBDT(pendingChequeAmount)} color="#4338ca" />
          )}
          {s.customer_advance && totalAdvance > 0 && (
            <SummaryRow label="অগ্রিম" value={formatBDT(totalAdvance)} color="#0f766e" />
          )}
        </div>

        {/* ── TRANSACTION TABLE ─────────────────────────────────────────────── */}
        {s.product_details && rows.length > 0 && activeCols.length > 0 && (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10 }}>
            <thead>
              <tr style={{ background: '#1e3a5f', color: '#fff' }}>
                {activeCols.map(cd => (
                  <th
                    key={cd.key}
                    style={{
                      padding: '5px 4px',
                      textAlign: cd.align,
                      fontWeight: 700,
                      fontSize: 9,
                      whiteSpace: 'nowrap',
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
                const shade = idx % 2 === 1
                const gross = row.qty_kg != null && row.rate != null ? row.qty_kg * row.rate : null
                const isDebit = row.debit > 0
                const owe = row.running_balance > 0

                return [
                  showDivider ? (
                    <tr key={`div-${row.id}`}>
                      <td
                        colSpan={activeCols.length}
                        style={{
                          background: '#dbeafe',
                          color: '#1e40af',
                          fontWeight: 700,
                          fontSize: 10,
                          padding: '3px 6px',
                          textAlign: 'center',
                        }}
                      >
                        {new Date(row.entry_date).toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })}
                      </td>
                    </tr>
                  ) : null,
                  <tr key={row.id} style={{ background: shade ? '#f8fafc' : '#fff' }}>
                    {activeCols.map(cd => (
                      <td
                        key={cd.key}
                        style={{
                          padding: '4px 4px',
                          textAlign: cd.align,
                          borderBottom: '1px solid #f1f5f9',
                          fontSize: 10,
                          verticalAlign: 'top',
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
        )}

        {/* ── CLOSING OUTSTANDING ───────────────────────────────────────────── */}
        {s.current_outstanding && (
          <div style={{
            margin: '10px 12px 0',
            background: totalBalance > 0 ? '#eff6ff' : totalBalance < 0 ? '#f0fdf4' : '#f9fafb',
            border: `1px solid ${totalBalance > 0 ? '#93c5fd' : totalBalance < 0 ? '#86efac' : '#e5e7eb'}`,
            borderRadius: 8,
            padding: '10px 12px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}>
            <div>
              <div style={{ fontSize: 10, color: '#6b7280', fontWeight: 600 }}>বর্তমান মোট বকেয়া</div>
              <div style={{ fontSize: 10, color: '#9ca3af' }}>(সম্পূর্ণ ইতিহাস অনুযায়ী)</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{
                fontSize: 18,
                fontWeight: 900,
                color: totalBalance > 0 ? '#1d4ed8' : totalBalance < 0 ? '#15803d' : '#6b7280',
              }}>
                {totalBalance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(totalBalance))}
              </div>
              {totalBalance !== 0 && (
                <div style={{ fontSize: 10, fontWeight: 700, color: totalBalance > 0 ? '#3b82f6' : '#22c55e' }}>
                  {totalBalance > 0 ? 'পাওনা' : 'অগ্রিম আছে'}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── NOTES ────────────────────────────────────────────────────────── */}
        {s.notes && notes && (
          <div style={{ margin: '8px 12px 0', background: '#fefce8', border: '1px solid #fde68a', borderRadius: 6, padding: '8px 10px', fontSize: 11 }}>
            <div style={{ fontWeight: 700, color: '#92400e', marginBottom: 3 }}>নোট:</div>
            <div style={{ color: '#78350f', lineHeight: 1.5 }}>{notes}</div>
          </div>
        )}

        {/* ── SIGNATURE ────────────────────────────────────────────────────── */}
        {s.signature_area && (
          <div style={{ margin: '16px 12px 0', display: 'flex', justifyContent: 'space-between' }}>
            {['প্রস্তুতকারীর স্বাক্ষর', 'অনুমোদনকারীর স্বাক্ষর', 'প্রাপকের স্বাক্ষর'].map(label => (
              <div key={label} style={{ textAlign: 'center', flex: 1 }}>
                <div style={{ borderTop: '1px solid #374151', margin: '0 8px', paddingTop: 4, fontSize: 9, color: '#6b7280' }}>
                  {label}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ── FOOTER ───────────────────────────────────────────────────────── */}
        {s.footer && (
          <div style={{ textAlign: 'center', margin: '12px 0 8px', fontSize: 9, color: '#9ca3af', borderTop: '1px solid #f3f4f6', paddingTop: 8 }}>
            {DEFAULT_BRAND.primary} · {DEFAULT_BRAND.secondary}<br />
            এই বিবৃতি MA Market সিস্টেম থেকে তৈরি।
          </div>
        )}
      </div>
    )
  }
)

export default StatementCanvas

// ── Sub-renderers ─────────────────────────────────────────────────────────────

function renderCell(
  key: ColumnKey,
  row: StatementRow,
  gross: number | null,
  isDebit: boolean,
  owe: boolean,
): React.ReactNode {
  switch (key) {
    case 'date':            return fmtDate(row.entry_date)
    case 'txn_no':          return <span style={{ fontFamily: 'monospace', fontSize: 9 }}>{row.txn_no}</span>
    case 'entry_type':
      return (
        <span>
          {row.entry_type_bn}
          {row.rate_status === 'pending' && (
            <span style={{ marginLeft: 2, fontSize: 8, background: '#fef3c7', color: '#92400e', padding: '1px 3px', borderRadius: 3 }}>রেট বাকি</span>
          )}
        </span>
      )
    case 'product':
      return row.product_name
        ? `${row.product_name}${row.product_code ? ` (${row.product_code})` : ''}`
        : '—'
    case 'qty_kg':     return row.qty_kg != null && row.qty_kg > 0 ? fmtNum(row.qty_kg) : null
    case 'unit':       return row.qty_kg != null && row.qty_kg > 0 ? 'KG' : null
    case 'rate':
      return row.rate_status === 'pending'
        ? <span style={{ color: '#d97706', fontStyle: 'italic', fontSize: 9 }}>রেট বাকি</span>
        : (row.rate != null ? formatBDT(row.rate) : null)
    case 'gross':      return gross != null ? formatBDT(gross) : null
    case 'discount':   return row.discount != null && row.discount > 0 ? formatBDT(row.discount) : null
    case 'net':
      return (
        <span style={{ fontWeight: 700, color: isDebit ? '#1d4ed8' : '#15803d' }}>
          {formatBDT(isDebit ? row.debit : row.credit)}
        </span>
      )
    case 'payment':    return row.payment_account ?? null
    case 'reference':  return row.reference ?? null
    case 'description': return row.description ?? null
    case 'debit':      return row.debit > 0 ? formatBDT(row.debit) : null
    case 'credit':     return row.credit > 0 ? formatBDT(row.credit) : null
    case 'running_balance':
      return (
        <span style={{ fontWeight: 700, color: owe ? '#1d4ed8' : '#15803d' }}>
          {formatBDT(Math.abs(row.running_balance))}
          <span style={{ fontSize: 8, fontWeight: 600, marginLeft: 2 }}>{owe ? 'পা' : 'অ'}</span>
        </span>
      )
  }
}

function SummaryRow({ label, value, color = '#1e3a5f' }: { label: string; value: string; color?: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3, fontSize: 11 }}>
      <span style={{ color: '#374151' }}>{label}</span>
      <span style={{ fontWeight: 700, color }}>{value}</span>
    </div>
  )
}
