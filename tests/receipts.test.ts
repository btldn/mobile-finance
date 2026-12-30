import assert from 'node:assert/strict'
import test from 'node:test'
import {
  catalogImpact, prepareCatalog, redirectTypes, classify, defaultTypes, groupItems, initialClassification, isWeightedItem, NONFOOD, parseReceiptQr,
  productKey, receiptExpense, receiptSchema, REVIEW,
} from '../lib/receipts.ts'

import { receiptMatches } from '../lib/statement.ts'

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

test('Чек возврата уменьшает расходы по позициям и не привязывается к покупке', () => {
  assert.equal(parseReceiptQr(raw.replace('&n=1', '&n=2'))?.operation, '2')
  const receipt = receiptSchema.parse({ ...fixture, refund: true })
  const entry = { receipt, types: ['a', 'a', 'b', NONFOOD], operationId: 'receipt-' + receipt.id }
  assert.equal(receiptExpense(fixture), 28797)
  assert.equal(receiptExpense(receipt), -28797)
  assert.deepEqual(groupItems(entry).map(item => item.sum), [-2198, -21600, -4999])
  assert.equal(catalogImpact([entry], { a: REVIEW }).review, -2198)
  assert.equal(receipt.items[0].sum, 1099)
  assert.deepEqual(receiptMatches([{ id: 'buy', kind: 'expense', amount: receipt.total,
    date: receipt.date, note: '', categoryId: 'food' }], new Set(), receipt), [])
  assert.equal(receiptSchema.safeParse({ ...receipt, total: -28797 }).success, false)
})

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

test('catalog preview counts each original line and receipt once, including mixed destinations', () => {
  const entry = { receipt: fixture, operationId: 'test', types: ['a', 'a', 'b', NONFOOD] }
  const earlier = { ...entry, receipt: { ...fixture, date: '2026-08-03', id: '1111222233334444-103-12345678' } }
  const impact = catalogImpact([entry, earlier], { a: REVIEW, b: 'c' })
  assert.deepEqual(impact, {
    receipts: 2, positions: 6, amount: 47596, review: 4396,
    months: { '2026-09': { amount: 23798, review: 2198 }, '2026-08': { amount: 23798, review: 2198 } },
  })
  assert.equal(catalogImpact([entry], { b: 'c' }).review, 0)
  assert.equal(catalogImpact([entry], {}).positions, 0)
  assert.deepEqual(entry.types, ['a', 'a', 'b', NONFOOD])
})

test('catalog moves preserve manual and automatic rules through a merge and removal', () => {
  const [a, b, c] = defaultTypes
  const original = { ...initialClassification, overrides: { 'покупка': a.id } }
  const merged = redirectTypes({}, [a.id, b.id], c.id)
  const next = prepareCatalog(original, defaultTypes.slice(2), merged)
  assert.ok(next)
  for (const product of ['Ветчина', 'Готовое блюдо', 'Покупка']) assert.equal(classify(product, next), c.id)
  const removed = redirectTypes(merged, [c.id], REVIEW)
  const final = prepareCatalog(original, defaultTypes.slice(3), removed)
  assert.ok(final)
  for (const product of ['Ветчина', 'Готовое блюдо', 'Покупка', 'Соус']) assert.equal(classify(product, final), REVIEW)
  assert.equal(classify('Покупка', original), a.id)
  assert.equal(classify('Доставка', final), NONFOOD)
})

test('catalog rejects dangling, cyclic and unrelated moves', () => {
  const [a, b] = defaultTypes
  for (const moves of [{}, { [a.id]: 'missing' }, { [a.id]: a.id }, { [a.id]: NONFOOD }, { [b.id]: REVIEW }]) {
    assert.equal(prepareCatalog(initialClassification, defaultTypes.slice(1), moves), null)
  }
  assert.equal(prepareCatalog(initialClassification, defaultTypes.slice(2), { [a.id]: b.id, [b.id]: a.id }), null)
})
