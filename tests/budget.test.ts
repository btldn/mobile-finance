import assert from 'node:assert/strict'
import { test } from 'node:test'
import { absencePayments, refreshVacationRates, sickDaily, sickEstimate, vacationDaily, vacationPaymentDate } from '../lib/budget.ts'
import { deleteCategory, budgetHistory, categoryTotals, dashboard, eventsForMonth, initialBudget, ledger, monthlyComparison, monthlyPlan, parseMoney, payoutLimitsForMonth, payoutPeriod, scheduledDate, setSavingsSkipped, shiftMonth, workingDays, type Budget } from '../lib/budget.ts'
import { backupSchema, budgetSchema } from '../lib/validation.ts'

test('Частичный возврат уменьшает расход, остаток возврата учитывается датой нового чека', () => {
  const budget = structuredClone(initialBudget)
  const base = { kind: 'expense' as const, categoryId: 'food', note: '' }
  const before = ledger(budget, '2026-12-31').spendable
  budget.operations.push(
    { ...base, id: 'buy', date: '2026-11-28', amount: 1099 },
    { ...base, id: 'receipt-1111222233334444-1-2', date: '2026-11-29', amount: -399 },
    { ...base, id: 'receipt-1111222233334444-2-3', date: '2026-12-01', amount: -700 },
  )
  assert.ok(budgetSchema.safeParse(budget).success)
  assert.equal(ledger(budget, '2026-11-30').spendable, before - 700)
  assert.equal(ledger(budget, '2026-12-31').spendable, before)
  const food = budget.categories.find(c => c.id === 'food')!
  assert.equal(categoryTotals(budget, food, '2026-11').spent, 700)
  assert.equal(categoryTotals(budget, food, '2026-12').spent, -700)
  const { actual } = monthlyComparison(budget, '2026-12', '2026-12-31')
  assert.equal(actual?.income, 0)
  assert.equal(actual?.expenses, -700)
  budget.operations[0].amount = -1099
  assert.equal(budgetSchema.safeParse(budget).success, false)
})

test('Сводка расходов учитывает аренду и копейки только за выбранный месяц, исключает переводы и доходы', () => {
  const budget = structuredClone(initialBudget)
  const base = { date: '2026-12-10', note: '' }
  budget.operations.push(
    { ...base, id: '1', kind: 'expense', categoryId: 'food', amount: 1099 },
    { ...base, id: '2', kind: 'expense', categoryId: 'food', amount: 2 },
    { ...base, id: '3', kind: 'rent', categoryId: 'housing', amount: 5050 },
    { ...base, id: '4', kind: 'expense', categoryId: 'food', amount: 99, date: '2026-11-30' },
    { ...base, id: '5', kind: 'income', amount: 9000 },
    { ...base, id: '6', kind: 'reserve', amount: 2000 },
    { ...base, id: '7', kind: 'savings', amount: 500 },
  )
  const spent = budget.categories.map(c => categoryTotals(budget, c, '2026-12').spent)
  assert.deepEqual(spent.filter(Boolean).sort((a, b) => b - a), [5050, 1101])
})

test('Аванс из старой выписки учитывает выходные и позволяет пропустить накопления', () => {
  const budget = structuredClone(initialBudget)
  budget.forecast = { salary: 100000, bonus: 0, tax: 0, savings: 2000, workdays: {} }
  budget.operations.push({ id: 'import-a', kind: 'income', date: '2026-12-16', amount: 10000, note: 'Аванс по заработной плате' })
  const today = '2026-12-21'
  assert.equal(dashboard(budget, today).income.operation?.id, 'import-a')
  const saved = budgetSchema.parse(setSavingsSkipped(budget, 'import-a', true))
  assert.deepEqual(saved.operations[0].event, { templateId: 'advance', month: '2026-12', skipSavings: true })
  assert.equal(dashboard(saved, today).distributed, true)
  assert.equal(saved.operations.length, 1)
})

