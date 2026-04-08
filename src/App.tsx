import { useEffect, useRef } from 'react'
import { prepareWithSegments, layoutNextLine, type LayoutCursor } from '@chenglou/pretext'
import './App.css'

const TEXT =
  `Here begins the account of the small folk of the western shires, those stout and unhurried creatures who kept their pantries full and their windows round and their pipes ever lit with leaf. They paid little mind to the wide world beyond their hedgerows, and the wide world paid little mind to them, which suited both parties well enough. Yet there came a time when the shadow in the eastern mountains stretched its fingers westward, and even the most contented hobbit could not ignore the dimming of the stars. A wandering grey pilgrim had long walked among the free peoples, carrying news and riddles in equal measure, and it was he who first understood that a certain gleaming trinket. Lost in a cold river, passed between trembling hands, hoarded in the deep roots of a mountain. It was in truth the keystone of an ancient darkness. Nine kings of men had faded into wraiths for lesser gifts. Three elven rings burned bright but could not stand against it. Seven dwarf-lords had received their own and grown rich and stubborn and ultimately unmoved. But this one, the one that whispered and promised, had to be unmade in the only fire that had shaped it. So it fell to a fellowship most unlikely: a wizard old as weather, an heir of a broken throne, an elf of the woodland realm, a dwarf with jewels in his beard, a pair of wandering men, and four hobbits who had never in their lives walked more than a day from home. They went south through mines older than memory, east across plains where horses ran like wind, and at last into a land where the very air tasted of ash and the sky was the color of a bruise. The small one carried the trinket and felt its weight grow with every step, not in his pocket but behind his eyes.`

const FONT_SIZE = 17
const LINE_HEIGHT = 27
const FONT = `${FONT_SIZE}px "Uncial Antiqua", Georgia, serif`
const MARGIN = 128
const MAX_TEXT_W = 600
const MIN_COL_W = 60
const MAP_OPACITY = 0.18   // 0 = invisible, 1 = full strength
const MAP_PARALLAX = 40    // max px the map shifts in each direction

// ── chain constants ───────────────────────────────────────────────────────────

const NUM_SEGMENTS = 16
const SEG_DIST = 18   // distance between segment centers
const SEG_R = 15      // collision radius per segment
const SEG_GAP = 8     // extra text clearance beyond SEG_R

// Initial pose of the dragon on page load.
// The head starts at (x, y) facing `angle` (0 = right, Math.PI/2 = down).
// The body extends backward from the head as a sine wave:
//   amplitude = peak displacement perpendicular to the travel direction
//   waves     = how many S-curves (0.5 = single arc, 1 = full S, 2 = double S)
const INITIAL_POSE = {
  x:         100,
  y:         250,
  angle:     Math.PI / 2,       // radians — direction the head faces
  amplitude: 60,      // px — width of the S-wave
  waves:     1.2,       // number of complete S-curves along the body
}

// ── dragon image config ───────────────────────────────────────────────────────
//
// Drop PNG files (ideally with transparency) into public/ and set the paths below.
//
// Orientation convention — each image should be drawn as if facing RIGHT (+x):
//   head  → snout points right,  neck/base at horizontal center of image
//   body  → body runs left-right, center of segment at image center
//   tail  → tip points right,     connection to body at image center
//
// `size` controls the rendered height in px (width scales to preserve aspect ratio).
// Increase/decrease to taste.

const DRAGON_PARTS = {
  //                                size     = rendered height in px
  //                                flipX/Y  = mirror the image before drawing
  //                                rotation = extra angle offset in radians (e.g. Math.PI / 2)
  //                                ox / oy  = position offset in local space (px along x = forward, y = up/down)
  head: { src: `${import.meta.env.BASE_URL}dragon-head.png`, size: SEG_R * 3,   flipX: true,  flipY: false, rotation: 0, ox: 0, oy: 2 },
  body: { src: `${import.meta.env.BASE_URL}dragon-body.png`, size: SEG_R * 3,   flipX: false, flipY: true,  rotation: 0, ox: 0, oy: 0 },
  tail: { src: `${import.meta.env.BASE_URL}dragon-tail.png`, size: SEG_R * 3,   flipX: false, flipY: true,  rotation: 0, ox: 30, oy: 3 },
}

