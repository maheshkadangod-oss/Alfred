// The hero portrait, made only of dots and always slightly alive.
// - intro 0..1: dots fly in from around the stage and settle into the face, centre first
// - idle: each dot breathes, and a soft green band of light sweeps across the face now and then
// - pointer: dots near the mouse ease away and swell a little, then drift back
// - scatter 0..1 (scroll): dots lift and drift apart as the hero leaves the screen
// Canvas 2D. Dots are grouped by brightness so each frame is a handful of fills, not thousands.

const LEVELS = 8

export function createRaster(canvas, src, { cell = 6.5 } = {}) {
  const ctx = canvas.getContext('2d')
  const img = new Image()
  img.decoding = 'async'
  img.src = src

  const st = { intro: 0, scatter: 0, px: -9999, py: -9999, pr: 0, prTarget: 0 }
  let dots = null // Float32Array: x, y, lum, alpha, seedA, seedB, ox, oy per dot
  let n = 0, W = 0, H = 0, dpr = 1, raf = 0, visible = true
  const start = performance.now()

  const ready = new Promise((res) => {
    img.onload = () => { resize(); res() }
    img.onerror = () => res()
  })

  function build() {
    if (!img.naturalWidth) return
    // fit the photo to the canvas, centred, sitting on the bottom edge
    const s = Math.min(W / img.naturalWidth, H / img.naturalHeight)
    const bw = img.naturalWidth * s, bh = img.naturalHeight * s
    const bx = (W - bw) / 2, by = H - bh
    const cols = Math.max(1, Math.round(bw / cell)), rows = Math.max(1, Math.round(bh / cell))
    const c = document.createElement('canvas')
    c.width = cols
    c.height = rows
    const g = c.getContext('2d')
    g.imageSmoothingQuality = 'high'
    g.drawImage(img, 0, 0, cols, rows)
    const p = g.getImageData(0, 0, cols, rows).data
    const list = []
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < cols; k++) {
        const i = (r * cols + k) * 4
        const a = p[i + 3] / 255
        if (a < 0.1) continue
        let l = (0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2]) / 255
        l = Math.min(1, Math.max(0, (l - 0.5) * 1.25 + 0.52)) // a little extra contrast
        const x = bx + (k + 0.5) * (bw / cols), y = by + (r + 0.5) * (bh / rows)
        // where the dot starts its fly-in: out from the centre of the face, plus noise
        const ang = Math.atan2(y - H * 0.4, x - W / 2) + (Math.random() - 0.5) * 1.2
        const far = 120 + Math.random() * Math.max(W, H) * 0.6
        list.push(x, y, l, a, Math.random(), Math.random(), x + Math.cos(ang) * far, y + Math.sin(ang) * far)
      }
    }
    dots = new Float32Array(list)
    n = list.length / 8
    // stretch the brightness so the face uses the full range (the photo's face is darker than the shirt)
    const ls = []
    for (let i = 0; i < n; i++) ls.push(dots[i * 8 + 2])
    ls.sort((a, b) => a - b)
    const lo = ls[Math.floor(n * 0.04)] || 0, hi = ls[Math.floor(n * 0.97)] || 1
    for (let i = 0; i < n; i++) dots[i * 8 + 2] = Math.pow(Math.min(1, Math.max(0, (dots[i * 8 + 2] - lo) / (hi - lo || 1))), 0.8)
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    W = canvas.clientWidth
    H = canvas.clientHeight
    canvas.width = Math.round(W * dpr)
    canvas.height = Math.round(H * dpr)
    build()
  }

  const paths = Array.from({ length: LEVELS + 1 }, () => null)

  function draw(now) {
    if (!dots) return
    const t = (now - start) / 1000
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    for (let i = 0; i <= LEVELS; i++) paths[i] = new Path2D()
    const sweep = ((t * 0.16) % 1.7) - 0.35 // the light band crosses about every 10 seconds
    const R = st.pr, R2 = R * R
    const sc = st.scatter
    const half = cell * 0.5
    for (let i = 0; i < n; i++) {
      const o = i * 8
      let x = dots[o], y = dots[o + 1]
      const l = dots[o + 2], a = dots[o + 3], sa = dots[o + 4], sb = dots[o + 5]
      // intro: centre of the face arrives first
      const order = Math.min(1, Math.hypot(x - W / 2, y - H * 0.4) / (Math.max(W, H) * 0.6))
      let k = Math.min(1, Math.max(0, (st.intro * 1.5 - order * 0.5 - sa * 0.2) / 0.8))
      k = 1 - Math.pow(1 - k, 3)
      if (k <= 0) continue
      if (k < 1) { x = dots[o + 6] + (x - dots[o + 6]) * k; y = dots[o + 7] + (y - dots[o + 7]) * k }
      // breathing and the light sweep
      const breathe = 0.86 + 0.14 * Math.sin(t * 1.5 + x * 0.025 + y * 0.018 + sa * 6)
      const ph = (x + y * 0.6) / (W + H * 0.6)
      const glow = Math.exp(-((ph - sweep) * (ph - sweep)) / 0.0025)
      let rad = half * (0.22 + 0.9 * Math.pow(l, 0.75)) * breathe * (1 + glow * 0.45)
      // pointer: ease away and swell
      if (R > 1) {
        const dx = x - st.px, dy = y - st.py, d2 = dx * dx + dy * dy
        if (d2 < R2) {
          const d = Math.sqrt(d2) || 1, f = 1 - d / R
          const push = 4 * f * (1 - f) * 14 // a soft ring, nothing pulled out of the middle
          x += (dx / d) * push
          y += (dy / d) * push
          rad *= 1 + f * 0.45
        }
      }
      // scroll: lift and drift apart
      let fade = a * k
      if (sc > 0) {
        y -= sc * (60 + sb * 240)
        x += (sa - 0.5) * sc * 260
        fade *= 1 - Math.min(1, sc * (0.8 + sb * 0.6))
        if (fade <= 0.01) continue
      }
      const lvl = glow > 0.55 ? LEVELS : Math.min(LEVELS - 1, Math.floor((l * 0.7 + 0.3) * fade * LEVELS))
      const path = paths[lvl]
      path.moveTo(x + rad, y)
      path.arc(x, y, rad, 0, 6.2832)
    }
    for (let i = 0; i < LEVELS; i++) {
      const v = 125 + (i / (LEVELS - 1)) * 130
      ctx.fillStyle = `rgba(${v | 0},${v | 0},${(v - 3) | 0},${0.5 + (i / LEVELS) * 0.5})`
      ctx.fill(paths[i])
    }
    ctx.fillStyle = 'rgba(196, 216, 186, 0.95)' // the sweep, in a light moss green
    ctx.fill(paths[LEVELS])
  }

  function frame(now) {
    raf = requestAnimationFrame(frame)
    if (!visible || document.hidden) return
    st.pr += (st.prTarget - st.pr) * 0.12
    draw(now)
  }

  window.addEventListener('resize', resize)
  const host = canvas.closest('.hero-stage') || canvas
  host.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect()
    st.px = e.clientX - r.left
    st.py = e.clientY - r.top
    st.prTarget = 90
  })
  host.addEventListener('pointerleave', () => { st.prTarget = 0 })
  new IntersectionObserver(([en]) => { visible = en.isIntersecting }).observe(canvas)
  raf = requestAnimationFrame(frame)

  return {
    ready,
    set intro(v) { st.intro = v },
    set scatter(v) { st.scatter = v },
    destroy() { cancelAnimationFrame(raf) },
  }
}
