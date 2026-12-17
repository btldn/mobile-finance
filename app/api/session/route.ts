import type { NextRequest } from 'next/server'
import { login, logout, readJson, response, sameOrigin } from '@/lib/server'

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return response({ error: 'Недопустимый источник запроса.' }, 403)
  let input: unknown
  try {
    input = await readJson(request, 1024)
  } catch {
    return response({ error: 'Введи пароль.' }, 400)
  }
  const password = input && typeof input === 'object' && 'password' in input ? input.password : null
  if (typeof password !== 'string' || !password || password.length > 200) return response({ error: 'Введи пароль.' }, 400)
  try {
    return await login(password)
  } catch (error) {
    console.error('Login failed', error instanceof Error ? error.name : '')
    return response({ error: 'Вход сейчас недоступен. Проверь настройки сервера.' }, 503)
  }
}

export async function DELETE(request: NextRequest) {
  if (!sameOrigin(request)) return response({ error: 'Недопустимый источник запроса.' }, 403)
  try {
    return await logout(request)
  } catch {
    return response({ error: 'Не удалось завершить сеанс на сервере. Повтори при подключении.' }, 503)
  }
}
