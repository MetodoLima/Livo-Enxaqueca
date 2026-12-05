import type { Ref } from 'react';
import { View } from 'react-native';
import Text from '@/components/ui/Text';
import IntensityScale from '@/features/crisis/components/IntensityScale';
import type { CrisisRecord } from '@/types/crisis';

interface StepIntensityProps {
  data: CrisisRecord;
  controlRef?: Ref<View>;
  onChange: (patch: Partial<CrisisRecord>) => void;
  onNext: () => void;
}

export default function StepIntensity({ data, onChange, controlRef }: StepIntensityProps) {
  return (
    <View className="flex-1 gap-6">
      <Text variant="title">Qual o nível da dor?</Text>
      <View ref={controlRef} collapsable={false} className="flex-1">
        <IntensityScale value={data.intensity} onChange={(intensity) => onChange({ intensity })} className="flex-1" />
      </View>
    </View>
  );
}
