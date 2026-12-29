import { act } from './auth'
import { sha256, threadToken } from './crypto'
import type { Env } from './env'
import { mail } from './mail'

export type ThreadRow = { id: string; account_id: string | null; name: string; email: string; language: 'en' | 'fr'; topic: string; order_number: string | null; state: 'open' | 'answered' | 'closed'; created_at: number; changed_at: number }
export type MessageRow = { id: number; from_team: 0 | 1; who: string; text: string; created_at: number }
export const TOPICS = ['order', 'product', 'return', 'other'] as const

export const messagesOf = async (db: D1Database, id: string) =>
  (await db.prepare('SELECT id, from_team, who, text, created_at FROM message WHERE thread_id = ? ORDER BY id').bind(id).all<MessageRow>()).results
export const threadById = (db: D1Database, id: string) => db.prepare('SELECT * FROM thread WHERE id = ?').bind(id).first<ThreadRow>()
/** The secret of the link is calculated again, never stored. Compared as fingerprints, so the time tells nothing. */
export async function threadByKey(env: Env, id: string, key: string) {
  const right = await threadToken(env.ORDER_TOKEN_SECRET, id)
  return await sha256(key) === await sha256(right) ? threadById(env.DB, id) : null
}

export type NewThread = { name: string; email: string; language: 'en' | 'fr'; topic: string; order: string | null; text: string; account: string | null }
export async function openThread(env: Env, t: NewThread, now: number) {
  const id = crypto.randomUUID()
  await env.DB.batch([
    env.DB.prepare("INSERT INTO thread (id, account_id, name, email, language, topic, order_number, state, created_at, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)")
      .bind(id, t.account, t.name, t.email, t.language, t.topic, t.order, now, now),
    env.DB.prepare('INSERT INTO message (thread_id, from_team, who, text, created_at) VALUES (?, 0, ?, ?, ?)').bind(id, t.name, t.text, now),
    // At most one "we got it" for each address and hour: the form must not become a way to flood a stranger's mailbox.
    mail(env.DB, { kind: 'gotMessage', to: t.email, language: t.language, data: { thread: id }, dedupe: `got:${await sha256(t.email)}:${Math.floor(now / 3_600_000)}` }, now),
  ])
  return { id, key: await threadToken(env.ORDER_TOKEN_SECRET, id) }
}
export async function answer(db: D1Database, t: ThreadRow, text: string, from: { team: boolean; who: string }, now: number) {
  await db.batch([
    db.prepare('INSERT INTO message (thread_id, from_team, who, text, created_at) VALUES (?, ?, ?, ?, ?)').bind(t.id, from.team ? 1 : 0, from.who, text, now),
    db.prepare('UPDATE thread SET state = ?, changed_at = ? WHERE id = ?').bind(from.team ? 'answered' : 'open', now, t.id),
    ...(from.team ? [mail(db, { kind: 'message', to: t.email, language: t.language, data: { thread: t.id } }, now), act(db, from.who, 'message-answered', t.id, '', now)] : []),
  ])
}
