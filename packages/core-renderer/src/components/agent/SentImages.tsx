import React, { useState } from 'react'
import { Copy, X } from 'lucide-react'
import { Button, ModalShell } from '@terminator/extension-ui'
import type { SentImage } from './fold-updates'

const imageSource = (image: SentImage): string => `data:${image.mimeType};base64,${image.data}`

function blobOf(image: SentImage): Blob {
  const bytes = Uint8Array.from(atob(image.data), (char) => char.charCodeAt(0))
  return new Blob([bytes], { type: image.mimeType })
}

/** The image as a PNG: the one image type every clipboard must take (Clipboard API). */
async function pngOf(image: SentImage): Promise<Blob> {
  const blob = blobOf(image)
  if (image.mimeType === 'image/png') return blob
  const bitmap = await createImageBitmap(blob)
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
  return canvas.convertToBlob({ type: 'image/png' })
}

/** Writes the image to the clipboard; a refused write leaves it as it was. */
function copyImage(image: SentImage): void {
  pngOf(image)
    .then((png) => navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]))
    .catch(() => undefined)
}

interface ViewerBarProps {
  images: SentImage[]
  shown: number
  onClose: () => void
}

/** "Image 1 of 2 · sent with your message", Copy image and Close. */
function ViewerBar({ images, shown, onClose }: ViewerBarProps): React.JSX.Element {
  return (
    <div className="agent-image-viewer__bar">
      <span>{`Image ${shown + 1} of ${images.length} · sent with your message`}</span>
      {/* Focus starts here, as showModal() puts it, so ← and → reach the frame. */}
      <Button size="sm" icon={Copy} autoFocus onClick={() => copyImage(images[shown])}>
        Copy image
      </Button>
      <Button size="sm" icon={X} onClick={onClose}>
        Close <kbd>Esc</kbd>
      </Button>
    </div>
  )
}

interface ViewerProps {
  images: SentImage[]
  start: number
  onClose: () => void
}

/** One sent image full size; ← and → move between the message's images. */
function SentImageViewer({ images, start, onClose }: ViewerProps): React.JSX.Element {
  const [shown, setShown] = useState(start)
  const showBy = (by: number): void => setShown((i) => (i + by + images.length) % images.length)
  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'ArrowRight') showBy(1)
    if (e.key === 'ArrowLeft') showBy(-1)
  }
  return (
    <ModalShell label="Sent image" className="agent-image-viewer" onDismiss={onClose}>
      <div className="agent-image-viewer__frame" onKeyDown={onKeyDown}>
        <ViewerBar images={images} shown={shown} onClose={onClose} />
        <img
          className="agent-image-viewer__image"
          src={imageSource(images[shown])}
          alt={`Image ${shown + 1}`}
        />
        <p className="agent-image-viewer__keys">
          <kbd>←</kbd>
          <kbd>→</kbd> next image
        </p>
      </div>
    </ModalShell>
  )
}

/** The images a message carried, as thumbnails that open full size. */
export function SentImages({ images }: { images: SentImage[] }): React.JSX.Element {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <>
      <ul className="agent-sent-images" aria-label="Images sent with this message">
        {images.map((image, i) => (
          <li key={i}>
            <button
              type="button"
              aria-label={`Open image ${i + 1} of ${images.length}`}
              onClick={() => setOpen(i)}
            >
              <img src={imageSource(image)} alt={`Image ${i + 1}`} />
            </button>
          </li>
        ))}
      </ul>
      {open !== null && (
        <SentImageViewer images={images} start={open} onClose={() => setOpen(null)} />
      )}
    </>
  )
}
