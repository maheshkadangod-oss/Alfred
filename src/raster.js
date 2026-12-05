// The hero portrait, in the style of a halftone raster: a grid of square dots whose size follows
// how bright that part of the photo is. `resolve` runs from 0 (big chunky squares) to 1
// (fine grid with the photo showing through). Pointing at the portrait turns the area under the
// cursor back into big squares. Canvas 2D only, and it only redraws when something changes.

export function createRaster(canvas, src) {
  const ctx = canvas.getContext('2d')
  const img = new Image()
  img.decoding = 'async'
  img.src = src

  const st = { resolve: 0, hx: -999, hy: -999, hr: 0, hrTarget: 0 }
  let gray = null // grayscale copy of the photo, same size as the photo
  let box = { x: 0, y: 0, w: 0, h: 0 } // where the photo sits on the canvas, in css px
  let W = 0, H = 0, dpr = 1, dirty = true, raf = 0
  const cache = new Map() // cell size -> { cols, rows, lum: Float32Array, alpha: Float32Array }

  const ready = new Promise((res) => {
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      const g = c.getContext('2d')
      g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, c.width, c.height)
      const p = d.data
      for (let i = 0; i < p.length; i += 4) {
        // grayscale with a little extra contrast, like the reference
        let l = (0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2]) / 255
        l = Math.min(1, Math.max(0, (l - 0.5) * 1.18 + 0.52))
        p[i] = p[i + 1] = p[i + 2] = l * 255
      }
      g.putImageData(d, 0, 0)
      gray = c
      resize()
      res()
    }
    img.onerror = () => res()
  })

  // sample the photo into a grid of `cell` css px: the browser averages each cell for us
  function grid(cell) {
    const key = Math.round(cell * 4) / 4
    if (cache.has(key)) return cache.get(key)
    const cols = Math.max(1, Math.round(box.w / key))
    const rows = Math.max(1, Math.round(box.h / key))
    const c = document.createElement('canvas')
    c.width = cols
    c.height = rows
    const g = c.getContext('2d')
    g.imageSmoothingQuality = 'high'
    g.drawImage(gray, 0, 0, cols, rows)
    const p = g.getImageData(0, 0, cols, rows).data
    const lum = new Float32Array(cols * rows)
    const alpha = new Float32Array(cols * rows)
    for (let i = 0; i < cols * rows; i++) { lum[i] = p[i * 4] / 255; alpha[i] = p[i * 4 + 3] / 255 }
    const out = { cols, rows, cw: box.w / cols, ch: box.h / rows, lum, alpha }
    if (cache.size > 40) cache.clear()
    cache.set(key, out)
    return out
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    W = canvas.clientWidth
    H = canvas.clientHeight
    canvas.width = Math.round(W * dpr)
    canvas.height = Math.round(H * dpr)
    if (gray) {
      // fit the photo to the canvas height, centred, sitting on the bottom edge
      const s = Math.min(W / gray.width, H / gray.height)
      box = { w: gray.width * s, h: gray.height * s, x: (W - gray.width * s) / 2, y: H - gray.height * s }
    }
    cache.clear()
    dirty = true
  }

  function drawCells(g, cell, shrink, clip) {
    const { cols, rows, cw, ch, lum, alpha } = g
    let c0 = 0, c1 = cols, r0 = 0, r1 = rows
    if (clip) {
      c0 = Math.max(0, Math.floor((clip.x - clip.r - box.x) / cw)); c1 = Math.min(cols, Math.ceil((clip.x + clip.r - box.x) / cw))
      r0 = Math.max(0, Math.floor((clip.y - clip.r - box.y) / ch)); r1 = Math.min(rows, Math.ceil((clip.y + clip.r - box.y) / ch))
    }
    for (let r = r0; r < r1; r++) {
      for (let c = c0; c < c1; c++) {
        const i = r * cols + c
        const a = alpha[i]
        if (a < 0.08) continue
        const l = lum[i]
        const s = Math.min(cw, ch) * shrink * (0.18 + 0.82 * Math.pow(l, 0.8))
        const v = Math.round(110 + l * 145)
        ctx.fillStyle = `rgba(${v},${v},${v - 3},${Math.min(1, a * (0.45 + l * 0.7))})`
        ctx.fillRect(box.x + c * cw + (cw - s) / 2, box.y + r * ch + (ch - s) / 2, s, s)
      }
    }
  }

  function draw() {
    if (!gray) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    const t = st.resolve
    const e = t * t * (3 - 2 * t)
    const cell = 18 - 14.5 * e // 18px squares down to 3.5px
    const photo = Math.max(0, (e - 0.55) / 0.45) * 0.6 // the fine grid stays visible over the photo
    drawCells(grid(cell), cell, 0.86, null)
    if (photo > 0) {
      ctx.globalAlpha = photo
      ctx.drawImage(gray, box.x, box.y, box.w, box.h)
      ctx.globalAlpha = 1
    }
    // the hover lens: big squares inside a soft circle under the cursor
    if (st.hr > 1) {
      const clip = { x: st.hx, y: st.hy, r: st.hr }
      ctx.save()
      ctx.beginPath()
      ctx.arc(clip.x, clip.y, clip.r, 0, Math.PI * 2)
      ctx.clip()
      ctx.clearRect(clip.x - clip.r, clip.y - clip.r, clip.r * 2, clip.r * 2)
      drawCells(grid(11), 11, 0.9, clip)
      ctx.restore()
      ctx.strokeStyle = 'rgba(117, 143, 108, 0.55)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(clip.x, clip.y, clip.r, 0, Math.PI * 2)
      ctx.stroke()
    }
  }

  function frame() {
    raf = requestAnimationFrame(frame)
    const before = st.hr
    st.hr += (st.hrTarget - st.hr) * 0.18
    if (Math.abs(st.hr - before) > 0.1) dirty = true
    if (dirty) { dirty = false; draw() }
  }

  window.addEventListener('resize', resize)
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect()
    st.hx = e.clientX - r.left
    st.hy = e.clientY - r.top
    st.hrTarget = Math.min(130, Math.max(70, box.w * 0.2))
    dirty = true
  })
  canvas.addEventListener('pointerleave', () => { st.hrTarget = 0; dirty = true })
  raf = requestAnimationFrame(frame)

  return {
    ready,
    set resolve(v) { if (v !== st.resolve) { st.resolve = v; dirty = true } },
    get resolve() { return st.resolve },
    destroy() { cancelAnimationFrame(raf) },
  }
}
