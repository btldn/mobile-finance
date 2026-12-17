import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { Pool, type PoolClient } from 'pg'
import { NextRequest, NextResponse } from 'next/server'
import { initialBudget, type Budget, type Snapshot } from './budget'

const derive = promisify(scrypt)
const sessionDuration = 30 * 24 * 60 * 60
const cookieName = 'mobile_finance_session'
let pool: Pool | undefined

export function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing')
  return pool ??= new Pool({ connectionString: process.env.DATABASE_URL, max: 4, connectionTimeoutMillis: 4000 })
}

function appOrigin() {
  return new URL(process.env.APP_ORIGIN ?? 'http://localhost:3000').origin
}

export function sameOrigin(request: NextRequest) {
  return request.headers.get('origin') === appOrigin()
}

export function response(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function readJson(request: NextRequest, limit: number): Promise<unknown> {
  const reader = request.body?.getReader()
  if (!reader) throw new Error('Тело запроса пустое.')
  const decoder = new TextDecoder()
  const parts: string[] = []
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      throw new Error('Файл или запрос слишком большой.')
    }
    parts.push(decoder.decode(value, { stream: true }))
  }
  return JSON.parse(parts.join('') + decoder.decode())
}

function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

function requestToken(request: NextRequest) {
  const token = request.cookies.get(cookieName)?.value
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? tokenHash(token) : null
}

function setCookie(result: NextResponse, token: string, maxAge: number) {
  result.cookies.set(cookieName, token, {
    path: '/', httpOnly: true, sameSite: 'strict', secure: appOrigin().startsWith('https:'), maxAge,
  })
}

export async function authorized(request: NextRequest) {
  const hash = requestToken(request)
  if (!hash) return false
  const result = await db().query('SELECT 1 FROM mobile_finance.sessions WHERE token_hash = $1 AND expires_at > now()', [hash])
  return result.rowCount === 1
}

export async function login(password: string) {
  const localPassword = process.env.NODE_ENV === 'development' ? process.env.BUDGET_PASSWORD : undefined
  const stored = process.env.BUDGET_PASSWORD_HASH ?? ''
  if (!localPassword && !/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(stored)) throw new Error('BUDGET_PASSWORD_HASH is missing or invalid')
  const rate = await db().query<{ attempts: number }>(`
    INSERT INTO mobile_finance.login_limit (attempts, window_end) VALUES (1, now() + interval '1 minute')
    ON CONFLICT (id) DO UPDATE SET
      attempts = CASE WHEN login_limit.window_end <= now() THEN 1 ELSE LEAST(login_limit.attempts + 1, 11) END,
      window_end = CASE WHEN login_limit.window_end <= now() THEN now() + interval '1 minute' ELSE login_limit.window_end END
    RETURNING attempts
  `)
  if (rate.rows[0].attempts > 10) return response({ error: 'Слишком много попыток. Повтори через минуту.' }, 429)
  let passwordMatches: boolean
  if (localPassword) {
    passwordMatches = timingSafeEqual(createHash('sha256').update(password).digest(), createHash('sha256').update(localPassword).digest())
  } else {
    const [salt, expected] = stored.split(':')
    const derived = await derive(password, salt, 64) as Buffer
    passwordMatches = timingSafeEqual(derived, Buffer.from(expected, 'hex'))
  }
  if (!passwordMatches) return response({ error: 'Неверный пароль.' }, 401)

  const token = randomBytes(32).toString('base64url')
  await db().query('DELETE FROM mobile_finance.sessions WHERE expires_at <= now()')
  await db().query('INSERT INTO mobile_finance.sessions (token_hash, expires_at) VALUES ($1, now() + $2 * interval \'1 second\')',
    [tokenHash(token), sessionDuration])
  const result = response({ ok: true })
  setCookie(result, token, sessionDuration)
  return result
}

export async function logout(request: NextRequest) {
  const hash = requestToken(request)
  if (hash) await db().query('DELETE FROM mobile_finance.sessions WHERE token_hash = $1', [hash])
  const result = response({ ok: true })
  setCookie(result, '', 0)
  return result
}

type Row = { data: Budget; revision: number; updated_at: Date }

function fromRow(row: Row): Snapshot {
  return { budget: row.data, revision: row.revision, updatedAt: row.updated_at.toISOString() }
}

export async function getBudget(client: Pool | PoolClient = db()): Promise<Snapshot> {
  const result = await client.query<Row>('SELECT data, revision, updated_at FROM mobile_finance.budget WHERE id')
  const snapshot = result.rows.length ? fromRow(result.rows[0])
    : { budget: structuredClone(initialBudget), revision: 0, updatedAt: new Date().toISOString() }
  return withReceiptLinks(snapshot, client)
}

async function withReceiptLinks(snapshot: Snapshot, client: Pool | PoolClient) {
  const links = await client.query<{ operation_id: string }>('SELECT operation_id FROM mobile_finance.receipts')
  return { ...snapshot, receiptOperationIds: links.rows.map(({ operation_id }) => operation_id) }
}

export async function withBudgetTransaction<T>(work: (client: PoolClient) => Promise<T>) {
  const client = await db().connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(48047221)')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function putBudget(budget: Budget, revision: number, client: Pool | PoolClient = db()) {
  const result = revision === 0
    ? await client.query<Row>(`INSERT INTO mobile_finance.budget (data, revision) VALUES ($1, 1)
        ON CONFLICT (id) DO NOTHING RETURNING data, revision, updated_at`, [budget])
    : await client.query<Row>(`UPDATE mobile_finance.budget
        SET data = $1, revision = revision + 1, updated_at = now() WHERE id AND revision = $2
        RETURNING data, revision, updated_at`, [budget, revision])
  return result.rows.length ? withReceiptLinks(fromRow(result.rows[0]), client) : null
}
