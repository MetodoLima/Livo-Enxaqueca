import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AccessibilityInfo, Keyboard, View, type ScrollView } from 'react-native';
import { useAppLock } from '@/features/app-lock/AppLockContext';
import { useCrisis } from '@/contexts/CrisisContext';
import TutorialOverlay, { type SpotlightTarget } from './TutorialOverlay';
import { PAGE_TUTORIALS, type TutorialPage } from './helpContent';
import {
  canOfferTutorial, nextTutorialState, readTutorialState, tutorialKey, tutorialStartStep,
  type TutorialAction, type TutorialProgress,
} from './tutorialStorage';

type FocusTarget = RefObject<View | null>;
type Presentation = { page: TutorialPage; step: number; welcome?: boolean; trigger?: FocusTarget; automatic?: boolean };
type TutorialContextValue = {
  open?: (page: TutorialPage, trigger?: FocusTarget, resume?: boolean) => void;
  presentation: Presentation | null;
  overlay: (Omit<ComponentProps<typeof TutorialOverlay>, 'stepId'> & { id: string }) | null;
  getTabBar: () => SpotlightTarget | undefined;

};
const TutorialContext = createContext<TutorialContextValue | null>(null);
const TutorialTargetsContext = createContext<((id: string, target: SpotlightTarget) => () => void) | null>(null);

export function useOpenTutorial() {
  return useContext(TutorialContext)?.open;
}

export function useTutorialStep(page: TutorialPage) {
  const presentation = useContext(TutorialContext)?.presentation;
  return presentation?.page === page && !presentation.welcome ? presentation.step : undefined;
}

export function useTutorialTarget(id: string, scroll?: RefObject<ScrollView | null>, focusRef?: FocusTarget) {
  const register = useContext(TutorialTargetsContext);
  return useCallback((view: View | null) => {
    if (focusRef) focusRef.current = view;
    if (!view) return;
    const unregister = register?.(id, { view, scroll });
    return () => {
      unregister?.();
      if (focusRef?.current === view) focusRef.current = null;
    };
  }, [id, scroll, register, focusRef]);
}

type Props = {
  children: ReactNode;
  userId?: string;
  name?: string;
  authenticated: boolean;
  setupCompleted: boolean;
  inSetup: boolean;
  homeReady: boolean;
  inHelp: boolean;
  page?: TutorialPage;
};

