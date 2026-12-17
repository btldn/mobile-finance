import { loadEnvFile } from 'node:process'
import { defineConfig, env } from 'prisma/config'

for (const file of ['.env.local', '.env']) {
  try {
    loadEnvFile(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

const database = new URL(env('DATABASE_URL'))
database.searchParams.set('schema', 'mobile_finance')

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: database.href },
})
