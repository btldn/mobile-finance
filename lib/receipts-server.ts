import { createHmac, timingSafeEqual } from 'node:crypto'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import type { Budget } from './budget'
import { db, getBudget, putBudget, withBudgetTransaction } from './server'
import { budgetSchema } from './validation'
import {
  catalogImpact, prepareCatalog, classificationSchema, classify, initialClassification, itemSchema, parseReceiptQr, productKey, receiptSchema,
  savedReceiptSchema, receiptExpense, NONFOOD, REVIEW, type Classification, type Receipt, type SavedReceipt,
} from './receipts'

export class ReceiptError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

type QueryClient = ReturnType<typeof db> | PoolClient
type ReceiptLink = { operationId: string; receipt: Pick<Receipt, 'date' | 'total' | 'refund'> }

export async function listReceipts(client: QueryClient, month?: string) {
  const result = await client.query<SavedReceipt>(
    'SELECT receipt, operation_id AS "operationId", types FROM mobile_finance.receipts ' +
    (month ? "WHERE date >= ($1 || '-01')::date AND date < ($1 || '-01')::date + interval '1 month' " : '') +
    'ORDER BY date DESC, id DESC', month ? [month] : [],
  )
  return result.rows
}

async function catalog(client: QueryClient) {
  const result = await client.query<{ data: Classification }>('SELECT data FROM mobile_finance.receipt_classification WHERE id')
  return result.rows[0]?.data ?? structuredClone(initialClassification)
}

export async function readReceiptMonth(month: string) {
  return withBudgetTransaction(async (client) => {
    const snapshot = await getBudget(client)
    return {
      entries: await listReceipts(client, month),
      linkedOperationIds: snapshot.receiptOperationIds ?? [],
      catalog: await catalog(client),
      revision: snapshot.revision,
    }
  })
}

function checkLinks(budget: Budget, receipts: ReceiptLink[]) {
  const operations = new Map(budget.operations.map((entry) => [entry.id, entry]))
  const refunds = new Set(receipts.filter(link => link.receipt.refund).map(link => link.operationId))
  if (budget.operations.some(op => op.amount < 0 && !refunds.has(op.id))) {
    throw new ReceiptError('У возврата должен быть чек.', 409)
  }
  for (const { operationId, receipt } of receipts) {
    const operation = operations.get(operationId)
    if (operation?.kind !== 'expense' ||
        operation.date !== receipt.date || operation.amount !== receiptExpense(receipt)) {
      throw new ReceiptError('Для чека нужен расход с той же датой и суммой.', 409)
    }
  }
}

export function saveBudgetWithReceiptLinks(budget: Budget, revision: number) {
  return withBudgetTransaction(async (client) => {
    const links = await client.query<ReceiptLink>(`
      SELECT operation_id AS "operationId", jsonb_build_object('date', date, 'total', receipt->'total', 'refund', receipt->'refund') AS receipt
      FROM mobile_finance.receipts`)
    checkLinks(budget, links.rows)
    return putBudget(budget, revision, client)
  })
}

function checkTypes(types: string[], classification: Classification) {
  const valid = new Set([NONFOOD, REVIEW, ...classification.types.map(({ id }) => id)])
  if (types.some((type) => !valid.has(type))) throw new ReceiptError('Выбран неизвестный тип продукта.')
}

async function writeReceipt(client: PoolClient, entry: SavedReceipt) {
  await client.query(
    'INSERT INTO mobile_finance.receipts (id, date, operation_id, receipt, types) VALUES ($1,$2,$3,$4,$5)',
    [entry.receipt.id, entry.receipt.date, entry.operationId, entry.receipt, JSON.stringify(entry.types)],
  )
}

async function writeCatalog(client: PoolClient, value: Classification) {
  await client.query('INSERT INTO mobile_finance.receipt_classification (data) VALUES ($1) ON CONFLICT (id) DO UPDATE SET data = $1', [value])
}

function token() {
  const value = process.env.PROVERKACHEKA_TOKEN?.trim()
  if (!value) throw new ReceiptError('На сервере не настроен ключ сервиса чеков.', 503)
  return value
}

function sign(receipt: Receipt, expires: number) {
  return createHmac('sha256', token()).update(JSON.stringify([receipt, expires])).digest('hex')
}

const providerResult = z.object({
  operationType: z.literal([1, 2]),
  totalSum: z.number().int(),
  items: z.array(itemSchema).max(500),
  user: z.string().optional(),
  retailPlace: z.string().optional(),
})

