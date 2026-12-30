import { z } from 'zod'
import { absenceDays, absencePayments, defaultHireDate, iconLabels, initialBudget, isExpense, workingDays } from './budget.ts'

const id = z.string().regex(/^[a-z0-9-]{1,64}$/)
const month = z.string().regex(/^(?:19|20|21)\d{2}-(?:0[1-9]|1[0-2])$/)
const date = z.iso.date().regex(/^(?:19|20|21)\d{2}-/)
const signedAmount = z.number().int().min(-99_999_999_999).max(99_999_999_999)
const amount = signedAmount.min(0)
const name = z.string().trim().min(1).max(80)
const kind = z.enum(['income', 'expense', 'reserve', 'savings', 'rent'])

export const budgetSchema = z.object({
  startDate: date.optional(),
  openingBalance: amount,
  periodLimits: z.tuple([amount, amount]),
  categories: z.array(z.object({ id, name, limit: amount, icon: z.enum(Object.keys(iconLabels) as (keyof typeof iconLabels)[]).optional() })).min(1).max(100),
  monthlyLimits: z.record(month, z.record(id, amount)),
  templates: z.array(z.object({ id, name, kind, amount, day: z.number().int().min(1).max(31), categoryId: id.optional() })),
  operations: z.array(z.object({
    id, kind, date, amount: signedAmount.refine(value => value !== 0), note: z.string().max(240), categoryId: id.optional(),
    event: z.object({ templateId: id, month, skipSavings: z.boolean().optional() }).optional(),
  })).max(10000),
  forecast: z.object({
    salary: amount,
    bonus: amount,
    dailyBonus: amount.optional(),
    sickPay: z.object({
      hired: date,
      earnings: z.record(z.string().regex(/^(19|20|21)\d{2}$/), amount),
    }).optional(),
    vacationDays: z.record(z.string().regex(/^(19|20|21)\d{2}$/), z.number().int().min(0).max(366)).optional(),
    absences: z.array(z.object({
      id: id.max(48), kind: z.enum(['vacation', 'sick']), start: date, end: date,
      payment: date, fundPayment: date.optional(), daily: amount.min(1),
      autoDaily: z.boolean().optional(),
    })).max(500).optional(),
    tax: z.number().int().min(0).max(10_000),
    savings: amount,
    workdays: z.record(date, z.boolean()),
  }).optional(),
}).superRefine((budget, context) => {
  const reject = (message: string) => context.addIssue({ code: 'custom', message })
  const categoryIds = new Set(budget.categories.map((category) => category.id))
  const categoryNames = new Set(budget.categories.map((category) => category.name.toLocaleLowerCase('ru')))
  const templates = new Map(budget.templates.map((template) => [template.id, template]))
  const operations = new Set<string>()
  const events = new Set<string>()
  const skippedSavings = new Set<string>()
  const leaveEvents = new Set<string>()

  if (!categoryIds.has('other') || !categoryIds.has('food')) reject('Нельзя удалить системную категорию.')
  if (categoryIds.size !== budget.categories.length || categoryNames.size !== budget.categories.length) {
    reject('Категории должны иметь разные названия.')
  }
  if (templates.size !== initialBudget.templates.length || templates.size !== budget.templates.length ||
      !initialBudget.templates.every((template) => templates.get(template.id)?.kind === template.kind)) {
    reject('Шаблон выплат и платежей повреждён.')
  }
  if ((templates.get('salary')?.day ?? 32) > 15 || (templates.get('advance')?.day ?? 0) < 16) {
    reject('Задай дату зарплаты с 1-го по 15-е, а аванса — с 16-го по 31-е.')
  }
  if (budget.forecast) {
    const { workdays } = budget.forecast
    const ids = new Set<string>()
    let last = ''
    for (const period of [...budget.forecast.absences ?? []].sort((a, b) => a.start.localeCompare(b.start))) {
      if (period.autoDaily && period.kind === 'sick' && period.start < (budget.forecast.sickPay?.hired ?? defaultHireDate)) {
        reject('Больничный начинается раньше даты трудоустройства.')
        break
      }
      if (period.start <= last || ids.has(period.id) || period.end < period.start ||
          Date.parse(period.end) - Date.parse(period.start) >= 366 * 86400000 ||
          !absenceDays(period, workdays).paid) {
        reject('Проверь даты отсутствия. Периоды не должны пересекаться или превышать 366 дней.')
        break
      }
      last = period.end
      ids.add(period.id)
      for (const event of absencePayments(period, budget.forecast.tax)) {
        if (event.template.amount > 99_999_999_999) reject('Сумма выплаты слишком велика.')
        leaveEvents.add(`${event.template.id}:${event.month}`)
      }
    }
    const dates = Object.keys(workdays)
    if (dates.length > 3660) reject('В календаре можно сохранить до 3 660 поправок.')
    else if ([...new Set(dates.map((day) => day.slice(0, 7)))].some((month) => !workingDays(month, workdays).total)) {
      reject('В каждом месяце должен быть хотя бы один рабочий день.')
    }
    if ((templates.get('rent')?.day ?? 0) < (templates.get('advance')?.day ?? 31)) {
      reject('Поставь дату оплаты аренды на день аванса или позже.')
    }
  }
  for (const limits of Object.values(budget.monthlyLimits)) {
    if (Object.keys(limits).some((categoryId) => !categoryIds.has(categoryId))) {
      reject('Месячный лимит ссылается на неизвестную категорию.')
      break
    }
  }
  for (const entry of [...budget.templates, ...budget.operations]) {
    if ((isExpense(entry.kind) && !categoryIds.has(entry.categoryId ?? '')) || (!isExpense(entry.kind) && entry.categoryId)) {
      reject('Проверь категорию расхода.')
      break
    }
  }
  for (const operation of budget.operations) {
    if (operation.amount < 0 && (operation.kind !== 'expense' || operation.categoryId !== 'food' ||
        operation.event || !operation.id.startsWith('receipt-'))) {
      reject('Отрицательная сумма допустима только для чека возврата.')
      break
    }
    if (operations.has(operation.id)) {
      reject('В журнале есть повторяющиеся операции.')
      break
    }
    operations.add(operation.id)
    if (!operation.event) continue
    if (operation.event.skipSavings) {
      const { templateId, month } = operation.event
      if (templateId !== 'salary' && templateId !== 'advance') {
        reject('Пропустить накопления можно только для зарплаты или аванса.')
        break
      }
      skippedSavings.add(`${templateId === 'salary' ? 'savings-first' : 'savings-second'}:${month}`)
    }
    const key = `${operation.event.templateId}:${operation.event.month}`
    const expected = leaveEvents.has(key) ? 'income' : templates.get(operation.event.templateId)?.kind
    if (events.has(key) || expected !== operation.kind) {
      reject('Событие уже подтверждено или тип операции не соответствует плану.')
      break
    }
    events.add(key)
  }
  for (const key of skippedSavings) {
    if (events.has(key)) reject('Перевод в накопления уже записан для этой выплаты.')
  }
})

export const saveSchema = z.object({ budget: budgetSchema, revision: z.number().int().min(0).max(2_147_483_646) })
export const backupSchema = z.object({ version: z.literal(1), budget: budgetSchema })
