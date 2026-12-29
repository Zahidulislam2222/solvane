import type { CSSProperties } from 'react'
import photos from '../../../catalogue/photos.generated.json'
import stage from '../../../config/stage.json'
import shop from '../../../config/shop.json'
import type { Selection } from '../../../shared/catalogue'
import { live } from '../../../shared/live'

const width = Math.max(...photos.widths)
/** How wide the large picture is. Parts fetched early must ask for the same file. */
export const STAGE_SIZES = '(min-width: 64rem) 60vw, 100vw'
export const photoFile = (sku: string, angle: string, size = photos.widths[0]!) => `/photos/${photos.version}/${sku}-${angle}-${size}.webp`

/** Photos of a product that was added in the panel, by their number. */
const ownPhoto = (sku: string) => live().own.flatMap((p) => p.choices).find((c) => c.sku === sku)
const ownFile = (id: string, w: number) => `/api/photo/${id}/${w}`
const OWN = shop.ownPhotoWidths

/**
 * `first`: decoded together with the page, for the picture a page opens with. Never while something moves.
 * One picture of a product. A built goggle is three clear pictures on top of each other: strap, frame, lens.
 * The first picture carries the description, the others are silent.
 */
export function Photo({ skus, angle = 'start', alt, sizes, eager = false, first = false, className = '' }:
{ skus: Selection; angle?: string; alt: string; sizes: string; eager?: boolean; first?: boolean; className?: string }) {
  const own = skus[0]!.startsWith('x-') ? ownPhoto(skus[0]!) : undefined
  if (skus[0]!.startsWith('x-')) {
    const id = own?.photos[Number(angle) || 0] ?? own?.photos[0]
    return (
      <span className={`photo is-own ${className}`} style={{ '--aspect': stage.aspect } as CSSProperties}>
        {id && <img src={ownFile(id, OWN[0]!)} srcSet={OWN.map((w) => `${ownFile(id, w)} ${w}w`).join(', ')} sizes={sizes} width={width} height={Math.round(width / stage.aspect)} alt={alt}
          draggable={false} loading={eager ? 'eager' : 'lazy'} decoding="async" />}
      </span>
    )
  }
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