export async function lookupReceipt(qrraw: string) {
  const qr = parseReceiptQr(qrraw)
  if (!qr) throw new ReceiptError('QR-код не похож на кассовый чек.')
  if (qr.operation !== '1' && qr.operation !== '2') throw new ReceiptError('Поддерживаются только покупки и возвраты покупок.')
  const duplicate = await db().query<{ date: string }>('SELECT date::text AS date FROM mobile_finance.receipts WHERE id = $1', [qr.id])
  if (duplicate.rows.length) return { existing: { id: qr.id, date: duplicate.rows[0].date } }

  const body = new URLSearchParams({ qrraw, token: token() })
  let result
  try {
    const response = await fetch('https://proverkacheka.com/api/v1/check/get', {
      method: 'POST', body, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20_000),
    })
    if (response.status === 429) throw new ReceiptError('Сервис ограничил число запросов. Попробуй позже.', 429)
    if (!response.ok) throw new Error('Provider request failed')
    result = await response.json()
  } catch (error) {
    if (error instanceof ReceiptError) throw error
    throw new ReceiptError('Сервис чеков временно недоступен. Попробуй позже.', 502)
  }

  if (result?.code === 2 || result?.code === 4) throw new ReceiptError('Чек пока недоступен. Подожди и повтори запрос.', 425)
  if (result?.code === 3) throw new ReceiptError('Сервис ограничил число запросов. Попробуй позже.', 429)
  if (result?.code === 401) throw new ReceiptError('Сервис отклонил ключ. Проверь настройку сервера.', 503)
  if (result?.code !== 1) throw new ReceiptError('Сервис не нашёл чек по этим реквизитам.', 422)

  const parsed = providerResult.safeParse(result.data?.json)
  if (!parsed.success || parsed.data.operationType !== Number(qr.operation) || parsed.data.totalSum !== qr.total) throw new ReceiptError('Данные сервиса не совпали с реквизитами чека.', 422)
  const { user, retailPlace, items } = parsed.data
  const receipt = receiptSchema.safeParse({
    ...(qr.operation === '2' && { refund: true }),
    id: qr.id, date: qr.date, time: qr.time, total: qr.total, store: retailPlace?.trim() || user?.trim() || 'Магазин', items,
  })
  if (!receipt.success) throw new ReceiptError('Позиции чека не сошлись с итогом. Чек не сохранён.', 422)
  const expires = Date.now() + 30 * 60_000
  return { receipt: receipt.data, expires, signature: sign(receipt.data, expires) }
}

const typeList = z.array(z.string().max(64)).max(500)
export const receiptAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), receipt: receiptSchema, expires: z.number().int(), signature: z.string().regex(/^[a-f0-9]{64}$/),
    types: typeList, operationId: z.string().min(1).max(64).optional(), revision: z.number().int() }),
  z.object({ action: z.literal('edit'), id: z.string().max(64), types: typeList, applyHistory: z.boolean(), revision: z.number().int() }),
  z.object({ action: z.literal('delete'), id: z.string().max(64), keepOperation: z.boolean(), revision: z.number().int() }),
  z.object({ action: z.literal('catalog'), catalog: classificationSchema, merges: z.record(z.string().max(64), z.string().max(64)), revision: z.number().int() }),
])

