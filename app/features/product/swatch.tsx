import type { CSSProperties } from 'react'
import { FINISHES, LENSES, type Choice } from '../../../shared/catalogue'
import type { Finish } from '../../three/materials'

type Colour = Pick<Finish, 'color' | 'colorB'>

/** One ready colour of a product: ours, or one added in the panel with its own colour value. */
export const ChoiceSwatch = ({ choice: c }: { choice: Choice }) =>
  <Swatch frame={c.own ? { color: c.own.colour } : FINISHES[c.look.frame!]} lens={FINISHES[LENSES[c.lens].finish]} />

/** A colour sample: the frame as a ring, the lens inside. The name is always written next to it or read aloud. */
export function Swatch({ frame, lens }: { frame?: Colour; lens?: Colour }) {
  const fill = (f: Colour) => (f.colorB ? `linear-gradient(${f.color}, ${f.colorB})` : f.color)
  const style: CSSProperties = lens && frame
    ? { background: `${fill(lens).startsWith('linear') ? fill(lens) : `linear-gradient(${fill(lens)}, ${fill(lens)})`} content-box, linear-gradient(${frame.color}, ${frame.colorB ?? frame.color})`, padding: 7 }
    : { background: fill((lens ?? frame)!) }
  return <span className="swatch" style={style} aria-hidden="true" />
}