export default function TutorialProvider({ children, userId, name, authenticated, setupCompleted, inSetup, homeReady, inHelp, page }: Props) {
  const { status, privacyCover } = useAppLock();
  const { hydrated, hasActiveCrisis } = useCrisis();
  const unlocked = !privacyCover && (status === 'configured' || status === 'unlocked');
  const [progress, setProgress] = useState<TutorialProgress | null>();
  const [presentation, setPresentation] = useState<Presentation | null>(null);
  const [homeMounted, setHomeMounted] = useState(false);
  const targets = useRef(new Map<string, SpotlightTarget>());
  const observedSetup = useRef<string | undefined>(undefined);
  const consumedOffer = useRef<string | undefined>(undefined);
  const writes = useRef(Promise.resolve());
  const [owner, setOwner] = useState(userId);
  if (owner !== userId) {
    setOwner(userId);
    setProgress(undefined);
    setPresentation(null);
  }

  const register = useCallback((id: string, anchor: SpotlightTarget) => {
    targets.current.set(id, anchor);
    if (id === 'home-mood') setHomeMounted(true);
    return () => {
      if (targets.current.get(id) === anchor) {
        targets.current.delete(id);
        if (id === 'home-mood') setHomeMounted(false);
      }
    };
  }, []);

  useEffect(() => {
    observedSetup.current = undefined;
    consumedOffer.current = undefined;
    if (!userId) return;
    let active = true;
    void writes.current.then(() => readTutorialState(userId, (key) => AsyncStorage.getItem(key))).then((result) => {
      if (active) setProgress(result);
    });
    return () => { active = false; };
  }, [userId]);

  const save = useCallback((next: TutorialProgress) => {
    if (!userId) return;
    setProgress(next);
    writes.current = writes.current.then(() => AsyncStorage.setItem(tutorialKey(userId), JSON.stringify(next))).catch(() => {
      console.warn('Não foi possível guardar o progresso do tutorial.');
    });
  }, [userId]);

  function saveHome(next: TutorialProgress) {
    const replay = progress?.status === 'completed' || progress?.status === 'skipped';
    if (!replay || next.status !== 'in_progress') save(next);
  }

  function start(nextPage: TutorialPage, trigger?: FocusTarget, resume = false) {
    const step = nextPage === 'home' && resume ? tutorialStartStep(progress) : 0;
    Keyboard.dismiss();
    if (nextPage === 'home') saveHome({ status: 'in_progress', step });
    setPresentation({ page: nextPage, step, trigger });
  }

  useEffect(() => {
    if (authenticated && inSetup && !setupCompleted) observedSetup.current = userId;
  }, [authenticated, inSetup, setupCompleted, userId]);

  const offer = canOfferTutorial({
    authenticated, setupCompleted, observedSetup: !!userId && observedSetup.current === userId, homeReady: homeReady && homeMounted, unlocked,
    crisisReady: hydrated, hasActiveCrisis, progress,
  });
  useEffect(() => {
    if (!offer || !userId || consumedOffer.current === userId) return;
    consumedOffer.current = userId;
    setPresentation({ page: 'home', step: 0, welcome: true, automatic: true });
  }, [offer, userId]);

  const available = authenticated && setupCompleted && unlocked;
  const ready = !!presentation && available && page === presentation.page &&
    (presentation.page !== 'home' || homeMounted) &&
    (!presentation.automatic || (homeReady && hydrated && !hasActiveCrisis));
  const waitingForHome = presentation?.page === 'home' && !presentation.automatic && (inHelp || (page === 'home' && !homeMounted));
  useEffect(() => {
    if (!available || (!ready && !waitingForHome)) setPresentation(null);
  }, [available, ready, waitingForHome]);

  const visible = ready ? presentation : null;
  const steps = visible ? PAGE_TUTORIALS[visible.page] : [];
  const step = visible ? steps[visible.step] : undefined;
  const targetId = visible?.welcome ? undefined : step?.id;
  const getTarget = useCallback(() => targetId ? targets.current.get(targetId) : undefined, [targetId]);

  function act(action: TutorialAction | 'start') {
    if (!visible) return;
    if (action === 'start') {
      save({ status: 'in_progress', step: 0 });
      setPresentation({ ...visible, welcome: false });
      return;
    }
    const next = nextTutorialState(visible.step, action, steps.length);
    if (!next) return;
    if (visible.page === 'home') saveHome(next);
    if ((action === 'back' || action === 'next') && next.status === 'in_progress') {
      setPresentation({ ...visible, step: next.step });
      return;
    }
    setPresentation(null);
    const trigger = visible.trigger;
    if (trigger) requestAnimationFrame(() => {
      if (trigger.current) AccessibilityInfo.sendAccessibilityEvent(trigger.current, 'focus');
    });
  }

  const getTabBar = useCallback(() => targets.current.get('tab-bar'), []);
  const overlay = visible && step ? {
    id: visible.welcome ? 'welcome' : step.id,
    title: visible.welcome ? `Bem-vindo ao Livo${name ? `, ${name}` : ''}` : step.title,
    instruction: visible.welcome ? 'Conheça os principais controles para começar a usar o aplicativo.' : step.instruction,
    target: visible.welcome ? undefined : step.target,
    position: visible.step,
    count: steps.length,
    getTarget,
    tooltipGap: step.tooltipGap,
    sameSurfaceTargets: visible.page !== 'record',
    onAction: act,
  } : null;

  return (
    <TutorialContext.Provider value={{
      open: available && progress !== undefined ? start : undefined, presentation: visible, overlay, getTabBar,
    }}>
      <TutorialTargetsContext.Provider value={register}>{children}</TutorialTargetsContext.Provider>
    </TutorialContext.Provider>
  );
}

// The record screen is presented by native-stack as a modal. Its tutorial is hosted
// inside that presentation. Tab screens share the host of the real tab navigator.
export function TutorialSurface({ children, withTabs = false }: { children: ReactNode; withTabs?: boolean }) {
  const tutorial = useContext(TutorialContext);
  const page = tutorial?.presentation?.page;
  const overlay = page && (withTabs ? page !== 'record' : page === 'record') ? tutorial?.overlay : null;
  const renderOverlay = () => {
    if (!overlay) return null;
    const { id, ...props } = overlay;
    return <TutorialOverlay stepId={id} {...props} getTabBar={withTabs ? tutorial?.getTabBar : undefined} />;
  };
  return (
    <SafeAreaProvider>
      <View style={{ flex: 1 }} pointerEvents={overlay ? 'none' : 'auto'}
        accessibilityElementsHidden={!!overlay}
        importantForAccessibility={overlay ? 'no-hide-descendants' : 'auto'}>
        {children}
      </View>
      {renderOverlay()}
    </SafeAreaProvider>
  );
}
