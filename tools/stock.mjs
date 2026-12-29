// First stock numbers from catalogue/stock.json. A number that is already in the database is never changed.
//   node tools/stock.mjs          writes the SQL to .local/stock.sql
//   node tools/stock.mjs --check <file.json>   compares the catalogue with rows read from a database
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const stock = JSON.parse(readFileSync(new URL('../catalogue/stock.json', import.meta.url), 'utf8'))
export function stockSql() {
  mkdirSync('.local', { recursive: true })
  return Object.entries(stock).map(([sku, count]) => {
    if (!/^[a-z-]+$/.test(sku) || !Number.isInteger(count) || count < 0) throw new Error(`Bad stock line: ${sku}`)
    return `INSERT OR IGNORE INTO stock (sku_id, available) VALUES ('${sku}', ${count});`
  }).join('\n') + '\n'
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--check') {
    const rows = JSON.parse(readFileSync(process.argv[3], 'utf8')).flatMap((r) => r.results ?? []).map((r) => r.sku_id)
    const missing = Object.keys(stock).filter((s) => !rows.includes(s))
    const unknown = rows.filter((s) => !(s in stock))
    console.log(missing.length || unknown.length ? { missing, unknown } : `stock table matches the catalogue: ${rows.length} parts`)
    process.exit(missing.length ? 1 : 0)
  }
  writeFileSync('.local/stock.sql', stockSql())
}
