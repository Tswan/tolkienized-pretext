import { useEffect, useRef } from 'react'
import { prepareWithSegments, layoutNextLine, type LayoutCursor } from '@chenglou/pretext'
import './App.css'

const TEXT =
  `In the year of our Lord, when the great manuscript was first illuminated by the monks of the northern scriptorium, the words were set down with care and devotion. Each letter was formed with deliberate strokes, each line measured against the ruled margins of the vellum page. The illuminators worked by candlelight, their breath visible in the cold air of the stone chamber. Gold leaf was applied to the initial capitals with a fine brush, and lapis lazuli from distant mountains was ground into pigment for the deep blue of the borders. The text itself was copied from an earlier exemplar, now lost to fire and time, but preserved here in this faithful transcription. Around the margins, creatures of imagination and faith were painted: serpents and angels, acanthus leaves and grape vines, birds with human faces and fish with wings. These were not mere decoration but a second text, readable by those who knew the language of symbols, speaking of eternal things in the tongue of living forms. The manuscript was bound in oak boards covered with leather, its spine reinforced with cord. It passed through many hands over the centuries, surviving wars and floods and the dissolution of monasteries, until it came to rest in its current home, where scholars still puzzle over its marginalia and debate the identity of its unknown scribes.`

const FONT_SIZE = 17
const LINE_HEIGHT = 27
const FONT = `${FONT_SIZE}px Palatino, "Palatino Linotype", Georgia, serif`
const MARGIN = 48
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
  const center = y + LINE_HEIGHT / 2
  const dy = center - iy
  const r = COLLISION_R + GAP
  const fullW = canvasW - MARGIN * 2

  if (Math.abs(dy) >= r) {
    // No intersection — one full-width segment on the left slot, none on right
    return { leftX: MARGIN, leftW: fullW, rightX: 0, rightW: 0 }
  }

  const halfChord = Math.sqrt(r * r - dy * dy)
  const leftEdge = ix - halfChord
  const rightEdge = ix + halfChord

  return {
    leftX: MARGIN,
    leftW: Math.max(0, leftEdge - MARGIN),
    rightX: rightEdge,
    rightW: Math.max(0, canvasW - rightEdge - MARGIN),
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

      // faint ruled lines
      ctx.strokeStyle = 'rgba(160, 130, 80, 0.12)'
      ctx.lineWidth = 1
      for (let ly = MARGIN; ly < H; ly += LINE_HEIGHT) {
        ctx.beginPath(); ctx.moveTo(0, ly); ctx.lineTo(W, ly); ctx.stroke()
      }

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

    animId = requestAnimationFrame(render)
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
