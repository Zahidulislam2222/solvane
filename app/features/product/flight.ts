import tokens from '../../../design/tokens.json'
import { reducedMotion } from '../../lib/browser'

const { open, close, fade } = tokens.motion

/** Waits for the end of a movement, but never longer than it can take: a busy device may forget to report it. */
const ended = (animation: Animation, ms: number) =>
  Promise.race([animation.finished.catch(() => undefined), new Promise((done) => setTimeout(done, ms + 250))])

/** Where the stage picture has to be drawn to cover the small picture on the wall. */
function over(stage: DOMRect, wall: DOMRect) {
  const scale = wall.width / stage.width
  const x = wall.left + wall.width / 2 - (stage.left + stage.width / 2)
  const y = wall.top + wall.height / 2 - (stage.top + stage.height / 2)
  return { x, y, scale }
}
const at = ({ x, y, scale }: ReturnType<typeof over>) => `translate(${x}px, ${y}px) scale(${scale})`

/** Out of the frame: a small step towards the visitor first, then across the frame's edge to the stage. */
export async function flyOut(stage: HTMLElement, wall: HTMLElement) {
  if (reducedMotion()) {
    await ended(stage.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fade }), fade)
    return
  }
  const from = over(stage.getBoundingClientRect(), wall.getBoundingClientRect())
  const step = { x: from.x * 0.86, y: from.y * 0.86 - 14, scale: from.scale + (1 - from.scale) * 0.24 }
  await ended(stage.animate([
    { transform: at(from), easing: 'cubic-bezier(.3,.1,.5,1)' },
    { transform: at(step), offset: 0.28, easing: tokens.ease.out },
    { transform: 'none' },
  ], { duration: open }), open)
}

/** Back into the frame. If the frame is not on screen any more, the picture just fades. */
export async function flyBack(stage: HTMLElement, wall: HTMLElement | null) {
  const box = wall?.getBoundingClientRect()
  const seen = box && box.width > 0 && box.bottom > 0 && box.top < window.innerHeight
  if (reducedMotion() || !seen) {
    await ended(stage.animate([{ opacity: 1 }, { opacity: 0 }], { duration: fade, fill: 'forwards' }), fade)
    return
  }
  await ended(stage.animate([{ transform: 'none' }, { transform: at(over(stage.getBoundingClientRect(), box)) }],
    { duration: close, easing: tokens.ease.both, fill: 'forwards' }), close)
}