export function mutateReceipts(action: z.infer<typeof receiptAction>, preview = false) {
  return withBudgetTransaction(async (client) => {
    const { budget, revision } = await getBudget(client)
    if (revision !== action.revision) throw new ReceiptError('Данные изменились. Обнови экран и повтори действие.', 409)
    if (preview && action.action !== 'catalog') throw new ReceiptError('Предпросмотр доступен только для справочника.')
    const entries = await listReceipts(client)
    const current = await catalog(client)
    const entry = 'id' in action ? entries.find(({ receipt }) => receipt.id === action.id) : undefined

    switch (action.action) {
      case 'save': {
        const { receipt, signature, expires, types } = action
        if (expires < Date.now() || !timingSafeEqual(Buffer.from(signature), Buffer.from(sign(receipt, expires)))) {
          throw new ReceiptError('Предпросмотр устарел. Запроси чек ещё раз.')
        }
        if (entries.some((entry) => entry.receipt.id === receipt.id)) throw new ReceiptError('Этот чек уже сохранён.', 409)
        checkTypes(types, current)
        if (types.length !== receipt.items.length) throw new ReceiptError('Проверь типы позиций.')
        if (receipt.refund && action.operationId) throw new ReceiptError('Возврат сохраняется отдельной операцией.')
        const operationId = action.operationId ?? 'receipt-' + receipt.id
        if (entries.some((entry) => entry.operationId === operationId)) throw new ReceiptError('К расходу уже привязан чек.', 409)
        if (!action.operationId) {
          if (!budget.categories.some(({ id }) => id === 'food')) {
            if (budget.categories.some(({ name }) => productKey(name) === 'продукты')) {
              throw new ReceiptError('Переименуй существующую категорию «Продукты», чтобы восстановить стандартную категорию.')
            }
            budget.categories.push({ id: 'food', name: 'Продукты', limit: 0 })
          }
          budget.operations.push({ id: operationId, kind: 'expense', categoryId: 'food', date: receipt.date, amount: receiptExpense(receipt), note: receipt.store })
        }
        const nextEntry = { receipt, operationId, types }
        checkLinks(budget, [...entries, nextEntry])
        await writeReceipt(client, nextEntry)
        const overrides = receipt.items.flatMap((item, index) =>
          types[index] === classify(item.name, current) ? [] : [[productKey(item.name), types[index]] as const])
        if (overrides.length) {
          await writeCatalog(client, { ...current, overrides: { ...current.overrides, ...Object.fromEntries(overrides) } })
        }
        break
      }
      case 'edit': {
        if (!entry) throw new ReceiptError('Чек не найден.', 404)
        if (entry.types.length !== action.types.length) throw new ReceiptError('Проверь типы позиций.')
        checkTypes(action.types, current)
        const changes = new Map<string, string>()
        for (const [index, item] of entry.receipt.items.entries()) {
          if (entry.types[index] === action.types[index]) continue
          const key = productKey(item.name)
          const next = action.types[index]
          changes.set(key, next)
        }
        for (const saved of action.applyHistory ? entries : [entry]) {
          const types = saved === entry ? action.types : saved.receipt.items.map((item, index) =>
            changes.get(productKey(item.name)) ?? saved.types[index])
          if (saved.types.some((value, index) => value !== types[index])) {
            await client.query('UPDATE mobile_finance.receipts SET types = $1 WHERE id = $2', [JSON.stringify(types), saved.receipt.id])
          }
        }
        if (changes.size) {
          await writeCatalog(client, { ...current, overrides: { ...current.overrides, ...Object.fromEntries(changes) } })
        }
        break
      }
      case 'delete':
        if (!entry) throw new ReceiptError('Чек не найден.', 404)
        if (entry.receipt.refund && action.keepOperation) throw new ReceiptError('Удали возврат вместе с чеком.')
        await client.query('DELETE FROM mobile_finance.receipts WHERE id = $1', [entry.receipt.id])
        if (!action.keepOperation) budget.operations = budget.operations.filter(({ id }) => id !== entry.operationId)
        break
      case 'catalog': {
        const next = prepareCatalog(current, action.catalog.types, action.merges)
        if (!next) throw new ReceiptError('Проверь, куда перенести товары удалённых типов.')
        if (preview) return catalogImpact(entries, action.merges)
        for (const saved of entries) {
          const types = saved.types.map((type) => Object.hasOwn(action.merges, type) ? action.merges[type] : type)
          checkTypes(types, next)
          if (saved.types.some((type, index) => types[index] !== type)) {
            await client.query('UPDATE mobile_finance.receipts SET types = $1 WHERE id = $2', [JSON.stringify(types), saved.receipt.id])
          }
        }
        await writeCatalog(client, next)
        break
      }
    }

    if (!budgetSchema.safeParse(budget).success) throw new ReceiptError('Проверь настройки бюджета и количество операций.')
    const saved = await putBudget(budget, revision, client)
    if (!saved) throw new ReceiptError('Бюджет изменился. Повтори действие.', 409)
    return saved
  })
}

const backupData = z.object({ entries: z.array(savedReceiptSchema).max(10000), catalog: classificationSchema })

export function exportReceiptBackup() {
  return withBudgetTransaction(async (client) => ({
    version: 2,
    budget: (await getBudget(client)).budget,
    food: { entries: await listReceipts(client), catalog: await catalog(client) },
  }))
}

export function restoreReceiptBackup(budget: Budget, revision: number, food: unknown) {
  const parsed = backupData.safeParse(food)
  if (!parsed.success) throw new ReceiptError('История чеков в копии повреждена.')
  return withBudgetTransaction(async (client) => {
    if ((await getBudget(client)).revision !== revision) throw new ReceiptError('Бюджет изменился. Повтори действие.', 409)
    const { entries, catalog: classification } = parsed.data
    if (new Set(entries.map(({ receipt }) => receipt.id)).size !== entries.length ||
        new Set(entries.map(({ operationId }) => operationId)).size !== entries.length) {
      throw new ReceiptError('В копии есть повторные чеки или связи.')
    }
    checkLinks(budget, entries)
    for (const entry of entries) checkTypes(entry.types, classification)
    await client.query('DELETE FROM mobile_finance.receipts')
    for (const entry of entries) await writeReceipt(client, entry)
    await writeCatalog(client, classification)
    const updated = await putBudget(budget, revision, client)
    if (!updated) throw new ReceiptError('Бюджет изменился. Повтори действие.', 409)
    return updated
  })
}

