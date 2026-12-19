import test from 'node:test'
import assert from 'node:assert/strict'
import { takeReceiptLink } from '../lib/receipt-qr-link.ts'

const qr = 't=20260101T1200&s=1.00&fn=1234567890123456&i=12345&fp=1234567890&n=1'

test('consumes each receipt fragment once and preserves the page and query', () => {
  const url = new URL('https://example.org/?source=test')
  const replace = (path: string) => { url.href = new URL(path, url).href }
  for (const value of [encodeURIComponent(qr), qr, encodeURIComponent(qr)]) {
    url.hash = 'receipt=' + value
    assert.deepEqual(takeReceiptLink(url, replace), { qr })
    assert.equal(url.href, 'https://example.org/?source=test')
    assert.equal(takeReceiptLink(url, replace), undefined)
  }
})

test('removes invalid receipt fragments without passing data to lookup', () => {
  for (const value of ['', '%zz', 'https://example.org', qr + '&n=2', qr.replace('20260101', '20260230'), 'x'.repeat(1600)]) {
    const url = new URL('https://example.org/#receipt=' + value)
    let replaced = ''
    assert.deepEqual(takeReceiptLink(url, path => { replaced = path }), { qr: null })
    assert.equal(replaced, '/')
  }
})

test('leaves other fragments alone', () => {
  assert.equal(takeReceiptLink(new URL('https://example.org/#other'), () => assert.fail()), undefined)
})
