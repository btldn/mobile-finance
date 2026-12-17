import assert from 'node:assert/strict'
import { test } from 'node:test'
import { budgetHistory, categoryTotals, dashboard, eventsForMonth, initialBudget, ledger, monthlyComparison, monthlyPlan, parseMoney, payoutLimitsForMonth, payoutPeriod, scheduledDate, shiftMonth, workingDays, type Budget } from '../lib/budget.ts'
import { backupSchema, budgetSchema } from '../lib/validation.ts'

test('calculates money in kopecks and bounds payment dates to the last day of the month', () => {
  assert.equal(parseMoney('120,07'), 12007)
  assert.throws(() => parseMoney('1,001'))
  assert.equal(scheduledDate('2027-02', 29), '2027-02-28')
  assert.equal(scheduledDate('2028-02', 29), '2028-02-29')
})

test('one February purchase reduces the January payout period and the February category', () => {
  const budget = structuredClone(initialBudget)
  budget.openingBalance = 30000
  budget.periodLimits = [12000, 20000]
  budget.monthlyLimits['2027-02'] = { food: 14000 }
  budget.operations.push(
    { id: 'one', kind: 'expense', categoryId: 'food', date: '2027-01-29', amount: 2000, note: '' },
    { id: 'two', kind: 'expense', categoryId: 'food', date: '2027-02-02', amount: 3000, note: '' },
  )
  assert.deepEqual(payoutPeriod(budget, '2027-02-02'), { start: '2027-01-20', end: '2027-02-05', limit: 20000 })
  const summary = dashboard(budget, '2027-02-02')
  assert.equal(summary.available, 15000)
  assert.equal(summary.limitRemaining, 15000)
  assert.equal(summary.plannedCommitments, 0)
  assert.deepEqual(categoryTotals(budget, budget.categories[0], '2027-02'), { limit: 14000, spent: 3000, remaining: 11000 })
  assert.equal(categoryTotals(budget, budget.categories[0], '2027-01').spent, 2000)
})

test('planned reserve and rent commit cash once, and paid rent consumes reserve first', () => {
  const budget = structuredClone(initialBudget)
  budget.openingBalance = 30000
  budget.templates.find(({ id }) => id === 'reserve-second')!.amount = 7000
  budget.templates.find(({ id }) => id === 'rent')!.amount = 14000
  budget.operations = [{ id: 'one', kind: 'reserve', amount: 7000, date: '2027-01-05', note: '' }]
  const summary = dashboard(budget, '2027-01-21')
  assert.equal(summary.available, 16000)
  assert.equal(summary.limitRemaining, null)
  assert.equal(summary.plannedCommitments, 7000)
  budget.operations.push(
    { id: 'two', kind: 'reserve', amount: 7000, date: '2027-01-22', note: '', event: { templateId: 'reserve-second', month: '2027-01' } },
    { id: 'three', kind: 'rent', amount: 15000, date: '2027-01-29', note: '', categoryId: 'housing', event: { templateId: 'rent', month: '2027-01' } },
  )
  assert.deepEqual(ledger(budget, '2027-01-29'), { spendable: 15000, reserved: 0, savings: 0 })
  assert.equal(categoryTotals(budget, budget.categories.find(({ id }) => id === 'housing')!, '2027-01').spent, 15000)
  assert.equal(eventsForMonth(budget, '2027-01').find(({ template }) => template.id === 'rent')?.operation?.id, 'three')
})

test('valid backups preserve data and reject duplicate event confirmations', () => {
  const budget = structuredClone(initialBudget)
  const entry = { id: 'one', kind: 'income' as const, amount: 2500, date: '2027-01-06', note: '',
    event: { templateId: 'salary', month: '2027-01' } }
  budget.operations.push(entry)
  assert.deepEqual(backupSchema.parse(JSON.parse(JSON.stringify({ version: 1, budget }))).budget, budget)
  budget.operations.push({ ...entry, id: 'two' })
  assert.equal(budgetSchema.safeParse(budget).success, false)
})

