import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { authorized, db, readJson, response, sameOrigin } from '@/lib/server'
import { exportReceiptBackup, listReceipts, mutateReceipts, readReceiptMonth, receiptAction, ReceiptError, restoreReceiptBackup } from '@/lib/receipts-server'
import { saveSchema } from '@/lib/validation'
import { groupItems, initialClassification, productKey } from '@/lib/receipts'

export const dynamic = 'force-dynamic'

function failure(error: unknown) {
  if (error instanceof ReceiptError) return response({ error: error.message }, error.status)
  return response({ error: 'История чеков сейчас недоступна.' }, 503)
}

export async function GET(request: NextRequest) {
  try {
    if (!await authorized(request)) return response({ error: 'Войди в приложение.' }, 401)
    if (request.nextUrl.searchParams.has('backup')) return response(await exportReceiptBackup())
    const product = request.nextUrl.searchParams.get('product')
    if (product && product.length <= 512) {
      const entries = await listReceipts(db())
      return response(entries.flatMap((entry) => groupItems(entry)
        .filter((item) => productKey(item.name) === productKey(product))
        .map((item) => ({ ...item, date: entry.receipt.date, store: entry.receipt.store }))))
    }
    const month = request.nextUrl.searchParams.get('month') ?? ''
    if (!/^(?:19|20|21)\d{2}-(?:0[1-9]|1[0-2])$/.test(month)) return response({ error: 'Выбери месяц.' }, 400)
    return response(await readReceiptMonth(month))
  } catch (error) {
    return failure(error)
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return response({ error: 'Недопустимый источник запроса.' }, 403)
  try {
    if (!await authorized(request)) return response({ error: 'Войди в приложение.' }, 401)
    const raw = await readJson(request, 8 * 1024 * 1024).catch(() => null)
    if (request.nextUrl.searchParams.has('restore')) {
      const input = saveSchema.safeParse(raw)
      const backup = z.object({ version: z.union([z.literal(1), z.literal(2)]), food: z.unknown() }).safeParse(raw)
      if (!input.success || !backup.success) return response({ error: 'Проверь файл резервной копии.' }, 400)
      const food = backup.data.version === 1 ? { entries: [], catalog: initialClassification } : backup.data.food
      return response(await restoreReceiptBackup(input.data.budget, input.data.revision, food))
    }
    const input = receiptAction.safeParse(raw)
    if (!input.success) return response({ error: 'Проверь данные чека и типы продуктов.' }, 400)
    return response(await mutateReceipts(input.data, request.nextUrl.searchParams.has('preview')))
  } catch (error) {
    return failure(error)
  }
}
