import { z } from 'zod'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { Budget, Operation } from './budget.ts'

const common = {
  date: z.iso.date().regex(/^(19|20|21)\d{2}-/),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  id: z.string().trim().min(1).max(128).optional(),
}
const direction = z.enum(['income', 'expense'])
const kopecks = z.number().int().positive().max(99_999_999_999)
const entry = z.union([
  z.strictObject({
    ...common, kind: direction, amount: kopecks, note: z.string().max(240).default(''),
    categoryId: z.string().max(64).optional(),
  }),
  z.strictObject({
    ...common, type: direction, amount: z.number().positive().refine(n => /^\d+(\.\d{1,2})?$/.test(String(n)))
      .transform(n => Math.round(n * 100)).pipe(kopecks),
    category: z.string().max(80).optional(), comment: z.string().max(240).default(''),
  }).transform(row => ({
    date: row.date, time: row.time, id: row.id, kind: row.type, amount: row.amount,
    categoryId: row.category, note: row.comment,
  })),
])
type Entry = z.output<typeof entry>
export function receiptMatches(operations: Operation[], linked: ReadonlySet<string>, receipt: { date: string; total: number }) {
  return operations.filter(op => op.kind === 'expense' && op.date === receipt.date &&
    op.amount === receipt.total && !linked.has(op.id))
}

export type Statement = { entries: Entry[]; verified?: boolean }

export function readTransactions(text: string): Statement {
  const parsed = z.array(entry).min(1).max(10000).safeParse(JSON.parse(text.replace(/^\uFEFF/, '')))
  if (!parsed.success) {
    const index = parsed.error.issues[0].path[0]
    throw new Error(typeof index === 'number' ? 'Проверь поля операции №' + (index + 1) :
      'Нужен JSON-массив от 1 до 10 000 операций.')
  }
  return { entries: parsed.data }
}

type Cell = { str: string; transform: number[] }
function parseAmount(value: string) {
  const compact = value.replace(/\s/g, '')
  if (!/^[+−-]?\d+,\d{2}$/.test(compact)) throw new Error('Не удалось прочитать сумму в выписке.')
  return Number(compact.replace(/[+−,-]/g, ''))
}

// Coordinates in points of the Sber A4 statement. Never use the balance column for an amount.
export function parseSber(pages: Cell[][]): Statement {
  if (!pages[0]?.some(cell => cell.str.trim() === 'Российский рубль')) {
    throw new Error('Нужна текстовая выписка Сбера по рублёвому счёту.')
  }
  const entries: Entry[] = []
  let income, expense
  for (const cells of pages) {
    const lines = new Map<number, Cell[]>()
    for (const cell of cells) {
      if (!cell.str.trim()) continue
      const y = Math.round(cell.transform[5])
      if (!lines.has(y)) lines.set(y, [])
      lines.get(y)!.push(cell)
    }
    const rows = [...lines].sort(([a], [b]) => b - a).map(([y, cells]) => {
      cells.sort((a, b) => a.transform[4] - b.transform[4])
      const column = (left: number, right: number) => cells
        .filter(c => c.transform[4] >= left && c.transform[4] < right).map(c => c.str.trim()).join(' ')
      return { y, column }
    })
    for (const [i, { y, column }] of rows.entries()) {
      const label = column(340, 470)
      if (label === 'Пополнение') income = parseAmount(column(470, 600))
      if (label === 'Списание') expense = parseAmount(column(470, 600))
      const match = /^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}:\d{2})$/.exec(column(0, 145))
      if (!match) continue
      const [, day, month, year, time] = match
      const value = column(365, 480)
      const categoryId = column(145, 365)
      const details = rows[i + 1]
      const code = details?.column(95, 145)
      let note = ''
      for (let j = i + 1; j < rows.length && rows[j - 1].y - rows[j].y <= 14; j++) {
        if (j > i + 1 && rows[j].column(0, 145)) break
        const part = rows[j].column(145, 365)
        if (!part || y - rows[j].y > 65) break
        note += ' ' + part
      }
      note = note.split(/Операция по (?:карт|сч)/i)[0].replace(/\*+\d{4}/g, '').trim()
      entries.push(entry.parse({
        date: [year, month, day].join('-'), time, id: code && /^\d{6}$/.test(code) ? code : undefined,
        kind: value.startsWith('+') ? 'income' : 'expense', amount: parseAmount(value),
        categoryId, note: note || categoryId,
      }))
    }
  }
  if (!entries.length || income === undefined || expense === undefined) {
    throw new Error('Нужна текстовая выписка Сбера с итогами за период. Сканы не поддерживаются.')
  }
  const total = (kind: string) => entries.reduce((sum, e) => sum + (e.kind === kind ? e.amount : 0), 0)
  return { entries, verified: income === total('income') && expense === total('expense') }
}

