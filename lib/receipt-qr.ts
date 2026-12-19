import { readBarcodes } from 'zxing-wasm/reader'
import { parseReceiptQr } from './receipts.ts'

export type Frame = Pick<ImageData, 'width' | 'height' | 'data'>
export type ScanRequest = { frame: Frame; recover: boolean }

// Look for a large upright code separated from the receipt text by a white strip.
function locate({ width, height, data }: Frame) {
  const xs = new Uint32Array(width)
  const ys = new Uint32Array(height)
  const gray = new Uint8Array(width * height)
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
  if (box) {
    for (const size of [33, 37, 29, 41, 45]) {
      const value = await read(sample(box, size))
      if (value && parseReceiptQr(value)) return value
    }
  }
  return raw
}
