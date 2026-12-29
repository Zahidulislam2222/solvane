import { useState } from 'react'
import { useNavigate } from 'react-router'
import { NAMES } from '../../content/names'
import shop from '../../config/shop.json'
import { LENSES, type LensId } from '../../shared/catalogue'
import type { OwnProduct } from '../../shared/live'
import { ApiError, ask } from '../lib/api'
import { applyLive } from '../lib/live'
import { Field, Sure, TextField, useAction } from '../ui/form'
import { cents, dollars, Problem, team } from './kit'
import { shrink } from './shrink'

type Colour = { sku: string; en: string; fr: string; lens: LensId; colour: string; photos: string[]; stock: string; old: boolean }
const slug = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 18)
const EMPTY = { name: '', kind: '', line: '', about: '' }
const SIZES = { frameWidth: ['Total frame width', 90, 220], lensWidth: ['Lens width', 20, 200], lensHeight: ['Lens height', 20, 130], bridge: ['Bridge (0 for goggles)', 0, 40], temple: ['Side arm (0 for goggles)', 0, 170] } as const
type SizeKey = keyof typeof SIZES
const USES = { everyday: 'Every day', driving: 'Driving', snow: 'Snow' } as const
const newColour = (): Colour => ({ sku: '', en: '', fr: '', lens: Object.keys(LENSES)[0] as LensId, colour: '#1b2b3c', photos: [], stock: '0', old: false })

