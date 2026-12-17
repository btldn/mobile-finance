import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

test('worker serves a public shell offline and leaves budget API to the network', async () => {
  const scope = new EventTarget() as EventTarget & { location: URL }
  scope.location = new URL('https://budget.example/')
  const html = new Response('<html>Публичная оболочка</html>')
  runInNewContext(readFileSync('scripts/worker.js', 'utf8'), {
    self: scope,
    CACHE: 'test',
    SHELL: ['/', '/_next/static/app.js'],
    caches: { open: async () => ({ match: async (path: string) => path === '/' ? html : null }) },
    fetch: async () => { throw new Error('offline') },
    URL, Response,
  })
  const request = (path: string) => {
    let response: Promise<Response> | undefined
    scope.dispatchEvent(Object.assign(new Event('fetch'), {
      request: { url: `https://budget.example${path}`, method: 'GET', mode: 'navigate' },
      respondWith: (value: Promise<Response>) => { response = value },
    }))
    return response
  }
  assert.equal(await (await request('/'))?.text(), '<html>Публичная оболочка</html>')
  assert.equal(request('/api/budget'), undefined)
  assert.equal(request('/?_rsc=server-data'), undefined)
})
