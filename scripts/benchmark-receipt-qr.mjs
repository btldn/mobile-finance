// node scripts/benchmark-receipt-qr.mjs path/to/photo.jpg
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolveObjectURL } from 'node:buffer'
import { compileFunction } from 'node:vm'
import sharp from 'sharp'
import jsQR from 'jsqr'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import { parseReceiptQr } from '../lib/receipts.ts'

const require = createRequire(import.meta.url)
const z = require('@zxing/library')
const file = process.argv[2]
if (!file) throw new Error('Pass a local receipt image path')
const source = sharp(file).autoOrient().removeAlpha().toColourspace('srgb')
prepareZXingModule({ overrides: {
  wasmBinary: readFileSync(require.resolve('zxing-wasm/reader/zxing_reader.wasm')),
} })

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