test('automatic pay uses the earning month and tracks early salary in the calendar month it arrives', () => {
  const budget = structuredClone(initialBudget)
  budget.forecast = {
    salary: 1_000_001, bonus: 100_001, tax: 1300, savings: 0,
    workdays: { '2027-01-01': false, '2027-01-04': false, '2027-01-05': false, '2027-01-09': true },
  }
  budget.monthlyLimits['2027-01'] = { food: 101 }
  const event = (month: string, id: string) => eventsForMonth(budget, month).find(({ template }) => template.id === id)!
  assert.deepEqual(workingDays('2027-01', budget.forecast.workdays), { first: 9, total: 19 })
  assert.equal(event('2027-01', 'advance').template.amount, 290_000)
  assert.equal(event('2027-01', 'advance').template.amount + event('2027-02', 'salary').template.amount, 957_002)
  assert.equal(event('2026-12', 'advance').date, '2026-12-18')
  assert.equal(event('2027-01', 'salary').date, '2026-12-31')
  assert.equal(event('2027-01', 'reserve-first').date, '2026-12-31')
  assert.deepEqual(payoutPeriod(budget, '2026-12-31'), { start: '2026-12-31', end: '2027-01-20', limit: 50 })
  assert.equal(monthlyPlan(budget, '2027-01')?.income, 290_000)
  assert.equal(monthlyPlan(budget, '2026-12')?.income, 957_002 + event('2026-12', 'salary').template.amount)
})

test('automatic pay uses the six workbook months before returning to the edited weekday calendar', () => {
  const budget = structuredClone(initialBudget)
  budget.forecast = { salary: 660_000, bonus: 10_000, tax: 0, savings: 0, workdays: { '2027-06-01': false } }
  const amount = (month: string, id: string) => eventsForMonth(budget, month).find(({ template }) => template.id === id)?.template.amount
  const months = [
    ['2026-12', 22, 11], ['2027-01', 15, 5], ['2027-02', 19, 11], ['2027-03', 22, 10],
    ['2027-04', 22, 11], ['2027-05', 19, 8], ['2027-06', 21, 10],
  ] as const
  for (const [month, total, first] of months) {
    const advance = Math.round(660_000 * first / total)
    assert.equal(amount(month, 'advance'), advance, month)
    assert.equal(amount(shiftMonth(month, 1), 'salary'), 670_000 - advance, month)
  }
})

test('automatic category overrides drive payment, reserve, and both period limits without rounding losses', () => {
  const budget: Budget = { ...structuredClone(initialBudget), forecast: { salary: 0, bonus: 0, tax: 0, savings: 7, workdays: {} } }
  budget.openingBalance = 500
  budget.monthlyLimits['2027-02'] = { housing: 121, utilities: 31, food: 101 }
  const events = eventsForMonth(budget, '2027-02')
  const amount = (id: string) => events.find(({ template }) => template.id === id)?.template.amount
  assert.deepEqual(['reserve-first', 'reserve-second', 'rent', 'utilities', 'savings-first', 'savings-second'].map(amount),
    [60, 61, 121, 31, 3, 4])
  assert.equal(categoryTotals(budget, budget.categories.find(({ id }) => id === 'housing')!, '2027-02').limit, 121)
  assert.deepEqual(payoutLimitsForMonth(budget, '2027-02'), [50, 51])
  assert.equal(payoutPeriod(budget, '2027-02-10').limit, 50)
  assert.equal(payoutPeriod(budget, '2027-03-01').limit, 51)
  assert.equal(monthlyPlan(budget, '2027-02')?.spare, -260)
  assert.equal(dashboard(budget, '2027-04-10').available, 0)
  assert.deepEqual(backupSchema.parse({ version: 1, budget }).budget.forecast, budget.forecast)
  assert.equal(budgetSchema.safeParse({ ...budget, forecast: { ...budget.forecast, tax: 10_001 } }).success, false)
})