test('Для зарплаты нужно одно совпадение из выписки, явная привязка важнее', () => {
  const budget = structuredClone(initialBudget)
  const op = { id: 'import-a', kind: 'income' as const, date: '2026-12-05', amount: 10000, note: 'Зарплата' }
  const salary = () => dashboard(budget, '2026-12-10').income.operation
  budget.operations.push({ ...op, id: 'manual' }, { ...op, id: 'import-b', note: 'Возврат' },
    { ...op, id: 'import-c', date: '2026-12-09' })
  assert.equal(salary(), undefined)
  budget.operations.push(op)
  assert.equal(salary()?.id, op.id)
  budget.operations.push({ ...op, id: 'import-d' })
  assert.equal(salary(), undefined)
  budget.operations.pop()
  budget.operations.push({ ...op, id: 'confirmed', event: { templateId: 'salary', month: '2026-12' } })
  assert.equal(salary()?.id, 'confirmed')
})

test('skipping savings survives reload, respects the limit and can be undone for one payout', () => {
  const budget = structuredClone(initialBudget)
  for (const template of budget.templates) {
    if (template.kind === 'savings') template.amount = 4000
    if (template.id === 'utilities') template.amount = 1000
  }
  const date = '2027-01-05'
  budget.periodLimits[0] = 8000
  budget.operations.push({ id: 'pay', date, amount: 10000, kind: 'income', note: '',
    event: { month: '2027-01', templateId: 'salary' } })
  assert.equal(dashboard(budget, date).available, 5000)
  const saved = budgetSchema.parse(JSON.parse(JSON.stringify(setSavingsSkipped(budget, 'pay', true))))
  const summary = dashboard(saved, date)
  assert.deepEqual(summary.pending.map(e => e.template.id), ['utilities'])
  assert.equal(summary.available, 8000)
  assert.equal(summary.savings, 0)
  assert.equal(saved.operations.length, 1)
  assert.equal(dashboard(saved, '2027-01-20').pending[0].template.id, 'savings-second')
  assert.equal(dashboard(setSavingsSkipped(saved, 'pay', false), date).available, 5000)
  saved.operations.push({ id: 'bills', date, amount: 1000, kind: 'expense', categoryId: 'utilities', note: '',
    event: { month: '2027-01', templateId: 'utilities' } })
  assert.equal(dashboard(saved, date).distributed, true)
  assert.equal(budgetSchema.safeParse(saved).success, true)
  saved.operations.push({ id: 'transfer', date, amount: 4000, kind: 'savings', note: '',
    event: { month: '2027-01', templateId: 'savings-first' } })
  assert.equal(budgetSchema.safeParse(saved).success, false)
})

test('empty payout plan offers manual actions instead of marking salary distributed', () => {
  const budget = structuredClone(initialBudget)
  budget.operations.push({ id: 'pay', kind: 'income', amount: 50000, date: '2027-01-08', note: '',
    event: { templateId: 'salary', month: '2027-01' } })
  const summary = dashboard(budget, '2027-01-08')
  assert.equal(summary.distributed, false)
  assert.deepEqual(summary.optional.map(e => e.template.id), ['reserve-first', 'savings-first', 'utilities'])
  assert.equal(summary.spendable, 50000)
})

test('the first pending action advances after each confirmed payment', () => {
  for (const [date, steps] of [
    ['2027-01-05', ['salary', 'reserve-first', 'savings-first', 'utilities']],
    ['2027-01-20', ['advance', 'reserve-second', 'savings-second']],
  ] as const) {
    const budget = structuredClone(initialBudget)
    for (const template of budget.templates) template.amount = 10000
    for (const templateId of steps) {
      const { income, pending, distributed } = dashboard(budget, date)
      const current = income.operation ? pending[0] : income
      assert.equal(distributed, false)
      assert.equal(current.template.id, templateId)
      budget.operations.push({ id: templateId, date, kind: current.template.kind, categoryId: current.template.categoryId,
        amount: 9000, note: '', event: { templateId, month: current.month } })
    }
    assert.equal(dashboard(budget, date).distributed, true)
  }
})

