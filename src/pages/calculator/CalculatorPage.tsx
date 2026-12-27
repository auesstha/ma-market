/**
 * CalculatorPage — standalone page for the Universal Smart Wire Calculator.
 * Route: /calculator
 * Works completely offline.
 */

import { useNavigate } from 'react-router'
import MobileLayout from '../../components/layout/MobileLayout'
import WireCalculator from '../../components/calculator/WireCalculator'

export default function CalculatorPage() {
  const navigate = useNavigate()

  return (
    <MobileLayout>
      <div className="min-h-screen bg-gray-50 pb-24">
        {/* Header */}
        <div className="bg-white border-b border-gray-200 px-4 py-4 sticky top-0 z-20">
          <div className="max-w-lg mx-auto flex items-center gap-3">
            <button
              onClick={() => navigate(-1)}
              className="w-9 h-9 rounded-xl bg-gray-100 flex items-center justify-center active:bg-gray-200"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div>
              <div className="font-semibold text-gray-800 text-sm">স্মার্ট ক্যালকুলেটর</div>
              <div className="text-xs text-gray-400">হন্তরের হিসাব — অফলাইনেও কাজ করে</div>
            </div>
          </div>
        </div>

        <div className="max-w-lg mx-auto px-4 pt-4">
          <WireCalculator />

          {/* Info card */}
          <div className="mt-4 bg-blue-50 border border-blue-100 rounded-2xl p-4">
            <div className="text-blue-800 font-medium text-sm mb-2">📌 ব্যবহার নির্দেশিকা</div>
            <ul className="text-xs text-blue-700 space-y-1.5">
              <li>• <strong>৫০ KG</strong> বা <strong>২৫ KG</strong> ভিত্তি নির্বাচন করুন</li>
              <li>• হন্তর রেট বা প্রতি KG রেট যেকোনোটি লিখুন — অন্যটি স্বয়ংক্রিয় হিসাব হবে</li>
              <li>• বান্ডিল সংখ্যা ও ওজন লিখলে মোট KG এবং মোট মূল্য বের হবে</li>
              <li>• রেট বা ওজনের উপর ট্যাপ করে কপি করুন</li>
              <li>• এই ক্যালকুলেটর শুধু হিসাবের জন্য — কোনো লেনদেন তৈরি করে না</li>
            </ul>
          </div>
        </div>
      </div>
    </MobileLayout>
  )
}