/** A product with photos and without a 3D model. Everything a customer sees is asked for in both languages. */
export function OwnForm({ first }: { first: OwnProduct | null }) {
  const navigate = useNavigate()
  const [type, setType] = useState(first?.type ?? 'sunglasses')
  const [shown, setShown] = useState(first?.shown ?? true)
  const [over, setOver] = useState(first?.overGlasses ?? false)
  const [uses, setUses] = useState<string[]>(first?.uses ?? ['everyday'])
  const [price, setPrice] = useState(first ? dollars(first.price) : '')
  const [names, setNames] = useState(first?.names ?? { en: EMPTY, fr: EMPTY })
  const [size, setSize] = useState<Record<SizeKey, string>>(first ? Object.fromEntries(Object.entries(first.size).map(([k, v]) => [k, String(v)])) as Record<SizeKey, string> : { frameWidth: '', lensWidth: '', lensHeight: '', bridge: '', temple: '' })
  const [colours, setColours] = useState<Colour[]>(first ? first.choices.map((c) => ({ sku: c.sku, en: c.name.en, fr: c.name.fr, lens: c.lens, colour: c.colour, photos: c.photos, stock: '0', old: true })) : [newColour()])
  const [checked, setChecked] = useState(false)
  const [saved, setSaved] = useState(false)
  const [sure, setSure] = useState(false)
  const [uploading, setUploading] = useState(0)
  const { busy, error, setError, run } = useAction()
  const set = (i: number, change: Partial<Colour>) => { setSaved(false); setColours((all) => all.map((c, j) => (j === i ? { ...c, ...change } : c))) }

  const need = (ok: boolean, text = 'This is needed.') => (checked && !ok ? text : null)
  const okSize = (k: SizeKey) => { const [, low, high] = SIZES[k]; const n = Number(size[k]); return /^\d+$/.test(size[k].trim()) && n >= low && n <= high }
  const amount = cents(price)
  const okNames = (['en', 'fr'] as const).every((l) => Object.values(names[l]).every((x) => x.trim()))
  const okColour = (c: Colour) => Boolean(c.en.trim() && c.fr.trim() && c.photos.length && /^\d{1,4}$/.test(c.stock))
  const twice = new Set(colours.map((c) => slug(c.en))).size !== colours.length
  const ok = okNames && amount !== null && amount >= 100 && uses.length > 0 && (Object.keys(SIZES) as SizeKey[]).every(okSize) && colours.every(okColour) && !twice

  const add = async (i: number, files: FileList | null) => {
    if (!files?.length) return
    setError(null)
    setUploading((n) => n + 1)
    try {
      for (const file of [...files].slice(0, 6 - colours[i]!.photos.length)) {
        const id = crypto.randomUUID()
        for (const { width, blob } of await shrink(file)) await ask(`/team/photos/${id}/${width}`, { method: 'POST', body: blob, wait: 60_000 })
        setColours((all) => all.map((c, j) => (j === i ? { ...c, photos: [...c.photos, id] } : c)))
      }
    } catch (e) { setError(e instanceof ApiError ? e.code : 'photo') } finally { setUploading((n) => n - 1) }
  }
  const submit = () => run(async () => {
    const id = first?.id ?? `x-${slug(names.en.name)}`
    const product: OwnProduct = {
      id, type, shown, price: amount!, overGlasses: over, uses: uses as OwnProduct['uses'],
      names: { en: trim(names.en), fr: trim(names.fr) }, size: Object.fromEntries(Object.entries(size).map(([k, v]) => [k, Number(v)])) as OwnProduct['size'],
      choices: colours.map((c) => ({ sku: c.sku || `${id}-${slug(c.en)}`, name: { en: c.en.trim(), fr: c.fr.trim() }, lens: c.lens, colour: c.colour, photos: c.photos })),
    }
    await team('/products', { product, isNew: !first, stock: Object.fromEntries(product.choices.map((c, i) => [c.sku, colours[i]!.old ? 0 : Number(colours[i]!.stock)])) })
    applyLive(await team('/shop'))
    if (first) { setColours((all) => all.map((c, i) => ({ ...c, sku: product.choices[i]!.sku, old: true }))); setSaved(true) } else await navigate('/staff/products')
  })
  return (
    <form className="stack own-form" noValidate onSubmit={(e) => {
      e.preventDefault()
      setChecked(true)
      if (ok) void submit()
      else requestAnimationFrame(() => document.querySelector<HTMLElement>('.own-form [aria-invalid="true"], .own-form .problem')?.scrollIntoView({ block: 'center' }))
    }}>
      <label className="tick"><input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} />Hangs on the wall</label>
      <div className="grid-3">
        <div className="field"><label htmlFor="own-type">Type</label><select id="own-type" value={type} onChange={(e) => setType(e.target.value as 'sunglasses')}><option value="sunglasses">Sunglasses</option><option value="goggles">Snow goggles</option></select></div>
        <Field id="own-price" label="Price in dollars, before tax" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} problem={need(amount !== null && amount >= 100, 'Type a price of at least 1.00.')} />
      </div>
      <fieldset><legend>Good for</legend><div className="row">{Object.entries(USES).map(([k, text]) => <label key={k} className="tick"><input type="checkbox" checked={uses.includes(k)} onChange={(e) => setUses(e.target.checked ? [...uses, k] : uses.filter((u) => u !== k))} />{text}</label>)}
        <label className="tick"><input type="checkbox" checked={over} onChange={(e) => setOver(e.target.checked)} />Has room for glasses</label></div>{need(uses.length > 0, 'Choose at least one.') && <p className="problem">Choose at least one.</p>}</fieldset>
      <div className="two">{(['en', 'fr'] as const).map((l) => <fieldset key={l} className="stack"><legend>{l === 'en' ? 'English' : 'French'}</legend>
        {([['name', 'Name', 40], ['kind', 'What it is, for example "Round sunglasses"', 60], ['line', 'One line under the name', 160]] as const).map(([k, label, max]) => <Field key={k} id={`own-${k}-${l}`} label={label} maxLength={max} lang={l} value={names[l][k]} onChange={(e) => setNames({ ...names, [l]: { ...names[l], [k]: e.target.value } })} problem={need(Boolean(names[l][k].trim()))} />)}
        <TextField id={`own-about-${l}`} label="Description" maxLength={900} lang={l} value={names[l].about} onChange={(e) => setNames({ ...names, [l]: { ...names[l], about: e.target.value } })} problem={need(Boolean(names[l].about.trim()))} /></fieldset>)}</div>
      <fieldset><legend>Size in millimetres</legend><div className="grid-3">{(Object.keys(SIZES) as SizeKey[]).map((k) => <Field key={k} id={`own-${k}`} label={SIZES[k][0]} inputMode="numeric" value={size[k]} onChange={(e) => setSize({ ...size, [k]: e.target.value })} problem={need(okSize(k), `A whole number from ${SIZES[k][1]} to ${SIZES[k][2]}.`)} />)}</div></fieldset>
      {colours.map((c, i) => (
        <fieldset key={i} className="box stack"><legend>Colour {i + 1}</legend>
          <div className="grid-3">
            <Field id={`c-en-${i}`} label="Name in English" maxLength={40} value={c.en} onChange={(e) => set(i, { en: e.target.value })} problem={need(Boolean(c.en.trim()))} />
            <Field id={`c-fr-${i}`} label="Name in French" lang="fr" maxLength={40} value={c.fr} onChange={(e) => set(i, { fr: e.target.value })} problem={need(Boolean(c.fr.trim()))} />
            <div className="field"><label htmlFor={`c-colour-${i}`}>Colour of the sample</label><input id={`c-colour-${i}`} type="color" value={c.colour} onChange={(e) => set(i, { colour: e.target.value })} /></div>
            <div className="field"><label htmlFor={`c-lens-${i}`}>Lens</label><select id={`c-lens-${i}`} value={c.lens} onChange={(e) => set(i, { lens: e.target.value as LensId })}>{(Object.keys(LENSES) as LensId[]).map((l) => <option key={l} value={l}>{NAMES.en.lens[l].name}, category {LENSES[l].category}</option>)}</select></div>
            {c.old ? <p className="quiet">Stock is changed under Stock.</p> : <Field id={`c-stock-${i}`} label="How many are there" inputMode="numeric" value={c.stock} onChange={(e) => set(i, { stock: e.target.value })} problem={need(/^\d{1,4}$/.test(c.stock), 'Type a number.')} />}
          </div>
          <div className="field"><label htmlFor={`c-photos-${i}`}>Photos, up to 6. The first one hangs on the wall.</label><span className="quiet">Landscape photos on a plain or clear background look best.</span>
            <ul className="photo-row">{c.photos.map((p, j) => <li key={p}><img src={`/api/photo/${p}/800`} alt={`Photo ${j + 1}`} width="160" /><button type="button" className="plain" aria-label={`Remove photo ${j + 1}`} onClick={() => set(i, { photos: c.photos.filter((x) => x !== p) })}>Remove</button>
              {j > 0 && <button type="button" className="plain" onClick={() => set(i, { photos: [p, ...c.photos.filter((x) => x !== p)] })}>Make first</button>}</li>)}</ul>
            {c.photos.length < 6 && <input id={`c-photos-${i}`} type="file" accept="image/*" multiple disabled={uploading > 0} onChange={(e) => { void add(i, e.target.files); e.target.value = '' }} />}
            {need(c.photos.length > 0) && <p className="problem">Add at least one photo.</p>}</div>
          {!c.old && colours.length > 1 && <p><button type="button" className="plain" onClick={() => setColours(colours.filter((_, j) => j !== i))}>Remove this colour</button></p>}
        </fieldset>
      ))}
      {twice && checked && <p className="problem">Two colours have the same English name.</p>}
      {colours.length < shop.ownColours && <p><button type="button" className="button is-quiet" onClick={() => setColours([...colours, newColour()])}>Add another colour</button></p>}
      <Problem code={error} />
      {checked && !ok && <p className="problem" role="alert">Something is missing. Look at the marked fields.</p>}
      <div className="row"><button className="button" disabled={busy || uploading > 0}>{uploading ? 'Uploading the photos' : busy ? 'One moment' : first ? 'Save' : 'Add it to the shop'}</button><span role="status">{saved && 'Saved. The shop shows it now.'}</span>
        {first && <button type="button" className="plain is-danger" onClick={() => setSure(true)}>Delete this product</button>}</div>
      <Sure open={sure} title="Delete this product?" text="Its photos, reviews and stock go too. This cannot be undone. To take it off the wall for a while, hide it instead." yes="Delete it" no="Keep it" busy={busy} onNo={() => setSure(false)} onYes={() => { setSure(false); void run(async () => { await team(`/products/${first!.id}/delete`, {}); applyLive(await team('/shop')); await navigate('/staff/products') }) }} />
    </form>
  )
}
const trim = <T extends Record<string, string>>(o: T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.trim()])) as T
