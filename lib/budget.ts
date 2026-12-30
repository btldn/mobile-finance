import { isHoliday, isWorkday } from './production-calendar.ts'

export type Kind = 'income' | 'expense' | 'reserve' | 'savings' | 'rent'
export const iconLabels = {
  food: 'Продукты',
  lunch: 'Обеды',
  transport: 'Автобус',
  subscriptions: 'Подписки',
  leisure: 'Кино',
  shopping: 'Покупки',
  utilities: 'Электричество',
  housing: 'Дом',
  other: 'Бирка',
  coffee: 'Кофе',
  pizza: 'Пицца',
  cake: 'Торт',
  apple: 'Фрукты',
  car: 'Автомобиль',
  fuel: 'Топливо',
  bike: 'Велосипед',
  plane: 'Самолёт',
  train: 'Поезд',
  travel: 'Путешествия',
  health: 'Здоровье',
  pills: 'Лекарства',
  sport: 'Спорт',
  beauty: 'Стрижка',
  shirt: 'Одежда',
  pets: 'Питомцы',
  baby: 'Дети',
  gift: 'Подарки',
  heart: 'Сердце',
  flowers: 'Цветы',
  study: 'Учёба',
  books: 'Книги',
  work: 'Работа',
  phone: 'Телефон',
  wifi: 'Интернет',
  laptop: 'Техника',
  music: 'Музыка',
  games: 'Игры',
  art: 'Творчество',
  photo: 'Фото',
  repair: 'Ремонт',
  sofa: 'Мебель',
  water: 'Вода',
  wallet: 'Кошелёк',
  card: 'Карта',
  bank: 'Банк',
  star: 'Звезда',
}
export type Category = { id: string; name: string; limit: number; icon?: keyof typeof iconLabels }
export type Template = { id: string; name: string; kind: Kind; day: number; amount: number; categoryId?: string }
export type Operation = {
  id: string
  date: string
  kind: Kind
  amount: number
  note: string
  categoryId?: string
  event?: { templateId: string; month: string; skipSavings?: boolean }
}
export type Absence = {
  id: string
  kind: 'vacation' | 'sick'
  start: string
  end: string
  daily: number
  autoDaily?: boolean
  payment: string
  fundPayment?: string
}
export type Budget = {
  startDate?: string
  openingBalance: number
  periodLimits: [number, number]
  categories: Category[]
  monthlyLimits: Record<string, Record<string, number>>
  templates: Template[]
  operations: Operation[]
  forecast?: {
    salary: number
    bonus: number
    dailyBonus?: number
    sickPay?: { hired: string; earnings: Record<string, number> }
    absences?: Absence[]
    vacationDays?: Record<string, number>
    tax: number
    savings: number
    workdays: Record<string, boolean>
  }
}
export type Snapshot = { budget: Budget; revision: number; updatedAt: string; receiptOperationIds?: string[] }

export const kindLabels: Record<Kind, string> = {
  income: 'Поступление',
  expense: 'Расход',
  reserve: 'В резерв на аренду',
  savings: 'В накопления',
  rent: 'Оплата аренды',
}

export const initialBudget: Budget = {
  openingBalance: 0,
  periodLimits: [0, 0],
  categories: [
    ['food', 'Продукты'], ['lunch', 'Обеды'], ['transport', 'Транспорт'], ['subscriptions', 'Подписки'],
    ['leisure', 'Развлечения'], ['shopping', 'Покупки'], ['utilities', 'ЖКУ'], ['housing', 'Аренда'],
    ['other', 'Прочее'],
  ].map(([id, name]) => ({ id, name, limit: 0 })),
  monthlyLimits: {},
  templates: [
    { id: 'salary', name: 'Зарплата и премия', kind: 'income', day: 5, amount: 0 },
    { id: 'reserve-first', name: 'Отложить на аренду', kind: 'reserve', day: 5, amount: 0 },
    { id: 'savings-first', name: 'Пополнить накопления', kind: 'savings', day: 5, amount: 0 },
    { id: 'utilities', name: 'Оплатить ЖКУ', kind: 'expense', day: 15, amount: 0, categoryId: 'utilities' },
    { id: 'advance', name: 'Аванс', kind: 'income', day: 20, amount: 0 },
    { id: 'reserve-second', name: 'Отложить на аренду', kind: 'reserve', day: 20, amount: 0 },
    { id: 'savings-second', name: 'Пополнить накопления', kind: 'savings', day: 20, amount: 0 },
    { id: 'rent', name: 'Оплатить аренду', kind: 'rent', day: 29, amount: 0, categoryId: 'housing' },
  ],
  operations: [],
}

