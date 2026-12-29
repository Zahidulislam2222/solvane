import type { CSSProperties } from 'react'
import type { Finish } from '../../three/materials'

/** A colour sample: the frame as a ring, the lens inside. The name is always written next to it or read aloud. */
export function Swatch({ frame, lens }: { frame?: Finish; lens?: Finish }) {
  const fill = (f: Finish) => (f.colorB ? `linear-gradient(${f.color}, ${f.colorB})` : f.color)
  const style: CSSProperties = lens && frame
    ? { background: `${fill(lens).startsWith('linear') ? fill(lens) : `linear-gradient(${fill(lens)}, ${fill(lens)})`} content-box, linear-gradient(${frame.color}, ${frame.colorB ?? frame.color})`, padding: 7 }
    : { background: fill((lens ?? frame)!) }
  return <span className="swatch" style={style} aria-hidden="true" />
}
