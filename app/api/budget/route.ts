import type { NextRequest } from 'next/server'
import { authorized, getBudget, readJson, response, sameOrigin, withBudgetTransaction } from '@/lib/server'
import { ReceiptError, saveBudgetWithReceiptLinks } from '@/lib/receipts-server'
import { saveSchema } from '@/lib/validation'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    if (!await authorized(request)) return response({ error: 'Войди в приложение.' }, 401)
    return response(await withBudgetTransaction(getBudget))
  } catch (error) {
    console.error('Budget read failed', error instanceof Error ? error.name : '')
    return response({ error: 'База бюджета недоступна. Повтори позже.' }, 503)
  }
}

export async function PUT(request: NextRequest) {
  if (!sameOrigin(request)) return response({ error: 'Недопустимый источник запроса.' }, 403)
  try {
    if (!await authorized(request)) return response({ error: 'Войди в приложение.' }, 401)
    let raw: unknown
    try {
      raw = await readJson(request, 8 * 1024 * 1024)
    } catch {
      return response({ error: 'Не удалось прочитать данные запроса.' }, 400)
    }
    const parsed = saveSchema.safeParse(raw)
    if (!parsed.success) return response({ error: parsed.error.issues.find((issue) => issue.code === 'custom')?.message ??
      'Проверь суммы, даты и формат данных.' }, 400)
    const saved = await saveBudgetWithReceiptLinks(parsed.data.budget, parsed.data.revision)
    if (!saved) return response({ error: 'Бюджет изменился в другой вкладке. Данные обновлены, повтори действие.' }, 409)
    return response(saved)
  } catch (error) {
    if (error instanceof ReceiptError) return response({ error: error.message }, error.status)
    console.error('Budget write failed', error instanceof Error ? error.name : '')
    return response({ error: 'Сохранение сейчас недоступно. Повтори позже.' }, 503)
  }
}
