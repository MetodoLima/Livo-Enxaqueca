export const MEASUREMENT_FRAME_LIMIT = 12;

export function createMeasurementBudget(limit = MEASUREMENT_FRAME_LIMIT) {
  let frames = 0;
  return () => frames++ < limit;
}

export function createTutorialTransition() {
  let step: string | null = null;
  let pending = false;
  let generation = 0;

  return {
    begin(id: string) {
      step = id;
      pending = true;
      return ++generation;
    },
    isCurrent(token: number) {
      return generation === token && step !== null;
    },
    settle(token: number) {
      if (generation !== token || step === null) return false;
      pending = false;
      return true;
    },
    take(id: string) {
      if (step !== id || pending) return false;
      pending = true;
      return true;
    },
    cancel() {
      step = null;
      pending = true;
      generation += 1;
    },
  };
}
