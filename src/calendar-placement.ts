/** Coordinates are relative to the calendar pane, including in split views. */
export function placeDetail(
  pane: DOMRect, row: DOMRect, width: number, height: number, clickFraction: number,
) {
  const margin = 8;
  const gap = 11;
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  const pointer = (value: number, size: number) => clamp(value, 18, size - 18);
  const x = row.left - pane.left;
  const y = row.top - pane.top;
  const right = x + row.width + gap;
  const left = x - width - gap;
  const fitsRight = right + width <= pane.width - margin;
  if (fitsRight || left >= margin) {
    // Keep the title near the selected chip, sliding up only as needed.
    const maxHeight = pane.height - margin * 2;
    const center = y + row.height / 2;
    const size = Math.min(height, maxHeight);
    const top = clamp(center - 28, margin, pane.height - margin - size);
    return {
      left: fitsRight ? right : left, top, maxHeight,
      side: fitsRight ? "right" : "left", tip: pointer(center - top, size),
    };
  }

  // Full-width list rows and narrow panes need vertical placement. Keep the
  // card near the part of the row that was clicked, even after a resize.
  const below = pane.height - margin - y - row.height - gap;
  const above = y - gap - margin;
  const down = below >= height || below >= above;
  const maxHeight = Math.max(1, down ? below : above);
  const point = x + row.width * clickFraction;
  const start = clamp(point - width / 2, margin, pane.width - width - margin);
  return {
    left: start, top: down ? y + row.height + gap : y - gap - Math.min(height, maxHeight),
    maxHeight, side: down ? "below" : "above", tip: pointer(point - start, width),
  };
}
