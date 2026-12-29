import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type Ref } from 'react'
import settings from '../../../config/stage.json'
import { lookOf, MODELS, type Product, type Selection } from '../../../shared/catalogue'
import { choiceName, productName } from '../../../shared/naming'
import { api } from '../../lib/api'
import { savesData, store } from '../../lib/browser'
import { useShop } from '../../lib/shop'
import { Photo, STAGE_SIZES } from '../product/photo'
import { Engine, failureOf, warmUp, type Failure, type Position } from './engine'

type State = 'photo' | 'loading' | 'drawn' | Failure
const isFailure = (s: State): s is Failure => s !== 'photo' && s !== 'loading' && s !== 'drawn'
const HINT = 'solvane-turn-hint'

/**
 * The opened product: a photo first, the turning model as soon as it was really drawn.
 * `auto` is true when the visitor opened a frame. On a page opened by its address, 3D waits for the button.
 */
export function Stage(props: StageProps) {
  // Products added in the panel have photos and no 3D model.
  return MODELS[props.product.id] ? <TurningStage {...props} /> : <PhotoStage {...props} />
}
type StageProps = { product: Product; skus: Selection; auto: boolean; arrived: boolean; flight: Ref<HTMLDivElement>; placeholder: string[] }

function PhotoStage({ product, skus, flight }: StageProps) {
  const { language, words } = useShop()
  const t = words.stage
  const [index, setIndex] = useState('0')
  const count = product.choices?.find((c) => c.sku === skus[0])?.own?.photos.length ?? 1
  const [name, choice] = [productName(language, product.id), choiceName(language, product.id, skus)]
  useEffect(() => setIndex('0'), [skus])
  return (
    <div className="stage" role="group" aria-label={t.group(name)}>
      <div className="stage-view" data-state="photo"><div className="flight" ref={flight}><span className="shadow" aria-hidden="true" />
        <div className="stage-photo"><Photo skus={skus} angle={index} alt={t.photoOf(name, choice, words.product.photo(Number(index) + 1))} sizes={STAGE_SIZES} eager /></div></div></div>
      {count > 1 && (
        <ul className="stage-angles">
          {Array.from({ length: count }, (_, i) => (
            <li key={i}><button type="button" aria-pressed={index === String(i)} onClick={() => setIndex(String(i))}><Photo skus={skus} angle={String(i)} alt="" sizes="6rem" /><span>{words.product.photo(i + 1)}</span></button></li>
          ))}
        </ul>
      )}
    </div>
  )
}

