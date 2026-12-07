import type { Ref } from 'react';
import { View } from 'react-native';
import Text from '@/components/ui/Text';
import SymptomPicker from '@/features/crisis/components/SymptomPicker';
import type { CrisisRecord } from '@/types/crisis';

interface StepSymptomsProps {
  data: CrisisRecord;
  controlRef?: Ref<View>;
  onChange: (patch: Partial<CrisisRecord>) => void;
  onNext: () => void;
}

export default function StepSymptoms({ data, onChange, controlRef }: StepSymptomsProps) {
  return (
    <View className="gap-6">
      <Text variant="title">Sintomas associados</Text>
      <View ref={controlRef} collapsable={false}>
        <SymptomPicker symptoms={data.symptoms} onChange={(symptoms) => onChange({ symptoms })} />
      </View>
    </View>
  );
}
