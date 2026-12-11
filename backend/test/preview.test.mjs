import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appConfig } from '../dist/config.js'
import { databaseUrl, previewDatabaseName } from '../dist/database.js'

test('preview hanya menerima endpoint dan database Neon yang dikonfigurasi', () => {
  const host = 'ep-tukarslot-preview.us-east-1.aws.neon.tech'
  const name = 'tukarslot_preview'
  const direct = 'postgresql://' + host + '/' + name
  const pooled = direct.replace('preview.', 'preview-pooler.')
  const env = {
    APP_STAGE: 'preview',
    APP_ORIGIN: 'https://tukarslot-preview.example',
    PREVIEW_DATABASE_HOST: host,
    PREVIEW_DATABASE_NAME: name,
    DATABASE_URL: pooled,
  }
  assert.equal(previewDatabaseName(databaseUrl(direct, 'direct', true), env), name)
  assert.equal(new URL(appConfig(env).connectionString).searchParams.get('sslmode'), 'verify-full')
  assert.throws(() => appConfig({ ...env, DATABASE_URL: direct }), /pooled/)
  assert.throws(() => appConfig({ ...env, DATABASE_URL: pooled.replace(name, 'neondb') }), /tidak cocok/)
  assert.throws(() => appConfig({ ...env, DATABASE_URL: pooled + '?host=elsewhere.example' }), /tidak cocok/)
  assert.throws(() => appConfig({ ...env, PREVIEW_DATABASE_HOST: 'ep-another.us-east-1.aws.neon.tech' }), /tidak cocok/)
})
