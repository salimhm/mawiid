import { describe, expect, test } from 'bun:test'
import { tileLayout } from './tileLayout'

const ratio = ({ tileWidth, tileHeight }) => tileWidth / tileHeight

describe('tile layout', () => {
  test('four people on a wide stage are two by two, never four thin strips', () => {
    const layout = tileLayout(4, 1360, 560, 12)
    expect(layout).toMatchObject({ cols: 2, rows: 2, scroll: false })
    expect(ratio(layout)).toBeCloseTo(16 / 9, 1)
  })

  test('two people sit side by side on a desktop and one above the other on a phone', () => {
    expect(tileLayout(2, 1360, 560, 12)).toMatchObject({ cols: 2, rows: 1 })
    expect(tileLayout(2, 360, 560, 8)).toMatchObject({ cols: 1, rows: 2 })
  })

  test('a low stage (captions made bigger) puts four people in one row', () => {
    expect(tileLayout(4, 1360, 260, 12)).toMatchObject({ cols: 4, rows: 1, scroll: false })
  })

  test('tiles always fit the stage and keep a camera-like shape', () => {
    for (const [width, height] of [[1360, 560], [1900, 900], [800, 500], [360, 560], [390, 300]]) {
      for (let count = 1; count <= 30; count++) {
        const layout = tileLayout(count, width, height, 8)
        expect(layout.cols * layout.rows).toBeGreaterThanOrEqual(count)
        expect(layout.cols * layout.tileWidth + (layout.cols - 1) * 8).toBeLessThanOrEqual(width)
        if (!layout.scroll)
          expect(layout.rows * layout.tileHeight + (layout.rows - 1) * 8).toBeLessThanOrEqual(height)
        expect(ratio(layout)).toBeLessThan(1.82)
        expect(ratio(layout)).toBeGreaterThan(0.74)
      }
    }
  })

  test('a crowd on a phone scrolls instead of shrinking away', () => {
    const layout = tileLayout(30, 360, 560, 8)
    expect(layout.scroll).toBe(true)
    expect(layout.tileWidth).toBeGreaterThanOrEqual(150)
  })

  test('nothing to lay out until the stage is measured', () => {
    expect(tileLayout(4, 0, 0, 12)).toBe(null)
    expect(tileLayout(0, 1360, 560, 12)).toBe(null)
  })
})