test('salary checklist survives a late start and accepts transfers in any order at actual amounts', () => {
  const budget: Budget = { ...structuredClone(initialBudget), startDate: '2027-01-08',
    forecast: { salary: 100000, bonus: 0, tax: 0, savings: 6001, workdays: {} } }
  budget.monthlyLimits['2027-01'] = { housing: 20001, utilities: 2000, food: 100000 }
  const date = '2027-01-08'
  function record(templateId: string, amount: number) {
    const { kind, categoryId } = budget.templates.find(t => t.id === templateId)!
    budget.operations.push({ id: templateId, kind, categoryId, amount, date, note: '', event: { templateId, month: '2027-01' } })
  }
  record('salary', 50000)
  const summary = dashboard(budget, date)
  assert.deepEqual(summary.pending.map(e => e.template.id), ['reserve-first', 'savings-first', 'utilities'])
  assert.equal(summary.available, 35000)
  record('savings-first', 4000)
  assert.equal(dashboard(budget, date).available, 34000)
  record('utilities', 2000)
  assert.equal(dashboard(budget, date).distributed, false)
  record('reserve-first', 10000)
  assert.equal(dashboard(budget, date).distributed, true)
  assert.equal(dashboard(budget, date).available, 34000)
  const advance = dashboard(budget, '2027-01-20')
  assert.deepEqual(advance.pending.map(e => e.template.amount), [10001, 3001])
  assert.equal(advance.plannedCommitments, 13002)
})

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

