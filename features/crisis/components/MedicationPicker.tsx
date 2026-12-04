import { Check, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import Card from '@/components/ui/Card';
import Chip from '@/components/ui/Chip';
import IconButton from '@/components/ui/IconButton';
import OptionCard from '@/components/ui/OptionCard';
import Text from '@/components/ui/Text';
import TextField from '@/components/ui/TextField';
import { useTema } from '@/hooks/useTema';
import { MEDICATIONS, type CrisisRecord, type MedicationId } from '@/types/crisis';

const COLUNAS = 2;
const ESPACO = 12;
const regularMeds = MEDICATIONS.filter((med) => med.id !== 'nenhum');
const nenhumMed = MEDICATIONS.find((med) => med.id === 'nenhum')!;

function normalizeMedicationName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

const catalogByName = new Map(regularMeds.map((med) => [normalizeMedicationName(med.label), med]));

interface MedicationPickerProps {
  medications: MedicationId[];
  customMedications: string[];
  onChange: (patch: Partial<CrisisRecord>) => void;
  suggestedMedications?: string[];
}

export default function MedicationPicker({
  medications,
  customMedications,
  onChange,
  suggestedMedications,
}: MedicationPickerProps) {
  const { color } = useTema();
  const [customText, setCustomText] = useState('');
  const [larguraDaGrade, setLarguraDaGrade] = useState(0);
  const larguraDoItem = larguraDaGrade > 0 ? (larguraDaGrade - ESPACO * (COLUNAS - 1)) / COLUNAS : undefined;
  const suggestions = new Map<string, string>();
  for (const name of suggestedMedications ?? []) {
    const key = normalizeMedicationName(name);
    if (key && !suggestions.has(key)) suggestions.set(key, name.trim());
  }
  const selectedCustomNames = new Set(customMedications.map(normalizeMedicationName));

  const toggleMedication = (id: MedicationId) => {
    if (id === 'nenhum') {
      if (medications.includes('nenhum')) {
        onChange({ medications: [] });
      } else {
        onChange({ medications: ['nenhum'], customMedications: [] });
      }
      return;
    }

    const withoutNenhum = medications.filter((m) => m !== 'nenhum');
    const next = withoutNenhum.includes(id)
      ? withoutNenhum.filter((m) => m !== id)
      : [...withoutNenhum, id];
    onChange({ medications: next });
  };

  const addCustomMedication = (name: string) => {
    const trimmed = name.trim();
    const key = normalizeMedicationName(trimmed);
    const known = catalogByName.get(key);
    if (!key || selectedCustomNames.has(key) || (known && medications.includes(known.id))) return false;

    onChange({
      medications: medications.filter((m) => m !== 'nenhum'),
      customMedications: [...customMedications, trimmed],
    });
    return true;
  };

  const submitCustomMedication = () => {
    if (addCustomMedication(customText)) setCustomText('');
  };

  const removeCustomMedication = (name: string) => {
    onChange({ customMedications: customMedications.filter((m) => m !== name) });
  };

  const toggleSuggestion = (key: string, name: string) => {
    const known = catalogByName.get(key);
    if (selectedCustomNames.has(key)) {
      onChange({
        customMedications: customMedications.filter((med) => normalizeMedicationName(med) !== key),
        ...(known && medications.includes(known.id)
          ? { medications: medications.filter((id) => id !== known.id) }
          : {}),
      });
    } else if (known) {
      toggleMedication(known.id);
    } else {
      addCustomMedication(name);
    }
  };

  const renderCard = (key: string, label: string, emoji: string, isActive: boolean, onPress: () => void) => (
    <Card
      key={key}
      padding="sm"
      selected={isActive}
      onPress={onPress}
      accessibilityLabel={label}
      className="min-h-28 items-center justify-center gap-2"
      style={{ width: larguraDoItem }}
    >
      <Text variant="heading" accessibilityRole="none">{emoji}</Text>
      <Text variant="caption" weight="semibold" tone={isActive ? 'content' : 'muted'} className="text-center">
        {label}
      </Text>
      {isActive ? (
        <View className="absolute right-3 top-3">
          <Check size={16} color={color.primary} />
        </View>
      ) : null}
    </Card>
  );

  const visibleCustomMedications = customMedications.filter((name) => !suggestions.has(normalizeMedicationName(name)));
  const otherMedications = regularMeds.filter((med) => !suggestions.has(normalizeMedicationName(med.label)));
  const semTexto = !customText.trim();

  const totalSelected = medications.filter((m) => m !== 'nenhum').length + customMedications.length;

  return (
    <View className="gap-6">
      <View className="gap-2">
        <Text variant="caption" weight="semibold" tone="muted">
          Adicionar remédio
        </Text>
        <View className="flex-row items-center gap-3">
          <TextField
            value={customText}
            onChangeText={setCustomText}
            placeholder="Ex: Cefaliv, Dorflex..."
            onSubmitEditing={submitCustomMedication}
            returnKeyType="done"
            accessibilityLabel="Nome do medicamento personalizado"
            className="flex-1"
          />
          <IconButton
            icon={Plus}
            tone="primary"
            filled
            accessibilityLabel="Adicionar medicamento"
            accessibilityHint={semTexto ? 'Digite o nome do remédio para adicionar.' : undefined}
            disabled={semTexto}
            onPress={submitCustomMedication}
          />
        </View>
        <Text variant="caption" tone="muted">
          Digite o nome e toque no botão de adicionar
        </Text>
      </View>

      {visibleCustomMedications.length > 0 ? (
        <View className="flex-row flex-wrap gap-2">
          {visibleCustomMedications.map((name) => (
            <Chip
              key={name}
              label={name}
              emoji="💊"
              tone="primary"
              onRemove={() => removeCustomMedication(name)}
            />
          ))}
        </View>
      ) : null}

      <View className="gap-4" onLayout={(e) => setLarguraDaGrade(e.nativeEvent.layout.width)}>
        {suggestions.size > 0 ? (
          <View className="gap-3">
            <Text variant="heading">Sugestões para você</Text>
            <View className="flex-row flex-wrap justify-center gap-3">
              {Array.from(suggestions, ([key, name]) => {
                const known = catalogByName.get(key);
                return renderCard(
                  key,
                  known?.label ?? name,
                  known?.emoji ?? '💊',
                  selectedCustomNames.has(key) || (known !== undefined && medications.includes(known.id)),
                  () => toggleSuggestion(key, name),
                );
              })}
            </View>
          </View>
        ) : null}
        {otherMedications.length > 0 ? (
          <View className="gap-3">
            {suggestions.size > 0 ? <Text variant="heading">Todos os medicamentos</Text> : null}
            <View className="flex-row flex-wrap justify-center gap-3">
              {otherMedications.map((med) =>
                renderCard(med.id, med.label, med.emoji, medications.includes(med.id), () => toggleMedication(med.id)),
              )}
            </View>
          </View>
        ) : null}
      </View>

      <OptionCard
        label="Não tomei nenhum remédio"
        emoji={nenhumMed.emoji}
        mode="checkbox"
        checked={medications.includes('nenhum')}
        onPress={() => toggleMedication('nenhum')}
      />

      {totalSelected > 0 ? (
        <Text variant="caption" weight="semibold" tone="muted" accessibilityLiveRegion="polite">
          {totalSelected} selecionado{totalSelected > 1 ? 's' : ''}
        </Text>
      ) : null}
    </View>
  );
}
