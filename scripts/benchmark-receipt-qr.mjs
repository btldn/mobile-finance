// node scripts/benchmark-receipt-qr.mjs path/to/photo.jpg
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolveObjectURL } from 'node:buffer'
import { compileFunction } from 'node:vm'
import sharp from 'sharp'
import jsQR from 'jsqr'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import { createCaptureGate, createScanPlan, receiptCorners, receiptRegion, scanReceipt } from '../lib/receipt-qr.ts'
import { parseReceiptQr } from '../lib/receipts.ts'

const require = createRequire(import.meta.url)
const z = require('@zxing/library')
const file = process.argv[2]
if (!file) throw new Error('Pass a local receipt image path')

prepareZXingModule({ overrides: {
  wasmBinary: readFileSync(require.resolve('zxing-wasm/reader/zxing_reader.wasm')),
} })

// node scripts/benchmark-receipt-qr.mjs --camera
// Static synthetic frames. Simulate timer delays independently of decoder CPU time.
async function benchmarkCamera() {
  const receipt = 't=20260101T1200&s=1.00&fn=1234567890123456&i=12345&fp=1234567890&n=1'
  const matrix = new z.QRCodeWriter().encode(receipt, z.BarcodeFormat.QR_CODE, 0, 0, new Map())
  const side = 1080
  function cropBounds(points) {
    const { x, y, width, height } = receiptRegion(points, 400, side)
    return { left: x, top: y, width, height }
  }
  const rows = []
  for (const moduleSize of [3, 4, 5, 6, 12]) {
    const width = matrix.getWidth() * moduleSize
    const row = { width, oldHits: 0, newHits: 0, cropHits: 0, wideHits: 0 }
    const oldTimes = [], newTimes = [], delays = []
    for (let shift = 0; shift < 12; shift++) {
      const offset = Math.floor((side - width) / 2) + shift
      const data = Buffer.alloc(side * side, 255)
      for (let y = 0; y < width; y++) {
        for (let x = 0; x < width; x++) {
          if (matrix.get(Math.floor(x / moduleSize), Math.floor(y / moduleSize)))
            data[(offset + y) * side + offset + x] = 0
        }
      }
      const image = sharp(data, { raw: { width: side, height: side, channels: 1 } })
      const preview = await pixels(image.clone().resize(400))
      const corners = receiptCorners(preview)
      const full = await pixels(image.clone())
      const decode = async (frame, recover, times) => {
        const start = performance.now()
        const result = await scanReceipt({ frame, recover })
        times.push(performance.now() - start)
        return result === receipt
      }
      const oldGate = createCaptureGate(400, () => {})
      if ([0, 110, 220].some(t => oldGate(preview, corners, t) === 'capture') &&
          await decode(full, true, oldTimes)) row.oldHits++
      const plan = createScanPlan()
      const gate = createCaptureGate(400, () => {})
      for (let t = 0; t <= 1000;) {
        const phase = gate(preview, corners, t)
        const step = plan(corners, t)
        const capture = phase === 'capture'
        if (capture || step.wide || step.region) {
          const input = capture ? full : step.wide ? await pixels(image.clone().resize(800))
            : await pixels(image.clone().extract(cropBounds(step.region))
              .resize(800, 800, { fit: 'inside', withoutEnlargement: true }))
          if (await decode(input, capture, newTimes)) {
            row.newHits++
            if (!capture) row[step.wide ? 'wideHits' : 'cropHits']++
            delays.push(t)
            break
          }
        }
        t += step.delay
      }
    }
    const median = times => times.length ? +times.sort((a,b) => a-b)[Math.floor(times.length / 2)].toFixed(2) : null
    rows.push({ ...row, oldWaitMs: row.oldHits ? 220 : null, newWaitMs: median(delays),
      oldDecodeMs: median(oldTimes), newDecodeMs: median(newTimes) })
    if (row.newHits < row.oldHits) process.exitCode = 1
  }
  console.table(rows)
}

if (file === '--camera') {
  await benchmarkCamera()
  process.exit(process.exitCode ?? 0)
}
const source = sharp(file).autoOrient().removeAlpha().toColourspace('srgb')
// Run qr-scanner's bundled fallback decoder synchronously, without browser IPC.
async function scannerFallback() {
  const { createWorker } = await import('qr-scanner/qr-scanner-worker.min.js')
  const previous = globalThis.Worker
  let url
  try {
    globalThis.Worker = class { constructor(value) { url = value } }
    createWorker()
  } finally {
    if (previous === undefined) delete globalThis.Worker
    else globalThis.Worker = previous
  }
  let result
  const self = { postMessage(message) { result = message.data } }
  const code = await resolveObjectURL(url).text()
  URL.revokeObjectURL(url)
  compileFunction(code, ['self'])(self)
  return data => {
    result = null
    self.onmessage({ data: { id: 1, type: 'decode', data } })
    return result
  }
}

