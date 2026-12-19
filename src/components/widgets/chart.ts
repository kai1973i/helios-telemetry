export function linePath(
  values: number[],
  x0: number,
  y0: number,
  w: number,
  h: number,
  min: number,
  max: number,
): string {
  if (values.length === 0) return ''
  const span = max - min || 1
  return values
    .map((value, i) => {
      const x = x0 + (values.length === 1 ? w / 2 : (i / (values.length - 1)) * w)
      const y = y0 + h - ((value - min) / span) * h
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`
    })
    .join(' ')
}

export function areaPath(
  values: number[],
  x0: number,
  y0: number,
  w: number,
  h: number,
  min: number,
  max: number,
): string {
  const line = linePath(values, x0, y0, w, h, min, max)
  if (!line) return ''
  const bottom = (y0 + h).toFixed(2)
  return `${line} L${(x0 + w).toFixed(2)},${bottom} L${x0.toFixed(2)},${bottom} Z`
}

/** Angle in degrees, math convention: 0 = right, 90 = up, 180 = left. */
export function polarPoint(cx: number, cy: number, r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180
  return [cx + r * Math.cos(a), cy - r * Math.sin(a)]
}

/** Arc across the top of a circle. Pass startDeg > endDeg (e.g. 180 -> 0). */
export function describeArc(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
): string {
  const [sx, sy] = polarPoint(cx, cy, r, startDeg)
  const [ex, ey] = polarPoint(cx, cy, r, endDeg)
  const large = Math.abs(startDeg - endDeg) > 180 ? 1 : 0
  return `M${sx.toFixed(2)},${sy.toFixed(2)} A${r},${r} 0 ${large} 1 ${ex.toFixed(2)},${ey.toFixed(2)}`
}
