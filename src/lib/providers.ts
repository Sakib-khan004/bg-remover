// Swap providers by implementing BgProvider. Select with VITE_BG_PROVIDER.
export interface BgProvider { name: string; remove(file: Blob, onProgress: (pct: number, label: string) => void): Promise<Blob> }

async function refineMask(original: Blob, maskBlob: Blob): Promise<Blob> {
  const [originalBitmap, maskBitmap] = await Promise.all([
    createImageBitmap(original),
    createImageBitmap(maskBlob),
  ])
  const maxSide = 4096
  const scale = Math.min(1, maxSide / Math.max(originalBitmap.width, originalBitmap.height))
  const w = Math.max(1, Math.round(originalBitmap.width * scale))
  const h = Math.max(1, Math.round(originalBitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(maskBitmap, 0, 0, w, h)
  const image = ctx.getImageData(0, 0, w, h)
  const data = image.data

  // Stabilize the soft prediction: remove almost-clear noise and carry
  // strong foreground pixels through unchanged.
  // Preserve soft edge detail and gradual alpha transitions.
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]
    data[i + 3] = a < 8 ? 0 : a > 247 ? 255 : a
  }

  // Remove disconnected low-alpha islands. This is especially effective
  // against background remnants while leaving the main subject intact.
  const binary = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) binary[i] = data[i * 4 + 3] >= 128 ? 1 : 0
  const seen = new Uint8Array(w * h)
  const components: { cells: number[]; size: number }[] = []
  for (let p = 0; p < binary.length; p++) {
    if (!binary[p] || seen[p]) continue
    seen[p] = 1
    const stack = [p]
    const cells: number[] = []
    while (stack.length) {
      const q = stack.pop()!
      cells.push(q)
      const x = q % w
      const y = (q / w) | 0
      if (x > 0 && binary[q - 1] && !seen[q - 1]) { seen[q - 1] = 1; stack.push(q - 1) }
      if (x + 1 < w && binary[q + 1] && !seen[q + 1]) { seen[q + 1] = 1; stack.push(q + 1) }
      if (y > 0 && binary[q - w] && !seen[q - w]) { seen[q - w] = 1; stack.push(q - w) }
      if (y + 1 < h && binary[q + w] && !seen[q + w]) { seen[q + w] = 1; stack.push(q + w) }
    }
    components.push({ cells, size: cells.length })
  }
  components.sort((a, b) => b.size - a.size)
  const keep = new Uint8Array(w * h)
  const largest = components[0]?.size ?? 0
  for (const component of components.slice(0, 6)) {
    if (component.size === largest || component.size >= largest * 0.015) {
      for (const p of component.cells) keep[p] = 1
    }
  }
  for (let i = 0; i < w * h; i++) {
    if (!keep[i]) data[i * 4 + 3] = 0
  }
  ctx.putImageData(image, 0, 0)

  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = w
  maskCanvas.height = h
  const maskCtx = maskCanvas.getContext('2d')!
  maskCtx.clearRect(0, 0, w, h)
  maskCtx.drawImage(canvas, 0, 0)
  return await new Promise<Blob>((resolve, reject) =>
    maskCanvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not create refined mask')), 'image/png'),
  )
}

const local: BgProvider = {
  name: 'Local ISNet + edge refinement',
  async remove(file, onProgress) {
    const { removeBackground, segmentForeground, applySegmentationMask } = await import('@imgly/background-removal')
    const config = {
      model: 'isnet' as const,
      device: 'gpu' as const,
      rescale: true,
      output: { format: 'image/png' as const, quality: 1 },
      progress: (key: string, cur: number, total: number) =>
        onProgress(total ? cur / total : 0, key.startsWith('fetch') ? 'Downloading AI model (first run only)' : 'Refining subject edges'),
    }

    try {
      const mask = await segmentForeground(file, config)
      const refinedMask = await refineMask(file, mask)
      onProgress(0.92, 'Composing refined cutout')
      return await applySegmentationMask(file, refinedMask, config)
    } catch {
      // WebGPU may be unavailable or reject a large image. The full ISNet
      // model remains a high-quality CPU fallback.
      onProgress(0.05, 'Using CPU refinement')
      return await removeBackground(file, { ...config, device: 'cpu' })
    }
  },
}

const removebg: BgProvider = {
  name: 'remove.bg API',
  async remove(file, onProgress) {
    const key = import.meta.env.VITE_REMOVEBG_API_KEY
    if (!key) throw new Error('VITE_REMOVEBG_API_KEY is not set in .env')
    onProgress(0.3, 'Uploading to remove.bg')
    const fd = new FormData(); fd.append('image_file', file); fd.append('size', 'full'); fd.append('format', 'png')
    const r = await fetch('https://api.remove.bg/v1.0/removebg', { method: 'POST', headers: { 'X-Api-Key': key }, body: fd })
    if (!r.ok) throw new Error(`remove.bg error ${r.status}: ${await r.text()}`)
    onProgress(1, 'Done'); return r.blob()
  },
}
export const provider: BgProvider = import.meta.env.VITE_BG_PROVIDER === 'removebg' ? removebg : local
