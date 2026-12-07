import { recordFormActions } from '@/features/help/tutorialStorage';
import { useOpenTutorial, useTutorialStep, useTutorialTarget } from '@/features/help/TutorialProvider';
import { RECORD_TUTORIAL_STEPS } from '@/features/help/helpContent';
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { View, AccessibilityInfo, type ScrollView } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import Screen from '@/components/ui/Screen';
import Text from '@/components/ui/Text';
import { createEmptyCrisis, type CrisisRecord } from '@/types/crisis';
import { CHAVE_DO_RASCUNHO_DE_CRISE as DRAFT_KEY, useCrisis } from '@/contexts/CrisisContext';
import { useAuth } from '@/contexts/AuthContext';
import { setupRepository, userRepository } from '@/repositories';

import StepHeader, { STEP_NAMES } from '@/features/crisis/steps/StepHeader';
import StepFooter from '@/features/crisis/steps/StepFooter';
import StepTime, { problemasDoHorario } from '@/features/crisis/steps/StepTime';
import StepIntensity from '@/features/crisis/steps/StepIntensity';
import StepLocation from '@/features/crisis/steps/StepLocation';
import StepSymptoms from '@/features/crisis/steps/StepSymptoms';
import StepMedication from '@/features/crisis/steps/StepMedication';

type Step = 1 | 2 | 3 | 4 | 5;

function motivoDoBloqueio(step: Step, crisis: CrisisRecord): string | undefined {
  if (step === 1) {
    const problemas = problemasDoHorario(crisis);
    if (problemas.inicioNoFuturo || problemas.fimNoFuturo) {
      return 'Ajuste o horário: o início e o fim não podem ficar no futuro.';
    }
  }
  if (step === 2 && crisis.intensity === null) return 'Escolha o nível da dor para avançar.';
  return undefined;
}

