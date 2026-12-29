import { useShop } from '../../lib/shop'
import type { Filters } from './filters'

/** Light comes first: it is what a goggle buyer in fog has to get right. */
export function FilterBar({ filters, onChange, count }: { filters: Filters; onChange: (f: Filters) => void; count: number }) {
  const { words } = useShop()
  const t = words.filter
  const choose = (key: 'light' | 'type' | 'width', label: string, any: string, options: [string, string][]) => (
    <div className="filter"><label htmlFor={`filter-${key}`}>{label}</label>
      <select id={`filter-${key}`} value={filters[key]} onChange={(e) => onChange({ ...filters, [key]: e.target.value } as Filters)}>
        <option value="">{any}</option>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </div>
  )
  return (
    <form className="filters" aria-label={t.title} onSubmit={(e) => e.preventDefault()}>
      {choose('light', t.light, t.lightAny, [['bright', t.bright], ['mixed', t.mixed], ['flat', t.flat]])}
      {choose('type', t.type, t.typeAny, [['sunglasses', t.sunglasses], ['goggles', t.goggles]])}
      {choose('width', t.width, t.widthAny, [['narrow', t.narrow], ['medium', t.medium], ['wide', t.wide]])}
      <label className="tick"><input type="checkbox" checked={filters.glasses} onChange={(e) => onChange({ ...filters, glasses: e.target.checked })} />{t.glasses}</label>
      <p className="filter-count" role="status">{t.count(count)}</p>
    </form>
  )
}
