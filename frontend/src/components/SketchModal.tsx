import { useEffect, useRef, useState } from 'react'

type SketchModalProps = {
  onClose: () => void
  onAttachSketch: (file: File) => void
}

const COLORS = ['#f8fafc', '#a78bfa', '#60a5fa', '#4ade80', '#facc15', '#f87171']

export function SketchModal({ onClose, onAttachSketch }: SketchModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const historyRef = useRef<ImageData[]>([])
  const drawingRef = useRef(false)
  const [color, setColor] = useState('#f8fafc')
  const [brushSize, setBrushSize] = useState(4)
  const [isEraser, setIsEraser] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#0f172a'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    historyRef.current = [ctx.getImageData(0, 0, canvas.width, canvas.height)]
  }, [])

  const getCoords = (
    event: React.PointerEvent<HTMLCanvasElement>
  ): { x: number; y: number } => {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) * canvas.width) / rect.width,
      y: ((event.clientY - rect.top) * canvas.height) / rect.height,
    }
  }

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    event.currentTarget.setPointerCapture(event.pointerId)
    drawingRef.current = true
    const { x, y } = getCoords(event)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = isEraser ? brushSize * 3 : brushSize
    ctx.strokeStyle = isEraser ? '#0f172a' : color
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const { x, y } = getCoords(event)
    ctx.lineTo(x, y)
    ctx.stroke()
  }

  const handlePointerUp = () => {
    if (!drawingRef.current) return
    drawingRef.current = false
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    historyRef.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height))
    if (historyRef.current.length > 25) {
      historyRef.current.shift()
    }
  }

  const handleUndo = () => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || historyRef.current.length <= 1) return
    historyRef.current.pop()
    const prev = historyRef.current[historyRef.current.length - 1]
    if (prev) ctx.putImageData(prev, 0, 0)
  }

  const handleClear = () => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    ctx.fillStyle = '#0f172a'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    historyRef.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height))
  }

  const handleAttach = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.toBlob((blob) => {
      if (!blob) return
      const file = new File([blob], `sketch-${Date.now()}.png`, {
        type: 'image/png',
      })
      onAttachSketch(file)
      onClose()
    }, 'image/png')
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card sketch-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="library-modal-header">
          <h3>Sketch & Attach</h3>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
        </div>

        <div className="sketch-toolbar">
          <div className="sketch-colors">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`sketch-swatch ${
                  !isEraser && color === c ? 'active' : ''
                }`}
                style={{ backgroundColor: c }}
                onClick={() => {
                  setIsEraser(false)
                  setColor(c)
                }}
                aria-label={`Select color ${c}`}
              />
            ))}
          </div>

          <label className="sketch-size-label">
            Size
            <input
              type="range"
              min={2}
              max={14}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
            />
          </label>

          <button
            type="button"
            className={`btn-secondary ${isEraser ? 'active-tool' : ''}`}
            onClick={() => setIsEraser((prev) => !prev)}
          >
            Eraser
          </button>
          <button type="button" className="btn-secondary" onClick={handleUndo}>
            Undo
          </button>
          <button type="button" className="btn-secondary" onClick={handleClear}>
            Clear
          </button>
        </div>

        <canvas
          ref={canvasRef}
          width={720}
          height={420}
          className="sketch-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />

        <div className="modal-actions">
          <button type="button" className="btn-primary" onClick={handleAttach}>
            Attach Sketch
          </button>
        </div>
      </div>
    </div>
  )
}
