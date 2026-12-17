import type { Snapshot } from './budget'

export const snapshotKey = 'mobile-finance:snapshot:v1'
export const signoutKey = 'mobile-finance:signed-out'

export function createId() {
  // getRandomValues is also available over HTTP during a LAN preview.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function readLocal(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeLocal(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // The online app also works when browser storage is unavailable.
  }
}

export function cachedSnapshot(): Snapshot | null {
  if (readLocal(signoutKey)) return null
  const value = readLocal(snapshotKey)
  if (!value) return null
  try {
    return JSON.parse(value) as Snapshot
  } catch {
    return null
  }
}

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

export async function api<T>(path: string, method = 'GET', body?: unknown, timeoutMs = 8000): Promise<T> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(path, {
      method, cache: 'no-store', signal: controller.signal,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!response.ok) {
      const result = await response.json().catch(() => null)
      throw new ApiError(result?.error ?? 'Сервер временно недоступен.', response.status)
    }
    return await response.json() as T
  } finally {
    clearTimeout(timeout)
  }
}
