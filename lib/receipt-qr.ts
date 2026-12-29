import { readBarcodes } from 'zxing-wasm/reader'
import { HybridBinarizer, PerspectiveTransform, RGBLuminanceSource } from '@zxing/library/cjs/index.js'
import DetectorModule from '@zxing/library/cjs/core/qrcode/detector/Detector.js'
import { parseReceiptQr } from './receipts.ts'

export type Frame = Pick<ImageData, 'width' | 'height' | 'data'>
export type ScanRequest = { frame: Frame; recover: boolean }

// Node wraps the CommonJS default export, bundlers may unwrap it.
const Detector = (DetectorModule as { default?: typeof DetectorModule }).default ?? DetectorModule

// Detect geometry independently of the payload reader.
export function receiptCorners(frame: Frame) {
  const { width, height, data } = frame
  const gray = new Uint8ClampedArray(width * height)
  try {
    for (let i = 0; i < gray.length; i++) gray[i] = data[i * 4 + 1]
    const matrix = new HybridBinarizer(new RGBLuminanceSource(gray, width, height)).getBlackMatrix()
    const result = new Detector(matrix).detect(new Map())
    const [bl, tl, tr, alignment] = result.getPoints()
    const size = result.getBits().getWidth()
    const far = size - 3.5
    const anchor = alignment ? far - 3 : far
    const transform = PerspectiveTransform.quadrilateralToQuadrilateral(
      3.5, 3.5, far, 3.5, anchor, anchor, 3.5, far,
      tl.getX(), tl.getY(), tr.getX(), tr.getY(),
      alignment?.getX() ?? tr.getX() + bl.getX() - tl.getX(),
      alignment?.getY() ?? tr.getY() + bl.getY() - tl.getY(), bl.getX(), bl.getY(),
    )
    const corners = new Float32Array([0, 0, size, 0, size, size, 0, size])
    transform.transformPoints(corners)
    return corners
  } catch {
    // A damaged finder can still be recovered from an upright print.
    const box = locate(frame, gray)
    if (!box) return
    const { left, top, span, rise } = box
    const right = left + span, bottom = top + rise
    // Both intact finders have a white ring just inside the outer border.
    const markers = [[left, top, 1, 1], [right, top, -1, 1], [left, bottom, 1, -1], [right, bottom, -1, -1]]
    const plausible = [33, 37, 29, 41, 45].some(n => markers.filter(([x, y, dx, dy]) => {
      const pixel = (offset: number) => gray[Math.round(y + dy * offset * rise / n) * width + Math.round(x + dx * offset * span / n)]
      return pixel(0.5) < 112 && pixel(1.5) >= 112 && pixel(3.5) < 112
    }).length >= 2)
    if (!plausible) return
    return new Float32Array([left, top, right, top, right, bottom, left, bottom])
  } finally {
    gray.fill(0)
  }
}

// Compare edge strength inside the QR bounds on the small camera preview.
function sharpness({ width, data }: Frame, corners: Float32Array) {
  const [a, b, c, d, e, f, g, h] = corners
  const left = Math.ceil(Math.min(a, c, e, g))
  const right = Math.floor(Math.max(a, c, e, g))
  const top = Math.ceil(Math.min(b, d, f, h))
  const bottom = Math.floor(Math.max(b, d, f, h))
  let energy = 0
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const i = (y * width + x) * 4 + 1
      energy += (data[i] - data[i + 4]) ** 2 + (data[i] - data[i + width * 4]) ** 2
    }
  }
  return energy / Math.max(1, (right - left) * (bottom - top))
}

// Map preview coordinates to the centered video square, leaving a quiet zone.
export function receiptRegion(points: Float32Array, preview: number, side: number) {
  const [a,b,c,d,e,f,g,h] = points
  const left = Math.min(a,c,e,g), right = Math.max(a,c,e,g)
  const top = Math.min(b,d,f,h), bottom = Math.max(b,d,f,h)
  const margin = Math.max(right - left, bottom - top) * 0.18
  const scale = side / preview
  const x = Math.max(0, Math.floor((left - margin) * scale))
  const y = Math.max(0, Math.floor((top - margin) * scale))
  const width = Math.min(side, Math.ceil((right + margin) * scale)) - x
  const height = Math.min(side, Math.ceil((bottom + margin) * scale)) - y
  return { x, y, width, height }
}

export function createScanPlan() {
  let last: Float32Array | undefined
  let seen = -Infinity
  let nextWide = 350
  let misses = 0
  return (points: Float32Array | undefined, elapsed: number) => {
    if (points) {
      last = points
      seen = elapsed
      misses = 0
    } else if (elapsed - seen > 300) {
      last = undefined
    }
    // Periodically bypass the geometry detector, even with an unstable lock.
    const wide = elapsed >= nextWide
    if (wide) nextWide = elapsed + (last ? 600 : 450)
    const delay = last ? 110 : Math.min(200, 110 + 15 * misses++)
    return { region: last, wide, delay }
  }
}