function TurningStage({ product, skus, auto, arrived, flight, placeholder }: StageProps) {
  const { language, words } = useShop()
  const t = words.stage
  const host = useRef<HTMLDivElement>(null)
  const engine = useRef<Engine | null>(null)
  const pointer = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null)
  const latest = useRef(skus)
  const [state, setState] = useState<State>('photo')
  const [mode, setMode] = useState<'3d' | 'photos'>('3d')
  const [position, setPosition] = useState<Position>('frontLeft')
  const [spoken, setSpoken] = useState('')
  const [angle, setAngle] = useState('start')
  const [hint, setHint] = useState(false)
  const [sharp, setSharp] = useState(false)
  const model = MODELS[product.id]!.file
  const angles = product.builder ? settings.builderAngles : Object.keys(settings.angles)
  const name = productName(language, product.id)
  const choice = choiceName(language, product.id, skus)

  const start = useCallback(async () => {
    engine.current?.stop()
    const next = new Engine()
    engine.current = next
    setMode('3d')
    setAngle('start')
    setState('loading')
    const fail = (reason: Failure) => {
      if (engine.current !== next) return
      engine.current = null
      setState(reason)
      api.count(reason)
    }
    try {
      await next.start({ model, look: lookOf(product, latest.current), host: host.current!, onFail: fail, onPosition: setPosition })
      if (engine.current !== next) return
      next.setLook(lookOf(product, latest.current))
      setState('drawn')
      const visit = store('sessionStorage')
      if (!visit.get(HINT)) {
        visit.set(HINT, '1')
        setHint(true)
        const { yaw, pitch } = settings.start
        await next.turnTo({ yaw: yaw + settings.hintTurn, pitch }, 900)
        if (engine.current === next && next.view.yaw === yaw + settings.hintTurn) await next.turnTo(settings.start, 700)
      }
    } catch (error) {
      fail(failureOf(error))
    }
  }, [model, product])

  useEffect(() => {
    latest.current = skus
    engine.current?.setLook(lookOf(product, skus))
  }, [product, skus])

  // The photo travels alone. 3D starts when it has arrived, so nothing heavy runs during the flight.
  useEffect(() => {
    if (!auto || !arrived || savesData()) return
    const wait = setTimeout(() => void start(), 0)
    return () => clearTimeout(wait)
  }, [auto, arrived, start])
  useEffect(() => () => { engine.current?.stop(); engine.current = null }, [])

  // Tests and support can ask how much the 3D view holds in memory.
  useEffect(() => {
    if (host.current) Object.assign(host.current, { memory: () => engine.current?.memory })
  })

  const turn = (yaw: number, pitch = 0, ms: number = 420) => {
    const e = engine.current
    if (!e || state !== 'drawn') return
    setHint(false)
    void e.turnTo({ yaw: e.heading.yaw + yaw, pitch: e.heading.pitch + pitch }, ms).then(() => say(e))
  }
  const say = (e: Engine) => {
    if (engine.current === e) setPosition((p) => { setSpoken(t.shown(t.position[p])); return p })
  }
  const reset = () => { const e = engine.current; if (e) void e.turnTo(settings.start, 420).then(() => say(e)) }

  const onKeyDown = (event: KeyboardEvent) => {
    if (state !== 'drawn' || mode !== '3d') return
    const step = settings.keyStep
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step / 2], ArrowDown: [0, step / 2] }
    const go = moves[event.key]
    if (go) { event.preventDefault(); turn(...go, 160) }
    if (event.key === 'Home') { event.preventDefault(); reset() }
  }
  const canBegin = () => state === 'photo' && !savesData()
  const warm = () => { if (!savesData()) warmUp(model) }
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (mode !== '3d' || event.button !== 0 || (state !== 'drawn' && !canBegin())) return
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
    if (state === 'drawn') event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onPointerMove = (event: PointerEvent) => {
    const p = pointer.current
    if (!p || p.id !== event.pointerId) return
    if (state !== 'drawn') {
      // Pulling the photo sideways asks for 3D. Scrolling past it does not.
      const [dx, dy] = [Math.abs(event.clientX - p.x), Math.abs(event.clientY - p.y)]
      if (canBegin() && dx > 12 && dx > dy) { pointer.current = null; void start() }
      return
    }
    if (!p.moved) { p.moved = true; setHint(false) }
    engine.current?.drag(event.clientX - p.x, event.clientY - p.y, event.pointerType === 'mouse')
    p.x = event.clientX
    p.y = event.clientY
  }
  const onPointerEnd = () => {
    if (pointer.current?.moved && engine.current) say(engine.current)
    pointer.current = null
  }

  const show3d = state === 'drawn' && mode === '3d'
  // While 3D is on its way the start photo stays, because the model takes over from exactly that view.
  const browsing = mode === 'photos' || isFailure(state) || (state === 'photo' && !(auto && !arrived))
  const live = browsing ? angle : 'start'
  return (
    <div className="stage" role="group" aria-label={t.group(name)} onKeyDown={onKeyDown}>
      <div className="stage-switch">
        <button type="button" aria-pressed={mode === '3d' && (state === 'drawn' || state === 'loading')}
          onPointerEnter={warm} onFocus={warm}
          onClick={() => { if (state === 'drawn') setMode('3d'); else if (state !== 'loading') void start() }}>
          <TurnIcon />{isFailure(state) ? t.again : t.threeD}
        </button>
        <button type="button" aria-pressed={browsing} onClick={() => setMode('photos')}><PhotoIcon />{t.photos}</button>
      </div>

      <div className={`stage-view${show3d ? ' is-3d' : ''}`} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd} data-state={state}>
        <div className="flight" ref={flight}>
          <span className="shadow" aria-hidden="true" />
          {placeholder.length > 0 && !sharp && angle === 'start' && (
            <span className="photo low" aria-hidden="true">{placeholder.map((src) => <img key={src} src={src} alt="" />)}</span>
          )}
          <div className={`stage-photo${sharp || !placeholder.length ? '' : ' is-waiting'}`} onLoad={(e) => {
            const all = [...e.currentTarget.querySelectorAll('img')]
            if (all.every((i) => i.complete)) setSharp(true)
          }}>
            <Photo skus={skus} angle={live} alt={t.photoOf(name, choice, t.angle[live]!)} sizes={STAGE_SIZES} eager />
          </div>
          <div className="stage-3d" ref={host} />
        </div>
        {show3d && hint && <span className="drag-hint" aria-hidden="true"><DragIcon />{t.drag}</span>}
        {state === 'loading' && <span className="stage-note" role="status">{t.loading}</span>}
      </div>

      {isFailure(state) && <p className="stage-fail" role="status">{t.fail[state]}</p>}
      <div className="stage-below">
      {show3d && (
        <div className="stage-controls">
          <button type="button" onClick={() => turn(-settings.buttonStep)} aria-label={t.left} title={t.left}><ArrowIcon /></button>
          <button type="button" onClick={reset}>{t.reset}</button>
          <button type="button" onClick={() => turn(settings.buttonStep)} aria-label={t.right} title={t.right}><ArrowIcon flip /></button>
          <span className="stage-position" aria-hidden="true">{t.position[position]}</span>
        </div>
      )}
      <p className="hidden" aria-live="polite">{show3d ? spoken : ''}</p>
      {browsing && !show3d && (
        <ul className="stage-angles">
          {angles.map((a) => (
            <li key={a}><button type="button" aria-pressed={angle === a} onClick={() => setAngle(a)}>
              <Photo skus={skus} angle={a} alt="" sizes="6rem" /><span>{t.angle[a]}</span>
            </button></li>
          ))}
        </ul>
      )}
      </div>
    </div>
  )
}

const TurnIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12c0-2.2 3.6-4 8-4s8 1.8 8 4-3.6 4-8 4c-1 0-2-.1-2.900-.3" /><path d="m11.500 12.800-2.600 2.900 2.900 2.600" /></svg>
const PhotoIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="14" /><path d="m4 16 5-5 4 4 2.500-2.500L20 17" /></svg>
const DragIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4" /></svg>
const ArrowIcon = ({ flip = false }) => <svg viewBox="0 0 24 24" aria-hidden="true" style={flip ? { transform: 'scaleX(-1)' } : undefined}><path d="M19 15c0-4-3-7-7-7H5" /><path d="M9 4 5 8l4 4" /></svg>
