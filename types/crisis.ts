import { painColor } from '@/constants/Colors';
import { MigraineRecord, MigraineStructured, SintomasAssociados } from '@/services/api';

export const LOCATIONS = [
  { id: 'frontal', label: 'Frontal', emoji: '🤯' },
  { id: 'temporal', label: 'Temporal', emoji: '😵' },
  { id: 'occipital', label: 'Nuca', emoji: '😣' },
  { id: 'atras_olhos', label: 'Atrás dos olhos', emoji: '👁️' },
  { id: 'difusa', label: 'Difusa', emoji: '😶‍🌫️' },
] as const;

export type LocationId = (typeof LOCATIONS)[number]['id'];

export const SIDES = [
  { id: 'esquerdo', label: 'Esquerdo' },
  { id: 'direito', label: 'Direito' },
  { id: 'bilateral', label: 'Ambos os lados' },
] as const;

export type SideId = (typeof SIDES)[number]['id'];

export const SYMPTOMS = [
  { id: 'nausea', label: 'Náusea', emoji: '🤢' },
  { id: 'fotofobia', label: 'Luz incomoda', emoji: '💡' },
  { id: 'fonofobia', label: 'Som incomoda', emoji: '🔊' },
  { id: 'tontura', label: 'Tontura', emoji: '💫' },
  { id: 'aura', label: 'Aura visual', emoji: '✨' },
  { id: 'vomito', label: 'Vômito', emoji: '🤮' },
] as const;

export type SymptomId = (typeof SYMPTOMS)[number]['id'];

export const MEDICATIONS = [
  { id: 'sumatriptano', label: 'Sumatriptano', emoji: '🧬' },
  { id: 'dipirona', label: 'Dipirona', emoji: '💧' },
  { id: 'paracetamol', label: 'Paracetamol', emoji: '💊' },
  { id: 'ibuprofeno', label: 'Ibuprofeno', emoji: '🔴' },
  { id: 'naproxeno', label: 'Naproxeno', emoji: '🟠' },
  { id: 'nimesulida', label: 'Nimesulida', emoji: '🟡' },
  { id: 'nenhum', label: 'Nenhum', emoji: '✋' },
] as const;

export type MedicationId = (typeof MEDICATIONS)[number]['id'];

export function symptomLabel(id: string): string {
  return SYMPTOMS.find((s) => s.id === id)?.label ?? id;
}

export function medicationLabel(id: string): string {
  return MEDICATIONS.find((m) => m.id === id)?.label ?? id;
}

export function locationLabel(id: string): string {
  return LOCATIONS.find((l) => l.id === id)?.label ?? id;
}

export function sideLabel(id: string): string {
  return SIDES.find((s) => s.id === id)?.label ?? id;
}

export const INTENSITY_CONFIG = [
  { value: 0,  label: 'Sem dor',        sublabel: 'Nenhuma dor',              emoji: '😌', get color() { return painColor['0']; } },
  { value: 1,  label: 'Dói um pouco',   sublabel: 'Quase imperceptível',      emoji: '🙂', get color() { return painColor['1']; } },
  { value: 2,  label: 'Leve',           sublabel: 'Consigo ignorar',          emoji: '🙂', get color() { return painColor['2']; } },
  { value: 3,  label: 'Ligeira',        sublabel: 'Presente mas tolerável',   emoji: '😐', get color() { return painColor['3']; } },
  { value: 4,  label: 'Incômoda',       sublabel: 'Dificulta concentração',   emoji: '😐', get color() { return painColor['4']; } },
  { value: 5,  label: 'Moderada',       sublabel: 'Atrapalha as atividades',  emoji: '😟', get color() { return painColor['5']; } },
  { value: 6,  label: 'Forte',          sublabel: 'Difícil de ignorar',       emoji: '😟', get color() { return painColor['6']; } },
  { value: 7,  label: 'Severa',         sublabel: 'Preciso parar o que faço', emoji: '😣', get color() { return painColor['7']; } },
  { value: 8,  label: 'Muito intensa',  sublabel: 'Quase incapacitante',      emoji: '😣', get color() { return painColor['8']; } },
  { value: 9,  label: 'Excruciante',    sublabel: 'Impossível funcionar',     emoji: '😫', get color() { return painColor['9']; } },
  { value: 10, label: 'Insuportável',   sublabel: 'A pior dor possível',      emoji: '🤯', get color() { return painColor['10']; } },
] as const;

export type TimePreset = 'now' | '1h_ago' | 'custom';
export type EndTimePreset = 'ongoing' | 'now' | 'custom';

