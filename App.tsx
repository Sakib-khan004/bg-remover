import { useCallback, useEffect, useRef, useState } from 'react'
import { provider } from './src/lib/providers'
import { Edit, Mode, Size, initial, render, exportSize, toBlob } from './src/lib/compose'

const COLORS: [string, string][] = [['White', '#ffffff'], ['Black', '#000000'], ['Red', '#e03131'], ['Blue', '#1c64f2'], ['Green', '#2f9e44'], ['Yellow', '#fcc419'], ['Grey', '#868e96'], ['Pink', '#f783ac'], ['Purple', '#7048e8'], ['Beige', '#e8dcc4']]
const ACCEPT = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/heic', 'image/heif', 'image/bmp', '.jpg', '.jpeg', '.png', '.webp', '.avif', '.heic', '.heif', '.bmp', '.jfif', '.stl']
const fmtBytes = (n: number) => (n > 1048576 ? (n / 1048576).toFixed(2) + ' MB' : (n / 1024).toFixed(0) + ' KB')

function Cv({ mode, edit, orig, cut, bgImg, max = 1400, className = '', ...rest }: { mode: Mode; edit: Edit; orig: ImageBitmap; cut: ImageBitmap | null; bgImg: ImageBitmap | null; max?: number; className?: string } & React.HTMLAttributes<HTMLCanvasElement>) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const k = Math.min(1, max / Math.max(orig.width, orig.height))
    render(ref.current!, Math.round(orig.width * k), Math.round(orig.height * k), edit, mode, orig, cut, bgImg)
  }, [mode, edit, orig, cut, bgImg, max])
  return <canvas ref={ref} className={className} {...rest} />
}

