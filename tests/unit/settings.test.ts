import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

type Part = { ratelimits: { name: string; namespace_id: string; simple: { limit: number } }[] }

it('test and live site have every limit of the local one, each with its own counter', () => {
  // The file has comments on lines of their own.
  const file = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, '')) as Part & { env: { test: Part; live: Part } }
  const sizes = (p: Part) => p.ratelimits.map((l) => [l.name, l.simple.limit])
  expect(sizes(file.env.test)).toEqual(sizes(file))
  expect(sizes(file.env.live)).toEqual(sizes(file))
  const ids = [file, file.env.test, file.env.live].flatMap((p) => p.ratelimits.map((l) => l.namespace_id))
  expect(new Set(ids).size).toBe(ids.length)
})
