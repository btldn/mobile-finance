import { z } from 'zod'
import { iconLabels, initialBudget, isExpense, workingDays } from './budget.ts'

const id = z.string().regex(/^[a-z0-9-]{1,64}$/)
const month = z.string().regex(/^(?:19|20|21)\d{2}-(?:0[1-9]|1[0-2])$/)
const date = z.iso.date().regex(/^(?:19|20|21)\d{2}-/)
const amount = z.number().int().min(0).max(99_999_999_999)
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
    id, kind, date, amount: amount.min(1), note: z.string().max(240), categoryId: id.optional(),
    event: z.object({ templateId: id, month, skipSavings: z.boolean().optional() }).optional(),
  })).max(10000),
  forecast: z.object({
    salary: amount,
    bonus: amount,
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
    if (events.has(key) || templates.get(operation.event.templateId)?.kind !== operation.kind) {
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
