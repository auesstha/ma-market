import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ThemeProvider } from './contexts/ThemeContext.tsx'
import { flightStart, flightStage, flightComplete, installGlobalErrorHandlers } from './lib/diagnostics.ts'

// ── Startup Flight Recorder ────────────────────────────────────────────────
flightStart()
const completeHtmlStage = flightStage('html_and_js_loaded')
completeHtmlStage(true)

// ── Global error capture (white-screen prevention telemetry) ───────────────
installGlobalErrorHandlers()

// ── Mount the application ──────────────────────────────────────────────────
const rootEl = document.getElementById('root')!

try {
  const completeMount = flightStage('app_mount')
  createRoot(rootEl).render(
    <StrictMode>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </StrictMode>,
  )
  completeMount(true)
  flightComplete(true)
} catch (err) {
  flightComplete(false)
  // Minimal inline recovery screen — does not depend on React
  rootEl.innerHTML = `
    <div style="min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#f0fdf4;padding:24px;font-family:sans-serif;">
      <div style="background:white;border-radius:16px;padding:32px;max-width:360px;width:100%;box-shadow:0 4px 24px rgba(0,0,0,0.08);text-align:center;">
        <div style="font-size:48px;margin-bottom:16px;">⚠️</div>
        <h2 style="color:#166534;font-size:18px;margin-bottom:8px;">MA Market চালু করতে সমস্যা হচ্ছে।</h2>
        <p style="color:#4b5563;font-size:14px;margin-bottom:24px;">অ্যাপের প্রধান অংশ লোড হয়নি।</p>
        <button onclick="location.reload()" style="background:#16a34a;color:white;border:none;padding:12px 24px;border-radius:10px;font-size:14px;cursor:pointer;width:100%;margin-bottom:8px;">
          পুনরায় চেষ্টা করুন
        </button>
        <div style="font-size:11px;color:#9ca3af;margin-top:16px;">${err instanceof Error ? err.message.slice(0, 120) : 'Unknown error'}</div>
      </div>
    </div>
  `
}
