import { useEffect, useRef } from 'react'
import { prepareWithSegments, layoutNextLine, type LayoutCursor } from '@chenglou/pretext'
import './App.css'

const TEXT =
  `Here begins the account of the small folk of the western shires, those stout and unhurried creatures who kept their pantries full and their windows round and their pipes ever lit with leaf. They paid little mind to the wide world beyond their hedgerows, and the wide world paid little mind to them, which suited both parties well enough. Yet there came a time when the shadow in the eastern mountains stretched its fingers westward, and even the most contented hobbit could not ignore the dimming of the stars. A wandering grey pilgrim had long walked among the free peoples, carrying news and riddles in equal measure, and it was he who first understood that a certain gleaming trinket — lost in a cold river, passed between trembling hands, hoarded in the deep roots of a mountain — was in truth the keystone of an ancient darkness. Nine kings of men had faded into wraiths for lesser gifts. Three elven rings burned bright but could not stand against it. Seven dwarf-lords had received their own and grown rich and stubborn and ultimately unmoved. But this one, the one that whispered and promised, had to be unnade in the only fire that had shaped it. So it fell to a fellowship most unlikely: a wizard old as weather, an heir of a broken throne, an elf of the woodland realm, a dwarf with jewels in his beard, a pair of wandering men, and four hobbits who had never in their lives walked more than a day from home. They went south through mines older than memory, east across plains where horses ran like wind, and at last into a land where the very air tasted of ash and the sky was the color of a bruise. The small one carried the trinket and felt its weight grow with every step, not in his pocket but behind his eyes.`

const FONT_SIZE = 17
const LINE_HEIGHT = 27
const FONT = `${FONT_SIZE}px Palatino, "Palatino Linotype", Georgia, serif`
const MARGIN = 128
const MAX_TEXT_W = 900
const COLLISION_R = 88
const GAP = 18

// ── illustration ──────────────────────────────────────────────────────────────

function drawOwl(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  ctx.save()
  ctx.translate(cx, cy)

  // parchment disc
  const disc = ctx.createRadialGradient(0, 0, 10, 0, 0, COLLISION_R)
  disc.addColorStop(0, '#e8d8a8')
  disc.addColorStop(1, '#d4b97a')
  ctx.beginPath()
  ctx.arc(0, 0, COLLISION_R, 0, Math.PI * 2)
  ctx.fillStyle = disc
  ctx.fill()

  // outer ring + inner ring
  ctx.strokeStyle = '#7a4f1a'
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.arc(0, 0, COLLISION_R - 3, 0, Math.PI * 2)
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.arc(0, 0, COLLISION_R - 13, 0, Math.PI * 2)
  ctx.stroke()

  // ring dots
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    const r = COLLISION_R - 8
    ctx.beginPath()
    ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 2, 0, Math.PI * 2)
    ctx.fillStyle = '#7a4f1a'
    ctx.fill()
  }

  ctx.fillStyle = '#3d2005'

  // body
  ctx.beginPath()
  ctx.ellipse(0, 12, 21, 30, 0, 0, Math.PI * 2)
  ctx.fill()

  // head
  ctx.beginPath()
  ctx.arc(0, -22, 21, 0, Math.PI * 2)
  ctx.fill()

  // ear tufts
  ctx.beginPath()
  ctx.moveTo(-9, -38); ctx.lineTo(-19, -54); ctx.lineTo(-1, -42); ctx.closePath()
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(9, -38); ctx.lineTo(19, -54); ctx.lineTo(1, -42); ctx.closePath()
  ctx.fill()

  // eyes — white sclera
  ctx.fillStyle = '#fff9e8'
  ctx.beginPath(); ctx.arc(-9, -23, 8, 0, Math.PI * 2); ctx.fill()
  ctx.beginPath(); ctx.arc(9, -23, 8, 0, Math.PI * 2); ctx.fill()

  // pupils
  ctx.fillStyle = '#1a0800'
  ctx.beginPath(); ctx.arc(-9, -23, 4.5, 0, Math.PI * 2); ctx.fill()
  ctx.beginPath(); ctx.arc(9, -23, 4.5, 0, Math.PI * 2); ctx.fill()

  // eye glint
  ctx.fillStyle = '#fff'
  ctx.beginPath(); ctx.arc(-7, -25, 1.5, 0, Math.PI * 2); ctx.fill()
  ctx.beginPath(); ctx.arc(11, -25, 1.5, 0, Math.PI * 2); ctx.fill()

  // beak
  ctx.fillStyle = '#a06820'
  ctx.beginPath()
  ctx.moveTo(0, -15); ctx.lineTo(-6, -8); ctx.lineTo(6, -8); ctx.closePath()
  ctx.fill()

  // belly feather lines
  ctx.strokeStyle = '#2a1200'
  ctx.lineWidth = 1
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath()
    ctx.moveTo(i * 8, 0)
    ctx.quadraticCurveTo(i * 14, 15, i * 8, 30)
    ctx.stroke()
  }

  // wings (outlined)
  ctx.lineWidth = 1.5
  ctx.strokeStyle = '#2a1200'
  // left wing
  ctx.beginPath()
  ctx.moveTo(-21, 2)
  ctx.bezierCurveTo(-42, 8, -42, 28, -24, 38)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(-21, 14)
  ctx.bezierCurveTo(-36, 18, -34, 32, -21, 38)
  ctx.stroke()
  // right wing
  ctx.beginPath()
  ctx.moveTo(21, 2)
  ctx.bezierCurveTo(42, 8, 42, 28, 24, 38)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(21, 14)
  ctx.bezierCurveTo(36, 18, 34, 32, 21, 38)
  ctx.stroke()

  // talons
  ctx.lineWidth = 2
  ctx.strokeStyle = '#5a3010'
  for (const [sx, dirs] of [[-8, [-1, 0, 1]], [8, [-1, 0, 1]]] as [number, number[]][]) {
    for (const d of dirs) {
      ctx.beginPath()
      ctx.moveTo(sx, 42)
      ctx.lineTo(sx + d * 8, 54)
      ctx.stroke()
    }
  }

  ctx.restore()
}

