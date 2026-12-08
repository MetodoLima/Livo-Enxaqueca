import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AccessibilityInfo, BackHandler, PixelRatio, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { cancelAnimation, runOnJS, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Path, Rect as SvgRect } from 'react-native-svg';
import { getScrollMetrics } from '@/components/ui/scrollMetrics';
import { createMeasurementBudget, createTutorialTransition, MEASUREMENT_FRAME_LIMIT } from './tutorialTransition';
import Button from '@/components/ui/Button';
import Text from '@/components/ui/Text';
import { layoutSpotlight, sameGeometry, toSurface, validRect, type Geometry, type Rect } from './spotlightGeometry';
import type { TutorialAction } from './tutorialStorage';

export type SpotlightTarget = { view: View; scroll?: RefObject<ScrollView | null> };

type Props = {
  stepId: string;
  sameSurfaceTargets: boolean;
  tooltipGap?: number;
  title: string;
  instruction: string;
  target?: string;
  position: number;
  count: number;
  getTarget: () => SpotlightTarget | undefined;
  getTabBar?: () => SpotlightTarget | undefined;
  onAction: (action: TutorialAction | 'start') => void;
};

type NativeMeasure = Pick<View, 'measureInWindow'>;
type PanelPart = 'header' | 'body' | 'footer';
type PanelMeasurements = { id: string } & Partial<Record<PanelPart, number>>;
const PANEL_PADDING = 8;
const PANEL_GAP = 4;
const PANEL_BORDER = 1;

function readWindowRects(
  nodes: Record<keyof Geometry, NativeMeasure | null | undefined>,
  done: (rects: Geometry | null) => void,
) {
  const results = { viewport: null, safe: null, target: null, scroll: null, tabBar: null } as Record<keyof Geometry, Rect | null>;
  const keys = Object.keys(results) as (keyof Geometry)[];
  let remaining = keys.length;
  for (const key of keys) {
    const receive = (rect: Rect | null) => {
      results[key] = validRect(rect) ? rect : null;
      if (--remaining === 0) {
        const { viewport, safe } = results;
        done(viewport && safe ? { ...results, viewport, safe } : null);
      }
    };
    const node = nodes[key];
    if (node) node.measureInWindow((x, y, width, height) => receive({ x, y, width, height }));
    else receive(null);
  }
}

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedRect = Animated.createAnimatedComponent(SvgRect);
const EMPTY_HOLE: Rect = { x: 0, y: 0, width: 0, height: 0 };
const CLOSE_MS = 75;
const OPEN_MS = 155;
const SCROLL_FRAME_LIMIT = 45;

function collapsed(rect: Rect): Rect {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, width: 0, height: 0 };
}