export function createCaptureGate(side: number, save: () => void) {
  let reference: Float32Array | undefined
  let since = 0
  let best = -1
  return (frame: Frame, corners: Float32Array | undefined, now: number) => {
    if (!corners || !corners.every(v => v > side * 0.02 && v < side * 0.98)) {
      reference = undefined
      return 'search'
    }
    const previous = reference
    if (!previous || now - since > 500 || corners.some((v, i) => Math.abs(v - previous[i]) > side * 0.025)) {
      reference = corners
      since = now
      best = -1
    }
    const score = sharpness(frame, corners)
    if (score > best) {
      save()
      best = score
    }
    if (now - since < 220) return 'hold'
    reference = undefined
    return 'capture'
  }
}

// Look for a large upright code separated from the receipt text by a white strip.
function locate({ width, height, data }: Frame, gray = new Uint8ClampedArray(width * height)) {
  const xs = new Uint32Array(width)
  const ys = new Uint32Array(height)
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
    gray[i] = (77 * data[j] + 150 * data[j + 1] + 29 * data[j + 2] + 128) >> 8
    if (gray[i] < 112) {
      xs[i % width]++
      ys[Math.floor(i / width)]++
    }
  }
  const dense = (count: number) => count > Math.min(width, height) * 0.132
  const left = xs.findIndex(dense)
  const span = xs.findLastIndex(dense) - left
  if (span < Math.max(130, Math.min(width, height) * 0.4)) return
  const top = ys.findIndex(dense)
  let bottom = ys.findLastIndex(dense)
  if (top < 0) return
  for (let y = top + Math.floor(span * 0.8); y < bottom; y++) {
    if (!ys.subarray(y, y + Math.ceil(height / 100)).some(dense)) {
      bottom = y
      break
    }
  }
  const rise = bottom - top
  if (Math.abs(span / rise - 1) > 0.15) return
  return { left, top, span, rise, gray, width }
}

function sample(box: NonNullable<ReturnType<typeof locate>>, size: number) {
  const { left, top, span, rise, gray, width } = box
  const dx = span / size, dy = rise / size
  const rx = Math.round(dx / 3), ry = Math.floor(dy / 4)
  const stride = size + 8
  const grid = new Uint8Array(stride ** 2).fill(255)
  // Separate threshold per column compensates for vertical print gaps.
  for (let col = 0; col < size; col++) {
    const x = Math.round(left + (col + 0.5) * dx)
    const values = Array.from({ length: size }, (_, row) => {
      const y = Math.round(top + (row + 0.5) * dy)
      let sum = 0
      for (let j = y - ry; j <= y + ry; j++) {
        for (let i = x - rx; i <= x + rx; i++) sum += gray[j * width + i]
      }
      return sum
    })
    const threshold = 0.45 * Math.min(...values) + 0.55 * Math.max(...values)
    values.forEach((value, row) => {
      if (value < threshold) grid[(row + 4) * stride + col + 4] = 0
    })
  }
  // Restore only fixed finder patterns and separators, never payload bits.
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let y = -4; y <= 4; y++) {
      for (let x = -4; x <= 4; x++) {
        const radius = Math.max(Math.abs(x), Math.abs(y))
        grid[(cy + y + 4) * stride + cx + x + 4] = radius === 3 || radius <= 1 ? 0 : 255
      }
    }
  }
  const side = stride * 4
  const data = new Uint8ClampedArray(side * side * 4).fill(255)
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const i = (y * side + x) * 4
      data[i] = data[i + 1] = data[i + 2] = grid[(y >> 2) * stride + (x >> 2)]
    }
  }
  return { width: side, height: side, data }
}

async function read({ data, width, height }: Frame) {
  const codes = await readBarcodes({ data, width, height, colorSpace: 'srgb' } as ImageData, { formats: ['QRCode'] })
  return codes.find(code => parseReceiptQr(code.text))?.text.trim() ?? codes[0]?.text.trim() ?? ''
}

export async function scanReceipt({ frame, recover }: ScanRequest) {
  const raw = await read(frame)
  if (!recover || (raw && parseReceiptQr(raw))) return raw
  const box = locate(frame)
  if (!box) return raw
  try {
    for (const size of [33, 37, 29, 41, 45]) {
      const sampleFrame = sample(box, size)
      const value = await read(sampleFrame).finally(() => sampleFrame.data.fill(0))
      if (value && parseReceiptQr(value)) return value
    }
    return raw
  } finally {
    box.gray.fill(0)
  }
}
