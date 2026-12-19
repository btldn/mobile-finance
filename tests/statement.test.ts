import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dashboard, initialBudget } from '../lib/budget.ts'
import { saveSchema } from '../lib/validation.ts'
import { matchKey, parseSber, preview, readTransactions, receiptMatches } from '../lib/statement.ts'

test('Зарплата из выписки закрывает выплату на главной без повторного зачисления', () => {
  const entry = { date: '2026-12-04', kind: 'income' as const, amount: 12345, note: 'Заработная плата.' }
  const [row] = preview([entry], initialBudget)
  const budget = { ...initialBudget, operations: [row.operation] }
  const summary = dashboard(budget, '2026-12-10')
  assert.equal(summary.income.operation?.id, row.operation.id)
  assert.equal(summary.spendable, entry.amount)
  assert.equal(row.operation.event, undefined)
  assert.equal(preview([entry], budget)[0].duplicate, true)
})

test('Чек находит импортированный расход без смены категории и исключает занятые операции', () => {
  const receipt = { date: '2026-08-01', total: 12345 }
  const [row] = preview([{ date: receipt.date, amount: receipt.total, kind: 'expense', note: 'Магазин', categoryId: 'other' }], initialBudget)
  const op = row.operation
  const second = { ...op, id: 'second', categoryId: 'food' }
  const operations = [op, second, { ...op, id: 'cent', amount: 12346 },
    { ...op, id: 'day', date: '2026-08-02' }, { ...op, id: 'income', kind: 'income' as const }]
  assert.deepEqual(receiptMatches(operations, new Set(), receipt), [op, second])
  assert.deepEqual(receiptMatches(operations, new Set(['second']), receipt), [op])
  assert.deepEqual(receiptMatches(operations, new Set(['second', op.id]), receipt), [])
  assert.equal(op.categoryId, 'other')
  assert.equal(op.note, 'Магазин')
})

test('Если чек сохранён первым, выписка предлагает сравнение без второго списания', () => {
  const op = { id: 'receipt-1', date: '2026-08-01', kind: 'expense' as const, amount: 12345, categoryId: 'food', note: 'Магазин' }
  const [row] = preview([{ ...op, id: 'bank', note: 'Покупка по карте' }], { ...initialBudget, operations: [op] })
  assert.equal(row.selected, false)
  assert.deepEqual(row.candidates, [op])
})

function cell(x: number, y: number, str: string) {
  return { str, transform: [1, 0, 0, 1, x, y] }
}

const summary = [
  cell(195, 600, 'Российский рубль'),
  cell(349, 680, 'Пополнение'), cell(521, 680, '1 200,01'),
  cell(349, 670, 'Списание'), cell(521, 670, '123,45'),
]
const purchase = [
  cell(45, 450, '01.08.2026'), cell(102, 450, '19:42'), cell(152, 450, 'Супермаркеты'),
  cell(428, 450, '123,45'), cell(525, 450, '9 000,00'),
  cell(45, 439, '02.08.2026'), cell(102, 439, '123456'), cell(152, 439, 'Магазин'),
  cell(152, 428, 'Операция по карте ****0000'),
]
const deposit = [
  cell(45, 450, '31.07.2026'), cell(102, 450, '09:03'), cell(152, 450, 'Прочие операции'),
  cell(420, 450, '+1 200,01'), cell(525, 450, '9 123,45'),
  cell(45, 439, '31.07.2026'), cell(102, 439, '000001'), cell(152, 439, 'Возврат'),
]

test('Сверка страниц учитывает сумму и дату операции, исключает остаток и реквизиты', () => {
  const parsed = parseSber([[...summary, ...purchase], deposit])
  assert.equal(parsed.verified, true)
  const operations = preview(parsed.entries, initialBudget).map(row => row.operation)
  assert.deepEqual(operations.map(o => [o.date, o.amount, o.kind, o.note, o.categoryId]), [
    ['2026-08-01', 12345, 'expense', 'Магазин', 'food'],
    ['2026-07-31', 120001, 'income', 'Возврат', undefined],
  ])
  saveSchema.parse({ budget: { ...initialBudget, operations }, revision: 1 })
  assert.equal(parseSber([[...summary, ...purchase]]).verified, false)
  assert.throws(() => parseSber([[...summary.slice(1), ...purchase]]))
  assert.throws(() => parseSber([summary]))
})

