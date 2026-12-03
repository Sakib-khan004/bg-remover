# Cutout Studio

React + TypeScript + Vite + Tailwind. AI background removal runs **in the browser** (ISNet via `@imgly/background-removal`); no key or backend needed.

## Setup
```bash
npm install
cp .env.example .env
npm run dev        # http://localhost:5173
npm run build && npm run preview
```
First removal downloads the model (~80-180 MB) from IMG.LY's CDN and caches it. Needs internet once; use Chrome/Edge/Firefox desktop for best speed (WebGPU is used when available).

## Switching AI provider
`src/lib/providers.ts` exports a `BgProvider` interface. Built in: `local` (default) and `removebg`.
For remove.bg: set `VITE_BG_PROVIDER=removebg` and `VITE_REMOVEBG_API_KEY=...` (key from remove.bg/api). Full-resolution output (`size=full`) consumes paid credits, and a `VITE_` key is visible to the browser, so proxy it through your own backend in production.

## How quality is kept
- The original `File` is never modified; edits are just settings (`Edit`), so nothing is recompressed while editing.
- Preview and export use the same `render()` in `src/lib/compose.ts`, drawing from full-resolution bitmaps.
- "Original" export = source pixel dimensions. 2K/4K fit inside 2560×1440 / 3840×2160 (rotated for portrait) without stretching.
- PNG is lossless; JPG/WEBP quality defaults to 100%.

## Known limits
- No optional AI upscaler is included (see below); 2K/4K above source size uses high-quality bilinear/bicubic-style canvas resampling only.
- Browsers cap canvas size (~16k px per side, area limits vary, lower on mobile Safari); very large exports show an error instead of crashing.
- Segmentation is a binary-ish matte model: good on hair, but not true alpha-matting for every strand.
