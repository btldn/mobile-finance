import assert from 'node:assert/strict'
import test from 'node:test'
import {
  classify, defaultTypes, groupItems, initialClassification, isWeightedItem, NONFOOD, parseReceiptQr,
  productKey, receiptSchema, REVIEW,
} from '../lib/receipts.ts'

const raw = 't=20260901T1810&s=287.97&fn=1111222233334444&i=102&fp=12345678&n=1'
const fixture = {
  id: '1111222233334444-102-12345678', date: '2026-09-01', time: '18:10', store: 'Тестовый магазин', total: 28797,
  items: [
    { name: 'Приправа для курицы', price: 1099, quantity: 1, sum: 1099 },
    { name: 'Приправа для курицы', price: 1099, quantity: 1, sum: 1099 },
    { name: 'Фарш куриный весовой', price: 30000, quantity: 0.72, sum: 21600 },
    { name: 'Доставка', price: 4999, quantity: 1, sum: 4999 },
  ],
}

test('reads the QR and rejects invalid dates or extra fields', () => {
  assert.deepEqual(parseReceiptQr(raw), {
    id: fixture.id, date: fixture.date, time: fixture.time, total: fixture.total, operation: '1',
  })
  assert.equal(parseReceiptQr(raw.replace('0901', '0931')), null)
  assert.equal(parseReceiptQr(raw + '&n=1'), null)
})

test('accepts optional QR seconds and keeps minute precision', () => {
  const minutes = parseReceiptQr(raw)
  for (const seconds of ['00', '44', '59']) {
    assert.deepEqual(parseReceiptQr(raw.replace('T1810', 'T1810' + seconds)), minutes)
  }
  for (const seconds of ['4', '60', '444']) {
    assert.equal(parseReceiptQr(raw.replace('T1810', 'T1810' + seconds)), null)
  }
})

test('prioritizes product types and remembers normalized corrections', () => {
  const type = (name: string) => defaultTypes.find((type) => type.name === name)?.id
  for (const [name, expected] of [
    ['Ветчина с индейкой', 'Ветчина и колбасы'], ['Фарш куриный', 'Мясо и птица'],
    ['Сыр российский', 'Сыр'], ['Молоко 3,2%', 'Молоко'], ['Приправа для курицы', 'Специи и приправы'],
    ['Лепёшка со вкусом сыра', 'Хлеб и лепёшки'],
  ]) {
    assert.equal(classify(name, initialClassification), type(expected))
  }
  assert.equal(classify('Сборка заказа', initialClassification), NONFOOD)
  assert.equal(classify('Позиция А123', initialClassification), REVIEW)
  const key = productKey('Позиция А123')
  assert.equal(classify('   ПОЗИЦИЯ   А123 ', { ...initialClassification, overrides: { [key]: NONFOOD } }), NONFOOD)
})

test('preserves raw lines, groups identical lines for display and keeps cents exact', () => {
  assert.equal(receiptSchema.safeParse(fixture).success, true)
  assert.equal(receiptSchema.safeParse({ ...fixture, total: fixture.total + 1 }).success, false)
  const types = fixture.items.map(({ name }) => classify(name, initialClassification))
  const grouped = groupItems({ receipt: fixture, operationId: 'test-op', types })
  assert.equal(fixture.items.length, 4)
  assert.equal(grouped.length, 3)
  assert.deepEqual([grouped[0].quantity, grouped[0].sum], [2, 2198])
  assert.equal(grouped.filter(({ type }) => type !== NONFOOD).reduce((sum, item) => sum + item.sum, 0), 23798)
  assert.equal(isWeightedItem({ ...fixture.items[2], quantity: 1 }), true)
})