test('JSON различает рубли и копейки и проверяет даты и точность', () => {
  const row = { date: '2026-02-28', type: 'expense', amount: 1.01, category: 'Продукты' }
  const { entries } = readTransactions(JSON.stringify([row, { date: row.date, kind: 'income', amount: 101 }]))
  assert.deepEqual(entries.map(e => e.amount), [101, 101])
  assert.equal(preview(entries, initialBudget)[0].operation.categoryId, 'food')
  for (const change of [{ date: '2026-02-29' }, { amount: 0 }, { amount: 1.234 }, { kind: 'expense' }]) {
    assert.throws(() => readTransactions(JSON.stringify([{ ...row, ...change }])))
  }
})

test('Повторы блокируются, переводы и совпадения с ручными записями требуют выбора', () => {
  const [entry] = parseSber([[...summary, ...purchase]]).entries
  const rows = preview([entry, entry, { ...entry, id: '222222', note: 'Перевод' }], initialBudget)
  assert.deepEqual(rows.map(r => [r.selected, r.duplicate]), [[true, false], [false, true], [false, false]])
  const budget = { ...initialBudget, operations: [rows[0].operation] }
  assert.equal(preview([entry], budget)[0].duplicate, true)
  const [possible] = preview([{ ...entry, id: '333333' }], budget)
  assert.equal(possible.selected, false)
  assert.equal(possible.duplicate, false)
})

test('Аванс на границе месяца сравнивается в пределах трёх дней', () => {
  const advance = { id: 'a', date: '2026-01-30', kind: 'income' as const, amount: 12500,
    note: '', event: { templateId: 'advance', month: '2026-01' } }
  const other = { ...advance, id: 'b', date: '2026-02-02', event: undefined, note: 'Возврат' }
  const budget = { ...initialBudget, operations: [other, advance] }
  const entry = { date: other.date, kind: advance.kind, amount: advance.amount, note: 'Аванс по заработной плате' }
  const [row] = preview([entry], budget)
  assert.deepEqual(row.candidates.map(op => op.id), ['a', 'b'])
  assert.equal(row.selected, false)
  const remembered = new Set([matchKey(row.operation.id, advance)])
  assert.equal(preview([entry], budget, remembered)[0].duplicate, true)
  assert.equal(preview([entry], { ...budget, operations: [other] }, remembered)[0].duplicate, false)
  assert.equal(preview([entry], { ...budget, operations: [advance] }, remembered)[0].duplicate, true)
  assert.equal(preview([{ ...entry, date: '2026-02-03' }], { ...budget, operations: [advance] })[0].selected, true)
  assert.equal(preview([{ ...entry, amount: 12501 }], budget)[0].selected, false)
  assert.equal(preview([{ ...entry, kind: 'expense' }], budget)[0].selected, true)
})

test('Разница до 99 копеек в обе стороны требует сверки без округления исходных сумм', () => {
  const entry = { date: '2026-01-15', kind: 'income' as const, amount: 123450, note: 'Аванс' }
  for (const delta of [-100, -99, -50, 50, 99, 100]) {
    const original = { ...entry, id: 'manual', amount: entry.amount + delta }
    const [row] = preview([entry], { ...initialBudget, operations: [original] })
    assert.equal(row.operation.amount, 123450)
    assert.equal(row.duplicate, false)
    assert.equal(row.selected, Math.abs(delta) === 100)
    assert.deepEqual(row.candidates.map(op => op.amount), row.selected ? [] : [123450 + delta])
  }
})

test('Обычные платежи проверяются за соседние дни, зарплата распознаётся и по описанию', () => {
  const original = { id: 'manual', date: '2026-02-28', kind: 'income' as const, amount: 500, note: 'Доход' }
  const budget = { ...initialBudget, operations: [original] }
  const check = (date: string, note: string) => preview([{ ...original, date, note }], budget)[0].candidates.length
  assert.equal(check('2026-03-01', 'Возврат'), 1)
  assert.equal(check('2026-03-02', 'Возврат'), 0)
  assert.equal(check('2026-03-03', 'Заработная плата'), 1)
  assert.equal(check('2026-02-25', 'Зарплата'), 1)
})
