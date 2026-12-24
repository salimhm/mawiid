// How the people in a meeting are arranged: the arrangement that gives everyone the largest
// tile, with each tile kept close to the shape of a camera picture. Without that shape limit
// a wide window turns tiles into thin strips, or a phone turns them into tall slivers.

const WIDEST = 16 / 9
// The narrowest a tile gets: 4:3 on a wide stage, portrait 3:4 on a tall one (a phone).
const NARROWEST_WIDE = 4 / 3
const NARROWEST_TALL = 3 / 4

// Below this width a tile is too small to recognize anyone: the grid scrolls instead.
const MIN_TILE_WIDTH = 150

// count people in width x height px → { cols, rows, tileWidth, tileHeight, scroll }.
// null until there is something to lay out (no one yet, or the stage is not measured).
export function tileLayout(count, width, height, gap = 0) {
  if (count < 1 || width <= 0 || height <= 0)
    return null

  const narrowest = width >= height ? NARROWEST_WIDE : NARROWEST_TALL
  let best = null

  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols)
    const cellWidth = (width - gap * (cols - 1)) / cols
    const cellHeight = (height - gap * (rows - 1)) / rows
    if (cellWidth <= 0 || cellHeight <= 0)
      continue
    const tileWidth = Math.floor(Math.min(cellWidth, cellHeight * WIDEST))
    const tileHeight = Math.floor(Math.min(cellHeight, tileWidth / narrowest))
    if (!best || tileWidth * tileHeight > best.tileWidth * best.tileHeight)
      best = { cols, rows, tileWidth, tileHeight, scroll: false }
  }

  const minWidth = Math.min(MIN_TILE_WIDTH, width)
  if (best && best.tileWidth >= minWidth)
    return best

  // Too many people to fit: as many columns as stay readable, and the rest by scrolling.
  const cols = Math.min(count, Math.max(1, Math.floor((width + gap) / (minWidth + gap))))
  const tileWidth = Math.floor((width - gap * (cols - 1)) / cols)
  return {
    cols,
    rows: Math.ceil(count / cols),
    tileWidth,
    tileHeight: Math.floor(tileWidth / WIDEST),
    scroll: true,
  }
}
