/**
 * WireCalculatorModal — floating FAB + slide-up modal wrapper for the
 * WireCalculator. Can be rendered inside any MobileLayout page.
 *
 * Usage:
 *   <WireCalculatorModal />
 *
 * The FAB appears at bottom-right. Tapping opens a full-screen slide-up sheet.
 * Works completely offline.
 */

import { useState, useEffect } from 'react'
import WireCalculator from './WireCalculator'

interface WireCalculatorModalProps {
  /** If provided, the modal opens immediately with this prop */
  defaultOpen?: boolean
}

export default function WireCalculatorModal({ defaultOpen = false }: WireCalculatorModalProps) {
  const [open, setOpen] = useState(defaultOpen)

  // Prevent body scroll when open
  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => { document.body.style.overflow = '' }
  }, [open])

  return (
    <>
      {/* ── FAB ─────────────────────────────────────────────────────── */}
      {!open && (
        <button
          onClick={() => setOpen(true)}
          aria-label="স্মার্ট ক্যালকুলেটর"
          className="fixed bottom-24 right-4 z-40 w-14 h-14 bg-green-600 text-white rounded-full shadow-lg flex flex-col items-center justify-center active:bg-green-700 select-none"
          style={{ boxShadow: '0 4px 16px rgba(21,128,61,0.35)' }}
        >
          <span className="text-xl leading-none">🧮</span>
          <span className="text-[8px] leading-tight mt-0.5 font-medium">ক্যালক</span>
        </button>
      )}

      {/* ── Backdrop ─────────────────────────────────────────────────── */}
      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/40"
          onClick={() => setOpen(false)}
        />
      )}

      {/* ── Sheet ────────────────────────────────────────────────────── */}
      <div
        className={`fixed inset-x-0 bottom-0 z-50 transition-transform duration-300 ease-out ${
          open ? 'translate-y-0' : 'translate-y-full'
        }`}
        style={{ maxHeight: '92dvh' }}
      >
        <div className="bg-white rounded-t-3xl shadow-2xl flex flex-col" style={{ maxHeight: '92dvh' }}>
          {/* Handle */}
          <div className="flex justify-center pt-3 pb-1 flex-shrink-0">
            <div className="w-10 h-1 bg-gray-300 rounded-full" />
          </div>

          {/* Close button */}
          <div className="flex items-center justify-between px-4 pb-2 flex-shrink-0">
            <span className="text-sm font-semibold text-gray-700">স্মার্ট ক্যালকুলেটর</span>
            <button
              onClick={() => setOpen(false)}
              className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 active:bg-gray-200"
            >✕</button>
          </div>

          {/* Scrollable content */}
          <div className="overflow-y-auto flex-1 px-4 pb-6">
            <WireCalculator />
          </div>
        </div>
      </div>
    </>
  )
}
