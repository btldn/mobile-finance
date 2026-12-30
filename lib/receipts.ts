import { z } from 'zod'

export const REVIEW = 'review'
export const NONFOOD = 'nonfood'

const rules = [
  ['Ветчина и колбасы', 'ветчин|колбас|сосиск|сардельк'],
  ['Не еда', 'сборка заказа|доставка|^пакет |пакет[- ]майка|шампун|для лица|для посуды|туалетн|косметик|стиральн'],
  ['Готовые блюда', 'салат готов|кулинари|готовое блюдо'],
  ['Соусы', 'соус|кетчуп|майонез'],
  ['Специи и приправы', 'приправ|специ|имбирь.*молот|корица|перец.*молот'],
  ['Хлеб и лепёшки', 'хлеб|леп[её]ш|тортиль|tortilla|лаваш|батон'],
  ['Мясо и птица', 'фарш|курин|куриц|свинин|говядин|баранин|индейк'],
  ['Сыр', '^сыр |^сыр$|^сырок плавлен'],
  ['Молоко', '^молоко|молоко ультра'],
  ['Овощи', 'айсберг|перец красн|помидор|огур|картоф|морков|капуст|кабач'],
  ['Макароны и лапша', 'лапша|макарон|спагетти'],
  ['Фрукты', 'банан|яблок|апельсин|груш'],
  ['Яйца', 'яйца|яйцо'],
  ['Рыба', 'лосос|форел|скумбри|сельд|рыба'],
  ['Творог', 'творог'],
  ['Йогурты', 'йогурт'],
  ['Сметана', 'сметан'],
  ['Сливочное масло', 'масло сливоч'],
  ['Крупы', 'крупа|гречка|рис '],
  ['Шоколад', 'шоколад'],
  ['Вода', '^вода '],
] as const

const extraTypes = [
  'Полуфабрикаты', 'Морепродукты', 'Ягоды', 'Зелень', 'Грибы', 'Орехи', 'Мука', 'Растительное масло',
  'Консервы', 'Выпечка', 'Конфеты', 'Печенье', 'Десерты', 'Мороженое', 'Чипсы', 'Сухарики', 'Прочие снеки',
  'Газировка', 'Соки', 'Энергетики', 'Чай', 'Кофе', 'Кулинария', 'Фастфуд', 'Пиво', 'Вино',
  'Крепкий алкоголь', 'Другие продукты',
]
export const defaultTypes = [...rules.map(([name]) => name).filter((name) => name !== 'Не еда'), ...extraTypes]
  .map((name, index) => ({ id: 'type-' + index, name }))

export function productKey(name: string) {
  return name.normalize('NFKC').toLocaleLowerCase('ru').replaceAll('ё', 'е').trim().replace(/\s+/g, ' ')
}

export const classificationSchema = z.object({
  types: z.array(z.object({ id: z.string().regex(/^[a-z0-9-]{1,64}$/), name: z.string().trim().min(1).max(80) })).max(250),
  overrides: z.record(z.string().max(512), z.string().max(64)),
  aliases: z.record(z.string().max(80), z.string().max(64)),
}).refine(({ types, overrides, aliases }) => {
  const valid = new Set([...types.map(({ id }) => id), REVIEW, NONFOOD])
  return valid.size === types.length + 2 && new Set(types.map(({ name }) => productKey(name))).size === types.length &&
    [...Object.values(overrides), ...Object.values(aliases)].every((id) => valid.has(id))
})

export type Classification = z.infer<typeof classificationSchema>
export const initialClassification: Classification = { types: defaultTypes, overrides: {}, aliases: {} }

export function classify(name: string, catalog: Classification) {
  const key = productKey(name)
  if (Object.hasOwn(catalog.overrides, key)) return catalog.overrides[key]
  const match = rules.find(([, pattern]) => new RegExp(pattern, 'i').test(key))
  if (!match) return REVIEW
  if (match[0] === 'Не еда') return NONFOOD
  return catalog.aliases[match[0]] ?? defaultTypes.find(({ name }) => name === match[0])?.id ?? REVIEW
}

const cents = z.number().int().min(0).max(99_999_999_999)
export const itemSchema = z.object({
  name: z.string().trim().min(1).max(512),
  price: cents,
  quantity: z.number().positive().max(1_000_000),
  sum: cents,
})
export const receiptSchema = z.object({
  id: z.string().regex(/^\d{16}-\d{1,10}-\d{1,10}$/),
  store: z.string().trim().min(1).max(240),
  date: z.iso.date(),
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  refund: z.literal(true).optional(),
  total: cents.min(1),
  items: z.array(itemSchema).min(1).max(500),
}).refine(({ items, total }) => items.reduce((sum, item) => sum + item.sum, 0) === total)

