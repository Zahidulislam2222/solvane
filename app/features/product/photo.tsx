import type { CSSProperties } from 'react'
import photos from '../../../catalogue/photos.generated.json'
import stage from '../../../config/stage.json'
import type { Selection } from '../../../shared/catalogue'

const width = Math.max(...photos.widths)
/** How wide the large picture is. Parts fetched early must ask for the same file. */
export const STAGE_SIZES = '(min-width: 64rem) 60vw, 100vw'
export const photoFile = (sku: string, angle: string, size = photos.widths[0]!) => `/photos/${photos.version}/${sku}-${angle}-${size}.webp`

/**
 * `first`: decoded together with the page, for the picture a page opens with. Never while something moves.
 * One picture of a product. A built goggle is three clear pictures on top of each other: strap, frame, lens.
 * The first picture carries the description, the others are silent.
 */
export function Photo({ skus, angle = 'start', alt, sizes, eager = false, first = false, className = '' }:
{ skus: Selection; angle?: string; alt: string; sizes: string; eager?: boolean; first?: boolean; className?: string }) {
  const layers = skus.length > 1 ? [skus[2]!, skus[1]!, skus[0]!] : skus
  return (
    <span className={`photo ${className}`} style={{ '--aspect': stage.aspect } as CSSProperties}>
      {layers.map((sku, i) => (
        <img key={i} src={photoFile(sku, angle, photos.widths[1])} srcSet={photos.widths.map((w) => `${photoFile(sku, angle, w)} ${w}w`).join(', ')}
          sizes={sizes} width={width} height={Math.round(width / stage.aspect)} alt={i === 0 ? alt : ''} draggable={false}
          loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : 'auto'} decoding={first ? 'sync' : 'async'} />
      ))}
    </span>
  )
}
