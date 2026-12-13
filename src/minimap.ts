import { clamp, type Point, type World } from './data'

// Map.blp already includes black bars around the playable rectangle on non-square maps.
export function minimap(w: World, size: number) {
  const { left, right, bottom, top } = w.bounds
  const width = right - left,
    height = top - bottom
  const scale = size / Math.max(width, height)
  const x0 = (size - width * scale) / 2,
    y0 = (size - height * scale) / 2
  return {
    project: (p: Point) => ({
      x: x0 + (p.x - left) * scale,
      y: y0 + (top - p.y) * scale,
    }),
    unproject: (p: Point) => ({
      x: clamp(left + (p.x - x0) / scale, left, right),
      y: clamp(top - (p.y - y0) / scale, bottom, top),
    }),
    fog(ctx: CanvasRenderingContext2D, mask: HTMLCanvasElement) {
      const sx = mask.width / w.cols,
        sy = mask.height / w.rows
      ctx.drawImage(
        mask,
        left * sx,
        (w.rows - top) * sy,
        width * sx,
        height * sy,
        x0,
        y0,
        width * scale,
        height * scale,
      )
    },
  }
}
