import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { prepareZXingModule } from 'zxing-wasm/reader'
import { BarcodeFormat, QRCodeWriter } from '@zxing/library'
import { createCaptureGate, createScanPlan, receiptCorners, receiptRegion, scanReceipt } from '../lib/receipt-qr.ts'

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

test('keeps the sharpest still and discards it on movement, loss or retry', () => {
  const frame = makeFrame(receipt)
  const corners = receiptCorners(frame)
  assert.ok(corners)
  const blurred = makeFrame(receipt)
  for (let i = 4; i < frame.data.length - 4; i += 4) {
    for (let c = i; c < i + 3; c++) {
      blurred.data[c] = (frame.data[c - 4] + frame.data[c] + frame.data[c + 4]) / 3
    }
  }
  let saved = -1
  let now = 0
  const gate = createCaptureGate(frame.width, () => { saved = now })
  gate(blurred, corners, now)
  assert.equal(saved, 0)
  gate(frame, corners, now = 110)
  assert.equal(gate(blurred, corners, now = 220), 'capture')
  assert.equal(saved, 110)
  gate(blurred, corners, now = 330)
  assert.equal(saved, 330)
  gate(frame, corners, now = 440)
  gate(blurred, corners.map(v => v + 16), now = 550)
  assert.equal(saved, 550)
  gate(frame, undefined, now = 660)
  gate(blurred, corners, now = 770)
  assert.equal(saved, 770)
})

test('requires a steady complete QR for each capture, including retries', () => {
  const frame = makeFrame(receipt)
  const corners = receiptCorners(frame)
  assert.ok(corners)
  const sample = createCaptureGate(frame.width, () => {})
  const gate = (points: Float32Array | undefined, now: number) => sample(frame, points, now)
  assert.equal(gate(corners, 0), 'hold')
  assert.equal(gate(corners, 110), 'hold')
  const moved = corners.map(v => v + 16)
  assert.equal(gate(moved, 220), 'hold')
  assert.equal(gate(moved, 445), 'capture')
  assert.equal(gate(moved, 550), 'hold')
  assert.equal(gate(moved, 780), 'capture')
  for (let i = 0; i < 8; i++) {
    const clipped = corners.slice()
    clipped[i] = i % 2 ? frame.height : 0
    assert.equal(gate(corners, 1000), 'hold')
    assert.equal(gate(clipped, 1230), 'search')
  }
  assert.equal(gate(corners, 1300), 'hold')
  assert.equal(gate(undefined, 1530), 'search')
  assert.equal(gate(corners, 1540), 'hold')
  assert.equal(gate(corners, 2600), 'hold')
})

test('finds rotated codes and rejects blank and solid targets', () => {
  const frame = makeFrame(receipt)
  const { width, data } = frame
  const side = width * 2
  const rotated = new Uint8ClampedArray(side * side * 4).fill(255)
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const col = Math.floor((x + y - side) / Math.SQRT2 + width / 2)
      const row = Math.floor((y - x) / Math.SQRT2 + width / 2)
      const offset = (y * side + x) * 4
      if (col >= 0 && col < width && row >= 0 && row < width && !data[(row * width + col) * 4])
        rotated.fill(0, offset, offset + 3)
    }
  }
  const corners = receiptCorners({ data: rotated, width: side, height: side })
  assert.ok(corners)
  assert.ok(Math.abs(corners[0] - width) < 10)
  data.fill(255)
  assert.equal(receiptCorners(frame), undefined)
  for (let y = 40; y < width - 40; y++) data.fill(0, (y * width + 40) * 4, (y * width + width - 40) * 4)
  assert.equal(receiptCorners(frame), undefined)
})

test('recovers the receipt after a finder loses its center', async () => {
  const frame = makeFrame(receipt, true)
  assert.ok(receiptCorners(frame))
  assert.equal(await scanReceipt({ frame, recover: false }), '')
  assert.equal(await scanReceipt({ frame, recover: true }), receipt)
})

test('distinguishes unrelated QR from blank frame', async () => {
  const frame = makeFrame('hello')
  assert.equal(await scanReceipt({ frame, recover: true }), 'hello')
  frame.data.fill(255)
  assert.equal(await scanReceipt({ frame, recover: true }), '')
})

test('starts with an immediate crop and expires stale coordinates after a brief loss', () => {
  const plan = createScanPlan()
  const corners = new Float32Array([100, 100, 300, 100, 300, 300, 100, 300])
  assert.deepEqual(plan(corners, 0), { region: corners, wide: false, delay: 110 })
  assert.equal(plan(undefined, 110).region, corners)
  assert.equal(plan(undefined, 301).region, undefined)
  assert.equal(plan(undefined, 400).wide, true)
  assert.equal(plan(undefined, 510).wide, false)
  assert.equal(plan(undefined, 900).wide, true)
  assert.equal(plan(corners, 1010).delay, 110)
})

test('maps rotated preview bounds to the video square with a clamped margin', () => {
  assert.deepEqual(receiptRegion(new Float32Array([200,100,300,200,200,300,100,200]), 400, 1200),
    { x: 192, y: 192, width: 816, height: 816 })
  assert.deepEqual(receiptRegion(new Float32Array([5,5,395,5,395,395,5,395]), 400, 1080),
    { x: 0, y: 0, width: 1080, height: 1080 })
})

test('permits a direct read without any detected corners', async () => {
  const plan = createScanPlan()
  assert.equal(plan(undefined, 0).wide, false)
  assert.equal(plan(undefined, 350).wide, true)
  assert.equal(await scanReceipt({ frame: makeFrame(receipt), recover: false }), receipt)
})