export default function TutorialOverlay({ stepId, sameSurfaceTargets, tooltipGap, title, instruction, target, position, count, getTarget, getTabBar, onAction }: Props) {
  const host = useRef<View>(null);
  const safe = useRef<View>(null);
  const heading = useRef<View>(null);
  const action = useRef(onAction);
  const mountedStep = useRef(stepId);
  const [gate] = useState(createTutorialTransition);
  const [sampled, setSampled] = useState<{ id: string; token: number; geometry: Geometry; tooltipHeight: number; tooltipGap?: number; ready: boolean } | null>(null);
  const [interactive, setInteractive] = useState<number | null>(null);
  const [measurements, setMeasurements] = useState<PanelMeasurements | null>(null);
  const [hostSize, setHostSize] = useState({ width: 0, height: 0 });
  const { width, height, fontScale } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const { top, right, bottom, left } = useSafeAreaInsets();
  const welcome = !target;
  const measured = measurements?.id === stepId ? measurements : null;
  const naturalHeight = measured?.header != null && measured.body != null && measured.footer != null
    ? Math.ceil(measured.header + measured.body + measured.footer + 2 * (PANEL_PADDING + PANEL_GAP + PANEL_BORDER))
    : 0;
  const ready = sampled?.id === stepId && sampled.ready;
  const acceptNavigation = ready && sampled.token === interactive;

  function measurePanelPart(part: PanelPart, partHeight: number) {
    setMeasurements((last) => {
      if (mountedStep.current !== stepId) return last;
      if (last?.id !== stepId) return { id: stepId, [part]: partHeight };
      if (last[part] === partHeight) return last;
      return { ...last, [part]: partHeight };
    });
  }
  const animatedHole = useSharedValue<Rect>(EMPTY_HOLE);
  const textOpacity = useSharedValue(0);

  function handleAction(next: TutorialAction | 'start') {
    if (next === 'skip' || next === 'close') gate.cancel();
    else if (!gate.take(stepId)) return;
    action.current(next);
  }

  useLayoutEffect(() => {
    action.current = onAction;
  }, [onAction]);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      gate.cancel();
      action.current('close');
      return true;
    });
    return () => back.remove();
  }, [gate]);

  useLayoutEffect(() => {
    mountedStep.current = stepId;
    textOpacity.value = 0;
    setInteractive(null);
    if (!sameSurfaceTargets) {
      cancelAnimation(animatedHole);
      animatedHole.value = EMPTY_HOLE;
    }
  }, [stepId, sameSurfaceTargets, animatedHole, textOpacity]);

  useLayoutEffect(() => {
    cancelAnimation(animatedHole);
    animatedHole.value = EMPTY_HOLE;
    setSampled(null);
  }, [hostSize, width, height, fontScale, animatedHole]);

  useLayoutEffect(() => {
    if (!hostSize.width || !hostSize.height) return;
    const token = gate.begin(stepId);
    const isCurrent = () => gate.isCurrent(token);
    let frame = 0;
    let previous: Geometry | null = null;
    let latest: Geometry | null = null;
    let withinBudget = createMeasurementBudget();
    let inFlight = false;
    let finished = false;
    const tolerance = 1 / PixelRatio.get();

    function publish(geometry: Geometry | null, readyToShow: boolean) {
      if (!isCurrent() || finished) return;
      finished = true;
      cancelAnimationFrame(frame);
      const viewport = { x: 0, y: 0, ...hostSize };
      const fallback = {
        viewport,
        safe: { x: left, y: top, width: hostSize.width - left - right, height: hostSize.height - top - bottom },
        target: null, scroll: null, tabBar: null,
      };
      setSampled({ id: stepId, token, geometry: geometry ?? fallback, tooltipHeight: naturalHeight, tooltipGap, ready: readyToShow });
    }

    function sample(afterScroll: boolean) {
      if (!isCurrent() || finished) return;
      if (!withinBudget()) {
        publish(latest ? { ...latest, target: null } : null, naturalHeight > 0);
        return;
      }
      frame = requestAnimationFrame(() => sample(afterScroll));
      if (inFlight) return;
      const anchor = getTarget();
      const scroll = anchor?.scroll?.current;
      inFlight = true;
      readWindowRects({
        viewport: host.current,
        safe: safe.current,
        target: naturalHeight ? anchor?.view : null,
        scroll: naturalHeight ? scroll?.getNativeScrollRef() : null,
        tabBar: getTabBar?.()?.view,
      }, (next) => {
        inFlight = false;
        if (!isCurrent() || finished || getTarget()?.view !== anchor?.view || !next) return;
        latest = next;
        if (naturalHeight && !sameGeometry(previous, next, tolerance)) {
          previous = next;
          return;
        }
        if (!afterScroll && naturalHeight && anchor && scroll && next.scroll) {
          const desiredY = layoutSpotlight({ ...next, tooltipHeight: naturalHeight, tooltipGap }).scrollTargetY;
          const content = (scroll as ScrollView & { getInnerViewRef?: () => View | null }).getInnerViewRef?.();
          if (desiredY !== null && content) {
            cancelAnimationFrame(frame);
            const scrollTop = next.scroll.y;
            const fallback = { ...next, target: null };
            // A late relative measurement is ignored if the step or scroll surface changed.
            frame = requestAnimationFrame(() => relativeFallback(0));
            function relativeFallback(frames: number) {
              if (!isCurrent() || finished) return;
              if (frames >= MEASUREMENT_FRAME_LIMIT) publish(fallback, true);
              else frame = requestAnimationFrame(() => relativeFallback(frames + 1));
            }
            anchor.view.measureLayout(content, (_x, contentY) => {
              if (!isCurrent() || finished || getTarget()?.view !== anchor.view) return;
              cancelAnimationFrame(frame);
              const metrics = getScrollMetrics(scroll);
              const wanted = Math.max(0, contentY - (desiredY - scrollTop));
              const maxOffset = metrics?.contentHeight !== undefined && metrics.viewportHeight !== undefined
                ? Math.max(0, metrics.contentHeight - metrics.viewportHeight) : undefined;
              const destination = maxOffset === undefined ? wanted : Math.min(wanted, maxOffset);
              if (metrics && Math.abs(destination - metrics.y) <= tolerance) {
                publish(next, true);
                return;
              }
              const startScroll = () => {
                if (!isCurrent() || finished || getTarget()?.view !== anchor.view) return;
                const animated = !reducedMotion && maxOffset !== undefined;
                scroll.scrollTo({ y: destination, animated });
                let wait = 0;
                const awaitScroll = () => {
                  if (!isCurrent() || finished) return;
                  const offset = getScrollMetrics(scroll)?.y;
                  if (!animated || (offset !== undefined && Math.abs(offset - destination) <= tolerance)) {
                    previous = null;
                    latest = null;
                    withinBudget = createMeasurementBudget();
                    frame = requestAnimationFrame(() => sample(true));
                  } else if (++wait >= SCROLL_FRAME_LIMIT) {
                    publish({ ...next, target: null }, true);
                  } else {
                    frame = requestAnimationFrame(awaitScroll);
                  }
                };
                frame = requestAnimationFrame(awaitScroll);
              };
              const old = animatedHole.value;
              if (old.width > 0 && !reducedMotion) {
                animatedHole.value = withTiming(collapsed(old), { duration: CLOSE_MS }, (done) => {
                  if (done) runOnJS(startScroll)();
                });
              } else {
                animatedHole.value = EMPTY_HOLE;
                startScroll();
              }
            }, () => {
              if (isCurrent()) publish({ ...next, target: null }, true);
            });
            return;
          }
        }
        publish(next, naturalHeight > 0);
      });
    }

    frame = requestAnimationFrame(() => sample(false));
    return () => {
      gate.cancel();
      cancelAnimationFrame(frame);
      cancelAnimation(animatedHole);
    };
  }, [stepId, getTarget, getTabBar, naturalHeight, hostSize, width, height, fontScale, reducedMotion, gate, animatedHole, top, right, bottom, left, tooltipGap]);

  const geometry = sampled?.geometry;
  const placement = useMemo(() => geometry && layoutSpotlight({
    ...geometry,
    target: sampled.ready ? geometry.target : null,
    tooltipHeight: sampled.tooltipHeight || geometry.safe.height,
    tooltipGap: sampled.tooltipGap,
  }), [geometry, sampled]);
  const viewport = geometry?.viewport;
  const hole = ready && placement?.spotlight && viewport ? toSurface(placement.spotlight, viewport) : null;
  const panel = placement && viewport ? toSurface(placement.tooltip, viewport) : null;
  const arrow = acceptNavigation && placement?.arrow && viewport ? {
    x: placement.arrow.x - viewport.x, tipY: placement.arrow.tipY - viewport.y, baseY: placement.arrow.baseY - viewport.y,
  } : null;
  const scrollBody = !!(ready && panel && sampled.tooltipHeight > panel.height);
  const focused = useRef<string | null>(null);
  const unlock = (token: number) => {
    if (gate.settle(token)) setInteractive(token);
  };

  useLayoutEffect(() => {
    if (!ready) return;
    const old = animatedHole.value;
    const next = hole ?? collapsed(old);
    if (reducedMotion) {
      animatedHole.value = next;
      textOpacity.value = 1;
      unlock(sampled.token);
      return;
    }
    const nearby = old.width > 0 && Math.hypot(next.x - old.x, next.y - old.y) < hostSize.height / 2;
    if (hole && !nearby) animatedHole.value = collapsed(next);
    animatedHole.value = withTiming(next, { duration: OPEN_MS });
    const token = sampled.token;
    textOpacity.value = withTiming(1, { duration: OPEN_MS }, (done) => {
      if (done) runOnJS(unlock)(token);
    });
  }, [ready, hole?.x, hole?.y, hole?.width, hole?.height, reducedMotion, animatedHole, textOpacity, hostSize.height, sampled?.token]);

  useEffect(() => {
    if (!acceptNavigation || focused.current === stepId) return;
    const frame = requestAnimationFrame(() => {
      if (!heading.current) return;
      focused.current = stepId;
      AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus');
    });
    return () => cancelAnimationFrame(frame);
  }, [acceptNavigation, stepId]);

  const mask = `M0 0H${hostSize.width}V${hostSize.height}H0Z`;
  const maskProps = useAnimatedProps(() => ({ d: mask + roundedPath(animatedHole.value) }));
  const outlineProps = useAnimatedProps(() => ({
    ...animatedHole.value,
    opacity: animatedHole.value.width > 0 ? 1 : 0,
  }));
  const fade = useAnimatedStyle(() => ({ opacity: textOpacity.value }));
  const explanation = (
    <View onLayout={({ nativeEvent }) => measurePanelPart('body', nativeEvent.layout.height)}>
      <Text accessibilityLabel={target ? `${instruction} ${hole ? 'Área destacada' : 'Procure por'}: ${target}.` : undefined}>{instruction}</Text>
    </View>
  );
  return (
    <View ref={host} collapsable={false} style={styles.overlay} accessibilityViewIsModal
      onAccessibilityEscape={() => handleAction('close')}
      onLayout={({ nativeEvent: { layout } }) => setHostSize((current) =>
        current.width === layout.width && current.height === layout.height ? current : { width: layout.width, height: layout.height })}>
      <SafeAreaView style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View ref={safe} collapsable={false} style={styles.fill} />
      </SafeAreaView>
      <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Svg width="100%" height="100%">
          <AnimatedPath d={mask} animatedProps={maskProps} fill="rgba(0,0,0,0.76)" fillRule="evenodd" />
          <AnimatedRect animatedProps={outlineProps} rx={12} fill="none" stroke="white" strokeWidth={2} />
        </Svg>
      </View>
      {arrow && <Animated.View style={[StyleSheet.absoluteFill, fade]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Svg width="100%" height="100%">
          <Path d={`M ${arrow.x - 8} ${arrow.baseY} L ${arrow.x} ${arrow.tipY} L ${arrow.x + 8} ${arrow.baseY} Z`} fill="white" />
        </Svg>
      </Animated.View>}
      <View className="overflow-hidden rounded-lg border-line bg-surface"
        style={[styles.panel, panel
          ? { left: panel.x, top: panel.y, width: panel.width, height: panel.height, opacity: sampled?.ready ? 1 : 0 }
          : { opacity: 0, width: 1, height: 1 }]}
        pointerEvents={sampled?.ready ? 'auto' : 'none'} accessibilityElementsHidden={!sampled?.ready}
        importantForAccessibility={sampled?.ready ? 'auto' : 'no-hide-descendants'}>
        {panel && (
          <View key={stepId} style={styles.panelContent}>
            <View style={styles.header} onLayout={({ nativeEvent }) => measurePanelPart('header', nativeEvent.layout.height)}>
              <Animated.View style={[styles.headerCopy, fade]} accessibilityElementsHidden={!ready}
                importantForAccessibility={ready ? 'auto' : 'no-hide-descendants'}>
                <View ref={heading} accessible accessibilityRole="header" accessibilityLabel={title} collapsable={false}>
                  <Text variant="heading">{title}</Text>
                </View>
                {!welcome && <Text variant="caption" tone="muted">Passo {position + 1} de {count}</Text>}
              </Animated.View>
              {!welcome && <Button size="compact" title="Fechar" variant="ghost"
                accessibilityLabel="Fechar tutorial" onPress={() => handleAction('close')} />}
            </View>
            <Animated.View style={[scrollBody ? styles.scrollBody : styles.body, fade]}
              accessibilityElementsHidden={!ready} importantForAccessibility={ready ? 'auto' : 'no-hide-descendants'}>
              {scrollBody ? (
                <ScrollView keyboardShouldPersistTaps="always" style={styles.scrollBody}>
                  <Text variant="caption" tone="muted">Role para ler o restante.</Text>
                  {explanation}
                </ScrollView>
              ) : explanation}
            </Animated.View>
            <View onLayout={({ nativeEvent }) => measurePanelPart('footer', nativeEvent.layout.height)}>
              {welcome ? (
                <View style={styles.welcomeActions}>
                  <Button size="md" title="Fazer tutorial" disabled={!acceptNavigation} onPress={() => handleAction('start')} />
                  <Button size="md" title="Já sei usar o Livo" variant="secondary" onPress={() => handleAction('skip')} />
                </View>
              ) : (
                <View style={styles.actions}>
                  {position > 0 && (
                    <View style={styles.backAction}>
                      <Button size="compact" title="Voltar" variant="secondary"
                        disabled={!acceptNavigation} onPress={() => handleAction('back')} />
                    </View>
                  )}
                  <View style={styles.nextAction}>
                    <Button size="compact" title={position === count - 1 ? 'Concluir' : 'Próximo'}
                      disabled={!acceptNavigation} onPress={() => handleAction('next')} />
                  </View>
                </View>
              )}
            </View>
          </View>
        )}
      </View>
    </View>
  );
}

function roundedPath({ x, y, width, height }: Rect) {
  'worklet';
  if (width <= 0 || height <= 0) return '';
  const radius = Math.min(12, width / 2, height / 2);
  const right = x + width;
  const bottom = y + height;
  return `M${x + radius} ${y}H${right - radius}Q${right} ${y} ${right} ${y + radius}V${bottom - radius}Q${right} ${bottom} ${right - radius} ${bottom}H${x + radius}Q${x} ${bottom} ${x} ${bottom - radius}V${y + radius}Q${x} ${y} ${x + radius} ${y}Z`;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 1 },
  panel: { position: 'absolute', borderWidth: PANEL_BORDER },
  panelContent: { flex: 1, paddingHorizontal: 12, paddingVertical: PANEL_PADDING, gap: PANEL_GAP },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: PANEL_GAP },
  headerCopy: { flex: 1 },
  body: { flexShrink: 0 },
  scrollBody: { flex: 1, minHeight: 0 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: PANEL_GAP },
  backAction: { maxWidth: '48%' },
  nextAction: { marginLeft: 'auto', maxWidth: '48%' },
  welcomeActions: { gap: PANEL_GAP },
});
