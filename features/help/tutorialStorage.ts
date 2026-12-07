import { TUTORIAL_STEPS } from './helpContent.ts';

export type TutorialProgress =
  | { status: 'never_started' | 'skipped' | 'completed' }
  | { status: 'in_progress'; step: number };

export type TutorialAction = 'next' | 'back' | 'skip' | 'close';

export const tutorialKey = (userId: string) => `livo:tutorial:v1:${userId}`;

function validStep(step: unknown, count = TUTORIAL_STEPS.length): step is number {
  return typeof step === 'number' && Number.isInteger(step) && step >= 0 && step < count;
}

export async function readTutorialState(
  userId: string,
  getItem: (key: string) => Promise<string | null>,
): Promise<TutorialProgress | null> {
  try {
    const raw = await getItem(tutorialKey(userId));
    if (raw === null) return { status: 'never_started' };

    const value = JSON.parse(raw);
    switch (value?.status) {
      case 'never_started':
      case 'skipped':
      case 'completed':
        return { status: value.status };
      case 'in_progress':
        return validStep(value.step) ? { status: 'in_progress', step: value.step } : null;
      default:
        return null;
    }
  } catch {
    return null;
  }
}

export function tutorialStartStep(progress?: TutorialProgress | null) {
  return progress?.status === 'in_progress' && validStep(progress.step) ? progress.step : 0;
}

export function nextTutorialState(step: number, action: TutorialAction, count = TUTORIAL_STEPS.length): TutorialProgress | null {
  if (!validStep(step, count)) return null;
  switch (action) {
    case 'next':
      return step === count - 1 ? { status: 'completed' } : { status: 'in_progress', step: step + 1 };
    case 'back':
      return { status: 'in_progress', step: Math.max(0, step - 1) };
    case 'close':
      return { status: 'in_progress', step };
    case 'skip':
      return { status: 'skipped' };
  }
}

export function canOfferTutorial(state: {
  authenticated: boolean;
  setupCompleted: boolean;
  observedSetup: boolean;
  homeReady: boolean;
  unlocked: boolean;
  crisisReady: boolean;
  hasActiveCrisis: boolean;
  progress?: TutorialProgress | null;
}) {
  return state.authenticated && state.setupCompleted && state.observedSetup && state.homeReady &&
    state.unlocked && state.crisisReady && !state.hasActiveCrisis && state.progress?.status === 'never_started';
}


// The tutorial can render any form step. Only the actual form may commit the user's input.
export function recordFormActions<Patch>(
  preview: boolean,
  onChange: (patch: Patch) => void,
  onNext: () => void,
) {
  if (preview) return { onChange: (_patch: Patch) => {}, onNext: () => {} };
  return { onChange, onNext };
}
