import { useState } from 'react'
import type { Sales } from './context'
import { cash } from './kit'

const [W, H, LEFT, BOTTOM, TOP] = [720, 220, 58, 26, 12]
/** Round steps for the scale: 1, 2 or 5 times a power of ten dollars. */
function stepFor(top: number) {
  const raw = Math.max(top, 10_000) / 4
  const base = 10 ** Math.floor(Math.log10(raw))
  return [1, 2, 5, 10].map((m) => m * base).find((s) => s >= raw)!
}
const short = (day: string) => new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`))

/** Sales per day, one bar each. The same numbers stand in a table below for everyone who cannot use the picture. */
export function SalesChart({ days }: { days: Sales['days'] }) {
  const [at, setAt] = useState<number | null>(null)
  const top = Math.max(...days.map((d) => d.total), 0)
  const step = stepFor(top)
  const high = Math.max(step, Math.ceil(top / step) * step)
  const slot = (W - LEFT) / days.length
  const bar = Math.min(18, slot - 4)
  const y = (n: number) => TOP + (H - TOP - BOTTOM) * (1 - n / high)
  const marks = Array.from({ length: Math.round(high / step) + 1 }, (_, i) => i * step)
  const shown = at === null ? null : days[at]!
  return (
    <figure className="chart">
      <figcaption>Sales per day, last 30 days, tax included, refunds taken off</figcaption>
      <div className="chart-box" onPointerLeave={() => setAt(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Sales per day. Best day ${cash(top)}. All numbers are in the table below.`}>
          {marks.map((m) => <g key={m}><line x1={LEFT} x2={W} y1={y(m)} y2={y(m)} className={m ? 'grid' : 'axis'} /><text x={LEFT - 8} y={y(m) + 4} textAnchor="end">${(m / 100).toLocaleString('en-CA')}</text></g>)}
          {days.map((d, i) => {
            const x = LEFT + i * slot + (slot - bar) / 2
            const [t, b] = [y(Math.max(0, d.total)), y(0)]
            const r = Math.min(4, b - t)
            return (
              <g key={d.day} onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}>
                <rect x={LEFT + i * slot} y={TOP} width={slot} height={H - TOP - BOTTOM} fill="transparent" />
                {d.total > 0 && <path className={at === i ? 'bar is-on' : 'bar'} d={`M${x} ${b}V${t + r}Q${x} ${t} ${x + r} ${t}H${x + bar - r}Q${x + bar} ${t} ${x + bar} ${t + r}V${b}Z`} />}
                {i % 7 === 2 && <text x={LEFT + i * slot + slot / 2} y={H - 6} textAnchor="middle">{short(d.day)}</text>}
              </g>
            )
          })}
        </svg>
        {shown && <p className="chart-tip" style={{ left: `${(LEFT + (at! + 0.5) * slot) / W * 100}%` }} data-side={at! > days.length / 2 ? 'left' : 'right'}><strong>{cash(shown.total)}</strong><br />{short(shown.day)}, {shown.orders} {shown.orders === 1 ? 'order' : 'orders'}</p>}
      </div>
      <details><summary>Show as a table</summary>
        <div className="table"><table><thead><tr><th>Day</th><th className="num">Orders</th><th className="num">Sales</th></tr></thead>
          <tbody>{[...days].reverse().map((d) => <tr key={d.day}><td>{d.day}</td><td className="num">{d.orders}</td><td className="num">{cash(d.total)}</td></tr>)}</tbody></table></div>
      </details>
    </figure>
  )
}
export function SalesNumbers({ sales: s }: { sales: Sales }) {
  return (
    <dl className="numbers">
      <div><dt>Sales in 30 days, before refunds</dt><dd>{cash(s.total)}</dd></div><div><dt>Orders</dt><dd>{s.orders}</dd></div>
      <div><dt>Average order</dt><dd>{s.orders ? cash(Math.round(s.total / s.orders)) : 'none yet'}</dd></div><div><dt>Refunded</dt><dd>{cash(s.refunded)}</dd></div>
    </dl>
  )
}
