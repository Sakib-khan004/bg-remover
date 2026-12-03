export type Bg = { type: 'transparent' | 'solid' | 'gradient' | 'image'; color: string; g1: string; g2: string; angle: number; s: number; x: number; y: number }
export type Sub = { x: number; y: number; s: number }
export type PhotoAdjust = { brightness: number; contrast: number }
export type Edit = { bg: Bg; sub: Sub; photo: PhotoAdjust }
export const initial: Edit = { bg: { type: 'transparent', color: '#ffffff', g1: '#0f6b5c', g2: '#f2c14e', angle: 135, s: 1, x: 0, y: 0 }, sub: { x: 0, y: 0, s: 1 }, photo: { brightness: 0, contrast: 0 } }
export type Mode = 'original' | 'cutout' | 'final'
type Src = CanvasImageSource & { width: number; height: number }

// Single render path used by BOTH preview and export, so output matches the preview.
export function render(c: HTMLCanvasElement, W: number, H: number, e: Edit, mode: Mode, orig: Src, cut: Src | null, bgImg: Src | null) {
  c.width = W; c.height = H
  const g = c.getContext('2d', { alpha: true })!
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'
  if (mode === 'original' || !cut) {
    g.filter = `brightness(${100 + e.photo.brightness}%) contrast(${100 + e.photo.contrast}%)`
    g.drawImage(orig, 0, 0, W, H)
    g.filter = 'none'
    return
  }
  if (mode === 'final') {
    g.filter = 'none'
    const b = e.bg
    if (b.type === 'solid') { g.fillStyle = b.color; g.fillRect(0, 0, W, H) }
    else if (b.type === 'gradient') {
      const a = (b.angle * Math.PI) / 180, r = Math.hypot(W, H) / 2, dx = Math.cos(a) * r, dy = Math.sin(a) * r
      const gr = g.createLinearGradient(W / 2 - dx, H / 2 - dy, W / 2 + dx, H / 2 + dy)
      gr.addColorStop(0, b.g1); gr.addColorStop(1, b.g2); g.fillStyle = gr; g.fillRect(0, 0, W, H)
    } else if (b.type === 'image' && bgImg) {
      const k = Math.max(W / bgImg.width, H / bgImg.height) * b.s, w = bgImg.width * k, h = bgImg.height * k
      g.drawImage(bgImg, (W - w) / 2 + b.x * W, (H - h) / 2 + b.y * H, w, h)
    }
  }
  const k = Math.min(W / cut.width, H / cut.height) * e.sub.s, w = cut.width * k, h = cut.height * k
  g.filter = `brightness(${100 + e.photo.brightness}%) contrast(${100 + e.photo.contrast}%)`
  g.drawImage(cut, (W - w) / 2 + e.sub.x * W, (H - h) / 2 + e.sub.y * H, w, h)
  g.filter = 'none'
}

export type Size = 'original' | 'passport' | 'id2' | '2k' | '4k'
// Print presets use 300 DPI pixel dimensions. 2K/4K fit inside a rotated target box.
export function exportSize(w: number, h: number, s: Size) {
  if (s === 'original') return { W: w, H: h }
  if (s === 'passport') return { W: 413, H: 531 }
  if (s === 'id2') return { W: 600, H: 600 }
  const [bw, bh] = s === '2k' ? [2560, 1440] : [3840, 2160]
  const [mw, mh] = w >= h ? [bw, bh] : [bh, bw]
  const k = Math.min(mw / w, mh / h)
  return { W: Math.round(w * k), H: Math.round(h * k) }
}
export const toBlob = (c: HTMLCanvasElement, type: string, q: number) => new Promise<Blob>((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Export failed (image too large for this browser?)'))), type, q))