type PartKey = keyof typeof DRAGON_PARTS
type PartConfig = typeof DRAGON_PARTS[PartKey]
type ImageMap = Partial<Record<PartKey, HTMLImageElement>>

// ── wing config ────────────────────────────────────────────────────────────────
// Wings are purely visual — they don't affect text collision.
// The sprite is drawn twice at `segment`: once as-is (top/dorsal wing),
// once with flipY inverted (bottom/ventral wing). Use oy to shift both wings
// away from the spine, and ox to slide them forward/backward along the body.

const WING_CONFIG = {
  src:        `${import.meta.env.BASE_URL}dragon-wing.png`,
  segment:    4,                      // body segment index to attach to
  size:       SEG_R * 7,              // rendered height in px
  flipX:      true,
  flipY:      false,
  rotation:   -30 * Math.PI / 180,   // base angle offset in radians
  ox:         -70,
  oy:         65,
  flapSpeed:  0.008,                 // oscillation speed (radians/ms)
  flapAmount: 0.18,                   // peak flap angle added on top of rotation (~10°)
}

function loadImages(parts: typeof DRAGON_PARTS): Promise<ImageMap> {
  return Promise.all(
    (Object.entries(parts) as [PartKey, PartConfig][]).map(
      ([key, { src }]) =>
        new Promise<[PartKey, HTMLImageElement | undefined]>(resolve => {
          const img = new Image()
          img.onload = () => resolve([key, img])
          img.onerror = () => resolve([key, undefined])   // missing file → placeholder
          img.src = src
        }),
    ),
  ).then(entries => Object.fromEntries(entries) as ImageMap)
}

// ── drawing ───────────────────────────────────────────────────────────────────

// Draw an image centered on the current transform origin, scaled to `size` height.
function drawPartImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  size: number,
  config: Pick<PartConfig, 'flipX' | 'flipY' | 'rotation' | 'ox' | 'oy'>,
) {
  const h = size
  const w = (img.width / img.height) * h
  ctx.save()
  if (config.flipX)          ctx.scale(-1,  1)
  if (config.flipY)          ctx.scale( 1, -1)
  if (config.rotation !== 0) ctx.rotate(config.rotation)
  ctx.drawImage(img, -w / 2 + config.ox, -h / 2 + config.oy, w, h)
  ctx.restore()
}

