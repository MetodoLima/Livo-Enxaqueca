export type Rect = { x: number; y: number; width: number; height: number };
export type Geometry = {
  viewport: Rect;
  safe: Rect;
  target: Rect | null;
  scroll: Rect | null;
  tabBar: Rect | null;
};

const PADDING = 8;
const GUTTER = 12;
const GAP = 12;
const LARGE_TARGET_RATIO = 0.6;

const right = (rect: Rect) => rect.x + rect.width;
const bottom = (rect: Rect) => rect.y + rect.height;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function validRect(rect: Rect | null | undefined): rect is Rect {
  return !!rect && Object.values(rect).every(Number.isFinite) && rect.width > 0 && rect.height > 0;
}

function intersect(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, width: Math.max(0, Math.min(right(a), right(b)) - x), height: Math.max(0, Math.min(bottom(a), bottom(b)) - y) };
}

export function toSurface(rect: Rect, surface: Rect): Rect {
  return { ...rect, x: rect.x - surface.x, y: rect.y - surface.y };
}

export function sameGeometry(a: Geometry | null, b: Geometry | null, tolerance: number) {
  if (!a || !b) return a === b;
  return (['viewport', 'safe', 'target', 'scroll', 'tabBar'] as const).every((key) => {
    const first = a[key];
    const second = b[key];
    if (!first || !second) return first === second;
    return (['x', 'y', 'width', 'height'] as const).every((field) => Math.abs(first[field] - second[field]) <= tolerance);
  });
}

export function tooltipWidth(safeWidth: number) {
  return Math.max(0, Math.min(420, safeWidth - 2 * GUTTER));
}

export function layoutSpotlight({ viewport, safe, target, scroll, tabBar, tooltipHeight, tooltipGap = GAP }: {
  viewport: Rect;
  safe: Rect;
  target: Rect | null;
  scroll?: Rect | null;
  tabBar?: Rect | null;
  tooltipHeight: number;
  tooltipGap?: number;
}) {
  const safeArea = intersect(viewport, safe);
  const usableBottom = validRect(tabBar) && validRect(intersect(viewport, tabBar))
    ? Math.min(bottom(safeArea), tabBar.y)
    : bottom(safeArea);
  const top = safeArea.y + GUTTER;
  const end = Math.max(top, usableBottom - GUTTER);
  const width = tooltipWidth(safeArea.width);
  const x = safeArea.x + (safeArea.width - width) / 2;
  const height = Math.min(tooltipHeight, end - top);
  const fallback = {
    spotlight: null, tooltip: { x, y: top + (end - top - height) / 2, width, height },
    arrow: null, side: null, scrollTargetY: null,
  };
  if (!validRect(target) || !validRect(safeArea)) return fallback;

  const visibleArea = validRect(scroll) ? intersect(safeArea, scroll) : safeArea;
  const visibleTarget = intersect(target, visibleArea);
  const largeTarget = target.height >= (end - top) * LARGE_TARGET_RATIO;
  // For a picker taller than its own scroll viewport, use its real visible extent.
  const oversized = validRect(scroll) && target.height > visibleArea.height;
  const visibleOversized = oversized && validRect(visibleTarget)
    && visibleTarget.height >= visibleArea.height * LARGE_TARGET_RATIO
    && visibleTarget.width >= target.width - 0.5;
  const fullyVisible = visibleTarget.width >= target.width - 0.5 && visibleTarget.height >= target.height - 0.5;
  const highlighted = fullyVisible ? target : visibleOversized ? visibleTarget : null;
  const spotlight = highlighted ? intersect({
    x: highlighted.x - PADDING, y: highlighted.y - PADDING,
    width: highlighted.width + 2 * PADDING, height: highlighted.height + 2 * PADDING,
  }, visibleArea) : null;

  const above = spotlight ? Math.max(0, Math.min(end, spotlight.y - tooltipGap) - top) : 0;
  const belowStart = spotlight ? Math.max(top, bottom(spotlight) + tooltipGap) : end;
  const below = Math.max(0, end - belowStart);
  const side = below >= tooltipHeight ? 'below' : above >= tooltipHeight ? 'above' : below >= above ? 'below' : 'above';

  let scrollTargetY: number | null = null;
  if (validRect(scroll) && (!fullyVisible || Math.max(above, below) < tooltipHeight)) {
    const first = visibleArea.y;
    const last = bottom(visibleArea) - target.height;
    if (first <= last) {
      const lower = Math.min(last, end - tooltipHeight - tooltipGap - PADDING - target.height);
      const higher = Math.max(first, top + tooltipHeight + tooltipGap + PADDING);
      const candidate = first <= lower ? clamp(target.y, first, lower)
        : higher <= last ? clamp(target.y, higher, last)
        : clamp(target.y, first, last);
      if (Math.abs(candidate - target.y) > 0.5) scrollTargetY = candidate;
    } else if (oversized) {
      const lastWithUsefulHighlight = bottom(visibleArea) - visibleArea.height * LARGE_TARGET_RATIO;
      const higher = Math.max(visibleArea.y, top + tooltipHeight + tooltipGap + PADDING);
      if (higher <= lastWithUsefulHighlight && Math.abs(higher - target.y) > 0.5) {
        scrollTargetY = higher;
      } else if (!visibleOversized && target.y > visibleArea.y) {
        scrollTargetY = visibleArea.y;
      }
    }
  }

  const space = side === 'below' ? below : above;
  if (!validRect(spotlight) || tooltipHeight <= 0 || space < tooltipHeight) {
    if (largeTarget && validRect(spotlight) && height > 0) {
      // When the full target and copy cannot sit side by side, dock at the edge
      // with the most free space. Keep the real spotlight and omit its arrow.
      const y = side === 'below' ? end - height : top;
      return { ...fallback, spotlight, tooltip: { x, y, width, height }, scrollTargetY };
    }
    return { ...fallback, scrollTargetY };
  }

  const panelHeight = tooltipHeight;
  const y = side === 'below' ? belowStart : top + above - panelHeight;
  const tooltip = { x, y, width, height: panelHeight };
  const arrow = {
    x: clamp(target.x + target.width / 2, x + GAP, right(tooltip) - GAP),
    tipY: side === 'below' ? bottom(spotlight) : spotlight.y,
    baseY: side === 'below' ? tooltip.y : bottom(tooltip),
    direction: side === 'below' ? 'up' as const : 'down' as const,
  };
  return { spotlight, tooltip, arrow, side, scrollTargetY };
}
