/**
 * ErrorBoundary — Global and per-route React error boundary.
 *
 * Catches rendering errors that would otherwise cause a white screen.
 * Records the error to the diagnostics system.
 * Displays a branded Bengali recovery screen.
 *
 * Usage:
 *   <ErrorBoundary module="ledger">
 *     <CustomerDetail />
 *   </ErrorBoundary>
 */

import { Component, type ReactNode, type ErrorInfo } from 'react'
import { captureError } from '../lib/diagnostics'

interface Props {
  children: ReactNode
  module?: string
  /** If true, shows a compact inline error card instead of full-screen */
  inline?: boolean
  /** Fallback component to render; overrides default UI */
  fallback?: (error: Error, reset: () => void) => ReactNode
}

interface State {
  hasError: boolean
  error:    Error | null
  copied:   boolean
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null, copied: false }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    try {
      captureError(error, {
        module: this.props.module ?? 'unknown',
        route:  window.location.pathname,
        extraContext: {
          componentStack: info.componentStack?.slice(0, 300),
        },
      })
    } catch { /* ignore */ }
  }

  reset = () => this.setState({ hasError: false, error: null, copied: false })

  copyReport = async () => {
    try {
      const report = [
        `MA Market Error Report`,
        `Module: ${this.props.module ?? 'unknown'}`,
        `Route: ${window.location.pathname}`,
        `Time: ${new Date().toISOString()}`,
        `Error: ${this.state.error?.message ?? 'unknown'}`,
        `Stack: ${this.state.error?.stack?.slice(0, 400) ?? 'unavailable'}`,
      ].join('\n')
      await navigator.clipboard.writeText(report)
      this.setState({ copied: true })
      setTimeout(() => this.setState({ copied: false }), 2000)
    } catch { /* ignore */ }
  }

  render() {
    if (!this.state.hasError) return this.props.children

    const { error } = this.state

    if (this.props.fallback) {
      return this.props.fallback(error!, this.reset)
    }

    if (this.props.inline) {
      return (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 m-4">
          <div className="flex items-start gap-3">
            <span className="text-2xl">⚠️</span>
            <div className="flex-1 min-w-0">
              <p className="text-red-800 font-medium text-sm">এই অংশ লোড হয়নি</p>
              <p className="text-red-600 text-xs mt-1 truncate">{error?.message}</p>
              <button
                onClick={this.reset}
                className="mt-2 text-xs text-red-700 underline"
              >
                পুনরায় চেষ্টা করুন
              </button>
            </div>
          </div>
        </div>
      )
    }

    return (
      <div className="min-h-screen bg-green-50 flex flex-col items-center justify-center p-6">
        <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-lg text-center space-y-4">
          <div className="text-5xl">⚠️</div>

          <div>
            <h2 className="text-green-800 font-bold text-lg">MA Market চালু করতে সমস্যা</h2>
            <p className="text-gray-500 text-sm mt-1">
              {this.props.module
                ? `"${this.props.module}" মডিউলে সমস্যা হয়েছে।`
                : 'অ্যাপের একটি অংশ লোড হয়নি।'}
            </p>
          </div>

          <div className="bg-gray-50 rounded-xl p-3 text-left">
            <p className="text-xs text-gray-500 font-mono break-all leading-relaxed">
              {error?.message?.slice(0, 150) ?? 'অজানা সমস্যা'}
            </p>
          </div>

          <div className="space-y-2">
            <button
              onClick={this.reset}
              className="w-full bg-green-600 text-white py-3 rounded-xl font-semibold text-sm active:bg-green-700"
            >
              পুনরায় চেষ্টা করুন
            </button>
            <button
              onClick={() => window.location.href = '/dashboard'}
              className="w-full bg-gray-100 text-gray-700 py-3 rounded-xl text-sm"
            >
              ড্যাশবোর্ডে ফিরুন
            </button>
            <button
              onClick={this.copyReport}
              className="w-full text-xs text-gray-400 py-2 border border-gray-100 rounded-xl"
            >
              {this.state.copied ? '✓ কপি হয়েছে' : 'Error Report কপি করুন'}
            </button>
          </div>
        </div>
      </div>
    )
  }
}

export default ErrorBoundary