export async function readPdf(data: ArrayBuffer) {
  const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs')
  pdf.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).href
  const task = pdf.getDocument({ data })
  try {
    const document = await task.promise
    if (document.numPages > 250) throw new Error('Выбери выписку за меньший период.')
    const pages: Cell[][] = []
    for (let i = 1; i <= document.numPages; i++) {
      const page = await document.getPage(i)
      const content = await page.getTextContent()
      pages.push(content.items.filter(item => 'str' in item))
      page.cleanup()
    }
    return parseSber(pages)
  } finally {
    await task.destroy()
  }
}

const aliases: Record<string, string> = {
  'супермаркеты': 'food', 'рестораны и кафе': 'lunch', 'одежда и аксессуары': 'shopping',
  'транспорт': 'transport', 'развлечения': 'leisure',
}

export type Draft = {
  operation: Operation; time?: string; source?: string; selected: boolean; reason?: string; duplicate: boolean
  candidates: Operation[]
  matchedId?: string
  reviewed?: boolean
}

function payout(op: Operation) {
  if (op.kind !== 'income') return
  const template = op.event?.templateId
  if (template === 'advance' || template === 'salary') return template
  if (/аванс/i.test(op.note)) return 'advance'
  if (/зарплат|заработн|з\/п/i.test(op.note)) return 'salary'
}

function fingerprint(data: unknown) {
  return bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(data))).slice(0, 16))
}

// Only opaque fingerprints are kept locally. Editing or deleting the original invalidates its match.
export function matchKey(importId: string, original: Operation) {
  return fingerprint([importId, original.id, original.date, original.amount, original.kind, original.note])
}

export function preview(entries: Entry[], budget: Budget, remembered = new Set<string>()): Draft[] {
  const ids = new Set(budget.operations.map(o => o.id))
  const key = (o: Operation, offset = 0) =>
    [o.kind === 'rent' ? 'expense' : o.kind, Math.floor(o.amount / 100) + offset].join('/')
  const existing = new Map<string, Operation[]>()
  for (const op of budget.operations) {
    const bucket = key(op)
    if (!existing.has(bucket)) existing.set(bucket, [])
    existing.get(bucket)!.push(op)
  }
  const drafts: Draft[] = []
  for (const { date, time, kind, amount, note, categoryId, id: reference } of entries) {
    const id = 'import-' + fingerprint([date, time, kind, amount, reference, reference ? null : note])
    const operation: Operation = { id, date, kind, amount, note }
    if (kind === 'expense') {
      const source = categoryId?.toLowerCase() ?? ''
      operation.categoryId = (budget.categories.find(c => c.id === source || c.name.toLowerCase() === source)
        ?? budget.categories.find(c => c.id === aliases[source])
        ?? budget.categories.find(c => c.id === 'other'))?.id
    }
    const payment = payout(operation)
    const day = Date.parse(date)
    const distance = (op: Operation) => Math.abs(Date.parse(op.date) - day) / 86400000
    const score = (op: Operation) => distance(op) - (payment && payout(op) === payment ? 4 : 0)
    const possible = ids.has(id) ? [] : [0, -1, 1]
      .flatMap(offset => existing.get(key(operation, offset)) ?? [])
      .filter(op => Math.abs(op.amount - amount) < 100)
      .filter(op => distance(op) <= (payment || payout(op) ? 3 : 1))
      .sort((a, b) => score(a) - score(b))
    const known = remembered.size > 0 && possible.some(op => remembered.has(matchKey(id, op)))
    const duplicate = ids.has(id) || known
    const candidates = duplicate ? [] : possible
    const reason = known ? 'Совпадение уже подтверждено' : duplicate ? 'Повтор операции' : candidates.length ? 'Возможный дубль' :
      /перевод/i.test([categoryId, note].join(' ')) ? 'Проверь перевод' :
      budget.startDate && date < budget.startDate ? 'До начала бюджета' : undefined
    ids.add(id)
    drafts.push({ operation, time, source: categoryId, selected: !reason, reason, duplicate, candidates })
  }
  return drafts
}
