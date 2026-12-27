/**
 * InactiveCustomersPage — দীর্ঘদিন মাল নেয়নি
 * Full page version of the inactive customer alert.
 * Route: /customers/inactive
 */

import { useNavigate } from 'react-router'
import MobileLayout from '../../components/layout/MobileLayout'
import InactiveCustomerAlert from '../../components/customer/InactiveCustomerAlert'

export default function InactiveCustomersPage() {
  const navigate = useNavigate()

  return (
    <MobileLayout>
      <div className="min-h-screen bg-gray-50 pb-24">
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
              <div className="font-semibold text-gray-800 text-sm">দীর্ঘদিন মাল নেয়নি</div>
              <div className="text-xs text-gray-400">Inactive Customer Alert</div>
            </div>
          </div>
        </div>

        <div className="max-w-lg mx-auto px-4 pt-4">
          <InactiveCustomerAlert />
        </div>
      </div>
    </MobileLayout>
  )
}
