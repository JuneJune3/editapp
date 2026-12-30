import qrcode from 'qrcode-generator'
import { useMemo } from 'react'

/** A QR code drawn as one crisp shape. Any phone camera can read it. */
export function QR({ text, size = 156 }: { text: string; size?: number }) {
  const [n, d] = useMemo(() => {
    const q = qrcode(0, 'M')
    q.addData(text)
    q.make()
    const n = q.getModuleCount()
    let d = ''
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`
    return [n, d] as const
  }, [text])
  return (
    <svg
      className="c-qr"
      width={size}
      height={size}
      viewBox={`-2 -2 ${n + 4} ${n + 4}`}
      role="img"
      aria-label="QR code with the invite link"
      shapeRendering="crispEdges"
    >
      <rect x="-2" y="-2" width={n + 4} height={n + 4} fill="#fff" rx="1.5" />
      <path d={d} fill="#121316" />
    </svg>
  )
}