const rubles = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2 })
const dayFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' })

export const money = (kopecks: number) => rubles.format(kopecks / 100)
export const moneyInput = (kopecks: number) => String(kopecks / 100).replace('.', ',')
export const formatDay = (date: string) => dayFormat.format(new Date(date))
export const formatMonth = (month: string) => monthFormat.format(new Date(`${month}-01`))
export const isExpense = (kind: Kind) => kind === 'expense' || kind === 'rent'

export function parseMoney(value: string) {
  const parts = value.trim().match(/^(\d{1,9})(?:[,.](\d{1,2}))?$/)
  if (!parts) throw new Error('Введи сумму в рублях, до двух знаков после запятой.')
  return Number(parts[1]) * 100 + Number((parts[2] ?? '').padEnd(2, '0'))
}

const twoDigits = (value: number) => String(value).padStart(2, '0')

export function localDate(now = new Date()) {
  return `${now.getFullYear()}-${twoDigits(now.getMonth() + 1)}-${twoDigits(now.getDate())}`
}

export function shiftMonth(month: string, offset: number) {
  const date = new Date(`${month}-01T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + offset)
  return date.toISOString().slice(0, 7)
}

export function scheduledDate(month: string, day: number) {
  const nextMonth = new Date(`${shiftMonth(month, 1)}-01T00:00:00Z`)
  nextMonth.setUTCDate(0)
  return `${month}-${twoDigits(Math.min(day, nextMonth.getUTCDate()))}`
}

// Рабочие дни из B4 и D4 месячных листов Excel.
export const workbookWorkdays: ReadonlyMap<string, { total: number; first: number }> = new Map([
  ['2026-12', { total: 22, first: 11 }],
  ['2027-01', { total: 15, first: 5 }],
  ['2027-02', { total: 19, first: 11 }],
  ['2027-03', { total: 22, first: 10 }],
  ['2027-04', { total: 22, first: 11 }],
  ['2027-05', { total: 19, first: 8 }],
])

export function workingDays(month: string, calendar: NonNullable<Budget['forecast']>['workdays']) {
  const last = Number(scheduledDate(month, 31).slice(-2))
  let total = 0
  let first = 0
  for (let day = 1; day <= last; day++) {
    if (!isWorkday(`${month}-${twoDigits(day)}`, calendar)) continue
    total++
    if (day <= 15) first++
  }
  return { first, total }
}

function payoutDate(budget: Budget, month: string, day: number) {
  return workdayOnOrBefore(budget, scheduledDate(month, day))
}

export function vacationPaymentDate(budget: Budget, start: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return ''
  const date = new Date(start)
  date.setUTCDate(date.getUTCDate() - 3)
  return workdayOnOrBefore(budget, date.toISOString().slice(0, 10))
}

function workdayOnOrBefore(budget: Budget, scheduled: string) {
  const date = new Date(scheduled)
  let result = scheduled
  while (!isWorkday(result, budget.forecast?.workdays)) {
    date.setUTCDate(date.getUTCDate() - 1)
    result = date.toISOString().slice(0, 10)
  }
  return result
}

function payrollDays(forecast: NonNullable<Budget['forecast']>, month: string) {
  return workbookWorkdays.get(month) ?? workingDays(month, forecast.workdays)
}

function afterTax(gross: number, tax: number) {
  // Сумма в копейках, ставка в сотых долях процента, НДФЛ в целых рублях.
  const rubles = (BigInt(gross) * BigInt(tax) + 500_000n) / 1_000_000n
  return Math.max(0, gross - Number(rubles) * 100)
}

function monthlyNetPay({ salary, bonus, dailyBonus, tax }: NonNullable<Budget['forecast']>, days: number) {
  if (dailyBonus === undefined) return Math.round((salary + bonus) * (10_000 - tax) / 10_000)
  return afterTax(salary + dailyBonus * days, tax)
}

export function absenceDays(period: Absence, workdays: Record<string, boolean>, prefix = '') {
  let paid = 0, missed = 0, first = 0
  for (let time = Date.parse(period.start); time <= Date.parse(period.end); time += 86400000) {
    const date = new Date(time).toISOString().slice(0, 10)
    if (!date.startsWith(prefix) || (period.kind === 'vacation' && isHoliday(date))) continue
    paid++
    if (isWorkday(date, workdays)) {
      missed++
      if (Number(date.slice(-2)) <= 15) first++
    }
  }
  return { paid, missed, first }
}

export const defaultHireDate = '2026-05-12'
const wageFloor: Record<number, number> = { 2026: 2_709_300, 2027: 2_893_500 }
const earningsCap: Record<number, number> = { 2024: 222_500_000, 2025: 275_900_000, 2026: 297_900_000 }

export function sickEstimate(forecast: NonNullable<Budget['forecast']>, start: string) {
  const hired = forecast.sickPay?.hired ?? defaultHireDate
  const year = Number(start.slice(0, 4))
  const anniversary = (years: number) => scheduledDate(shiftMonth(hired.slice(0, 7), years * 12), Number(hired.slice(-2)))
  const percent = start >= anniversary(8) ? 100 : start >= anniversary(5) ? 80 : 60
  const years = [year - 2, year - 1].map(y => {
    if (y < Number(hired.slice(0, 4))) return { year: y, amount: 0, estimated: false }
    const entered = forecast.sickPay?.earnings[y]
    const cap = earningsCap[y] ?? Infinity
    if (entered !== undefined) return { year: y, amount: Math.min(entered, cap), estimated: false }
    let gross = 0
    for (let m = 1; m <= 12; m++) {
      const month = `${y}-${twoDigits(m)}`
      if (month < hired.slice(0, 7)) continue
      const pay = monthEarnings(forecast, month, hired)
      gross += pay.gross
    }
    for (const p of forecast.absences ?? []) {
      if (p.kind === 'vacation' && p.payment.startsWith(String(y)) && p.start >= hired) {
        gross += absenceDays(p, forecast.workdays).paid * p.daily
      }
    }
    return { year: y, amount: Math.min(gross, cap), estimated: true }
  })
  const minimum = wageFloor[year] ?? (year > 2027 ? wageFloor[2027] : 0)
  const base = Math.max(years[0].amount + years[1].amount, minimum * 24)
  const daily = start < hired ? 0 : Math.round(Math.round(base / 730) * percent / 100)
  return { years, percent, hired, daily, minimum, provisional: !wageFloor[year] }
}

// МРОТ на дату начала болезни, число дней — в конкретном месяце болезни.
export function sickDaily(base: number, start: string, month: string) {
  const year = Number(start.slice(0, 4))
  const minimum = wageFloor[year] ?? (year > 2027 ? wageFloor[2027] : 0)
  return Math.max(base, Math.round(minimum / Number(scheduledDate(month, 31).slice(-2))))
}

export function absencePayments(period: Absence, tax: number) {
  const { paid } = absenceDays(period, {})
  const vacation = period.kind === 'vacation'
  function gross(days: number, offset: number) {
    if (vacation || !period.autoDaily) return period.daily * days
    let amount = 0
    for (let i = offset; i < offset + days; i++) {
      const month = new Date(Date.parse(period.start) + i * 86400000).toISOString().slice(0, 7)
      amount += sickDaily(period.daily, period.start, month)
    }
    return amount
  }
  const payment = (part: string, name: string, days: number, date: string) => ({
    date, month: date.slice(0, 7),
    template: { id: `leave-${period.id}-${part}`, kind: 'income' as const, name,
      day: Number(date.slice(-2)), amount: afterTax(gross(days, part === 'fund' ? 3 : 0), tax) } as Template,
  })
  const payments = [payment('main', vacation ? 'Отпускные' : 'Больничный · работодатель',
    vacation ? paid : Math.min(3, paid), period.payment)]
  if (!vacation && paid > 3) payments.push(payment('fund', 'Больничный · СФР', paid - 3, period.fundPayment ?? period.payment))
  return payments
}

function monthEarnings(forecast: NonNullable<Budget['forecast']>, month: string, hired?: string) {
  const { first, total } = payrollDays(forecast, month)
  let worked = total, early = first, excluded = 0
  if (hired?.startsWith(month)) {
    for (let day = 1; day < Number(hired.slice(-2)); day++) {
      if (isWorkday(`${month}-${twoDigits(day)}`, forecast.workdays)) worked--
    }
    worked = Math.max(0, worked)
  }
  for (const period of forecast.absences ?? []) {
    if (period.start.slice(0, 7) > month || period.end.slice(0, 7) < month) continue
    if (hired && period.end < hired) continue
    const days = absenceDays(hired && period.start < hired ? { ...period, start: hired } : period, forecast.workdays, month)
    worked = Math.max(0, worked - days.missed)
    early = Math.max(0, early - days.first)
    excluded += days.paid
  }
  const salary = total ? Math.round(forecast.salary * worked / total) : forecast.salary
  const bonus = forecast.dailyBonus === undefined
    ? hired?.startsWith(month) && total ? Math.round(forecast.bonus * worked / total) : forecast.bonus
    : forecast.dailyBonus * worked
  return { first, total, early, worked, excluded, gross: salary + bonus }
}

// Прогноз по текущим условиям оплаты. Поступления на руки не заменяют начисления.
export function vacationDaily(forecast: NonNullable<Budget['forecast']>, start: string) {
  let gross = 0, months = 0
  for (let offset = -12; offset < 0; offset++) {
    const month = shiftMonth(start.slice(0, 7), offset)
    const days = Number(scheduledDate(month, 31).slice(-2))
    const pay = monthEarnings(forecast, month)
    if (pay.excluded >= days) continue
    gross += pay.gross
    months += (days - pay.excluded) / days
  }
  return months ? Math.round(gross / (29.3 * months)) : 0
}

export function refreshVacationRates(budget: Budget): Budget {
  const { forecast } = budget
  if (!forecast?.absences?.some(p => p.autoDaily)) return budget
  const confirmed = new Set(budget.operations.map(op => op.event?.templateId))
  const absences = forecast.absences.map(p => {
    if (!p.autoDaily || p.kind !== 'vacation' || confirmed.has(`leave-${p.id}-main`)) return p
    const daily = vacationDaily(forecast, p.start)
    return daily ? { ...p, daily } : p
  })
  const updated = { ...forecast, absences }
  updated.absences = absences.map(p => {
    if (p.kind !== 'sick' || !p.autoDaily || confirmed.has(`leave-${p.id}-main`) || confirmed.has(`leave-${p.id}-fund`)) return p
    const { daily } = sickEstimate(updated, p.start)
    return daily ? { ...p, daily } : p
  })
  return { ...budget, forecast: updated }
}

export function salarySplit(forecast: NonNullable<Budget['forecast']>, month: string) {
  const { first, total, worked, early, gross } = monthEarnings(forecast, month)
  if (worked < total) {
    const net = afterTax(gross, forecast.tax)
    const advance = Math.min(net, afterTax(Math.round(forecast.salary * early / total), forecast.tax))
    return { advance, salary: net - advance }
  }
  const net = monthlyNetPay(forecast, total)
  if (forecast.dailyBonus !== undefined) {
    const gross = total ? Math.round(forecast.salary * first / total) : 0
    const advance = Math.min(net, afterTax(gross, forecast.tax))
    return { advance, salary: net - advance }
  }
  const netRate = BigInt(10_000 - forecast.tax)
  const denominator = BigInt(total) * 10_000n
  const numerator = BigInt(forecast.salary) * BigInt(first) * netRate
  const advance = total ? Number((numerator + denominator / 2n) / denominator) : 0
  return { advance, salary: net - advance }
}

export function fixedExpenseTemplate(budget: Budget, categoryId: string) {
  return budget.templates.find((template) => isExpense(template.kind) && template.categoryId === categoryId)
}

export function canDeleteCategory(budget: Budget, id: string) {
  return id !== 'other' && id !== 'food' && !fixedExpenseTemplate(budget, id)
}

export function deleteCategory(budget: Budget, id: string, target: string): Budget {
  if (!canDeleteCategory(budget, id) || !budget.categories.some(c => c.id === id) ||
      id === target || !budget.categories.some(c => c.id === target)) {
    throw new Error('Проверь категории для переноса расходов.')
  }
  const monthlyLimits = structuredClone(budget.monthlyLimits)
  for (const limits of Object.values(monthlyLimits)) delete limits[id]
  return {
    ...budget, monthlyLimits,
    categories: budget.categories.filter(c => c.id !== id),
    operations: budget.operations.map(op => op.categoryId === id ? { ...op, categoryId: target } : op),
  }
}

function plannedCategoryLimit(budget: Budget, category: Category, month: string) {
  const fixed = fixedExpenseTemplate(budget, category.id)
  const base = fixed && (budget.forecast || fixed.amount > 0) ? fixed.amount : category.limit
  return budget.monthlyLimits[month]?.[category.id] ?? base
}

function fixedExpenseCategories(budget: Budget) {
  return new Set(budget.templates.filter(({ kind }) => isExpense(kind)).map(({ categoryId }) => categoryId))
}

function expensePlan(budget: Budget, month: string) {
  const fixedCategories = fixedExpenseCategories(budget)
  const everyday = budget.categories.reduce((sum, category) => category.id === 'other' || fixedCategories.has(category.id)
    ? sum : sum + plannedCategoryLimit(budget, category, month), 0)
  const rent = budget.templates.find(({ id }) => id === 'rent')!
  const utilities = budget.templates.find(({ id }) => id === 'utilities')!
  const billPlan = ({ categoryId }: Template) =>
    plannedCategoryLimit(budget, budget.categories.find(c => c.id === categoryId)!, month)
  return {
    everyday,
    rent: billPlan(rent),
    utilities: billPlan(utilities),
  }
}

const firstHalf = (amount: number) => Math.floor(amount / 2)

export function payoutLimitsForMonth(budget: Budget, month: string): [number, number] {
  if (!budget.forecast) return budget.periodLimits
  const { everyday } = planForMonth(budget, month)
  const first = firstHalf(everyday)
  return [first, everyday - first]
}

export function payoutPeriod(budget: Budget, date: string) {
  const month = date.slice(0, 7)
  const salary = budget.templates.find((template) => template.id === 'salary')!
  const advance = budget.templates.find((template) => template.id === 'advance')!
  const boundaries = [-1, 0, 1, 2].flatMap((offset) => {
    const payoutMonth = shiftMonth(month, offset)
    return [salary, advance].map(({ day, id }) => ({
      date: payoutDate(budget, payoutMonth, day), month: payoutMonth, first: id === 'salary',
    }))
  }).sort((first, second) => first.date.localeCompare(second.date))
  const endIndex = boundaries.findIndex((boundary) => boundary.date > date)
  const start = boundaries[endIndex - 1]
  const limits = payoutLimitsForMonth(budget, start.month)
  return { start: start.date, end: boundaries[endIndex].date, limit: limits[start.first ? 0 : 1] }
}

export function ledger(budget: Budget, through: string) {
  let spendable = budget.openingBalance
  let reserved = 0
  let savings = 0
  const operations = [...budget.operations].sort((first, second) =>
    first.date.localeCompare(second.date) || Number(second.kind === 'reserve') - Number(first.kind === 'reserve'))

  for (const operation of operations) {
    if (operation.date > through) break
    const { kind, amount } = operation
    if (kind === 'income') {
      spendable += amount
      continue
    }
    if (kind === 'reserve') reserved += amount
    if (kind === 'savings') savings += amount
    const covered = kind === 'rent' ? Math.min(reserved, amount) : 0
    reserved -= covered
    spendable -= amount - covered
  }
  return { spendable, reserved, savings }
}

export function payoutKind(op: Operation) {
  if (op.kind !== 'income') return
  const template = op.event?.templateId
  if (template?.startsWith('leave-')) return
  if (template === 'advance' || template === 'salary') return template
  if (/аванс/i.test(op.note)) return 'advance'
  if (/зарплат|заработн|з\/п/i.test(op.note)) return 'salary'
}

export function eventsForMonth(budget: Budget, month: string) {
  const confirmed = new Map(budget.operations.filter((operation) => operation.event?.month === month)
    .map((operation) => [operation.event!.templateId, operation]))
  const planned = plannedEventsForMonth(budget, month)
  // Сопоставляем и старые выписки, не добавляя вторую операцию в баланс.
  for (const { template, date } of planned) {
    if (template.kind !== 'income' || confirmed.has(template.id)) continue
    const scheduled = Date.parse(date)
    const matches = budget.operations.filter(op =>
      !op.event && op.id.startsWith('import-') && payoutKind(op) === template.id &&
      Math.abs(Date.parse(op.date) - scheduled) <= 3 * 86_400_000)
    if (matches.length === 1) {
      confirmed.set(template.id, { ...matches[0], event: { templateId: template.id, month } })
    }
  }
  return planned.map((event) => {
    const id = event.template.id
    const payout = id === 'savings-first' ? 'salary' : id === 'savings-second' ? 'advance' : undefined
    const skipped = !!payout && !!confirmed.get(payout)?.event?.skipSavings
    return { ...event, operation: confirmed.get(id), skipped }
  })
}

export function setSavingsSkipped(budget: Budget, incomeId: string, skip: boolean): Budget {
  const income = budget.operations.find(op => op.id === incomeId && op.kind === 'income')
  if (!income) return budget
  const month = income.date.slice(0, 7)
  const event = income.event ?? [-1, 0, 1]
    .flatMap(offset => eventsForMonth(budget, shiftMonth(month, offset)))
    .find(item => item.operation?.id === incomeId)?.operation?.event
  if (!event) return budget
  return { ...budget, operations: budget.operations.map(operation =>
    operation.id === incomeId
      ? { ...operation, event: { ...event, skipSavings: skip || undefined } }
      : operation) }
}

function leaveEvents(forecast: NonNullable<Budget['forecast']>, month: string) {
  return (forecast.absences ?? [])
    .filter(p => p.payment.startsWith(month) || p.fundPayment?.startsWith(month))
    .flatMap(p => absencePayments(p, forecast.tax)).filter(event => event.month === month)
}

function plannedEventsForMonth(budget: Budget, month: string) {
  let amounts: Record<string, number> = {}
  const { forecast } = budget
  const salary = budget.templates.find(({ id }) => id === 'salary')!
  const advance = budget.templates.find(({ id }) => id === 'advance')!
  if (forecast) {
    const { rent, utilities } = expensePlan(budget, month)
    const { savings } = forecast
    amounts = {
      salary: salarySplit(forecast, shiftMonth(month, -1)).salary,
      advance: salarySplit(forecast, month).advance,
      'reserve-first': firstHalf(rent),
      'reserve-second': rent - firstHalf(rent),
      'savings-first': firstHalf(savings),
      'savings-second': savings - firstHalf(savings),
      utilities,
      rent,
    }
  }
  return budget.templates.map((template) => {
    const linkedPayout = template.id.endsWith('-first') ? salary : template.id.endsWith('-second') ? advance : undefined
    return {
      template: forecast ? { ...template, amount: amounts[template.id] } : template,
      date: linkedPayout && forecast ? payoutDate(budget, month, linkedPayout.day)
        : template.kind === 'income' ? payoutDate(budget, month, template.day) : scheduledDate(month, template.day),
      month,
    }
  }).concat(forecast ? leaveEvents(forecast, month) : []).sort(compareEvents)
}

function compareEvents(first: { date: string; template: Template }, second: { date: string; template: Template }) {
  return first.date.localeCompare(second.date) || Number(first.template.kind === 'rent') - Number(second.template.kind === 'rent')
}

function basePlan(budget: Budget, month: string) {
  const { everyday, rent, utilities } = expensePlan(budget, month)
  const expenses = everyday + rent + utilities
  // Переносы выплат влияют на календарь поступлений, но не на месячные лимиты.
  const manualTotal = (kind: 'income' | 'savings' | 'reserve') =>
    budget.templates.reduce((sum, template) => template.kind === kind ? sum + template.amount : sum, 0)
  const pay = budget.forecast && salarySplit(budget.forecast, month)
  const income = budget.forecast && pay ? pay.salary + pay.advance +
    leaveEvents(budget.forecast, month).reduce((sum, e) => sum + e.template.amount, 0) : manualTotal('income')
  const savings = budget.forecast?.savings ?? manualTotal('savings')
  const reserve = budget.forecast ? rent : manualTotal('reserve')
  return { income, expenses, everyday, savings, reserve, spare: income - expenses - savings }
}

function planForMonth(budget: Budget, month: string) {
  const plan = basePlan(budget, month)
  const other = Math.max(0, plan.spare)
  return { ...plan, expenses: plan.expenses + other, everyday: plan.everyday + other, spare: plan.spare - other }
}

export function monthlyPlan(budget: Budget, month: string) {
  return budget.forecast ? planForMonth(budget, month) : null
}

export function payoutPlanThrough(budget: Budget, fromMonth: string, through: string) {
  const monthStart = `${fromMonth}-01`
  const start = budget.startDate && budget.startDate > monthStart ? budget.startDate : monthStart
  const plan = { income: 0, savings: 0 }
  if (start > through) return plan

  const lastMonth = shiftMonth(through.slice(0, 7), 1)
  for (let month = start.slice(0, 7); month <= lastMonth; month = shiftMonth(month, 1)) {
    const events = plannedEventsForMonth(budget, month)
    for (const { template, date } of events) {
      if (template.kind !== 'income' || date < start || date > through) continue
      const savingsId = template.id === 'salary' ? 'savings-first' : 'savings-second'
      plan.income += template.amount
      if (template.id.startsWith('leave-')) continue
      plan.savings += events.find((event) => event.template.id === savingsId)!.template.amount
    }
  }
  return plan
}

export function monthlyComparison(budget: Budget, month: string, today: string) {
  const operations = budget.operations.filter(({ date }) => date.startsWith(month) && date <= today &&
    (!budget.startDate || date >= budget.startDate))
  return compareMonth(budget, month, operations)
}

function compareMonth(budget: Budget, month: string, operations: Operation[]) {
  const plan = planForMonth(budget, month)
  const fixedCategories = fixedExpenseCategories(budget)
  const totals = emptyMonthlyTotals()
  for (const { kind, amount, categoryId } of operations) {
    if (isExpense(kind)) {
      totals.expenses += amount
      if (kind === 'expense' && !fixedCategories.has(categoryId)) totals.everyday += amount
    } else if (kind === 'income' || kind === 'savings' || kind === 'reserve') {
      totals[kind] += amount
    }
  }
  totals.spare = totals.income - totals.expenses - totals.savings
  const actual = operations.length ? totals : null
  return { plan, actual }
}

function emptyMonthlyTotals(): ReturnType<typeof planForMonth> {
  return { income: 0, expenses: 0, everyday: 0, savings: 0, reserve: 0, spare: 0 }
}

export function budgetHistory(budget: Budget, today: string, planDate = today) {
  const currentMonth = planDate.slice(0, 7)
  const overrideMonths = Object.keys(budget.monthlyLimits).filter((month) => Object.keys(budget.monthlyLimits[month]).length > 0)
  const months = new Set([currentMonth, ...workbookWorkdays.keys(), ...overrideMonths])
  const operationsByMonth = new Map<string, Operation[]>()
  for (const operation of budget.operations) {
    if (budget.startDate && operation.date < budget.startDate) continue
    const month = operation.date.slice(0, 7)
    months.add(month)
    if (operation.date > today) continue
    const entries = operationsByMonth.get(month)
    if (entries) entries.push(operation)
    else operationsByMonth.set(month, [operation])
  }
  const reports = [...months].sort().reverse().map((month) => ({
    month, ...compareMonth(budget, month, operationsByMonth.get(month) ?? []),
  }))
  const plan = emptyMonthlyTotals()
  const actual = operationsByMonth.size ? emptyMonthlyTotals() : null
  const fields = Object.keys(plan) as Array<keyof typeof plan>
  for (const report of reports) {
    for (const key of fields) {
      plan[key] += report.plan[key]
      if (actual && report.actual) actual[key] += report.actual[key]
    }
  }
  const startMonth = budget.startDate?.slice(0, 7) ?? reports.at(-1)!.month
  const payoutPlan = payoutPlanThrough(budget, startMonth, planDate)
  return { reports, totals: { plan, actual }, payoutPlan }
}

export function categoryTotals(budget: Budget, category: Category, month: string) {
  const limit = category.id === 'other' ? Math.max(0, basePlan(budget, month).spare) : plannedCategoryLimit(budget, category, month)
  const spent = budget.operations.filter((operation) =>
    operation.date.startsWith(month) && operation.categoryId === category.id && isExpense(operation.kind))
    .reduce((total, operation) => total + operation.amount, 0)
  return { limit, spent, remaining: limit - spent }
}

export const payoutGroups = [
  { id: 'salary', title: 'Зарплата', actions: ['reserve-first', 'savings-first', 'utilities'], limitLabel: 'Лимит до аванса' },
  { id: 'advance', title: 'Аванс', actions: ['reserve-second', 'savings-second'], limitLabel: 'Лимит до зарплаты' },
] as const

export function dashboard(budget: Budget, today: string) {
  const month = today.slice(0, 7)
  const period = payoutPeriod(budget, today)
  const balances = ledger(budget, today)
  const events = [shiftMonth(month, -1), month, shiftMonth(month, 1)]
    .flatMap((eventMonth) => eventsForMonth(budget, eventMonth))
    .sort(compareEvents)
  const bills = events.filter(({ template, operation }) => !operation && isExpense(template.kind) && (!budget.forecast || template.amount > 0))
  const upcoming = bills.find(({ date }) => date >= today)
  const payouts = events.filter(({ template }) => template.id === 'salary' || template.id === 'advance')
  const income = payouts.findLast(({ date }) => date === period.start)!
  const group = payoutGroups.find(({ id }) => id === income.template.id)!
  const nextPayoutName = payouts.find(({ date }) => date === period.end)?.template.id === 'advance' ? 'аванса' : 'зарплаты'
  // Переводы относятся к выплате, даже если учёт начался позже её плановой даты.
  const allocations = group.actions.map((id) =>
    events.find((event) => event.month === income.month && event.template.id === id)!)
  const rents = events.filter(({ template, date }) =>
    template.kind === 'rent' && date >= period.start && date < period.end)
  const planned = [...allocations, ...rents].filter(({ operation, template }) => operation || template.amount > 0)
  // Будущая аренда уже уменьшает доступную сумму, но пока не требует действия.
  const actions = planned.filter(({ template, date, operation }) => template.kind !== 'rent' || date <= today || operation)
  const pending = actions.filter(({ operation, skipped }) => !operation && !skipped)
  // Не создаём долги за месяцы, в которых пользователь ещё не вёл учёт.
  const trackedMonths = new Set<string>()
  const paidMonths = new Set<string>()
  for (const { event, kind, date } of budget.operations) {
    if (kind === 'rent') paidMonths.add(event?.month ?? date.slice(0, 7))
    if (event && (event.templateId === 'advance' || event.templateId === 'reserve-second')) trackedMonths.add(event.month)
  }
  for (const pastMonth of [...trackedMonths].sort()) {
    if (paidMonths.has(pastMonth) || pastMonth > period.start.slice(0, 7)) continue
    const rent = plannedEventsForMonth(budget, pastMonth).find(event => event.template.kind === 'rent')
    if (rent && rent.date < period.start && rent.date >= (budget.startDate ?? '') && rent.template.amount > 0) {
      pending.push({ ...rent, operation: undefined, skipped: false })
    }
  }
  const optional = allocations.filter(({ operation, template, skipped }) => !operation && !template.amount && !skipped)
  const distributed = !!income.operation && (planned.length > 0 || !!income.operation.event?.skipSavings) && !pending.length
  let afterBills = balances.spendable
  let projectedReserve = balances.reserved
  for (const { template, operation, skipped } of planned) {
    if (operation || skipped) continue
    if (template.kind === 'reserve') projectedReserve += template.amount
    const covered = template.kind === 'rent' ? Math.min(projectedReserve, template.amount) : 0
    projectedReserve -= covered
    afterBills -= template.amount - covered
  }
  const fixedCategories = fixedExpenseCategories(budget)
  const periodSpent = budget.operations.filter(({ kind, date, categoryId }) =>
    kind === 'expense' && !fixedCategories.has(categoryId) && date >= period.start && date <= today)
    .reduce((total, { amount }) => total + amount, 0)
  const limitRemaining = budget.forecast || period.limit > 0 ? period.limit - periodSpent : null
  const available = limitRemaining === null ? afterBills : Math.min(afterBills, limitRemaining)
  return { ...balances, period, periodSpent, available, upcoming, limitRemaining, plannedCommitments: balances.spendable - afterBills,
    income, group, nextPayoutName, actions, pending, optional, distributed }
}
