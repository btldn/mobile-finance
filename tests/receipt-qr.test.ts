import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { prepareZXingModule } from 'zxing-wasm/reader'
import { BarcodeFormat, QRCodeWriter } from '@zxing/library'
import { scanReceipt } from '../lib/receipt-qr.ts'

prepareZXingModule({ overrides: {
  wasmBinary: Uint8Array.from(readFileSync(new URL(import.meta.resolve('zxing-wasm/reader/zxing_reader.wasm')))).buffer,
} })

const receipt = 't=20260101T1200&s=1.00&fn=1234567890123456&i=12345&fp=1234567890&n=1'

function makeFrame(text: string, damaged = false) {
  const matrix = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, new Map())
  const n = matrix.getWidth()
  const side = n * 10
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255)
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const col = Math.floor(x / 10), row = Math.floor(y / 10)
      if (damaged && row >= 6 && row <= 8 && col >= 6 && col <= 8) continue
      const i = (side * y + x) * 4
      if (matrix.get(col, row)) pixels.fill(0, i, i + 3)
    }
  }
  // Browser ImageData exposes properties through prototype getters.
  return new class {
    get width() { return side }
    get height() { return side }
    get data() { return pixels }
  }()
}

test('reads an undamaged receipt without recovery', async () => {
  assert.equal(await scanReceipt({ frame: makeFrame(receipt), recover: false }), receipt)
})

test('recovers the receipt after a finder loses its center', async () => {
  const frame = makeFrame(receipt, true)
  assert.equal(await scanReceipt({ frame, recover: false }), '')
  assert.equal(await scanReceipt({ frame, recover: true }), receipt)
})

test('distinguishes unrelated QR from blank frame', async () => {
  const frame = makeFrame('hello')
  assert.equal(await scanReceipt({ frame, recover: true }), 'hello')
  frame.data.fill(255)
  assert.equal(await scanReceipt({ frame, recover: true }), '')
})