test('rent is budgeted immediately but only requested from its due date until paid', () => {
  const budget = structuredClone(initialBudget)
  budget.templates.find(t => t.id === 'rent')!.amount = 14000
  budget.operations.push({ id: 'advance', date: '2027-01-20', amount: 30000, kind: 'income', note: '',
    event: { templateId: 'advance', month: '2027-01' } })
  const before = dashboard(budget, '2027-01-28')
  assert.equal(before.distributed, true)
  assert.deepEqual(before.pending, [])
  assert.equal(before.available, 16000)
  for (const day of ['2027-01-29', '2027-01-30', '2027-02-05']) {
    const due = dashboard(budget, day)
    assert.equal(due.distributed, false)
    assert.deepEqual(due.pending.map(e => e.template.id), ['rent'])
  }
  budget.operations.push({ id: 'paid', date: '2027-01-29', amount: 14000, kind: 'rent', categoryId: 'housing', note: '',
    event: { templateId: 'rent', month: '2027-01' } })
  assert.equal(dashboard(budget, '2027-01-29').distributed, true)
  assert.deepEqual(dashboard(budget, '2027-02-05').pending, [])
  assert.deepEqual(dashboard(budget, '2027-02-27').pending, [])
  assert.equal(dashboard(budget, '2027-02-28').pending[0].template.id, 'rent')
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

test('Пятидневка РФ учитывает праздники, рабочую субботу и ручные поправки', () => {
  const counts = (year: number) => Array.from({ length: 12 }, (_, i) =>
    workingDays(shiftMonth(`${year}-01`, i), {}).total)
  assert.deepEqual(counts(2026), [15, 19, 21, 22, 19, 21, 23, 21, 22, 22, 20, 22])
  assert.deepEqual(counts(2027), [15, 19, 22, 22, 19, 21, 22, 22, 22, 21, 20, 22])
  assert.deepEqual(workingDays('2027-01', {}), { first: 5, total: 15 })
  const budget = structuredClone(initialBudget)
  assert.equal(payoutPeriod(budget, '2027-02-19').end, '2027-02-20')
  budget.forecast = { salary: 0, bonus: 0, tax: 0, savings: 0, workdays: { '2027-02-20': false, '2026-12-31': true } }
  assert.equal(payoutPeriod(budget, '2027-02-19').start, '2027-02-19')
  assert.equal(payoutPeriod(budget, '2026-12-19').end, '2026-12-31')
})

test('Досрочная зарплата из выписки открывает январский период в обоих режимах', () => {
  for (const forecast of [undefined, { salary: 300000, bonus: 0, tax: 0, savings: 0, workdays: {} }]) {
    const budget = structuredClone(initialBudget)
    budget.forecast = forecast
    budget.operations.push({ id: 'import-pay', kind: 'income', amount: 10000, date: '2026-12-30', note: 'Заработная плата.' })
    const before = dashboard(budget, '2026-12-19')
    assert.equal(before.period.start, '2026-12-18')
    assert.equal(before.period.end, '2026-12-30')
    assert.equal(before.spendable, 0)
    for (const date of ['2026-12-30', '2027-01-05']) {
      const current = dashboard(budget, date)
      assert.equal(current.period.start, '2026-12-30')
      assert.equal(current.period.end, '2027-01-20')
      assert.equal(current.income.month, '2027-01')
      assert.equal(current.income.operation?.id, 'import-pay')
      assert.equal(current.spendable, 10000)
    }
  }
})

test('отпускные за три календарных дня с переносом назад по календарю выплат', () => {
  const b = structuredClone(initialBudget)
  assert.equal(vacationPaymentDate(b, ''), '')
  assert.equal(vacationPaymentDate(b, '2027-08-16'), '2027-08-13')
  assert.equal(vacationPaymentDate(b, '2027-08-18'), '2027-08-13')
  assert.equal(vacationPaymentDate(b, '2027-01-11'), '2026-12-30')
  assert.equal(vacationPaymentDate(b, '2027-02-23'), '2027-02-20')
  b.forecast = { salary: 0, bonus: 0, tax: 0, savings: 0, workdays: { '2027-08-13': false, '2027-08-14': true } }
  assert.equal(vacationPaymentDate(b, '2027-08-18'), '2027-08-14')
  assert.equal(vacationPaymentDate(b, '2027-08-16'), '2027-08-12')
})

test('больничный учитывает первую работу, неполный май и стаж на дату начала', () => {
  const f = { salary: 1_900_000, tax: 1300, bonus: 0, savings: 0, workdays: {} }
  assert.equal(sickEstimate(f, '2026-05-11').daily, 0)
  assert.deepEqual(sickEstimate(f, '2026-12-30').years.map(y => y.amount), [0, 0])
  const next = sickEstimate(f, '2027-01-01')
  assert.deepEqual(next.years.map(y => y.amount), [0, 14_700_000])
  assert.equal(sickDaily(next.daily, '2027-01-01', '2027-01'), 93339)
  assert.equal(sickEstimate(f, '2031-05-11').percent, 60)
  assert.equal(sickEstimate(f, '2031-05-12').percent, 80)
  assert.equal(sickEstimate(f, '2034-05-12').percent, 100)
})

test('минимум больничного меняется по месяцам, ручная ставка остаётся фиксированной', () => {
  const p = { kind: 'sick' as const, id: 'ill', start: '2026-06-29', end: '2026-07-03', payment: '2026-07-05', daily: 50000 }
  assert.deepEqual(absencePayments({ ...p, autoDaily: true }, 0).map(e => e.template.amount), [268017, 174794])
  assert.deepEqual(absencePayments(p, 0).map(e => e.template.amount), [150000, 100000])
})

test('годовая база хранится в бюджете, ноль отличается от прогноза, подтверждение СФР сохраняет ставку', () => {
  const b = structuredClone(initialBudget)
  const p = { kind: 'sick' as const, id: 'ill', start: '2027-04-05', end: '2027-04-10', payment: '2027-04-11', daily: 50000, autoDaily: true }
  b.forecast = { salary: 100000, tax: 1300, bonus: 0, savings: 0, workdays: {}, absences: [p],
    sickPay: { hired: '2010-03-01', earnings: { 2025: 0, 2026: 146000000 } } }
  const parsed = budgetSchema.parse(b)
  assert.equal(refreshVacationRates(parsed).forecast!.absences![0].daily, 200000)
  b.operations.push({ id: 'paid', note: '', date: p.payment, kind: 'income', amount: 10000, event: { month: '2027-04', templateId: 'leave-ill-fund' } })
  assert.equal(refreshVacationRates(b).forecast!.absences![0].daily, 50000)
  b.forecast.sickPay!.earnings[2026] = -1
  assert.equal(budgetSchema.safeParse(b).success, false)
})

test('прогноз отпускных использует 12 предыдущих месяцев и учитывает исключённые дни', () => {
  const forecast = { salary: 2_200_000, bonus: 0, tax: 1300, savings: 0, workdays: {} }
  const vacation = { id: 'a', kind: 'vacation' as const, daily: 12345, payment: '2026-10-01', start: '2026-10-05', end: '2026-10-06' }
  const sick = { ...vacation, id: 'b', kind: 'sick' as const, start: '2026-10-09', end: '2026-10-11' }
  const plan = { ...forecast, absences: [vacation, sick] }
  assert.equal(vacationDaily(plan, '2026-10-27'), Math.round(forecast.salary / 29.3))
  assert.equal(vacationDaily(plan, '2026-11-01'), Math.round((11 * forecast.salary + 1_900_000) / (29.3 * (11 + 26/31))))
  assert.equal(vacationDaily(plan, '2027-11-01'), Math.round(forecast.salary / 29.3))
  const dailyPlan = { ...forecast, dailyBonus: 10000 }
  const days = Array.from({ length: 12 }, (_, i) => workingDays(shiftMonth('2026-01', i), {}).total)
  assert.equal(vacationDaily(dailyPlan, '2027-01-01'), Math.round((12 * forecast.salary + days.reduce((a,b) => a+b) * 10000) / 351.6))
})

test('авторасчёт сохраняется в бюджете и не меняет ручную ставку и подтверждённые выплаты', () => {
  const b = structuredClone(initialBudget)
  const p = { id: 'a', kind: 'vacation' as const, daily: 12345, payment: '2026-10-01', start: '2026-10-05', end: '2026-10-06' }
  b.forecast = { salary: 2_930_000, bonus: 0, tax: 1300, savings: 0, workdays: {}, absences: [
    p, { ...p, id: 'b', autoDaily: true, start: '2026-10-07', end: '2026-10-08' },
    { ...p, id: 'c', autoDaily: true, start: '2026-10-12', end: '2026-10-13' },
  ] }
  b.operations.push({ id: 'paid', note: '', date: p.payment, kind: 'income', amount: 20000, event: { month: '2026-10', templateId: 'leave-b-main' } })
  const updated = refreshVacationRates(budgetSchema.parse(b))
  assert.deepEqual(updated.forecast?.absences?.map(a => a.daily), [12345, 12345, 100000])
  assert.equal(eventsForMonth(updated, '2026-10').find(e => e.template.id === 'leave-c-main')?.template.amount, 174000)
})

test('отпуск уменьшает оклад и дневную премию, отдельная выплата не меняет график накоплений', () => {
  const b = structuredClone(initialBudget)
  const vacation = { id: 'a', kind: 'vacation' as const, start: '2026-10-26', end: '2026-10-27', payment: '2026-10-22', daily: 20_000 }
  b.forecast = { salary: 2_200_000, dailyBonus: 10_000, bonus: 0, tax: 1300, savings: 200, workdays: {}, absences: [vacation] }
  const events = eventsForMonth(b, '2026-10')
  const leave = events.find(e => e.template.id === 'leave-a-main')!
  assert.equal(leave.template.amount, 34_800)
  assert.equal(events.find(e => e.template.id === 'advance')!.template.amount, 957_000)
  assert.equal(eventsForMonth(b, '2026-11').find(e => e.template.id === 'salary')!.template.amount, 957_000)
  assert.equal(monthlyPlan(b, '2026-10')!.income, 1_948_800)
  assert.equal(budgetHistory(b, '2026-10-22').payoutPlan.savings % 200, 0)
  b.operations.push({ id: 'pay', note: '', date: leave.date, kind: 'income', amount: 35_000, event: { month: leave.month, templateId: leave.template.id } })
  assert.equal(budgetSchema.safeParse(b).success, true)
  assert.equal(eventsForMonth(b, '2026-10').find(e => e.template.id === leave.template.id)?.operation?.amount, 35_000)
  assert.equal(ledger(b, '2026-10-22').spendable, 35_000)
  b.forecast.absences = [vacation, { ...vacation, id: 'b', kind: 'sick' }]
  assert.equal(budgetSchema.safeParse(b).success, false)
  b.forecast.absences = []
  assert.equal(budgetSchema.safeParse(b).success, false)
})

test('праздники исключаются из отпуска, а больничный делится на выплаты один раз при переходе года', () => {
  const b = structuredClone(initialBudget)
  const p = { id: 'b', kind: 'vacation' as const, start: '2026-12-30', end: '2027-01-11', payment: '2026-12-25', daily: 10000 }
  b.forecast = { salary: 330000, bonus: 0, tax: 0, savings: 0, workdays: {}, absences: [p] }
  const amount = (month: string, id: string) => eventsForMonth(b, month).find(e => e.template.id === id)?.template.amount
  assert.equal(amount('2026-12', 'leave-b-main'), 50000)
  assert.equal(amount('2027-01', 'advance'), 88000)
  b.forecast.absences = [{ ...p, kind: 'sick', payment: '2027-01-20', fundPayment: '2027-02-01' }]
  assert.equal(amount('2027-01', 'leave-b-main'), 30000)
  assert.equal(amount('2027-02', 'leave-b-fund'), 100000)
  assert.equal(dashboard(b, '2027-01-20').income.template.id, 'advance')
  assert.equal(budgetSchema.safeParse(b).success, true)
})

test('daily bonus follows the earning month and rounds tax on the advance and monthly gross', () => {
  const budget = structuredClone(initialBudget)
  budget.forecast = { salary: 2_000_100, bonus: 999, dailyBonus: 10_000, tax: 1300, savings: 0, workdays: {} }
  const amount = (month: string, id: string) => eventsForMonth(budget, month).find(e => e.template.id === id)!.template.amount
  assert.equal(budgetSchema.parse(budget).forecast?.dailyBonus, 10_000)
  assert.equal(budgetSchema.safeParse({ ...budget, forecast: { ...budget.forecast, dailyBonus: -1 } }).success, false)
  assert.equal(monthlyPlan(budget, '2026-12')?.income, 1_931_500)
  assert.equal(amount('2026-12', 'advance'), 870_050)
  assert.equal(amount('2027-01', 'salary'), 1_061_450)
  assert.equal(monthlyPlan(budget, '2027-01')?.income, 1_870_600)
  budget.forecast.dailyBonus = 0
  assert.equal(monthlyPlan(budget, '2026-12')?.income, 1_740_100)
  delete budget.forecast.dailyBonus
  assert.equal(monthlyPlan(budget, '2026-12')?.income, 1_740_956)
})

test('early salary moves calendar receipts but leaves both monthly budgets unchanged', () => {
  const budget = structuredClone(initialBudget)
  budget.forecast = {
    salary: 1_000_001, bonus: 100_001, tax: 1300, savings: 0,
    workdays: { '2027-01-01': false, '2027-01-04': false, '2027-01-05': false, '2027-01-09': true },
  }
  budget.monthlyLimits['2027-01'] = { food: 101 }
  const event = (month: string, id: string) => eventsForMonth(budget, month).find(({ template }) => template.id === id)!
  assert.deepEqual(workingDays('2027-01', budget.forecast.workdays), { first: 6, total: 16 })
  assert.equal(event('2027-01', 'advance').template.amount, 290_000)
  assert.equal(event('2027-01', 'advance').template.amount + event('2027-02', 'salary').template.amount, 957_002)
  assert.equal(event('2026-12', 'advance').date, '2026-12-18')
  assert.equal(event('2027-01', 'salary').date, '2026-12-30')
  assert.equal(event('2027-01', 'reserve-first').date, '2026-12-30')
  assert.deepEqual(payoutPeriod(budget, '2026-12-31'), { start: '2026-12-30', end: '2027-01-20', limit: 478_501 })
  const other = budget.categories.find(c => c.id === 'other')!
  for (const month of ['2026-12', '2027-01']) {
    assert.equal(monthlyPlan(budget, month)?.income, 957_002)
    assert.equal(categoryTotals(budget, other, month).limit, month === '2027-01' ? 956_901 : 957_002)
  }
  budget.startDate = '2026-12-01'
  assert.equal(budgetHistory(budget, '2026-12-31').payoutPlan.income, 957_002 + event('2026-12', 'salary').template.amount)
})

test('automatic pay uses the six workbook months before returning to the edited weekday calendar', () => {
  const budget = structuredClone(initialBudget)
  budget.forecast = { salary: 660_000, bonus: 10_000, tax: 0, savings: 0, workdays: { '2027-06-01': false } }
  const amount = (month: string, id: string) => eventsForMonth(budget, month).find(({ template }) => template.id === id)?.template.amount
  const months = [
    ['2026-12', 22, 11], ['2027-01', 15, 5], ['2027-02', 19, 11], ['2027-03', 22, 10],
    ['2027-04', 22, 11], ['2027-05', 19, 8], ['2027-06', 20, 9],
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

test('monthly comparison uses one net salary for the plan and operation dates for actuals', () => {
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
    plan: { income: 300_000, expenses: 290_000, everyday: 230_000, savings: 10_000, reserve: 50_000, spare: 0 },
    actual: { income: 120_000, expenses: 78_000, everyday: 15_000, savings: 6_000, reserve: 25_000, spare: 36_000 },
  })
  assert.equal(monthlyComparison(budget, '2026-12', today).actual, null)
  budget.operations[0] = { ...salary, date: '2026-12-31', amount: 91_000 }
  assert.equal(monthlyComparison(budget, '2026-12', today).actual?.income, 91_000)
  assert.equal(monthlyComparison(budget, '2027-01', today).actual?.income, 30_000)
  assert.equal(monthlyComparison(budget, '2027-01', today).plan.income, 300_000)
})

test('manual limits count salary and advance once even across the new year', () => {
  const budget = structuredClone(initialBudget)
  budget.templates.find(t => t.id === 'salary')!.amount = 60_000
  budget.templates.find(t => t.id === 'advance')!.amount = 40_000
  budget.templates.find(t => t.id === 'savings-first')!.amount = 10_000
  const other = budget.categories.find(c => c.id === 'other')!
  for (const month of ['2026-12', '2027-01']) {
    budget.monthlyLimits[month] = { food: 30_000, housing: 20_000 }
    assert.equal(categoryTotals(budget, other, month).limit, 40_000)
  }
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
    { income: 60_000, expenses: 55_000, everyday: 32_000, savings: 5_000, reserve: 0, spare: 0 })
})

test('other takes the monthly remainder, ignoring legacy limits and actual spending', () => {
  const b = structuredClone(initialBudget)
  const other = b.categories.find(c => c.id === 'other')!
  other.limit = 200
  b.templates[0].amount = 10001
  b.templates[2].amount = 2000
  b.templates[7].amount = 3000
  b.monthlyLimits = { '2027-04': { food: 2000, other: 999 }, '2027-05': { food: 6000 } }
  b.operations.push({ id: 'one', kind: 'expense', categoryId: 'other', date: '2027-04-01', note: '', amount: 100 })
  assert.deepEqual(categoryTotals(b, other, '2027-04'), { limit: 3001, spent: 100, remaining: 2901 })
  assert.equal(categoryTotals(b, other, '2027-05').limit, 0)
  assert.equal(monthlyComparison(b, '2027-05', '2027-05-01').plan.spare, -999)
})

test('category icons survive validation and unknown keys are rejected', () => {
  const b = structuredClone(initialBudget)
  b.categories[0].icon = 'coffee'
  assert.equal(budgetSchema.parse(b).categories[0].icon, 'coffee')
  assert.equal(budgetSchema.safeParse({ ...b, categories: b.categories.map(c => ({ ...c, icon: 'unknown' })) }).success, false)
})

test('category removal transfers history and clears only its own limits', () => {
  const b = structuredClone(initialBudget)
  b.monthlyLimits = { '2027-04': { lunch: 10, food: 20 }, '2027-05': { lunch: 15 } }
  b.operations.push({ id: 'one', kind: 'expense', categoryId: 'lunch', date: '2027-04-01', note: '', amount: 100 })
  for (const target of ['other', 'food']) {
    const next = deleteCategory(b, 'lunch', target)
    assert.deepEqual(next.operations, [{ ...b.operations[0], categoryId: target }])
    assert.deepEqual(next.monthlyLimits, { '2027-04': { food: 20 }, '2027-05': {} })
    assert.ok(!next.categories.some(c => c.id === 'lunch'))
  }
  for (const id of ['other', 'food', 'housing', 'utilities', 'missing', 'lunch'])
    assert.throws(() => deleteCategory(b, id, 'lunch'))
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
  assert.deepEqual(totals.plan, { income: 9000, expenses: 9000, everyday: 9000, savings: 0, reserve: 0, spare: 0 })
  assert.deepEqual(totals.actual, { income: 750, expenses: 500, everyday: 0, savings: 0, reserve: 0, spare: 250 })
})