export default function RecordCrisisScreen() {
  const [currentStep, setCurrentStep] = useState<Step>(1);
  const [crisis, setCrisis] = useState<CrisisRecord>(createEmptyCrisis);
  const [showExitModal, setShowExitModal] = useState(false);
  const helpRef = useRef<View>(null);
  const tourStep = useTutorialStep('record');
  const recordStep = tourStep === undefined ? undefined : RECORD_TUTORIAL_STEPS[tourStep];
  const displayedStep = recordStep?.formStep ?? currentStep;
  const openTutorial = useOpenTutorial();
  const scrollRef = useRef<ScrollView>(null);
  const formTarget = useTutorialTarget(recordStep?.id ?? '', scrollRef);
  const startTimeTarget = useTutorialTarget(RECORD_TUTORIAL_STEPS[0].id, scrollRef);
  const endTimeTarget = useTutorialTarget(RECORD_TUTORIAL_STEPS[1].id, scrollRef);
  const controlRef = recordStep ? formTarget : undefined;
  const [restored, setRestored] = useState(false);
  const [suggestions, setSuggestions] = useState<{ userId: string; names: string[] }>();
  const router = useRouter();
  const { saveCrisis } = useCrisis();
  const { user } = useAuth();
  const userId = user?.id;

  useEffect(() => {
    setSuggestions(undefined);
    if (!userId) return;

    let cancelled = false;
    async function loadSuggestions(accountId: string) {
      try {
        const usuarioId = await userRepository.currentUsuarioId();
        if (cancelled || usuarioId === null) return;
        const names = await setupRepository.listMedicationNames(usuarioId);
        if (!cancelled) setSuggestions({ userId: accountId, names });
      } catch {
        // Suggestions are optional, including when offline.
      }
    }

    void loadSuggestions(userId);
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // COGA: Restaurar rascunho ao montar
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(DRAFT_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          setCrisis({
            ...parsed,
            startTime: new Date(parsed.startTime),
            endTime: parsed.endTime ? new Date(parsed.endTime) : null,
          });
          if (parsed._step) setCurrentStep(parsed._step);
        }
      } catch {}
      setRestored(true);
    })();
  }, []);

  // COGA: Salvar rascunho a cada mudança
  useEffect(() => {
    if (!restored) return;
    AsyncStorage.setItem(DRAFT_KEY, JSON.stringify({ ...crisis, _step: currentStep })).catch(() => {});
  }, [crisis, currentStep, restored]);

  const clearDraft = useCallback(() => {
    AsyncStorage.removeItem(DRAFT_KEY).catch(() => {});
  }, []);

  // COGA: Anunciar mudança de step para leitores de tela
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(
      `Passo ${currentStep} de 5: ${STEP_NAMES[currentStep]}`
    );
  }, [currentStep]);

  const updateCrisis = useCallback((patch: Partial<CrisisRecord>) => {
    setCrisis((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleConfirm = useCallback(() => {
    saveCrisis(crisis);
    clearDraft();
    AccessibilityInfo.announceForAccessibility('Crise registrada com sucesso!');
    router.dismiss();
    router.push('/(tabs)/crisis');
  }, [crisis, router, saveCrisis, clearDraft]);

  const goNext = useCallback(() => {
    if (currentStep < 5) {
      setCurrentStep((s) => (s + 1) as Step);
    } else {
      handleConfirm();
    }
  }, [currentStep, handleConfirm]);

  const goBack = useCallback(() => {
    if (currentStep > 1) {
      setCurrentStep((s) => (s - 1) as Step);
    }
  }, [currentStep]);

  const handleClose = useCallback(() => {
    setShowExitModal(true);
  }, []);

  const confirmExit = useCallback(() => {
    setShowExitModal(false);
    clearDraft();
    router.back();
  }, [router, clearDraft]);

  const formActions = recordFormActions(tourStep !== undefined, updateCrisis, goNext);
  const renderStep = () => {
    switch (displayedStep) {
      case 1:
        return <StepTime data={crisis} startRef={startTimeTarget} endRef={endTimeTarget} {...formActions} />;
      case 2:
        return <StepIntensity data={crisis} controlRef={controlRef} {...formActions} />;
      case 3:
        return <StepLocation data={crisis} controlRef={controlRef} {...formActions} />;
      case 4:
        return <StepSymptoms data={crisis} controlRef={controlRef} {...formActions} />;
      case 5:
        return (
          <StepMedication
            data={crisis}
            controlRef={controlRef}
            {...formActions}
            suggestedMedications={suggestions?.userId === userId ? suggestions?.names : undefined}
          />
        );
      default:
        return null;
    }
  };

  const motivo = motivoDoBloqueio(currentStep, crisis);

  return (
    <Screen
      scroll={displayedStep !== 2}
      scrollRef={scrollRef}
      className="gap-6 pt-4"
      footer={
        <StepFooter
          onBack={currentStep === 1 ? handleClose : goBack}
          onNext={goNext}
          disabled={motivo !== undefined}
          disabledHint={motivo}
        />
      }
    >
      <StepHeader
        currentStep={displayedStep}
        onClose={handleClose}
        onHelp={openTutorial ? () => openTutorial('record', helpRef) : undefined}
        helpLabel="Ajuda do registro de crise"
        helpRef={helpRef}
      />

      {renderStep()}

      <Dialog
        visible={showExitModal}
        title="Sair do registro?"
        onClose={() => setShowExitModal(false)}
        footer={
          <View className="flex-row flex-wrap gap-3">
            <Button
              title="Continuar"
              variant="ghost"
              accessibilityLabel="Continuar preenchendo"
              onPress={() => setShowExitModal(false)}
              className="flex-grow"
            />
            <Button
              title="Sair sem salvar"
              variant="danger"
              accessibilityLabel="Sair sem salvar os dados"
              onPress={confirmExit}
              className="flex-grow"
            />
          </View>
        }
      >
        <Text tone="muted">Os dados desta crise não serão salvos.</Text>
      </Dialog>
    </Screen>
  );
}
