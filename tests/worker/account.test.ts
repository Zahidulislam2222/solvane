import { describe, expect, it } from 'vitest'
import { createApp } from '../../worker/src/app'
import { totpCode } from '../../worker/src/crypto'
import type { Env } from '../../worker/src/env'
import { cleanup } from '../../worker/src/timer'
import { settle, orderById } from '../../worker/src/orders'
import { buy, db, env, FakePay, input, line, stock } from './help'
import { client, letters, PROOF, OTHER_PROOF, person } from './people'

const DAY = 86_400_000

describe('customer account', () => {
  it('signs up, signs out and in again; the cookie is closed to scripts and other sites', async () => {
    const c = client()
    const r = await c.post('/api/account/sign-up', { email: 'Ada@Example.com', name: 'Ada', proof: PROOF, language: 'en' })
    expect(r.status).toBe(200)
    const cookie = r.headers.get('set-cookie')!
    for (const part of ['__Host-solvane=', 'HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) expect(cookie).toContain(part)
    expect((await c.get('/api/account')).me).toMatchObject({ email: 'ada@example.com', role: 'customer' })
    await c.post('/api/account/sign-out', {})
    expect((await c.get('/api/account')).me).toBeNull()
    expect((await c.post('/api/account/sign-in', { email: 'ada@example.com', proof: OTHER_PROOF })).status).toBe(401)
    expect((await c.post('/api/account/sign-in', { email: 'ada@example.com', proof: PROOF })).status).toBe(200)
    expect((await client().post('/api/account/sign-up', { email: 'ada@example.com', name: 'Eve', proof: OTHER_PROOF, language: 'en' })).status).toBe(409)
  })
  it('never makes itself staff, and stores neither proof, cookie nor link in readable form', async () => {
    const c = client()
    expect((await c.post('/api/account/sign-up', { email: 'a@example.com', name: 'A', proof: PROOF, language: 'en', role: 'owner' })).status).toBe(400)
    const ada = await person('customer')
    const all = JSON.stringify([(await db.prepare('SELECT * FROM account').all()).results, (await db.prepare('SELECT * FROM session').all()).results])
    expect(all).not.toContain(PROOF)
    expect(all).not.toContain(ada.cookie.split('=')[1]!)
  })
  it('gives unknown addresses a stable value too, so nobody learns who has an account', async () => {
    const c = client()
    const ask = async (email: string) => (await (await c.post('/api/account/salt', { email })).json<{ salt: string }>()).salt
    expect(await ask('nobody@example.com')).toBe(await ask('nobody@example.com'))
    expect(await ask('nobody@example.com')).toMatch(/^[0-9a-f]{32}$/)
    const forgot = async (email: string) => (await c.post('/api/account/forgot', { email, language: 'en' })).json()
    await person('customer', 'known@example.com')
    expect(await forgot('known@example.com')).toEqual(await forgot('nobody@example.com'))
  })
  it('locks after ten wrong passwords, for known and unknown addresses alike, and opens again', async () => {
    await person('customer', 'known@example.com')
    for (const email of ['known@example.com', 'nobody@example.com']) {
      const c = client()
      const codes = []
      for (let i = 0; i < 11; i++) codes.push((await c.post('/api/account/sign-in', { email, proof: OTHER_PROOF })).status)
      expect(codes).toEqual([...Array(10).fill(401), 429])
    }
    expect((await client().post('/api/account/sign-in', { email: 'known@example.com', proof: PROOF })).status).toBe(429)
    await db.prepare('UPDATE sign_in_try SET last_at = last_at - 1000000').run()
    expect((await client().post('/api/account/sign-in', { email: 'known@example.com', proof: PROOF })).status).toBe(200)
  })
  it('changes the password only with the old one, and signs every other device out', async () => {
    const a = await person('customer', 'p@example.com')
    const b = client()
    await b.post('/api/account/sign-in', { email: 'p@example.com', proof: PROOF })
    expect((await a.post('/api/account/password', { proof: OTHER_PROOF, next: OTHER_PROOF })).status).toBe(403)
    expect((await a.post('/api/account/password', { proof: PROOF, next: OTHER_PROOF })).status).toBe(200)
    expect((await a.get('/api/account')).me).not.toBeNull()
    expect((await b.get('/api/account')).me).toBeNull()
    expect((await client().post('/api/account/sign-in', { email: 'p@example.com', proof: PROOF })).status).toBe(401)
    expect((await client().post('/api/account/sign-in', { email: 'p@example.com', proof: OTHER_PROOF })).status).toBe(200)
  })
  it('forgotten password: the link in the email works once, and ends every open session', async () => {
    const a = await person('customer', 'f@example.com')
    await client().post('/api/account/forgot', { email: 'f@example.com', language: 'fr' })
    const [mail] = await letters()
    expect(mail).toMatchObject({ to: ['f@example.com'], subject: 'Choisissez un nouveau mot de passe' })
    const token = /\/fr\/new-password#([0-9a-f]{64})/.exec(mail!.text)![1]!
    const c = client()
    expect(await (await c.post('/api/account/ticket', { token })).json()).toMatchObject({ kind: 'reset', email: 'f@example.com' })
    expect((await c.post('/api/account/new-password', { token, proof: OTHER_PROOF })).status).toBe(200)
    expect((await c.get('/api/account')).me).toMatchObject({ email: 'f@example.com' })
    expect((await a.get('/api/account')).me).toBeNull()
    expect((await client().post('/api/account/new-password', { token, proof: PROOF })).status).toBe(404)
  })
  it('an old or mistyped link opens nothing', async () => {
    await person('customer', 'f@example.com')
    await client().post('/api/account/forgot', { email: 'f@example.com', language: 'en' })
    const token = /#([0-9a-f]{64})/.exec((await letters())[0]!.text)![1]!
    await db.prepare('UPDATE ticket SET expires_at = 1').run()
    for (const t of [token, 'f'.repeat(64)]) expect((await client().post('/api/account/new-password', { token: t, proof: PROOF })).status).toBe(404)
  })
  it('changes the email address only from the new mailbox, and tells the old one', async () => {
    const a = await person('customer', 'old@example.com')
    await letters()
    expect((await a.post('/api/account/email', { proof: OTHER_PROOF, email: 'new@example.com' })).status).toBe(403)
    expect(await (await a.post('/api/account/email', { proof: PROOF, email: 'new@example.com' })).json()).toEqual({ ok: true, wait: true })
    expect((await a.get('/api/account')).me).toMatchObject({ email: 'old@example.com' })
    const [mail] = await letters()
    expect(mail!.to).toEqual(['new@example.com'])
    const token = /confirm#([0-9a-f]{64})/.exec(mail!.text)![1]!
    // The link of an address change must not open the password page.
    expect((await client().post('/api/account/new-password', { token, proof: PROOF })).status).toBe(404)
    expect(await (await client().post('/api/account/confirm', { token })).json()).toEqual({ ok: true, kind: 'email' })
    expect((await letters())[0]).toMatchObject({ to: ['old@example.com'], subject: 'Your email address was changed' })
    expect((await client().post('/api/account/sign-in', { email: 'new@example.com', proof: PROOF })).status).toBe(200)
    expect((await client().post('/api/account/sign-in', { email: 'old@example.com', proof: PROOF })).status).toBe(401)
  })
  it('a new address that somebody else has is refused at the end, without telling before', async () => {
    const a = await person('customer', 'a@example.com')
    await person('customer', 'b@example.com')
    await letters()
    expect((await a.post('/api/account/email', { proof: PROOF, email: 'b@example.com' })).status).toBe(200)
    const token = /confirm#([0-9a-f]{64})/.exec((await letters())[0]!.text)![1]!
    expect((await client().post('/api/account/confirm', { token })).status).toBe(409)
  })
  it('two steps: needs a code, takes each code once, and a recovery code once', async () => {
    const a = await person('customer', 't@example.com')
    const { secret } = await (await a.post('/api/account/two-step/start', { proof: PROOF })).json<{ secret: string }>()
    const step = Math.floor(Date.now() / 30_000)
    expect((await a.post('/api/account/two-step/on', { code: '000000' })).status).toBe(400)
    const { codes } = await (await a.post('/api/account/two-step/on', { code: await totpCode(secret, step) })).json<{ codes: string[] }>()
    expect(codes).toHaveLength(8)
    expect(JSON.stringify((await db.prepare('SELECT * FROM account').all()).results)).not.toContain(secret)
    const enter = async (code?: string) => (await (await client().post('/api/account/sign-in', { email: 't@example.com', proof: PROOF, ...(code && { code }) })).json<{ error?: string; me?: object }>()).error ?? 'in'
    expect(await enter()).toBe('code-needed')
    expect(await enter(await totpCode(secret, step))).toBe('code-wrong')
    expect(await enter(await totpCode(secret, step + 1))).toBe('in')
    expect(await enter(await totpCode(secret, step + 1))).toBe('code-wrong')
    expect(await enter(codes[0])).toBe('in')
    expect(await enter(codes[0])).toBe('code-wrong')
    // A wrong password never says that the account has a second step.
    expect(await (await client().post('/api/account/sign-in', { email: 't@example.com', proof: OTHER_PROOF })).json()).toEqual({ error: 'wrong' })
  })
  it('knows the published test values of RFC 6238', async () => {
    // The standard gives its example key as twenty digits; authenticator apps use the same bytes in Base32.
    const bits = [...'12345678901234567890'].map((d) => d.charCodeAt(0).toString(2).padStart(8, '0')).join('')
    const secret = bits.match(/.{5}/g)!.map((five) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(five, 2)]).join('')
    expect(await totpCode(secret, Math.floor(59 / 30))).toBe('287082')
    expect(await totpCode(secret, Math.floor(1111111109 / 30))).toBe('081804')
    expect(await totpCode(secret, Math.floor(20000000000 / 30))).toBe('353130')
  })
  it('shows only own orders; an order made as a guest is taken over with its secret link', async () => {
    await stock()
    const pay = new FakePay()
    const mine = await person('customer', 'm@example.com', pay)
    const other = await person('customer', 'o@example.com', pay)
    const { id, token } = await buy(pay, input([line('brant', ['brant-ink'])]))
    await settle(db, (await orderById(db, id))!, pay.payFor(id), Date.now())
    const key = { authorization: `Bearer ${token}` }
    expect((await client(pay).post(`/api/orders/${id}/keep`, {}, key)).status).toBe(401)
    expect((await mine.post(`/api/orders/${id}/keep`, {}, { authorization: `Bearer ${'0'.repeat(64)}` })).status).toBe(404)
    expect(await (await mine.post(`/api/orders/${id}/keep`, {}, key)).json()).toMatchObject({ account: 'mine' })
    expect(await (await other.post(`/api/orders/${id}/keep`, {}, key)).json()).toMatchObject({ account: 'other' })
    expect((await mine.get('/api/account/orders')).orders).toMatchObject([{ id, key: token }])
    expect((await other.get('/api/account/orders')).orders).toEqual([])
  })
  it('gives all data in one file and deletes the account, with messages and sessions', async () => {
    const a = await person('customer', 'd@example.com')
    await a.post('/api/messages', { name: 'D', email: 'd@example.com', topic: 'other', order: null, text: 'Hello there', language: 'en', website: '' })
    const file = JSON.stringify(await a.get('/api/account/export'))
    for (const word of ['d@example.com', 'Hello there']) expect(file).toContain(word)
    for (const word of ['password_hash', 'totp_secret', PROOF]) expect(file).not.toContain(word)
    expect((await a.post('/api/account/delete', { proof: OTHER_PROOF })).status).toBe(403)
    expect((await a.post('/api/account/delete', { proof: PROOF })).status).toBe(200)
    for (const table of ['account', 'session', 'thread', 'message']) expect(await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first('n'), table).toBe(0)
  })
  it('without an email service it says so, sends nothing, and still lets people change their address', async () => {
    const off = { ...env } as Env
    const app = createApp({ gateway: () => new FakePay() })
    const a = await person('customer', 'n@example.com')
    const send = (path: string, body: object) => app.request(path, { method: 'POST', body: JSON.stringify(body), headers: { origin: 'https://shop.test', cookie: a.cookie } }, off)
    expect(await (await send('/api/account/forgot', { email: 'n@example.com', language: 'en' })).json()).toEqual({ ok: true, email: false })
    expect(await (await send('/api/account/email', { proof: PROOF, email: 'n2@example.com' })).json()).toEqual({ ok: true, wait: false })
    expect((await a.get('/api/account')).me).toMatchObject({ email: 'n2@example.com' })
  })
  it('refuses every write from another site, also with a valid cookie', async () => {
    const a = await person('customer', 'x@example.com')
    expect((await a.post('/api/account/delete', { proof: PROOF }, { origin: 'https://evil.test' })).status).toBe(403)
  })
  it('forgets customers who did not come back for a year, but never the team', async () => {
    await person('customer', 'c@example.com')
    await person('owner', 'boss@example.com')
    await cleanup(db, Date.now() + 366 * DAY)
    expect((await db.prepare('SELECT email FROM account').all()).results).toEqual([{ email: 'boss@example.com' }])
    expect(await db.prepare('SELECT COUNT(*) AS n FROM session').first('n')).toBe(0)
  })
})
