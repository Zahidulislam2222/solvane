import { messageOf } from './orders'

/** Fails on purpose when the statement before it changed nothing. A failed statement undoes the whole batch. */
const guard = (db: D1Database) => db.prepare("SELECT json(CASE WHEN changes() = 0 THEN 'nothing changed' ELSE '1' END)")
/** One transaction: the change and everything that belongs to it, or nothing at all. False when the change found nothing to change. */
export async function step(db: D1Database, change: D1PreparedStatement, rest: D1PreparedStatement[]) {
  try {
    await db.batch([change, guard(db), ...rest])
    return true
  } catch (error) {
    if (/malformed JSON/i.test(messageOf(error))) return false
    throw error
  }
}
