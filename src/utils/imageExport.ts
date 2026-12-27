/**
 * imageExport.ts — html2canvas-based PNG/JPG image export with large-ledger splitting.
 *
 * Key design decisions:
 * - Renders from a hidden off-screen DOM element (not the live screen).
 * - Splits tall images into chunks to stay within canvas memory limits.
 * - Repeats the report header on each chunk.
 * - Returns one or more Blob objects so the caller can download or share them.
 */

import html2canvas from 'html2canvas'

export type ImageFormat = 'png' | 'jpg'
export type ImageQuality = 'standard' | 'high'

export interface ExportOptions {
  format: ImageFormat
  quality: ImageQuality
  /** Max pixel height per image chunk (default 8000). Lower = safer on low-memory devices. */
  maxChunkPx?: number
}

export interface ExportResult {
  blobs: Blob[]
  /** Width × height of the first chunk */
  dimensions: { width: number; height: number }
}

const MIME: Record<ImageFormat, string> = { png: 'image/png', jpg: 'image/jpeg' }
const QUALITY: Record<ImageQuality, number> = { standard: 0.85, high: 0.95 }
const DEFAULT_MAX_CHUNK = 8000  // px — safe for most mobile browsers

/**
 * Capture `el` as one or more images.
 *
 * If `headerEl` is supplied and the element is taller than `maxChunkPx`,
 * headerEl is prepended to every chunk.
 */
export async function captureElement(
  el: HTMLElement,
  opts: ExportOptions,
  headerEl?: HTMLElement,
): Promise<ExportResult> {
  const scale = opts.quality === 'high' ? 2 : 1.5
  const maxChunk = opts.maxChunkPx ?? DEFAULT_MAX_CHUNK
  const mime = MIME[opts.format]
  const jpgQ = QUALITY[opts.quality]

  // Measure real dimensions first
  const rect = el.getBoundingClientRect()
  const W = rect.width || el.scrollWidth
  const H = el.scrollHeight

  if (H <= maxChunk || !headerEl) {
    // Single image
    const canvas = await html2canvas(el, {
      scale,
      useCORS: true,
      allowTaint: false,
      backgroundColor: '#ffffff',
      logging: false,
      windowWidth: W,
      windowHeight: H,
    })
    const blob = await canvasToBlob(canvas, mime, jpgQ)
    return {
      blobs: [blob],
      dimensions: { width: canvas.width, height: canvas.height },
    }
  }

  // ── Multi-chunk path ───────────────────────────────────────────────────────
  // Capture header separately
  const headerCanvas = await html2canvas(headerEl, {
    scale, useCORS: true, allowTaint: false, backgroundColor: '#ffffff', logging: false, windowWidth: W,
  })
  const headerH = headerCanvas.height

  // Capture full element
  const fullCanvas = await html2canvas(el, {
    scale, useCORS: true, allowTaint: false, backgroundColor: '#ffffff', logging: false,
    windowWidth: W, windowHeight: H,
  })

  const blobs: Blob[] = []
  const scaledMaxChunk = maxChunk * scale
  const usableChunkH = scaledMaxChunk - headerH
  let yOffset = 0
  let part = 1

  while (yOffset < fullCanvas.height) {
    const sliceH = Math.min(usableChunkH, fullCanvas.height - yOffset)
    const chunkCanvas = document.createElement('canvas')
    chunkCanvas.width  = fullCanvas.width
    chunkCanvas.height = headerH + sliceH
    const ctx = chunkCanvas.getContext('2d')!

    // Draw header
    ctx.drawImage(headerCanvas, 0, 0)
    // Draw slice of body
    ctx.drawImage(fullCanvas, 0, yOffset, fullCanvas.width, sliceH, 0, headerH, fullCanvas.width, sliceH)

    // Part label
    ctx.fillStyle = 'rgba(0,0,0,0.5)'
    ctx.font = `${14 * scale}px sans-serif`
    ctx.fillText(`Part ${part}`, 8 * scale, chunkCanvas.height - 6 * scale)

    blobs.push(await canvasToBlob(chunkCanvas, mime, jpgQ))
    yOffset += sliceH
    part++
  }

  return {
    blobs,
    dimensions: { width: fullCanvas.width, height: fullCanvas.height },
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => blob ? resolve(blob) : reject(new Error('Canvas toBlob failed')),
      mime,
      quality,
    )
  })
}

/** Trigger a browser download for a Blob */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/** Use Web Share API to share image files. Returns true if share was attempted. */
export async function shareFiles(
  blobs: Blob[],
  filenames: string[],
  title: string,
  text: string,
): Promise<boolean> {
  if (!navigator.share) return false

  const files = blobs.map((blob, i) => new File([blob], filenames[i], { type: blob.type }))

  try {
    // Check if file sharing is supported
    if (navigator.canShare && !navigator.canShare({ files })) {
      return false
    }
    await navigator.share({ title, text, files })
    return true
  } catch (err: unknown) {
    // User cancelled — not an error
    if (err instanceof Error && err.name === 'AbortError') return true
    return false
  }
}

/** Build a sanitised filename from shop name, label, and date. */
export function buildFilename(
  shopName: string,
  label: string,
  dateInfo: string,
  format: ImageFormat,
  part?: number,
): string {
  const sanitize = (s: string) =>
    s.replace(/[^a-zA-Z0-9\u0980-\u09FF]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').substring(0, 30)

  const shop  = sanitize(shopName)
  const lbl   = sanitize(label)
  const date  = sanitize(dateInfo)
  const pPart = part != null ? `_Part-${String(part).padStart(2, '0')}` : ''
  return `MA-Market_${shop}_${lbl}_${date}${pPart}.${format}`
}