const MIN_COL_W = 60

// Returns the left and right available segments for a given line y,
// accounting for the circular collision body of the illustration.
function getSegments(
  y: number,
  ix: number,
  iy: number,
  canvasW: number,
): { leftX: number; leftW: number; rightX: number; rightW: number } {
  const blockW = Math.min(MAX_TEXT_W, canvasW - MARGIN * 2)
  const blockX = (canvasW - blockW) / 2

  const center = y + LINE_HEIGHT / 2
  const dy = center - iy
  const r = COLLISION_R + GAP

  if (Math.abs(dy) >= r) {
    return { leftX: blockX, leftW: blockW, rightX: 0, rightW: 0 }
  }

  const halfChord = Math.sqrt(r * r - dy * dy)
  const leftEdge = ix - halfChord
  const rightEdge = ix + halfChord

  return {
    leftX: blockX,
    leftW: Math.max(0, leftEdge - blockX),
    rightX: rightEdge,
    rightW: Math.max(0, blockX + blockW - rightEdge),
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
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
    }
    resize()
    window.addEventListener('resize', resize)

    const target = { x: canvas.width / 2, y: canvas.height / 2 }
    const pos = { x: canvas.width / 2, y: canvas.height / 2 }

    const onMouseMove = (e: MouseEvent) => {
      target.x = e.clientX
      target.y = e.clientY
    }
    window.addEventListener('mousemove', onMouseMove)

    const prepared = prepareWithSegments(TEXT, FONT)

    function render() {
      // smooth follow
      pos.x += (target.x - pos.x) * 0.08
      pos.y += (target.y - pos.y) * 0.08

      const W = canvas.width
      const H = canvas.height

      ctx.clearRect(0, 0, W, H)

      // parchment background
      ctx.fillStyle = '#f7eedb'
      ctx.fillRect(0, 0, W, H)

      // // faint ruled lines
      // ctx.strokeStyle = 'rgba(160, 130, 80, 0.12)'
      // ctx.lineWidth = 1
      // for (let ly = MARGIN; ly < H; ly += LINE_HEIGHT) {
      //   ctx.beginPath(); ctx.moveTo(0, ly); ctx.lineTo(W, ly); ctx.stroke()
      // }

      // text
      ctx.font = FONT
      ctx.textBaseline = 'top'
      ctx.fillStyle = '#2a1505'

      let cursor: LayoutCursor = { segmentIndex: 0, graphemeIndex: 0 }
      let y = MARGIN

      while (y < H - MARGIN / 2) {
        const { leftX, leftW, rightX, rightW } = getSegments(y, pos.x, pos.y, W)

        if (leftW >= MIN_COL_W) {
          const line = layoutNextLine(prepared, cursor, leftW)
          if (line === null) break
          cursor = line.end
          ctx.fillText(line.text, leftX, y)
        }

        // If there's also room on the right, fill it with the next chunk of text
        if (rightW >= MIN_COL_W) {
          const line = layoutNextLine(prepared, cursor, rightW)
          if (line !== null) {
            cursor = line.end
            ctx.fillText(line.text, rightX, y)
          }
        }

        y += LINE_HEIGHT
      }

      drawOwl(ctx, pos.x, pos.y)

      animId = requestAnimationFrame(render)
    }

    document.fonts.ready.then(() => {
      animId = requestAnimationFrame(render)
    })
    return () => {
      cancelAnimationFrame(animId)
      window.removeEventListener('mousemove', onMouseMove)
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