export default function App() {
  const [dark, setDark] = useState(matchMedia('(prefers-color-scheme: dark)').matches)
  const [file, setFile] = useState<File | null>(null)
  const [orig, setOrig] = useState<ImageBitmap | null>(null)
  const [cut, setCut] = useState<ImageBitmap | null>(null)
  const [bgImg, setBgImg] = useState<ImageBitmap | null>(null)
  const [hist, setHist] = useState<Edit[]>([initial]); const [hi, setHi] = useState(0)
  const [live, setLive] = useState<Edit | null>(null)
  const edit = live ?? hist[hi]
  const [busy, setBusy] = useState<{ pct: number; label: string } | null>(null)
  const [err, setErr] = useState(''); const [zoom, setZoom] = useState(1)
  const [cmp, setCmp] = useState(50); const [cmpL, setCmpL] = useState<Mode>('original'); const [cmpR, setCmpR] = useState<Mode>('final')
  const [dlg, setDlg] = useState(false)
  const drag = useRef<{ x: number; y: number; sx: number; sy: number; w: number; h: number } | null>(null)
  const [brushMode, setBrushMode] = useState<'select' | null>(null)
  const [selectionAction, setSelectionAction] = useState<'erase' | 'restore' | null>(null)
  const [brushSize, setBrushSize] = useState(2)
  const cutCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const baseCutCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const activeCutRef = useRef<ImageBitmap | null>(null)
  const [cutHist, setCutHist] = useState<ImageBitmap[]>([])
  const [cutHi, setCutHi] = useState(-1)
  const cutHistRef = useRef<ImageBitmap[]>([])
  const cutHiRef = useRef(-1)
  const [lastAction, setLastAction] = useState<'edit' | 'cut' | null>(null)

  useEffect(() => { document.documentElement.classList.toggle('dark', dark) }, [dark])
  const commit = useCallback((e: Edit) => { setLive(null); setHist(h => [...h.slice(0, hi + 1), e]); setHi(i => i + 1) }, [hi])
  const patch = (p: Partial<Edit['bg']>, c = true) => { const e = { ...edit, bg: { ...edit.bg, ...p } }; c ? commit(e) : setLive(e) }
  const patchSub = (p: Partial<Edit['sub']>, c = true) => { const e = { ...edit, sub: { ...edit.sub, ...p } }; c ? commit(e) : setLive(e) }
  const patchPhoto = (p: Partial<Edit['photo']>, c = true) => { const e = { ...edit, photo: { ...edit.photo, ...p } }; c ? commit(e) : setLive(e) }
  const endLive = () => live && commit(live)

  async function normalizeToPng(bitmap: ImageBitmap, name: string): Promise<File> {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
    const blob = await toBlob(canvas, 'image/png', undefined as any)
    return new File([blob], name.replace(/\.[^.]+$/, '.png'), { type: 'image/png' })
  }

  async function load(f: File | undefined) {
    if (!f) return
    setErr(''); setCut(null); cutHistRef.current = []; cutHiRef.current = -1; setCutHist([]); setCutHi(-1); setHist([initial]); setHi(0); setLive(null); setZoom(1)
    try {
      const bitmap = await decodeSupportedImage(f)
      setOrig(bitmap)
      setFile(await normalizeToPng(bitmap, f.name))
    } catch (e: any) { setErr(e?.message ?? 'This image could not be decoded.') }
  }
  async function removeBg() {
    if (!file) return
    setErr(''); setBusy({ pct: 0, label: 'Starting' })
    try {
      const out = await provider.remove(file, (pct, label) => setBusy({ pct, label }))
      await prepareCut(out); patch({ type: 'transparent' })
    } catch (e: any) { setErr(e?.message ?? 'Background removal failed.') } finally { setBusy(null) }
  }
  const fit = () => { setZoom(1); patchSub({ x: 0, y: 0, s: 1 }) }
  const resetAll = () => { setZoom(1); commit(initial) }
  const undo = () => {
    if (cutHiRef.current > 0) {
      const next = cutHiRef.current - 1
      const snapshot = cutHistRef.current[next]
      if (!snapshot) return
      cutHiRef.current = next
      setCutHi(next)
      if (cutCanvasRef.current) {
        const canvas = cutCanvasRef.current
        canvas.width = snapshot.width
        canvas.height = snapshot.height
        const ctx = canvas.getContext('2d')
        ctx?.clearRect(0, 0, snapshot.width, snapshot.height)
        ctx?.drawImage(snapshot, 0, 0)
      }
      setCut(snapshot)
      return
    }
    setLive(null); setHi(i => Math.max(0, i - 1))
  }
  const redo = () => {
    if (cutHiRef.current >= 0 && cutHiRef.current < cutHistRef.current.length - 1) {
      const next = cutHiRef.current + 1
      const snapshot = cutHistRef.current[next]
      if (!snapshot) return
      cutHiRef.current = next
      setCutHi(next)
      if (cutCanvasRef.current) {
        const canvas = cutCanvasRef.current
        canvas.width = snapshot.width
        canvas.height = snapshot.height
        const ctx = canvas.getContext('2d')
        ctx?.clearRect(0, 0, snapshot.width, snapshot.height)
        ctx?.drawImage(snapshot, 0, 0)
      }
      setCut(snapshot)
      return
    }
    setLive(null); setHi(i => Math.min(hist.length - 1, i + 1))
  }

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => { if (brushMode) return brushDown(e); if (!cut) return; const r = e.currentTarget.getBoundingClientRect(); drag.current = { x: e.clientX, y: e.clientY, sx: edit.sub.x, sy: edit.sub.y, w: r.width, h: r.height }; e.currentTarget.setPointerCapture(e.pointerId) }
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => { if (brushMode) return brushMove(e); const d = drag.current; if (d) patchSub({ x: d.sx + (e.clientX - d.x) / d.w, y: d.sy + (e.clientY - d.y) / d.h }, false) }
  const up = (e: React.PointerEvent<HTMLCanvasElement>) => { if (brushMode) return brushUp(e); drag.current = null; endLive() }

  async function prepareCut(out: Blob) {
    const bitmap = await createImageBitmap(out)
    const working = document.createElement('canvas')
    working.width = bitmap.width
    working.height = bitmap.height
    const workingCtx = working.getContext('2d')!
    workingCtx.drawImage(bitmap, 0, 0)
    cutCanvasRef.current = working

    const base = document.createElement('canvas')
    base.width = bitmap.width
    base.height = bitmap.height
    base.getContext('2d')!.drawImage(bitmap, 0, 0)
    baseCutCanvasRef.current = base
    activeCutRef.current = bitmap
    setCut(bitmap)
    cutHistRef.current = [bitmap]
    cutHiRef.current = 0
    setCutHist([bitmap])
    setCutHi(0)
  }

  function paintCut(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!brushMode || !cutCanvasRef.current || !baseCutCanvasRef.current || !cut) return
    const working = cutCanvasRef.current
    const base = baseCutCanvasRef.current
    const ctx = working.getContext('2d')!
    const rect = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - rect.left) / rect.width) * working.width
    const y = ((e.clientY - rect.top) / rect.height) * working.height
    const radius = (brushSize / 100) * Math.min(rect.width, rect.height) * (working.width / rect.width)

    ctx.save()
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.clip()
    if (selectionAction === 'erase') {
      ctx.globalCompositeOperation = 'destination-out'
      ctx.fillStyle = '#000'
      ctx.fill()
    } else if (selectionAction === 'restore') {
      ctx.globalCompositeOperation = 'source-over'
      ctx.drawImage(base, 0, 0)
    }
    ctx.restore()

    void createImageBitmap(working).then(bitmap => {
      activeCutRef.current = bitmap
      setCut(bitmap)
    })
  }

  function brushDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!brushMode) return
    e.currentTarget.setPointerCapture(e.pointerId)
    paintCut(e)
  }

  function brushMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!brushMode || e.buttons !== 1) return
    paintCut(e)
  }

  function brushUp(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!brushMode) return
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (!cutCanvasRef.current) return
    void createImageBitmap(cutCanvasRef.current).then(bitmap => {
      const next = [...cutHistRef.current.slice(0, cutHiRef.current + 1), bitmap]
      cutHistRef.current = next
      cutHiRef.current = next.length - 1
      setCutHist(next)
      setCutHi(next.length - 1)
      setCut(bitmap)
    })
  }

  return (
    <div className="min-h-screen flex flex-col" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); load(e.dataTransfer.files[0]) }}>
      <header className="panel flex items-center gap-3 px-4 py-3 border-x-0 border-t-0">
        <div className="font-extrabold tracking-tight text-lg">Cutout Studio</div>
        <span className="text-xs hidden sm:block" style={{ color: 'var(--mute)' }}>{provider.name}</span>
        <div className="ml-auto flex gap-2">
          <button className="btn" onClick={() => setDark(!dark)}>{dark ? 'Light' : 'Dark'} mode</button>
          <label className="btn btn-acc cursor-pointer">Upload photo<input type="file" hidden accept={ACCEPT.join(',')} onChange={e => { load(e.target.files?.[0]); e.target.value = '' }} /></label>
          <button className="btn btn-acc" disabled={!orig} onClick={() => setDlg(true)}>Download</button>
        </div>
      </header>

      <div className="flex-1 grid gap-3 p-3 lg:grid-cols-[250px_1fr_290px]">
        <aside className="panel rounded-xl p-4 order-2 lg:order-1">
          <button className="btn btn-acc w-full" disabled={!orig || !!busy} onClick={removeBg}>{cut ? 'Remove background again' : 'Remove background'}</button>
          <h3>Subject</h3>
          <label className="text-xs">Size {Math.round(edit.sub.s * 100)}%</label>
          <input type="range" min=".1" max="3" step=".01" disabled={!cut} value={edit.sub.s} onChange={e => patchSub({ s: +e.target.value }, false)} onPointerUp={endLive} onKeyUp={endLive} />
          <p className="text-xs mt-1" style={{ color: 'var(--mute)' }}>Drag the subject on the canvas to reposition it.</p>
          <h3>View</h3>
          <label className="text-xs">Zoom {Math.round(zoom * 100)}%</label>
          <input type="range" min=".25" max="4" step=".05" value={zoom} onChange={e => setZoom(+e.target.value)} />
          <div className="grid grid-cols-2 gap-2 mt-4">
            <button className="btn" disabled={!orig} onClick={fit}>Fit to canvas</button>
            <button className="btn" disabled={!orig} onClick={resetAll}>Reset</button>
            <button className="btn" disabled={cutHi <= 0 && hi === 0} onClick={undo}>Undo</button>
            <button className="btn" disabled={cutHi >= cutHist.length - 1 && hi >= hist.length - 1} onClick={redo}>Redo</button>
          </div>
          <h3>Photo selection tool</h3>
          <button className={'btn w-full ' + (brushMode === 'select' ? 'btn-acc' : '')} disabled={!cut} onClick={() => { setBrushMode(brushMode === 'select' ? null : 'select'); if (!selectionAction) setSelectionAction('erase') }}>Select photo area</button>
          {brushMode === 'select' && <>
            <div className="grid grid-cols-2 gap-2 mt-2">
              <button className={'btn ' + (selectionAction === 'erase' ? 'btn-acc' : '')} onClick={() => setSelectionAction('erase')}>Erase background</button>
              <button className={'btn ' + (selectionAction === 'restore' ? 'btn-acc' : '')} onClick={() => setSelectionAction('restore')}>Restore subject</button>
            </div>
            <label className="text-xs mt-2 block">Selection size {brushSize}%</label>
            <input type="range" min="0.5" max="8" step="0.5" value={brushSize} onChange={e => setBrushSize(+e.target.value)} />
          </>}
          <h3>Photo light</h3>
          <label className="text-xs">Brightness {edit.photo.brightness > 0 ? '+' : ''}{edit.photo.brightness}</label>
          <input type="range" min="-60" max="60" value={edit.photo.brightness} disabled={!orig} onChange={e => patchPhoto({ brightness: +e.target.value }, false)} onPointerUp={endLive} />
          <label className="text-xs">Contrast {edit.photo.contrast > 0 ? '+' : ''}{edit.photo.contrast}</label>
          <input type="range" min="-60" max="60" value={edit.photo.contrast} disabled={!orig} onChange={e => patchPhoto({ contrast: +e.target.value }, false)} onPointerUp={endLive} />
          <p className="text-xs mt-4" style={{ color: 'var(--mute)' }}>Your original file is never modified. Edits are stored as settings and applied to the full-resolution image only when you export.</p>
        </aside>

        <main className="order-1 lg:order-2 flex flex-col gap-3 min-w-0">
          <div className="panel rounded-xl relative overflow-auto flex items-center justify-center min-h-[55vh] p-4">
            {!orig ? (
              <label className="text-center cursor-pointer p-10 border-2 border-dashed rounded-xl" style={{ borderColor: 'var(--line)' }}>
                <div className="text-xl font-bold">Drop a photo here</div>
                <div className="text-sm mt-1" style={{ color: 'var(--mute)' }}>or click to browse. JPG, JPEG, PNG, WEBP, AVIF, HEIC, HEIF, BMP or STL.</div>
                <input type="file" hidden accept={ACCEPT.join(',')} onChange={e => load(e.target.files?.[0])} />
              </label>
            ) : (
              <div className={edit.bg.type === 'transparent' || !cut ? 'chk' : ''} style={{ width: `${zoom * 100}%`, maxWidth: zoom <= 1 ? `calc(${(55 * orig.width) / orig.height}vh)` : undefined, flexShrink: 0 }}>
                <Cv mode="final" edit={edit} orig={orig} cut={cut} bgImg={bgImg} className="w-full h-auto block touch-none" style={{ cursor: cut ? 'grab' : 'default' }} onPointerDown={down} onPointerMove={move} onPointerUp={up} />
              </div>
            )}
            {busy && (
              <div className="absolute inset-0 grid place-items-center" style={{ background: 'color-mix(in srgb,var(--panel) 85%,transparent)' }}>
                <div className="w-64 text-center"><div className="font-bold mb-2">{busy.label}</div>
                  <div className="h-2 rounded" style={{ background: 'var(--line)' }}><div className="h-2 rounded transition-all" style={{ width: `${Math.max(4, busy.pct * 100)}%`, background: 'var(--acc)' }} /></div></div>
              </div>
            )}
          </div>
          {err && <div role="alert" className="panel rounded-lg p-3 text-sm" style={{ borderColor: '#e03131', color: '#e03131' }}>{err}</div>}

          {orig && cut && (
            <div className="panel rounded-xl p-3">
              <div className="flex gap-2 items-center mb-2 text-xs flex-wrap">
                <span className="font-bold">Compare</span>
                {[[cmpL, setCmpL], [cmpR, setCmpR]].map(([v, s]: any, i) => (
                  <select key={i} className="btn" value={v} onChange={e => s(e.target.value)}>
                    <option value="original">Original</option><option value="cutout">Background removed</option><option value="final">Final</option><option value="none">None</option>
                  </select>))}
              </div>
              <div className="relative mx-auto select-none chk" style={{ maxWidth: `${(40 * orig.width) / orig.height}vh` }}>
                <Cv mode={cmpR} edit={edit} orig={orig} cut={cut} bgImg={bgImg} max={900} className="w-full h-auto block" />
                <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - cmp}% 0 0)` }}>
                  <Cv mode={cmpL} edit={edit} orig={orig} cut={cut} bgImg={bgImg} max={900} className="w-full h-auto block chk" />
                </div>
                <div className="absolute top-0 bottom-0 w-0.5 bg-white pointer-events-none shadow" style={{ left: `${cmp}%` }} />
                <input aria-label="Comparison slider" type="range" min="0" max="100" value={cmp} onChange={e => setCmp(+e.target.value)} className="absolute inset-x-0 bottom-2 opacity-90" />
              </div>
            </div>
          )}
        </main>

        <aside className="panel rounded-xl p-4 order-3">
          <h3>Background</h3>
          <div className="grid grid-cols-2 gap-2">
            {(['transparent', 'solid', 'gradient', 'image'] as const).map(t => (
              <button key={t} className={'btn capitalize ' + (edit.bg.type === t ? 'btn-acc' : '')} disabled={!cut || (t === 'image' && !bgImg)} onClick={() => patch({ type: t })}>{t}</button>))}
          </div>
          <h3>Solid colors</h3>
          <div className="flex flex-wrap gap-2">
            {COLORS.map(([n, c]) => <button key={c} title={n} aria-label={n} disabled={!cut} onClick={() => patch({ type: 'solid', color: c })} className="w-8 h-8 rounded-full border" style={{ background: c, borderColor: edit.bg.color === c && edit.bg.type === 'solid' ? 'var(--acc)' : 'var(--line)', borderWidth: edit.bg.color === c && edit.bg.type === 'solid' ? 3 : 1 }} />)}
          </div>
          <div className="flex gap-2 mt-2 items-center">
            <input type="color" disabled={!cut} value={edit.bg.color} onChange={e => patch({ type: 'solid', color: e.target.value }, false)} onBlur={endLive} className="w-10 h-8" />
            <input className="btn w-full" disabled={!cut} value={edit.bg.color} spellCheck={false} onChange={e => /^#[0-9a-f]{6}$/i.test(e.target.value) && patch({ type: 'solid', color: e.target.value })} aria-label="HEX color" />
          </div>
          <h3>Gradient</h3>
          <div className="flex gap-2 items-center">
            <input type="color" disabled={!cut} value={edit.bg.g1} onChange={e => patch({ type: 'gradient', g1: e.target.value }, false)} onBlur={endLive} />
            <input type="color" disabled={!cut} value={edit.bg.g2} onChange={e => patch({ type: 'gradient', g2: e.target.value }, false)} onBlur={endLive} />
            <input type="range" min="0" max="360" disabled={!cut} value={edit.bg.angle} onChange={e => patch({ type: 'gradient', angle: +e.target.value }, false)} onPointerUp={endLive} />
          </div>
          <h3>Custom image</h3>
          <label className={'btn block text-center cursor-pointer ' + (!cut ? 'opacity-40 pointer-events-none' : '')}>Upload background
            <input type="file" hidden accept={ACCEPT.join(',')} onChange={async e => { const f = e.target.files?.[0]; if (f) { try { setBgImg(await decodeSupportedImage(f)); patch({ type: 'image', s: 1, x: 0, y: 0 }) } catch (x: any) { setErr(x?.message ?? 'Background image could not be decoded.') } } e.target.value = '' }} /></label>
          {edit.bg.type === 'image' && <>
            <label className="text-xs">Scale {Math.round(edit.bg.s * 100)}%</label>
            <input type="range" min="1" max="4" step=".01" value={edit.bg.s} onChange={e => patch({ s: +e.target.value }, false)} onPointerUp={endLive} />
            <label className="text-xs">Position X</label>
            <input type="range" min="-.5" max=".5" step=".005" value={edit.bg.x} onChange={e => patch({ x: +e.target.value }, false)} onPointerUp={endLive} />
            <label className="text-xs">Position Y</label>
            <input type="range" min="-.5" max=".5" step=".005" value={edit.bg.y} onChange={e => patch({ y: +e.target.value }, false)} onPointerUp={endLive} /></>}
        </aside>
      </div>
      {dlg && orig && <ExportDialog edit={edit} orig={orig} cut={cut} bgImg={bgImg} name={file?.name ?? 'image'} close={() => setDlg(false)} />}
    </div>
  )
}

function ExportDialog({ edit, orig, cut, bgImg, name, close }: { edit: Edit; orig: ImageBitmap; cut: ImageBitmap | null; bgImg: ImageBitmap | null; name: string; close: () => void }) {
  const [fmt, setFmt] = useState<'png' | 'jpeg' | 'webp'>('png'); const [size, setSize] = useState<Size>('original')
  const [useBg, setUseBg] = useState(edit.bg.type !== 'transparent'); const [q, setQ] = useState(100)
  const [info, setInfo] = useState(''); const [working, setWorking] = useState(false); const [err, setErr] = useState('')
  const { W, H } = exportSize(orig.width, orig.height, size)

  async function build() {
    const e: Edit = { ...edit, bg: { ...edit.bg } }
    if (!useBg) e.bg.type = 'transparent'
    if (fmt === 'jpeg' && e.bg.type === 'transparent') { e.bg.type = 'solid'; e.bg.color = '#ffffff' } // JPEG has no alpha
    const c = document.createElement('canvas')
    render(c, W, H, e, 'final', orig, cut, bgImg)
    return toBlob(c, `image/${fmt}`, fmt === 'png' ? undefined as any : q / 100)
  }
  useEffect(() => {
    let off = false; setInfo('Calculating size…'); setErr('')
    const t = setTimeout(() => build().then(b => !off && setInfo(fmtBytes(b.size))).catch(x => !off && setErr(x.message)), 300)
    return () => { off = true; clearTimeout(t) }
  }, [fmt, size, useBg, q]) // eslint-disable-line
  async function download() {
    setWorking(true); setErr('')
    try { const b = await build(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `${name.replace(/\.[^.]+$/, '')}-${size}.${fmt === 'jpeg' ? 'jpg' : fmt}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000) }
    catch (x: any) { setErr(x.message) } finally { setWorking(false) }
  }
  const seg = <T extends string>(v: T, set: (v: T) => void, opts: [T, string][]) => <div className="flex gap-2 flex-wrap">{opts.map(([k, l]) => <button key={k} className={'btn ' + (v === k ? 'btn-acc' : '')} onClick={() => set(k)}>{l}</button>)}</div>
  return (
    <div className="fixed inset-0 bg-black/50 grid place-items-center p-4 z-10" onClick={close}>
      <div className="panel rounded-xl p-5 w-full max-w-md" role="dialog" aria-label="Export" onClick={e => e.stopPropagation()}>
        <div className="font-extrabold text-lg">Download</div>
        <h3>Format</h3>{seg(fmt, setFmt, [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WEBP']])}
        <h3>Resolution</h3>{seg(size, setSize, [['original', 'Original'], ['passport', 'Passport 35×45mm'], ['id2', '2 inch / square'], ['2k', '2K'], ['4k', '4K']])}
        <h3>Background</h3>{seg(useBg ? 'bg' : 'tr', v => setUseBg(v === 'bg'), [['tr', 'Transparent'], ['bg', 'Selected background']])}
        {fmt !== 'png' && <><h3>Quality {q}%</h3><input type="range" min="50" max="100" value={q} onChange={e => setQ(+e.target.value)} /></>}
        {fmt === 'jpeg' && !useBg && <p className="text-xs mt-2" style={{ color: 'var(--mute)' }}>JPG cannot store transparency, so white is used.</p>}
        <p className="mt-4 text-sm"><b>{W} × {H} px</b> · {info}</p>
        {size !== 'original' && (W > orig.width) && <p className="text-xs" style={{ color: 'var(--mute)' }}>Larger than the source: resampled with high-quality smoothing, no new detail is added.</p>}
        {err && <p className="text-sm mt-2" style={{ color: '#e03131' }}>{err}</p>}
        <div className="flex gap-2 mt-4 justify-end"><button className="btn" onClick={close}>Cancel</button><button className="btn btn-acc" disabled={working} onClick={download}>{working ? 'Exporting…' : 'Download'}</button></div>
      </div>
    </div>)
}

let heicConverterPromise: Promise<(options: { blob: Blob; toType: string; quality: number }) => Promise<Blob | Blob[]>> | null = null

function loadHeicConverter() {
  if (heicConverterPromise) return heicConverterPromise
  heicConverterPromise = new Promise((resolve, reject) => {
    const existing = (window as any).heic2any
    if (existing) return resolve(existing)
    const script = document.createElement('script')
    script.src = 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js'
    script.onload = () => resolve((window as any).heic2any)
    script.onerror = () => reject(new Error('HEIC converter download nahi hua. Internet check karein, ya file ko JPG/PNG mein convert karein.'))
    document.head.appendChild(script)
  })
  return heicConverterPromise
}

async function decodeStl(file: File): Promise<ImageBitmap> {
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  const triangles: [number, number, number][] = []
  const text = new TextDecoder().decode(bytes.slice(0, 6)).toLowerCase()

  if (text.startsWith('solid')) {
    const source = new TextDecoder().decode(bytes)
    const matches = [...source.matchAll(/vertex\s+(-?[\d\.Ee+-]+)\s+(-?[\d\.Ee+-]+)\s+(-?[\d\.Ee+-]+)/gi)]
    for (let i = 0; i + 2 < matches.length; i += 3) {
      const a: [number, number, number] = [Number(matches[i][1]), Number(matches[i][2]), Number(matches[i][3])]
      const b: [number, number, number] = [Number(matches[i + 1][1]), Number(matches[i + 1][2]), Number(matches[i + 1][3])]
      const c: [number, number, number] = [Number(matches[i + 2][1]), Number(matches[i + 2][2]), Number(matches[i + 2][3])]
      triangles.push(a, b, c)
    }
  } else if (bytes.length >= 84) {
    const view = new DataView(buffer)
    const count = view.getUint32(80, true)
    for (let i = 0; i < count && i < 200000; i++) {
      const off = 84 + i * 50
      if (off + 48 > bytes.length) break
      const p0 = off + 12
      for (let p = 0; p < 3; p++) {
        const pOff = p0 + p * 12
        triangles.push([view.getFloat32(pOff, true), view.getFloat32(pOff + 4, true), view.getFloat32(pOff + 8, true)])
      }
    }
  }
  if (!triangles.length) throw new Error('STL file readable nahi hai.')

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const point of triangles) {
    minX = Math.min(minX, point[0]); maxX = Math.max(maxX, point[0])
    minY = Math.min(minY, point[1]); maxY = Math.max(maxY, point[1])
  }
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 1200
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 1200, 1200)
  ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1
  const scale = 1000 / Math.max(maxX - minX || 1, maxY - minY || 1)
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2
  ctx.beginPath()
  for (let i = 0; i + 2 < triangles.length; i += 3) {
    const project = (point: [number, number, number]) => [600 + (point[0] - cx) * scale + point[2] * scale * 0.18, 600 - (point[1] - cy) * scale - point[2] * scale * 0.12]
    const a = project(triangles[i]), b = project(triangles[i + 1]), c = project(triangles[i + 2])
    ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.closePath()
  }
  ctx.stroke()
  return await createImageBitmap(canvas)
}