function zxing({ data, width, height }) {
  const gray = new Uint8ClampedArray(width * height)
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
    gray[i] = (306 * data[j] + 601 * data[j+1] + 117 * data[j+2] + 512) >> 10
  }
  const bitmap = new z.BinaryBitmap(new z.HybridBinarizer(new z.RGBLuminanceSource(gray, width, height)))
  try {
    return new z.QRCodeReader().decode(bitmap).getText()
  } catch (error) {
    if (!['NotFoundException', 'ChecksumException', 'FormatException'].includes(error.getKind?.())) throw error
  }
}

async function pixels(image) {
  const { data, info: { width, height } } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data: new Uint8ClampedArray(data), width, height }
}

// Experimental preset for a close-up, upright 33-module QR with vertical print gaps.
// Estimate edges from dark pixel counts and ignore text below the first blank strip.
async function recover(image) {
  const { data, info: { width, height } } = await image.greyscale().raw().toBuffer({ resolveWithObject: true })
  const xs = new Uint32Array(width), ys = new Uint32Array(height)
  for (let i = 0; i < data.length; i++) {
    if (data[i] < 120) {
      xs[i % width]++
      ys[Math.floor(i / width)]++
    }
  }
  const dense = count => count > Math.min(width, height) * 0.132
  const left = xs.findIndex(dense), right = xs.findLastIndex(dense)
  const top = ys.findIndex(dense)
  let bottom = ys.findLastIndex(dense)
  for (let y = top + Math.floor((right-left)*0.8); y < bottom; y++) {
    if (!ys.subarray(y, y + Math.ceil(height/100)).some(dense)) {
      bottom = y
      break
    }
  }
  const size = 33, dx = (right-left)/size, dy = (bottom-top)/size
  if (dx < 3 || dy < 3 || Math.abs(dx/dy - 1) > 0.2) return null
  const stride = size + 8
  const grid = Buffer.alloc(stride ** 2, 255)
  for (let col = 0; col < size; col++) {
    const x = Math.round(left + (col + 0.5)*dx)
    const values = Array.from({ length: size }, (_, row) => {
      const y = Math.round(top + (row + 0.5)*dy)
      const rx = Math.round(dx/3), ry = Math.floor(dy/4)
      let sum = 0
      for (let j = y-ry; j <= y+ry; j++) {
        for (let i = x-rx; i <= x+rx; i++) sum += data[j*width+i]
      }
      return sum
    })
    const threshold = 0.4 * Math.min(...values) + 0.6 * Math.max(...values)
    values.forEach((value, row) => {
      if (value < threshold) grid[(row+4)*stride+col+4] = 0
    })
  }
  // Restore only the fixed locator patterns and their white separators.
  for (const [cx, cy] of [[3,3], [size-4,3], [3,size-4]]) {
    for (let y = -4; y <= 4; y++) {
      for (let x = -4; x <= 4; x++) {
        const radius = Math.max(Math.abs(x), Math.abs(y))
        grid[(cy+y+4)*stride+cx+x+4] = radius === 3 || radius <= 1 ? 0 : 255
      }
    }
  }
  return pixels(sharp(grid, { raw: { width: stride, height: stride, channels: 1 } })
    .resize({ width: stride*8, kernel: 'nearest' }).toColourspace('srgb'))
}

const engines = {
  'ZXing JS': zxing,
  'ZXing WASM': async image => (await readBarcodes(image, { formats: ['QRCode'] }))[0]?.text,
  'WASM denoise': async image => (await readBarcodes(image, { formats: ['QRCode'], tryDenoise: true }))[0]?.text,
  jsQR: ({ data, width, height }) => jsQR(data, width, height)?.data,
  'qr-scanner': await scannerFallback(),
}
const variants = {
  original: () => pixels(source.clone()),
  resized: () => pixels(source.clone().resize(800)),
  contrast: () => pixels(source.clone().normalize()),
  binary: () => pixels(source.clone().threshold(145)),
  grid: () => recover(source.clone()),
}
const matches = new Set()
const rows = []
for (const [variant, prepare] of Object.entries(variants)) {
  const start = performance.now()
  const image = await prepare()
  console.log(variant, image ? [image.width, image.height] : 'skipped', 'prep ms', Math.round(performance.now()-start))
  if (!image) continue
  for (const [engine, decode] of Object.entries(engines)) {
    const times = []
    let hits = 0
    for (let run = 0; run < 6; run++) {
      const input = { ...image, data: image.data.slice() }
      const cpu = process.cpuUsage()
      const before = performance.now()
      const text = await decode(input)
      const elapsed = performance.now() - before
      const { user, system } = process.cpuUsage(cpu)
      if (!run) continue
      times.push({ elapsed, cpu: (user+system)/1000 })
      if (text && parseReceiptQr(text)) {
        matches.add(text.trim())
        hits++
      }
    }
    const median = key => times.map(t => t[key]).sort((a,b) => a-b)[2].toFixed(1)
    rows.push({ variant, engine, hits, ms: median('elapsed'), cpuMs: median('cpu') })
  }
}
console.table(rows)
console.log('Distinct valid payloads:', matches.size)
if (matches.size !== 1) process.exitCode = 1
