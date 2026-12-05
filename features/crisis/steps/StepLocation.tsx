import type { Ref } from 'react';
import { View } from 'react-native';
import Text from '@/components/ui/Text';
import LocationPicker from '@/features/crisis/components/LocationPicker';
import type { CrisisRecord } from '@/types/crisis';

interface StepLocationProps {
  data: CrisisRecord;
  controlRef?: Ref<View>;
  onChange: (patch: Partial<CrisisRecord>) => void;
  onNext: () => void;
}

export default function StepLocation({ data, onChange, controlRef }: StepLocationProps) {
  return (
    <View className="gap-6">
      <Text variant="title">Onde dói?</Text>
      <View ref={controlRef} collapsable={false}>
        <LocationPicker location={data.location} side={data.side} onChange={onChange} />
      </View>
    </View>
  );
}
