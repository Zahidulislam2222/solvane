import shop from '../../config/shop.json'

/** Makes the two sizes on this computer. Drawing a photo again also drops everything hidden in the file, such as the place where it was taken. */
export async function shrink(file: File): Promise<{ width: number; blob: Blob }[]> {
  const image = await createImageBitmap(file)
  const made = []
  for (const width of shop.ownPhotoWidths) {
    const scale = Math.min(1, width / image.width)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(image.width * scale)
    canvas.height = Math.round(image.height * scale)
    const pen = canvas.getContext('2d')!
    const draw = (type: string, quality: number) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality))
    pen.drawImage(image, 0, 0, canvas.width, canvas.height)
    let blob = await draw('image/webp', 0.85)
    if (blob?.type !== 'image/webp') {
      // This browser cannot write WebP. JPEG has no clear background, so it gets a white one.
      pen.globalCompositeOperation = 'destination-over'
      pen.fillStyle = '#fff'
      pen.fillRect(0, 0, canvas.width, canvas.height)
      blob = await draw('image/jpeg', 0.85)
    }
    for (const quality of [0.7, 0.5, 0.3]) if (blob && blob.size > shop.ownPhotoBytes) blob = await draw(blob.type, quality)
    if (!blob || blob.size > shop.ownPhotoBytes) throw new Error('photo')
    made.push({ width, blob })
  }
  image.close()
  return made
}