export interface AiComplement {
  audioUri: string | null;
  textNote: string | null;
  aiResult: MigraineRecord | null;
}

export interface CrisisRecord {
  startTime: Date;
  endTime: Date | null;
  intensity: number | null;
  location: LocationId | null;
  side: SideId | null;
  symptoms: SymptomId[];
  medications: MedicationId[];
  customMedications: string[];
  triggers: string[];
  aiComplement: AiComplement | null;
}

export function createEmptyCrisis(): CrisisRecord {
  return {
    startTime: new Date(),
    endTime: null,
    intensity: null,
    location: null,
    side: null,
    symptoms: [],
    medications: [],
    customMedications: [],
    triggers: [],
    aiComplement: null,
  };
}

export const TOTAL_STEPS = 5;

export function mergeAiResultIntoCrisis(
  current: CrisisRecord,
  structured: MigraineStructured,
): Partial<CrisisRecord> {
  const patch: Partial<CrisisRecord> = {};

  if (structured.intensidade_dor !== null) {
    patch.intensity = structured.intensidade_dor;
  }

  if (structured.localizacao !== null) {
    patch.location = structured.localizacao as LocationId;
  }

  if (structured.lado !== null) {
    patch.side = structured.lado as SideId;
  }

  const s = structured.sintomas_associados;
  type BoolSymptomKey = Exclude<keyof SintomasAssociados, 'outros'>;
  const symptomMap: [BoolSymptomKey, SymptomId][] = [
    ['nausea', 'nausea'],
    ['vomito', 'vomito'],
    ['fotofobia', 'fotofobia'],
    ['fonofobia', 'fonofobia'],
    ['aura', 'aura'],
    ['tontura', 'tontura'],
  ];
  // A IA só acrescenta sintomas. false significa "não citado no relato" (o sanitizer
  // converte ausência em false), não "a pessoa não tem o sintoma", então não remove
  // o que já foi marcado no formulário.
  const mergedSymptoms = [...current.symptoms];
  for (const [field, id] of symptomMap) {
    if (s[field] === true && !mergedSymptoms.includes(id)) {
      mergedSymptoms.push(id);
    }
  }
  patch.symptoms = mergedSymptoms;

  if (structured.medicamentos_tomados.length > 0) {
    const knownIds = MEDICATIONS.map((m) => m.id);
    const aiKnown: MedicationId[] = [];
    const aiCustom: string[] = [];

    for (const med of structured.medicamentos_tomados) {
      const normalized = med.toLowerCase().trim();
      const match = knownIds.find((id) => id === normalized || normalized.includes(id));
      if (match && match !== 'nenhum') {
        aiKnown.push(match as MedicationId);
      } else if (normalized !== 'nenhum') {
        aiCustom.push(med.trim());
      }
    }

    const baseKnown = current.medications.filter((m) => m !== 'nenhum');
    patch.medications = Array.from(new Set([...baseKnown, ...aiKnown]));
    patch.customMedications = Array.from(
      new Set([...current.customMedications, ...aiCustom]),
    );
  }

  if (structured.fatores_desencadeantes.length > 0) {
    patch.triggers = Array.from(
      new Set([...current.triggers, ...structured.fatores_desencadeantes]),
    );
  }

  return patch;
}

export function crisisToMigraineStructured(crisis: CrisisRecord): MigraineStructured {
  const sintomas: SintomasAssociados = {
    nausea: crisis.symptoms.includes('nausea'),
    vomito: crisis.symptoms.includes('vomito'),
    fotofobia: crisis.symptoms.includes('fotofobia'),
    fonofobia: crisis.symptoms.includes('fonofobia'),
    aura: crisis.symptoms.includes('aura'),
    tontura: crisis.symptoms.includes('tontura'),
    outros: [],
  };

  const localizacao =
    crisis.location === null ? null : (crisis.location as MigraineStructured['localizacao']);

  let nivel_incapacidade: MigraineStructured['nivel_incapacidade'] = null;
  if (crisis.intensity !== null) {
    if (crisis.intensity <= 3) nivel_incapacidade = 'leve';
    else if (crisis.intensity <= 6) nivel_incapacidade = 'moderado';
    else nivel_incapacidade = 'severo';
  }

  return {
    intensidade_dor: crisis.intensity,
    localizacao,
    lado: crisis.side ?? null,
    qualidade_dor: [],
    sintomas_associados: sintomas,
    inicio_estimado: null,
    medicamentos_tomados: [
      ...crisis.medications.filter((m) => m !== 'nenhum'),
      ...crisis.customMedications,
    ],
    fatores_desencadeantes: [...crisis.triggers],
    nivel_incapacidade,
    resumo: null,
  };
}
