import { BrowserRouter, Routes, Route, Navigate } from 'react-router'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { OnlineProvider } from './contexts/OnlineContext'
import UpdatePrompt from './components/UpdatePrompt'
import ProtectedRoute from './components/ProtectedRoute'
import AdminRoute from './components/AdminRoute'
import ModuleRoute from './components/ModuleRoute'
import SuperAdminRoute from './components/SuperAdminRoute'
import ErrorBoundary from './components/ErrorBoundary'
import Login from './pages/auth/Login'
import Register from './pages/auth/Register'
import Pending from './pages/auth/Pending'
import Dashboard from './pages/Dashboard'
import UserPanel from './pages/admin/UserPanel'
import EntrySelector from './pages/entry/EntrySelector'
import CashbookForm from './pages/entry/CashbookForm'
import CashbookList from './pages/entry/CashbookList'
import SmartSalesForm from './pages/entry/SmartSalesForm'
import QuickSaleForm from './pages/entry/QuickSaleForm'
import CustomerList from './pages/ledger/CustomerList'
import CustomerDetail from './pages/ledger/CustomerDetail'
import RecoveryPlan from './pages/ledger/RecoveryPlan'
import PendingRatesList from './pages/ledger/PendingRatesList'
import CashbookReport from './pages/entry/CashbookReport'
import BooksClosedAdmin from './pages/admin/BooksClosedAdmin'
import PendingRatesAdmin from './pages/admin/PendingRatesAdmin'
import TransactionsAdmin from './pages/admin/TransactionsAdmin'
import BackupExport from './pages/admin/BackupExport'
import BackupCenter from './pages/admin/BackupCenter'
import ImportWizard from './pages/admin/ImportWizard'
import MasterIndex from './pages/admin/master/MasterIndex'
import ProductMaster from './pages/admin/master/ProductMaster'
import PartyMaster from './pages/admin/master/PartyMaster'
import AccountMaster from './pages/admin/master/AccountMaster'
import OfflineScreen from './components/OfflineScreen'
import InstallPrompt from './components/InstallPrompt'
import HelpCenter from './pages/help/HelpCenter'
import DocumentCenter from './pages/admin/DocumentCenter'
import SalesReturnForm from './pages/entry/SalesReturnForm'
import ReturnsList from './pages/returns/ReturnsList'
import DailyStatement from './pages/reports/DailyStatement'
import ChequeRegister from './pages/cheques/ChequeRegister'
import ChequeReceive from './pages/cheques/ChequeReceive'
import ChequeDetail from './pages/cheques/ChequeDetail'
import AuditLog from './pages/admin/AuditLog'
import ApprovalCenter from './pages/admin/ApprovalCenter'
import IntegrityCheck from './pages/admin/IntegrityCheck'
import VersionHistory from './pages/admin/VersionHistory'
import HelpDetail from './pages/help/HelpDetail'
import OrderList from './pages/orders/OrderList'
import OrderNew from './pages/orders/OrderNew'
import OrderDetail from './pages/orders/OrderDetail'
import OrderEdit from './pages/orders/OrderEdit'
import TaskList from './pages/tasks/TaskList'
import TaskCalendar from './pages/tasks/TaskCalendar'
import TaskNew from './pages/tasks/TaskNew'
import TaskDetail from './pages/tasks/TaskDetail'
import TaskEdit from './pages/tasks/TaskEdit'
import DailyPlanner from './pages/planner/DailyPlanner'
import VisitWorkspace from './pages/planner/VisitWorkspace'
import WeeklySchedule from './pages/planner/WeeklySchedule'
import PaymentPromises from './pages/planner/PaymentPromises'
import AdminTaskList from './pages/admin/tasks/AdminTaskList'
import OfflineDataCenter from './pages/offline/OfflineDataCenter'
import CalculatorPage from './pages/calculator/CalculatorPage'
import AccountingDoctor from './pages/doctor/AccountingDoctor'
import InactiveCustomersPage from './pages/customers/InactiveCustomersPage'
import SystemHealthCenter from './pages/admin/SystemHealthCenter'
import StaffDashboard from './pages/staff/StaffDashboard'
import MyStaffSalesList from './pages/staff/MyStaffSalesList'

/** Routes to the correct dashboard based on staff restriction. */
function DashboardRouter() {
  const { isSalesEntryOnly } = useAuth()
  if (isSalesEntryOnly) return <StaffDashboard />
  return <Dashboard />
}