// Placeholder drawn when an image hasn't loaded yet.
// Shows a labeled circle so you can see each slot while building the sprite sheet.
function drawPlaceholder(
  ctx: CanvasRenderingContext2D,
  r: number,
  label: string,
  color: string,
) {
  ctx.save()
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.globalAlpha = 0.35
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.strokeStyle = color
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.fillStyle = color
  ctx.font = `bold ${Math.max(8, r * 0.55)}px monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, 0, 0)
  ctx.restore()
}

function drawDragon(ctx: CanvasRenderingContext2D, nodes: Node[], images: ImageMap, wingImage: HTMLImageElement | null, now: number) {
  // Wings first — drawn before everything so they sit behind the body
  if (wingImage !== null) {
    const wi = Math.min(WING_CONFIG.segment, nodes.length - 2)
    const flap = Math.sin(now * WING_CONFIG.flapSpeed) * WING_CONFIG.flapAmount
    const rotation = WING_CONFIG.rotation + flap
    ctx.save()
    ctx.translate(nodes[wi]!.x, nodes[wi]!.y)
    ctx.rotate(nodeAngle(nodes, wi))
    drawPartImage(ctx, wingImage, WING_CONFIG.size, { ...WING_CONFIG, rotation })                              // dorsal wing
    drawPartImage(ctx, wingImage, WING_CONFIG.size, { ...WING_CONFIG, rotation, flipY: !WING_CONFIG.flipY })   // ventral wing (mirrored)
    ctx.restore()
  }

  // Draw tail → body → head so the head renders on top
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i]!
    const t = i / (nodes.length - 1)   // 0 = head, 1 = tail

    ctx.save()
    ctx.translate(node.x, node.y)
    ctx.rotate(nodeAngle(nodes, i))

    if (i === 0) {
      // ── head ──────────────────────────────────────────────────────────────
      const img = images.head
      const cfg = DRAGON_PARTS.head
      img
        ? drawPartImage(ctx, img, cfg.size, cfg)
        : drawPlaceholder(ctx, SEG_R * 1.5, 'HEAD', '#8b2020')
    } else if (i === nodes.length - 1) {
      // ── tail tip ──────────────────────────────────────────────────────────
      const img = images.tail
      const cfg = DRAGON_PARTS.tail
      img
        ? drawPartImage(ctx, img, cfg.size * (1 - t * 0.3), cfg)
        : drawPlaceholder(ctx, SEG_R * (1 - t * 0.4), 'TAIL', '#204080')
    } else {
      // ── body segment ──────────────────────────────────────────────────────
      const img = images.body
      const cfg = DRAGON_PARTS.body
      img
        ? drawPartImage(ctx, img, cfg.size * (1 - t * 0.35), cfg)
        : drawPlaceholder(ctx, SEG_R * (1 - t * 0.4), `${i}`, '#205020')
    }

    ctx.restore()
  }
}

// ── chain physics ─────────────────────────────────────────────────────────────

type Node = { x: number; y: number }

function updateChain(nodes: Node[], tx: number, ty: number) {
  nodes[0]!.x += (tx - nodes[0]!.x) * 0.12
  nodes[0]!.y += (ty - nodes[0]!.y) * 0.12
  for (let i = 1; i < nodes.length; i++) {
    const prev = nodes[i - 1]!
    const curr = nodes[i]!
    const dx = curr.x - prev.x
    const dy = curr.y - prev.y
    const dist = Math.sqrt(dx * dx + dy * dy)
    if (dist > SEG_DIST) {
      const ratio = SEG_DIST / dist
      curr.x = prev.x + dx * ratio
      curr.y = prev.y + dy * ratio
    }
  }
}

// Angle each node faces toward the previous one (toward the head).
// After ctx.rotate(nodeAngle): +x = forward, −y = dorsal.
function nodeAngle(nodes: Node[], i: number): number {
  if (nodes.length < 2) return 0
  const from = nodes[i]!
  const to   = i === 0 ? nodes[1]! : nodes[i - 1]!
  return Math.atan2(to.y - from.y, to.x - from.x) + Math.PI
}

// ── flames ────────────────────────────────────────────────────────────────────

type Flame = { x: number; y: number; vx: number; vy: number; life: number; size: number }

function spawnFlames(flames: Flame[], head: Node, angle: number) {
  for (let i = 0; i < 5; i++) {
    const spread = (Math.random() - 0.5) * 0.7
    const a = angle + spread
    const speed = 3 + Math.random() * 3
    flames.push({
      x: head.x + Math.cos(angle) * (SEG_R * 1.8 + 40) + (-Math.sin(angle)) * 5,
      y: head.y + Math.sin(angle) * (SEG_R * 1.8 + 40) + ( Math.cos(angle)) * 5,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      life: 1,
      size: 14 + Math.random() * 14,
    })
  }
}

function updateFlames(flames: Flame[]) {
  let w = 0
  for (let i = 0; i < flames.length; i++) {
    const f = flames[i]!
    f.x += f.vx; f.y += f.vy
    f.vx *= 0.97; f.vy *= 0.97
    f.life -= 0.022
    if (f.life > 0) flames[w++] = f
  }
  flames.length = w
}

function drawFlames(ctx: CanvasRenderingContext2D, flames: Flame[]) {
  ctx.save()
  for (const f of flames) {
    const angle = Math.atan2(f.vy, f.vx)
    const s = f.size * f.life
    ctx.save()
    ctx.translate(f.x, f.y)
    ctx.rotate(angle)
    ctx.globalAlpha = f.life * 0.9
    // yellow-white when fresh → orange → red when dying
    ctx.fillStyle = `hsl(${f.life * 55}, 100%, ${45 + f.life * 35}%)`
    ctx.beginPath()
    ctx.moveTo(s, 0)
    ctx.lineTo(-s * 0.5,  s * 0.45)
    ctx.lineTo(-s * 0.5, -s * 0.45)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }
  ctx.restore()
}

// ── text flow ─────────────────────────────────────────────────────────────────

function chainExclusionAtY(y: number, nodes: Node[], flames: Flame[]): [number, number] | null {
  const cy = y + LINE_HEIGHT / 2
  let left = Infinity
  let right = -Infinity

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!
    const r = (SEG_R + SEG_GAP) * (1 - (i / (nodes.length - 1)) * 0.42)
    const dy = cy - node.y
    if (Math.abs(dy) < r) {
      const hc = Math.sqrt(r * r - dy * dy)
      left  = Math.min(left,  node.x - hc)
      right = Math.max(right, node.x + hc)
    }
  }

  for (const f of flames) {
    const r = f.size * f.life
    const dy = cy - f.y
    if (Math.abs(dy) < r) {
      const hc = Math.sqrt(r * r - dy * dy)
      left  = Math.min(left,  f.x - hc)
      right = Math.max(right, f.x + hc)
    }
  }

  return left === Infinity ? null : [left, right]
}

function getTextSegments(y: number, nodes: Node[], flames: Flame[], canvasW: number) {
  const blockW = Math.min(MAX_TEXT_W, canvasW - MARGIN * 2)
  const blockX = (canvasW - blockW) / 2
  const excl = chainExclusionAtY(y, nodes, flames)
  if (excl === null) return { leftX: blockX, leftW: blockW, rightX: 0, rightW: 0 }

  // Clamp the exclusion to the text block so the dragon outside or straddling
  // a block edge doesn't push rightX before blockX or stretch leftW past blockW.
  const cl = Math.max(excl[0], blockX)
  const cr = Math.min(excl[1], blockX + blockW)
  if (cl >= cr) return { leftX: blockX, leftW: blockW, rightX: 0, rightW: 0 }

  return {
    leftX: blockX,
    leftW:  Math.max(0, cl - blockX),
    rightX: cr,
    rightW: Math.max(0, blockX + blockW - cr),
  }
}

// ── component ─────────────────────────────────────────────────────────────────

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current!
    const ctx = canvas.getContext('2d')!
    let animId: number

    function resize() {
      canvas.width  = window.innerWidth
      canvas.height = window.innerHeight
    }
    resize()
    window.addEventListener('resize', resize)

    const mouse  = { x: canvas.width / 2, y: canvas.height / 2 }
    const mapOff = { x: 0, y: 0 }
    const target = { x: canvas.width / 8, y: canvas.height / 3 }
    const totalLen = (NUM_SEGMENTS - 1) * SEG_DIST
    const fwdX  =  Math.cos(INITIAL_POSE.angle)
    const fwdY  =  Math.sin(INITIAL_POSE.angle)
    const perpX = -Math.sin(INITIAL_POSE.angle)
    const perpY  =  Math.cos(INITIAL_POSE.angle)
    const initialNodes: Node[] = Array.from({ length: NUM_SEGMENTS }, (_, i) => {
      const dist = i * SEG_DIST
      const wave = Math.sin((dist / totalLen) * Math.PI * 2 * INITIAL_POSE.waves) * INITIAL_POSE.amplitude
      return {
        x: INITIAL_POSE.x - fwdX * dist + perpX * wave,
        y: INITIAL_POSE.y - fwdY * dist + perpY * wave,
      }
    })
    const nodes: Node[] = initialNodes.map(n => ({ ...n }))

    let mouseDown = false
    let lastActivity = performance.now()
    const IDLE_MS        = 2_000   // ms of inactivity before homing
    const HOMING_DURATION = 3_000  // ms for the full homing animation
    const APPROACH_ABOVE  = 300    // px above INITIAL_POSE for the vertical drop-in
    const ARC_FRACTION    = 0.65   // fraction of HOMING_DURATION spent on the circular arc

    // Two-state machine: active (follows mouse) or homing (returning to pose).
    // Homing uses a parametric circular arc:
    //   - sweeps clockwise (in canvas coords) from startAngle to -π/2 (directly above)
    //   - radius interpolates from startRadius to APPROACH_ABOVE
    //   - then descends straight down to INITIAL_POSE
    // This guarantees the dragon ALWAYS circles around to approach from above,
    // regardless of where it starts.
    type IdlePhase =
      | { tag: 'active' }
      | { tag: 'homing'; startAngle: number; startRadius: number; sweep: number; startTime: number }
    let idlePhase: IdlePhase = { tag: 'active' }

    const onMouseMove = (e: MouseEvent) => {
      mouse.x  = e.clientX
      mouse.y  = e.clientY
      target.x = e.clientX
      target.y = e.clientY
      lastActivity = performance.now()
      idlePhase = { tag: 'active' }
    }
    const onMouseDown = () => { mouseDown = true;  lastActivity = performance.now(); idlePhase = { tag: 'active' } }
    const onMouseUp   = () => { mouseDown = false; lastActivity = performance.now() }
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('mouseup',   onMouseUp)

    const flames: Flame[] = []

    const prepared = prepareWithSegments(TEXT, FONT)

    // Load images and fonts in parallel, then start the loop
    let images: ImageMap = {}
    let mapImage: HTMLImageElement | null = null
    let wingImage: HTMLImageElement | null = null

    function loadSingle(src: string, cb: (img: HTMLImageElement) => void): Promise<void> {
      return new Promise(resolve => {
        const img = new Image()
        img.onload = () => { cb(img); resolve() }
        img.onerror = () => resolve()
        img.src = src
      })
    }

    Promise.all([
      loadImages(DRAGON_PARTS),
      loadSingle(`${import.meta.env.BASE_URL}map.png`, img => { mapImage = img }),
      loadSingle(WING_CONFIG.src,    img => { wingImage = img }),
      document.fonts.ready,
    ]).then(([imgs]) => {
      images = imgs
      animId = requestAnimationFrame(render)
    })

    function render(now: DOMHighResTimeStamp) {
      if (now - lastActivity > IDLE_MS) {
        // Start homing on first idle frame
        if (idlePhase.tag === 'active') {
          const cx = INITIAL_POSE.x
          const cy = INITIAL_POSE.y
          const dx = nodes[0]!.x - cx
          const dy = nodes[0]!.y - cy
          const startAngle  = Math.atan2(dy, dx)
          // Ensure at least APPROACH_ABOVE radius so there's always a visible arc
          const startRadius = Math.max(APPROACH_ABOVE * 0.6, Math.sqrt(dx*dx + dy*dy))
          // Clockwise sweep in canvas coords (increasing angle) to reach -π/2 (directly above).
          // ((target - start) + 2π) % 2π gives the positive clockwise distance.
          const ABOVE_ANGLE = -Math.PI / 2
          let sweep = ((ABOVE_ANGLE - startAngle) + 2 * Math.PI) % (2 * Math.PI)
          // Ensure at least a quarter-circle so it's always a visible loop
          if (sweep < Math.PI / 2) sweep += 2 * Math.PI
          idlePhase = { tag: 'homing', startAngle, startRadius, sweep, startTime: now }
        }

        if (idlePhase.tag === 'homing') {
          const homing = idlePhase
          const rawT = Math.min(1, (now - homing.startTime) / HOMING_DURATION)
          const cx = INITIAL_POSE.x
          const cy = INITIAL_POSE.y

          if (rawT < ARC_FRACTION) {
            // Phase 1: clockwise circular arc to the staging point above INITIAL_POSE.
            // Ease in-out within this phase.
            const t1 = rawT / ARC_FRACTION
            const e1 = t1 < 0.5 ? 2*t1*t1 : -1 + (4 - 2*t1)*t1
            const angle  = homing.startAngle + homing.sweep * e1
            const radius = homing.startRadius + (APPROACH_ABOVE - homing.startRadius) * e1
            target.x = cx + Math.cos(angle) * radius
            target.y = cy + Math.sin(angle) * radius
          } else {
            // Phase 2: straight descent from directly above into INITIAL_POSE.
            const t2 = (rawT - ARC_FRACTION) / (1 - ARC_FRACTION)
            const e2 = t2 * t2 * (3 - 2 * t2)  // smoothstep
            target.x = cx
            target.y = cy - APPROACH_ABOVE * (1 - e2)
          }

          // Spring is zero during the arc; ramps in during descent so S-curve forms naturally
          const spring = Math.max(0, (rawT - ARC_FRACTION) / (1 - ARC_FRACTION)) * 0.028
          updateChain(nodes, target.x, target.y)
          for (let i = 0; i < nodes.length; i++) {
            nodes[i]!.x += (initialNodes[i]!.x - nodes[i]!.x) * spring
            nodes[i]!.y += (initialNodes[i]!.y - nodes[i]!.y) * spring
          }
          for (let i = 1; i < nodes.length; i++) {
            const prev = nodes[i - 1]!
            const curr = nodes[i]!
            const dx = curr.x - prev.x
            const dy = curr.y - prev.y
            const dist = Math.sqrt(dx * dx + dy * dy)
            if (dist > SEG_DIST) {
              const ratio = SEG_DIST / dist
              curr.x = prev.x + dx * ratio
              curr.y = prev.y + dy * ratio
            }
          }
        }
      } else {
        updateChain(nodes, target.x, target.y)
      }
      updateFlames(flames)
      if (mouseDown) spawnFlames(flames, nodes[0]!, nodeAngle(nodes, 0))

      const W = canvas.width
      const H = canvas.height
      ctx.clearRect(0, 0, W, H)
      ctx.fillStyle = '#f7eedb'
      ctx.fillRect(0, 0, W, H)

      // Smooth the map offset toward the mouse-driven target
      const mapTargetX = (mouse.x / W - 0.5) * MAP_PARALLAX
      const mapTargetY = (mouse.y / H - 0.5) * MAP_PARALLAX
      mapOff.x += (mapTargetX - mapOff.x) * 0.04
      mapOff.y += (mapTargetY - mapOff.y) * 0.04

      if (mapImage !== null) {
        // Cover-scale: fill the canvas, centered, preserving aspect ratio
        const imgAspect = mapImage.width / mapImage.height
        const canvasAspect = W / H
        let dw: number, dh: number
        if (canvasAspect > imgAspect) { dw = W;               dh = W / imgAspect }
        else                          { dw = H * imgAspect;   dh = H             }
        ctx.save()
        ctx.globalAlpha = MAP_OPACITY
        ctx.drawImage(mapImage, (W - dw) / 2 + mapOff.x, (H - dh) / 2 + mapOff.y, dw, dh)
        ctx.restore()
      }

      ctx.font = FONT
      ctx.textBaseline = 'top'
      ctx.fillStyle = '#2a1505'

      let cursor: LayoutCursor = { segmentIndex: 0, graphemeIndex: 0 }
      let y = MARGIN
      while (y < H - MARGIN / 2) {
        const { leftX, leftW, rightX, rightW } = getTextSegments(y, nodes, flames, W)

        if (leftW >= MIN_COL_W) {
          const line = layoutNextLine(prepared, cursor, leftW)
          if (line === null) break
          cursor = line.end
          ctx.fillText(line.text, leftX, y)
        }
        if (rightW >= MIN_COL_W) {
          const line = layoutNextLine(prepared, cursor, rightW)
          if (line !== null) { cursor = line.end; ctx.fillText(line.text, rightX, y) }
        }

        y += LINE_HEIGHT
      }

      drawFlames(ctx, flames)
      drawDragon(ctx, nodes, images, wingImage, now)
      animId = requestAnimationFrame(render)
    }

    return () => {
      cancelAnimationFrame(animId)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mouseup',   onMouseUp)
      window.removeEventListener('resize', resize)
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      style={{ display: 'block', position: 'fixed', inset: 0, cursor: 'none' }}
    />
  )
}
