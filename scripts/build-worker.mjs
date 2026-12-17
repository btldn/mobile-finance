import { readdir, readFile, writeFile } from 'node:fs/promises'
import { relative, resolve, sep } from 'node:path'

const version = (await readFile('.next/BUILD_ID', 'utf8')).trim()
const staticDir = resolve('.next/static')
const chunks = (await readdir(staticDir, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && !entry.name.endsWith('.map'))
  .map((entry) => '/_next/static/' + relative(staticDir, resolve(entry.parentPath, entry.name))
    .split(sep).map(encodeURIComponent).join('/'))
  .sort()
const shell = [
  '/', '/manifest.webmanifest', '/icons/budget-180.png', '/icons/budget-192.png',
  '/icons/budget-512.png', '/icons/maskable-512.png', ...chunks,
]
const source = await readFile(new URL('./worker.js', import.meta.url), 'utf8')
await writeFile('public/sw.js',
  `const CACHE = ${JSON.stringify('mobile-finance-shell-' + version)};\nconst SHELL = ${JSON.stringify(shell)};\n${source}`)