/**
 * Smart sales form route:
 * - Sales-entry-only staff: allowed directly (server RLS guards the form).
 * - Normal users: requires cashbook+customers module permission.
 */
function SmartSalesEntryRoute() {
  const { isSalesEntryOnly } = useAuth()
  if (isSalesEntryOnly) return <SmartSalesForm />
  return <ModuleRoute modules={['cashbook','customers']}><SmartSalesForm /></ModuleRoute>
}

function QuickSaleEntryRoute() {
  const { isSalesEntryOnly } = useAuth()
  if (isSalesEntryOnly) return <QuickSaleForm />
  return <ModuleRoute modules={['cashbook','customers']}><QuickSaleForm /></ModuleRoute>
}

// Must be inside AuthProvider to call useAuth
function RootRedirect() {
  const { user, profile, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-white gap-4">
        <img src="/icons/icon-192.png" alt="MA Market" className="w-24 h-24 object-contain" />
        <div className="w-8 h-8 border-4 border-gray-400 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (!user) return <Navigate to="/login" replace />
  if (!profile || profile.status !== 'active') return <Navigate to="/pending" replace />
  return <Navigate to="/dashboard" replace />
}

export default function App() {
  return (
    <ErrorBoundary module="root">
    <BrowserRouter>
      <OnlineProvider>
        <AuthProvider>
          <UpdatePrompt />
          <Routes>
          {/* Public */}
          <Route path="/"         element={<RootRedirect />} />
          <Route path="/login"    element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/pending"  element={<Pending />} />

          {/* App */}
          <Route path="/dashboard"      element={<ProtectedRoute><DashboardRouter /></ProtectedRoute>} />
          <Route path="/entry" element={<ProtectedRoute><ModuleRoute modules={['cashbook','customers']}><EntrySelector /></ModuleRoute></ProtectedRoute>} />
          <Route path="/entry/cashbook"     element={<ProtectedRoute><ModuleRoute modules="cashbook"><CashbookForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/entry/sale-multi"   element={<Navigate to="/entry/sales" replace />} />
          <Route path="/entry/sales"        element={<ProtectedRoute><SmartSalesEntryRoute /></ProtectedRoute>} />
          <Route path="/entry/quick-sale"   element={<ProtectedRoute><QuickSaleEntryRoute /></ProtectedRoute>} />
          <Route path="/my-sales"           element={<ProtectedRoute><MyStaffSalesList /></ProtectedRoute>} />
          <Route path="/entry/sales-return" element={<ProtectedRoute><ModuleRoute modules={['cashbook','customers']}><SalesReturnForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/returns"            element={<ProtectedRoute><ModuleRoute modules={['cashbook','customers']}><ReturnsList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/cashbook"        element={<ProtectedRoute><ModuleRoute modules="cashbook"><CashbookList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/cashbook-report" element={<ProtectedRoute><ModuleRoute modules="cashbook"><CashbookReport /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/customers"       element={<ProtectedRoute><ModuleRoute modules="customers"><CustomerList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/customer/:id"    element={<ProtectedRoute><ModuleRoute modules="customers"><CustomerDetail /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/recovery"        element={<ProtectedRoute><ModuleRoute modules="customers"><RecoveryPlan /></ModuleRoute></ProtectedRoute>} />
          <Route path="/stock/pending-rates"    element={<ProtectedRoute><ModuleRoute modules="cashbook"><PendingRatesList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/reports/daily-statement" element={<ProtectedRoute><ModuleRoute modules="customers"><DailyStatement /></ModuleRoute></ProtectedRoute>} />
          <Route path="/cheques"              element={<ProtectedRoute><ModuleRoute modules="customers"><ChequeRegister /></ModuleRoute></ProtectedRoute>} />
          <Route path="/cheques/receive"      element={<ProtectedRoute><ModuleRoute modules="customers"><ChequeReceive /></ModuleRoute></ProtectedRoute>} />
          <Route path="/cheques/:id"          element={<ProtectedRoute><ModuleRoute modules="customers"><ChequeDetail /></ModuleRoute></ProtectedRoute>} />

          {/* Admin */}
          <Route path="/admin/approvals"    element={<AdminRoute><ApprovalCenter /></AdminRoute>} />
          <Route path="/admin/users"        element={<AdminRoute><UserPanel /></AdminRoute>} />
          <Route path="/admin/transactions" element={<AdminRoute><TransactionsAdmin /></AdminRoute>} />
          <Route path="/admin/audit-log"    element={<AdminRoute><AuditLog /></AdminRoute>} />
          <Route path="/admin/integrity"    element={<AdminRoute><IntegrityCheck /></AdminRoute>} />
          <Route path="/admin/version"      element={<AdminRoute><VersionHistory /></AdminRoute>} />
          <Route path="/admin/books-closed"  element={<AdminRoute><BooksClosedAdmin /></AdminRoute>} />
          <Route path="/admin/pending-rates" element={<AdminRoute><PendingRatesAdmin /></AdminRoute>} />
          <Route path="/admin/backup"        element={<AdminRoute><BackupExport /></AdminRoute>} />
          <Route path="/admin/backup-center" element={<AdminRoute><BackupCenter /></AdminRoute>} />
          <Route path="/admin/import"        element={<AdminRoute><ImportWizard /></AdminRoute>} />
          <Route path="/admin/master"             element={<AdminRoute><MasterIndex /></AdminRoute>} />
          <Route path="/admin/master/products"    element={<AdminRoute><ProductMaster /></AdminRoute>} />
          <Route path="/admin/master/parties"     element={<AdminRoute><PartyMaster /></AdminRoute>} />
          <Route path="/admin/master/accounts"    element={<AdminRoute><AccountMaster /></AdminRoute>} />
          <Route path="/admin/documents"          element={<AdminRoute><DocumentCenter /></AdminRoute>} />

          <Route path="/orders"           element={<ProtectedRoute><ModuleRoute modules="customers"><OrderList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/orders/new"       element={<ProtectedRoute><ModuleRoute modules="customers"><OrderNew /></ModuleRoute></ProtectedRoute>} />
          <Route path="/orders/:id"       element={<ProtectedRoute><ModuleRoute modules="customers"><OrderDetail /></ModuleRoute></ProtectedRoute>} />
          <Route path="/orders/:id/edit"  element={<ProtectedRoute><ModuleRoute modules="customers"><OrderEdit /></ModuleRoute></ProtectedRoute>} />

          <Route path="/planner"              element={<ProtectedRoute><DailyPlanner /></ProtectedRoute>} />
          <Route path="/planner/visit/:visitId" element={<ProtectedRoute><VisitWorkspace /></ProtectedRoute>} />
          <Route path="/planner/schedule"     element={<ProtectedRoute><WeeklySchedule /></ProtectedRoute>} />
          <Route path="/planner/promises"     element={<ProtectedRoute><PaymentPromises /></ProtectedRoute>} />

          <Route path="/tasks"          element={<ProtectedRoute><TaskList /></ProtectedRoute>} />
          <Route path="/tasks/calendar" element={<ProtectedRoute><TaskCalendar /></ProtectedRoute>} />
          <Route path="/tasks/new"      element={<ProtectedRoute><TaskNew /></ProtectedRoute>} />
          <Route path="/tasks/:id/edit" element={<ProtectedRoute><TaskEdit /></ProtectedRoute>} />
          <Route path="/tasks/:id"      element={<ProtectedRoute><TaskDetail /></ProtectedRoute>} />
          <Route path="/admin/tasks"    element={<AdminRoute><AdminTaskList /></AdminRoute>} />

          <Route path="/help"          element={<ProtectedRoute><SuperAdminRoute><HelpCenter /></SuperAdminRoute></ProtectedRoute>} />
          <Route path="/help/:topicId" element={<ProtectedRoute><SuperAdminRoute><HelpDetail /></SuperAdminRoute></ProtectedRoute>} />
          <Route path="/offline"       element={<ProtectedRoute><OfflineDataCenter /></ProtectedRoute>} />

          {/* New features */}
          <Route path="/calculator"           element={<ProtectedRoute><CalculatorPage /></ProtectedRoute>} />
          <Route path="/admin/doctor"         element={<AdminRoute><AccountingDoctor /></AdminRoute>} />
          <Route path="/customers/inactive"   element={<ProtectedRoute><ModuleRoute modules="customers"><InactiveCustomersPage /></ModuleRoute></ProtectedRoute>} />
          <Route path="/admin/system-health"  element={<AdminRoute><SystemHealthCenter /></AdminRoute>} />

          <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <OfflineScreen />
          <InstallPrompt />
        </AuthProvider>
      </OnlineProvider>
    </BrowserRouter>
    </ErrorBoundary>
  )
}
