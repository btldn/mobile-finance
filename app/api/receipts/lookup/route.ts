import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { authorized, readJson, response, sameOrigin } from '@/lib/server'
import { lookupReceipt, ReceiptError } from '@/lib/receipts-server'

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return response({ error: 'Недопустимый источник запроса.' }, 403)
  try {
    if (!await authorized(request)) return response({ error: 'Войди в приложение.' }, 401)
    const input = z.object({ qrraw: z.string().trim().min(1).max(512) })
      .safeParse(await readJson(request, 2048).catch(() => null))
    if (!input.success) return response({ error: 'Проверь строку QR-кода.' }, 400)
    return response(await lookupReceipt(input.data.qrraw))
  } catch (error) {
    if (error instanceof ReceiptError) return response({ error: error.message }, error.status)
    return response({ error: 'Не удалось получить чек. Попробуй позже.' }, 503)
  }
}
