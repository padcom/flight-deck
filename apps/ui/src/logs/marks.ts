// Draws a log's modes, errors, events and messages over its graphs: a line at the time of each, with its words beside it.
import type uPlot from 'uplot'
import type { Mark } from './notes'

/** The colour of each kind. */
const COLOURS: Readonly<Record<Mark['kind'], string>> = {
  modes: '#ffd166', errors: '#ff6b6b', events: '#90be6d', messages: '#9fb0c3',
}

/** The least room between the words of two marks (px). */
const ROOM = 14

/**
 * Draws a mark's line, and its words beside it from the top down.
 *
 * @param plot the graphs
 * @param mark the mark
 * @param x where (canvas px)
 * @param worded whether there is room for its words
 */
function drawMark(plot: uPlot, mark: Mark, x: number, worded: boolean): void {
  const { ctx, bbox } = plot
  ctx.strokeStyle = COLOURS[mark.kind]
  ctx.fillStyle = COLOURS[mark.kind]
  ctx.beginPath()
  ctx.moveTo(x, bbox.top)
  ctx.lineTo(x, bbox.top + bbox.height)
  ctx.stroke()

  if (worded) {
    ctx.save()
    ctx.translate(x + 3, bbox.top + 4)
    ctx.rotate(Math.PI / 2)
    ctx.fillText(mark.text, 0, 0)
    ctx.restore()
  }
}

/**
 * What draws marks over graphs.
 *
 * @param marks the marks, in order of time
 * @returns a uPlot hook
 */
export function marker(marks: readonly Mark[]): (plot: uPlot) => void {
  return plot => {
    const { ctx, bbox } = plot
    const ratio = devicePixelRatio
    let free = -Infinity
    ctx.save()
    ctx.beginPath()
    ctx.rect(bbox.left, bbox.top, bbox.width, bbox.height)
    ctx.clip()
    ctx.font = `${11 * ratio}px sans-serif`
    ctx.textBaseline = 'bottom'
    ctx.textAlign = 'left'
    ctx.lineWidth = ratio
    ctx.globalAlpha = 0.8
    marks.forEach(mark => {
      const x = plot.valToPos(mark.time, 'x', true)
      const worded = x >= free && x >= bbox.left
      drawMark(plot, mark, x, worded)
      free = worded ? x + ROOM * ratio : free
    })
    ctx.restore()
  }
}
