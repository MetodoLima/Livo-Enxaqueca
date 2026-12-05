import type { ScrollView } from 'react-native';

type Metrics = { y: number; contentHeight?: number; viewportHeight?: number };
const metrics = new WeakMap<ScrollView, Metrics>();

export function updateScrollMetrics(scroll: ScrollView | null, patch: Partial<Metrics>) {
  if (scroll) metrics.set(scroll, { y: 0, ...metrics.get(scroll), ...patch });
}

export function getScrollMetrics(scroll: ScrollView) {
  return metrics.get(scroll);
}