export const savedReceiptSchema = z.object({
  receipt: receiptSchema,
  operationId: z.string().regex(/^[a-z0-9-]{1,64}$/),
  types: z.array(z.string().max(64)).max(500),
}).refine(({ receipt, types }) => receipt.items.length === types.length)

export type Receipt = z.infer<typeof receiptSchema>
export type SavedReceipt = z.infer<typeof savedReceiptSchema>
export type ReceiptMonth = { entries: SavedReceipt[]; linkedOperationIds: string[]; catalog: Classification; revision: number }

export function receiptExpense(receipt: Pick<Receipt, 'refund' | 'total'>) {
  return receipt.refund ? -receipt.total : receipt.total
}

export function isWeightedItem(item: Receipt['items'][number]) {
  return /(?:весов|\bкг$)/iu.test(item.name) || !Number.isInteger(item.quantity)
}

export function groupItems({ receipt, types }: SavedReceipt) {
  const groups = new Map<string, Receipt['items'][number] & { type: string }>()
  for (const [index, item] of receipt.items.entries()) {
    const type = types[index]
    const key = JSON.stringify([item.name, item.price, type])
    const current = groups.get(key)
    groups.set(key, current ? { ...current, quantity: current.quantity + item.quantity, sum: current.sum + item.sum } : { ...item, type })
  }
  return [...groups.values()].map(item => receipt.refund ? { ...item, sum: -item.sum } : item)
}

export function parseReceiptQr(raw: string) {
  const p = new URLSearchParams(raw.trim())
  if (p.size !== 6) return null
  const t = p.get('t')?.match(/^(\d{4})(\d{2})(\d{2})T((?:[01]\d|2[0-3]))([0-5]\d)(?:[0-5]\d)?$/)
  const fn = p.get('fn') ?? ''
  const i = p.get('i') ?? ''
  const fp = p.get('fp') ?? ''
  const s = p.get('s') ?? ''
  if (!t || !/^\d{16}$/.test(fn) || !/^\d{1,10}$/.test(i) || !/^\d{1,10}$/.test(fp) ||
      !/^\d{1,9}\.\d{2}$/.test(s) || !/^[1-4]$/.test(p.get('n') ?? '')) return null
  const date = t.slice(1, 4).join('-')
  const total = Number(s.replace('.', ''))
  if (!z.iso.date().safeParse(date).success || total < 1) return null
  return { id: [fn, Number(i), Number(fp)].join('-'), date, time: t[4] + ':' + t[5], total, operation: p.get('n') }
}


// Keep the original IDs as keys even when a destination is moved again.
export function redirectTypes(previous: Record<string, string>, removed: string[], target: string) {
  const next = { ...previous }
  for (const [id, destination] of Object.entries(previous)) {
    if (removed.includes(destination)) next[id] = target
  }
  for (const id of removed) next[id] = target
  return next
}

export function prepareCatalog(current: Classification, types: Classification['types'], moves: Record<string, string>) {
  const remaining = new Set(types.map(type => type.id))
  const removed = current.types.filter(type => !remaining.has(type.id))
  if (removed.length !== Object.keys(moves).length || removed.some(({ id }) =>
    !Object.hasOwn(moves, id) || (moves[id] !== REVIEW && !remaining.has(moves[id])))) return null

  const remap = (id: string) => Object.hasOwn(moves, id) ? moves[id] : id
  const aliases = { ...current.aliases }
  for (const { id, name } of defaultTypes) aliases[name] ??= id
  const update = (values: Record<string, string>) =>
    Object.fromEntries(Object.entries(values).map(([name, id]) => [name, remap(id)]))
  const result = classificationSchema.safeParse({ types, aliases: update(aliases), overrides: update(current.overrides) })
  return result.success ? result.data : null
}

export function catalogImpact(entries: SavedReceipt[], moves: Record<string, string>) {
  const months: Record<string, { amount: number; review: number }> = {}
  let positions = 0, receipts = 0, amount = 0, review = 0
  for (const { receipt, types } of entries) {
    const before = positions
    types.forEach((type, index) => {
      if (!Object.hasOwn(moves, type)) return
      const sum = receipt.items[index].sum * (receipt.refund ? -1 : 1)
      const month = months[receipt.date.slice(0, 7)] ??= { amount: 0, review: 0 }
      positions++
      amount += sum
      month.amount += sum
      if (moves[type] === REVIEW) {
        review += sum
        month.review += sum
      }
    })
    if (positions > before) receipts++
  }
  return { positions, receipts, amount, review, months }
}

export type CatalogImpact = ReturnType<typeof catalogImpact>
