import { createApp } from '../../worker/src/app'
import { hashProof, saltFor, type Role } from '../../worker/src/auth'
import type { Env } from '../../worker/src/env'
import { sendMail } from '../../worker/src/mail'
import { db, env, FakePay } from './help'

export const PROOF = 'a1'.repeat(32)
export const OTHER_PROOF = 'b2'.repeat(32)
const ready = { ...env, RESEND_API_KEY: 'fake', MAIL_FROM: 'orders@example.com' } as Env

/** One browser: keeps its cookie and sends the shop's own origin. */
export function client(pay = new FakePay(), more: Partial<Env> = {}) {
  const app = createApp({ gateway: () => pay, postman: async () => undefined })
  const me = { cookie: '',
    async send(path: string, init: RequestInit = {}) {
      const r = await app.request(path, { ...init, headers: { origin: 'https://shop.test', cookie: me.cookie, ...init.headers as Record<string, string> } }, { ...ready, ...more })
      const set = r.headers.get('set-cookie')
      if (set) me.cookie = set.split(';')[0]!
      return r
    },
    post: (path: string, body: unknown, headers: Record<string, string> = {}) => me.send(path, { method: 'POST', body: JSON.stringify(body), headers }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests look at many different answers
    get: async (path: string): Promise<any> => (await me.send(path)).json(),
  }
  return me
}
export async function person(role: Role, email = `${role}@example.com`, pay = new FakePay()) {
  const id = crypto.randomUUID()
  await db.prepare("INSERT INTO account (id, email, name, role, language, salt, password_hash, email_confirmed_at, created_at, seen_at) VALUES (?, ?, ?, ?, 'en', ?, ?, ?, ?, ?)")
    .bind(id, email, role === 'customer' ? 'Cleo Customer' : role === 'staff' ? 'Sam Staff' : 'Olive Owner', role, await saltFor(env, email), await hashProof(env, id, PROOF), Date.now(), Date.now(), Date.now()).run()
  const c = client(pay)
  const r = await c.post('/api/account/sign-in', { email, proof: PROOF })
  if (r.status !== 200) throw new Error(`sign-in ${r.status}`)
  return Object.assign(c, { id })
}
type Letter = { to: string[]; subject: string; text: string }
/** Sends what is waiting and returns it. */
export async function letters(now = Date.now() + 1000): Promise<Letter[]> {
  const got: Letter[] = []
  await sendMail(ready, now, (async (_: unknown, init: RequestInit) => { got.push(JSON.parse(String(init.body)) as Letter); return new Response('{}') }) as unknown as typeof fetch)
  return got
}
