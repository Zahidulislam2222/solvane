import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { ownerSql } from '../../tools/first-owner.mjs'

const file = (name: string) => readFileSync(`migrations/${name}`, 'utf8')
const [first, second] = ['0001_shop.sql', '0002_accounts.sql']
const fresh = () => {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(file(first!))
  return db
}

describe('from the first version of the shop to accounts', () => {
  it('keeps orders, stock and the emails that still wait', () => {
    const db = fresh()
    const order = (id: string, state: string) => {
      const columns = (db.prepare('PRAGMA table_info(orders)').all() as { name: string; type: string; notnull: number; dflt_value: string | null }[]).filter((c) => c.notnull && c.dflt_value === null)
      const value = (c: { name: string; type: string }) => ({ id, number: `SV-${id}`, attempt_id: id, state: 'new', currency: 'cad', taxes: '[]', mode: 'pickup', language: 'en' } as Record<string, string>)[c.name] ?? (c.type === 'INTEGER' ? 0 : `${c.name}-${id}`)
      db.prepare(`INSERT INTO orders (${columns.map((c) => c.name).join()}) VALUES (${columns.map(() => '?').join()})`).run(...columns.map(value))
      db.prepare("INSERT INTO order_line (order_id, line_no, product_id, choice, qty, unit_price) VALUES (?, 1, 'brant', 'brant-ink', 1, 1)").run(id)
      db.prepare("INSERT INTO order_line_part (order_id, line_no, sku_id) VALUES (?, 1, 'brant-ink')").run(id)
      for (const s of ['waiting', state]) if (s !== 'new') db.prepare('UPDATE orders SET state = ? WHERE id = ? AND state <> ?').run(s, id, s)
    }
    db.exec("INSERT INTO stock VALUES ('brant-ink', 5)")
    order('a', 'waiting'); order('b', 'paid'); order('c', 'paid')
    const job = db.prepare("INSERT INTO email_job (order_id, address, language, state, next_try_at, delete_after) VALUES (?, ?, 'en', ?, 0, 0)")
    job.run('a', 'a@example.com', 'held'); job.run('b', 'b@example.com', 'waiting'); job.run('c', null, 'sent')
    db.exec(file(second!))
    expect(db.prepare('SELECT id, state, email FROM orders ORDER BY id').all().map((r) => ({ ...r }))).toEqual([
      { id: 'a', state: 'waiting', email: 'a@example.com' }, { id: 'b', state: 'paid', email: 'b@example.com' }, { id: 'c', state: 'paid', email: null },
    ])
    expect(db.prepare('SELECT dedupe, state, address FROM mail ORDER BY dedupe').all().map((r) => ({ ...r }))).toEqual([
      { dedupe: 'paid:b', state: 'waiting', address: 'b@example.com' }, { dedupe: 'paid:c', state: 'sent', address: null },
    ])
    expect({ ...db.prepare('SELECT * FROM stock').get() }).toEqual({ sku_id: 'brant-ink', available: 2 })
  })
})

describe('the first owner', () => {
  it('a stranger who signed up with this address before keeps nothing that opens it', () => {
    const db = fresh()
    db.exec(file(second!))
    db.exec(`INSERT INTO account (id, email, name, role, language, salt, password_hash, totp_secret, totp_on, created_at, seen_at) VALUES ('s', 'boss@example.com', 'Eve', 'customer', 'en', 'x', 'secret', 'key', 1, 1, 1);
      INSERT INTO session VALUES ('cookie', 's', 'Chrome', 1, 1, 9e15); INSERT INTO recovery_code VALUES ('s', 'code');
      INSERT INTO ticket VALUES ('old', 's', 'reset', NULL, 9e15); INSERT INTO mail (dedupe, kind, address, language, account_id, state, next_try_at, created_at) VALUES ('m', 'email', 'eve@example.com', 'en', 's', 'waiting', 0, 0);`)
    const sql = ownerSql({ email: 'Boss@example.com', name: "Olive O'Hara", token: 'a'.repeat(64) })
    // Twice: the way back in for an owner who lost everything is the same command.
    for (let i = 0; i < 2; i++) db.exec(sql.replaceAll(/'[0-9a-f-]{36}'/g, `'id${i}'`))
    expect({ ...db.prepare('SELECT id, name, role, active, password_hash, totp_secret, totp_on FROM account').get() }).toEqual({ id: 's', name: "Olive O'Hara", role: 'owner', active: 1, password_hash: null, totp_secret: null, totp_on: 0 })
    const all = (t: string) => db.prepare(`SELECT * FROM ${t}`).all()
    expect([all('session'), all('recovery_code'), all('mail')]).toEqual([[], [], []])
    expect(all('ticket')).toMatchObject([{ account_id: 's', kind: 'invite' }])
  })
})