async function decodeSupportedImage(file: File): Promise<ImageBitmap> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.stl')) return await decodeStl(file)
  const supportedExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.avif', '.heic', '.heif', '.bmp', '.jfif']
  if (!supportedExtensions.some(ext => name.endsWith(ext)) && !file.type.startsWith('image/')) {
    throw new Error('Unsupported image format. STL 3D files photo background remover ke liye support nahi hain.')
  }
  try {
    if (['.heic', '.heif'].some(ext => name.endsWith(ext)) || file.type === 'image/heic' || file.type === 'image/heif') {
      const converter = await loadHeicConverter()
      const converted = await converter({ blob: file, toType: 'image/png', quality: 1 })
      const pngBlob = Array.isArray(converted) ? converted[0] : converted
      if (!pngBlob) throw new Error('HEIC ko PNG mein convert nahi kiya ja saka.')
      return await createImageBitmap(pngBlob)
    }
    return await createImageBitmap(file)
  } catch (decodeError: any) {
    if (['.heic', '.heif'].some(ext => name.endsWith(ext)) || file.type === 'image/heic' || file.type === 'image/heif') {
      throw new Error(decodeError?.message || 'HEIC/HEIF file convert aur decode nahi ho saki. JPG/PNG try karein.')
    }
    const url = URL.createObjectURL(file)
    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image()
        img.onload = () => resolve(img)
        img.onerror = () => reject(new Error('Browser is format ko decode nahi kar saka. JPG, PNG, WEBP ya AVIF try karein; HEIC ke liye Safari best hai.'))
        img.src = url
      })
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      canvas.getContext('2d')!.drawImage(image, 0, 0)
      return await createImageBitmap(canvas)
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}