test('monthly comparison uses scheduled dates for the plan and operation dates for actuals', () => {
  const budget = structuredClone(initialBudget)
  budget.forecast = { salary: 300_000, bonus: 0, tax: 0, savings: 10_000,
    workdays: { '2027-01-01': false, '2027-01-04': false, '2027-01-05': false } }
  budget.monthlyLimits['2027-01'] = { housing: 50_000, utilities: 10_000, food: 30_000 }
  const salary = { id: 'salary', kind: 'income' as const, amount: 90_000, date: '2027-01-02', note: '',
    event: { templateId: 'salary', month: '2027-01' } }
  budget.operations = [
    salary,
    { id: 'advance', kind: 'income', amount: 30_000, date: '2027-01-21', note: '' },
    { id: 'reserve', kind: 'reserve', amount: 25_000, date: '2027-01-20', note: '' },
    { id: 'rent', kind: 'rent', amount: 55_000, date: '2027-01-29', categoryId: 'housing', note: '' },
    { id: 'utilities', kind: 'expense', amount: 8_000, date: '2027-01-15', categoryId: 'utilities', note: '' },
    { id: 'food', kind: 'expense', amount: 15_000, date: '2027-01-21', categoryId: 'food', note: '' },
    { id: 'savings', kind: 'savings', amount: 6_000, date: '2027-01-21', note: '' },
    { id: 'future', kind: 'income', amount: 80_000, date: '2027-01-30', note: '' },
  ]
  const today = '2027-01-29'
  assert.deepEqual(monthlyComparison(budget, '2027-01', today), {
    plan: { income: 100_000, expenses: 90_000, everyday: 30_000, savings: 10_000, reserve: 25_000, spare: 0 },
    actual: { income: 120_000, expenses: 78_000, everyday: 15_000, savings: 6_000, reserve: 25_000, spare: 36_000 },
  })
  assert.equal(monthlyComparison(budget, '2026-12', today).actual, null)
  budget.operations[0] = { ...salary, date: '2026-12-31', amount: 91_000 }
  assert.equal(monthlyComparison(budget, '2026-12', today).actual?.income, 91_000)
  assert.equal(monthlyComparison(budget, '2027-01', today).actual?.income, 30_000)
  assert.equal(monthlyComparison(budget, '2027-01', today).plan.income, 100_000)
})

test('monthly comparison includes manual bills once and respects category overrides', () => {
  const budget = structuredClone(initialBudget)
  budget.templates.find(({ id }) => id === 'rent')!.amount = 20_000
  budget.templates.find(({ id }) => id === 'salary')!.amount = 60_000
  budget.templates.find(({ id }) => id === 'savings-first')!.amount = 5_000
  budget.categories.find(({ id }) => id === 'housing')!.limit = 15_000
  budget.categories.find(({ id }) => id === 'utilities')!.limit = 2_000
  budget.monthlyLimits['2027-04'] = { housing: 21_000, food: 10_000 }
  assert.deepEqual(monthlyComparison(budget, '2027-04', '2027-04-30').plan,
    { income: 60_000, expenses: 33_000, everyday: 10_000, savings: 5_000, reserve: 0, spare: 22_000 })
})

test('budget history includes Excel, current, operation and override months with consistent totals', () => {
  const budget = structuredClone(initialBudget)
  budget.templates.find(({ id }) => id === 'salary')!.amount = 1_000
  budget.monthlyLimits = { '2027-07': { food: 600 }, '2027-08': {} }
  budget.operations = [
    { id: 'salary', kind: 'income', date: '2026-10-31', amount: 750, note: '',
      event: { templateId: 'salary', month: '2026-11' } },
    { id: 'rent', kind: 'rent', date: '2027-02-28', categoryId: 'housing', amount: 500, note: '' },
    { id: 'future', kind: 'income', date: '2027-06-25', amount: 250, note: '' },
  ]
  const today = '2027-06-20'
  const { reports, totals } = budgetHistory(budget, today)
  assert.deepEqual(reports.map(({ month }) => month),
    ['2027-07', '2027-06', '2027-05', '2027-04', '2027-03', '2027-02', '2027-01', '2026-12', '2026-10'])
  for (const { month, ...report } of reports) assert.deepEqual(report, monthlyComparison(budget, month, today))
  assert.deepEqual(totals.plan, { income: 9000, expenses: 600, everyday: 600, savings: 0, reserve: 0, spare: 8400 })
  assert.deepEqual(totals.actual, { income: 750, expenses: 500, everyday: 0, savings: 0, reserve: 0, spare: 250 })
})
