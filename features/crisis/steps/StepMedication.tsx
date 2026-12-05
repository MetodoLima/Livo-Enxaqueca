import type { Ref } from 'react';
import { View } from 'react-native';
import Text from '@/components/ui/Text';
import MedicationPicker from '@/features/crisis/components/MedicationPicker';
import type { CrisisRecord } from '@/types/crisis';

interface StepMedicationProps {
  data: CrisisRecord;
  controlRef?: Ref<View>;
  onChange: (patch: Partial<CrisisRecord>) => void;
  onNext: () => void;
  suggestedMedications?: string[];
}

export default function StepMedication({ data, onChange, suggestedMedications, controlRef }: StepMedicationProps) {
  return (
    <View className="gap-6">
      <Text variant="title">Tomou algum remédio?</Text>
      <View ref={controlRef} collapsable={false}>
        <MedicationPicker
          medications={data.medications}
          customMedications={data.customMedications}
          onChange={onChange}
          suggestedMedications={suggestedMedications}
        />
      </View>
    </View>
  );
}
