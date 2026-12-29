// design/tokens.json -> app/ui/tokens.css. The build runs it, so a value lives in one place only.
import { readFileSync, writeFileSync } from 'node:fs'
const tokens = JSON.parse(readFileSync('design/tokens.json', 'utf8'))
const lines = Object.entries(tokens).flatMap(([group, values]) =>
  Object.entries(values).map(([name, value]) => `  --${group}-${name}: ${typeof value === 'number' ? `${value}ms` : value};`))
writeFileSync('app/ui/tokens.css', `/* Made by tools/tokens.mjs from design/tokens.json. Do not edit. */\n:root {\n${lines.join('\n')}\n}\n`)
