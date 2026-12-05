import type { ScrollView } from 'react-native';
import PageHelpButton from '@/features/help/PageHelpButton';
import { useTutorialTarget } from '@/features/help/TutorialProvider';
import { TREND_HELP_TITLE } from '@/features/help/helpContent';
import { useRef, useState, type ReactNode, type Ref } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Activity,
  CalendarDays,
  Clock,
  Info,
  Minus,
  Moon,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Dialog from '@/components/ui/Dialog';
import EmptyState from '@/components/ui/EmptyState';
import ErrorState from '@/components/ui/ErrorState';
import IconBadge from '@/components/ui/IconBadge';
import LoadingState from '@/components/ui/LoadingState';
import Screen from '@/components/ui/Screen';
import ScreenHeader from '@/components/ui/ScreenHeader';
import Text from '@/components/ui/Text';
import type { SonoInsight } from '@/features/insights/baseline';
import { useColorPalette } from '@/contexts/ColorThemeContext';
import { useInsights, type InsightsData } from '@/features/insights/useInsights';
import { useQualitativeAnalysis } from '@/features/insights/useQualitativeAnalysis';
import BarList, { type BarTone } from '@/features/insights/components/BarList';
import { SERVIDOR_DE_IA_DISPONIVEL } from '@/services/api';

const ANALYSIS_SECTIONS = [
  { key: 'padroes' as const, label: 'Padrões identificados' },
  { key: 'gatilhos_principais' as const, label: 'Gatilhos principais' },
  { key: 'evolucao' as const, label: 'Evolução das crises' },
];

const GAP_DA_FILEIRA = 12;

const decimal = (n: number) => String(n).replace('.', ',');

function horas(n: number): string {
  return `${decimal(n)} h`;
}

function diferenca(delta: number | null): string {
  if (delta === null) return '';
  if (delta === 0) return 'igual à sua base';
  return `${delta > 0 ? '+' : '−'}${decimal(Math.abs(delta))} h vs. sua base`;
}

function LinhaDeSono({ rotulo, media, delta, dias }: { rotulo: string; media: number | null; delta: number | null; dias: number }) {
  const valor = media === null ? 'sem registros' : horas(media);
  const detalhe = media === null ? '' : diferenca(delta);
  return (
    <View
      className="flex-row items-center justify-between gap-3"
      accessible
      accessibilityLabel={`${rotulo}: ${valor}${detalhe ? `, ${detalhe}` : ''}, em ${dias} ${dias === 1 ? 'dia' : 'dias'}`}
    >
      <View className="flex-1">
        <Text weight="semibold">{rotulo}</Text>
        <Text variant="caption" tone="muted">
          {dias} {dias === 1 ? 'dia' : 'dias'}
        </Text>
      </View>
      <View className="items-end">
        <Text variant="heading">{valor}</Text>
        {detalhe ? (
          <Text variant="caption" tone="muted">
            {detalhe}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function CartaoDeSono({ sono }: { sono: SonoInsight }) {
  return (
    <Card padding="sm" className="gap-3">
      <View className="flex-row items-center gap-3">
        <IconBadge icon={Moon} />
        <View className="flex-1">
          <Text variant="heading">Sono e crises</Text>
          <Text variant="caption" tone="muted">
            Sua base: {horas(sono.base)} por noite
          </Text>
        </View>
      </View>
      {sono.suficiente ? (
        <>
          <LinhaDeSono rotulo="Dias com crise" media={sono.mediaComCrise} delta={sono.deltaComCrise} dias={sono.diasComCrise} />
          <LinhaDeSono rotulo="Dias sem crise" media={sono.mediaSemCrise} delta={sono.deltaSemCrise} dias={sono.diasSemCrise} />
        </>
      ) : (
        <Text tone="muted">Poucos registros para comparar. Faltam dias com e sem crise (mín. 3 de cada).</Text>
      )}
    </Card>
  );
}

function duracao(horas: number): string {
  const h = Math.floor(horas);
  const min = Math.round((horas - h) * 60);
  if (h === 0) return `${min}min`;
  if (min === 0) return `${h}h`;
  return `${h}h ${min}min`;
}

function Numero({
  icon,
  valor,
  unidade,
  rotulo,
  largura,
  onPress,
  cardRef,
}: {
  icon: LucideIcon;
  valor: string;
  unidade?: string;
  rotulo: string;
  largura: number;
  onPress?: () => void;
  cardRef?: Ref<View>;
}) {
  const { roles } = useColorPalette();
  const corInfo = roles.contentMuted;
  const descricao = `${rotulo}: ${valor}${unidade ? ` ${unidade}` : ''}`;
  return (
    <Card
      padding="sm"
      style={largura > 0 ? { width: largura } : undefined}
      onPress={onPress}
      ref={cardRef}
      accessibilityLabel={onPress ? `${descricao}. Toque para entender` : undefined}
    >
      <View className="gap-2" accessible={!onPress} accessibilityLabel={onPress ? undefined : descricao}>
        <View className="flex-row items-center justify-between">
          <IconBadge icon={icon} />
          {onPress ? <Info size={16} color={corInfo} /> : null}
        </View>
        <View className="flex-row flex-wrap items-baseline gap-x-1">
          <Text variant="title">{valor}</Text>
          {unidade ? (
            <Text variant="caption" tone="muted">
              {unidade}
            </Text>
          ) : null}
        </View>
        <Text variant="caption" weight="semibold" tone="muted">
          {rotulo}
        </Text>
      </View>
    </Card>
  );
}

function Fileira({ children, onLargura }: { children: ReactNode; onLargura: (w: number) => void }) {
  return (
    <View className="flex-row gap-3" onLayout={(e) => onLargura(e.nativeEvent.layout.width)}>
      {children}
    </View>
  );
}

function Barras({ titulo, itens, tone, cardRef }: { titulo: string; itens: { nome: string; count: number; pct: number }[]; tone: BarTone; cardRef?: Ref<View> }) {
  return (
    <Card ref={cardRef} padding="sm" className="gap-4">
      <Text variant="heading">{titulo}</Text>
      <BarList items={itens} tone={tone} />
    </Card>
  );
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <View className="gap-1" accessible accessibilityLabel={`${rotulo}: ${valor}`}>
      <Text variant="caption" tone="muted">
        {rotulo}
      </Text>
      <Text weight="semibold">{valor}</Text>
    </View>
  );
}

const crises = (n: number) => `${n} ${n === 1 ? 'crise' : 'crises'}`;

function ExplicacaoDaTendencia({
  trend,
  direcao,
  pct,
}: {
  trend: NonNullable<InsightsData['trend']>;
  direcao: 'up' | 'down' | 'stable';
  pct: number;
}) {
  const resumo =
    direcao === 'stable'
      ? 'Suas crises estão estáveis.'
      : `Suas crises estão em ${direcao === 'down' ? 'queda' : 'alta'} de ${pct}%.`;
  const usaBase = trend.referencia === 'baseline-setup' && trend.baseline;

  return (
    <View className="gap-3">
      <Text weight="semibold">{resumo}</Text>
      <Linha rotulo="Últimos 30 dias" valor={crises(trend.ultimos30)} />
      {usaBase ? (
        <>
          <Linha rotulo="Sua base" valor={`${trend.baseline} com dor por mês`} />
          <Text variant="caption" tone="muted">
            Ainda não há um mês anterior para comparar, então usamos a frequência que você informou no cadastro.
          </Text>
        </>
      ) : (
        <>
          <Linha rotulo="30 dias anteriores" valor={crises(trend.anteriores30)} />
          <Text variant="caption" tone="muted">
            Comparamos os últimos 30 dias com o mês anterior.
          </Text>
        </>
      )}
    </View>
  );
}

export default function InsightsScreen() {
  const scrollRef = useRef<ScrollView>(null);
  const frequencyTarget = useTutorialTarget('insights-frequency', scrollRef);
  const intensityTarget = useTutorialTarget('insights-intensity', scrollRef);
  const durationTarget = useTutorialTarget('insights-duration', scrollRef);
  const factorsTarget = useTutorialTarget('insights-factors', scrollRef);
  const symptomsTarget = useTutorialTarget('insights-symptoms', scrollRef);
  const medicationsTarget = useTutorialTarget('insights-medications', scrollRef);

  const router = useRouter();
  const { data, loading, error, refetch } = useInsights();
  const { analysis, loading: analysisLoading, error: analysisError, generate } = useQualitativeAnalysis();
  const [larguraDaFileira, setLarguraDaFileira] = useState(0);
  const [tendenciaAberta, setTendenciaAberta] = useState(false);
  const tendenciaRef = useRef<View>(null);
  const trendTarget = useTutorialTarget('insights-trend', scrollRef, tendenciaRef);

  const larguraDoCartao = larguraDaFileira > 0 ? (larguraDaFileira - GAP_DA_FILEIRA) / 2 : 0;

  if (error) {
    return (
      <Screen scroll>
        <ScreenHeader title="Insights" />
        <ErrorState
          title="Não foi possível carregar"
          message="Verifique a conexão e tente de novo."
          retryLabel="Tentar de novo"
          onRetry={refetch}
        />
      </Screen>
    );
  }

  if (loading || !data) {
    return (
      <Screen scroll>
        <ScreenHeader title="Insights" />
        <LoadingState label="Calculando seus dados…" />
      </Screen>
    );
  }

  if (data.totalCrises === 0) {
    return (
      <Screen scroll>
        <ScreenHeader title="Insights" />
        <EmptyState
          image={require('@/assets/images/LivoSemCrise.png')}
          title="Nenhuma crise registrada"
          message="Registre suas crises para visualizar seus insights aqui."
          actionLabel="Registrar crise"
          onAction={() => router.push('/record-crisis')}
        />
      </Screen>
    );
  }

  const direcao = data.trend?.direction ?? 'stable';
  const pct = data.trend?.pct ?? 0;
  const tendencia = direcao === 'down' ? 'Queda' : direcao === 'up' ? 'Alta' : 'Estável';
  const iconeDaTendencia = direcao === 'down' ? TrendingDown : direcao === 'up' ? TrendingUp : Minus;
  const gatilho = data.topTriggers[0]?.nome ?? '—';

  return (
    <Screen scroll scrollRef={scrollRef}>
      <ScreenHeader title="Insights" action={<PageHelpButton page="insights" label="Ajuda de Insights" />} />

      <View className="gap-4">
        <Fileira onLargura={setLarguraDaFileira}>
          <Numero
            icon={CalendarDays}
            valor={decimal(data.crisesPerMonth)}
            unidade="crises"
            rotulo="Média de crises / mês"
            cardRef={frequencyTarget}
            largura={larguraDoCartao}
          />
          <Numero
            icon={Activity}
            valor={data.avgIntensity !== null ? decimal(data.avgIntensity) : '—'}
            rotulo="Intensidade média"
            cardRef={intensityTarget}
            largura={larguraDoCartao}
          />
        </Fileira>

        <Fileira onLargura={setLarguraDaFileira}>
          <Numero
            icon={Clock}
            valor={data.avgDurationHours !== null ? duracao(data.avgDurationHours) : '—'}
            rotulo="Duração média"
            cardRef={durationTarget}
            largura={larguraDoCartao}
          />
          <Numero
            icon={iconeDaTendencia}
            valor={tendencia}
            unidade={direcao === 'stable' ? undefined : `${pct}%`}
            rotulo="Tendência"
            largura={larguraDoCartao}
            onPress={data.trend ? () => setTendenciaAberta(true) : undefined}
            cardRef={trendTarget}
          />
        </Fileira>

        <Card ref={factorsTarget} padding="sm">
          <View className="flex-row items-center gap-3" accessible accessibilityLabel={`Fator mais registrado: ${gatilho}`}>
            <IconBadge icon={Zap} tone="attention" />
            <View className="flex-1">
              <Text variant="caption" weight="semibold" tone="muted">
                Fator mais registrado
              </Text>
              <Text variant="heading">{gatilho}</Text>
            </View>
          </View>
        </Card>

        {data.sono ? <CartaoDeSono sono={data.sono} /> : null}

        {data.topTriggers.length > 0 ? <Barras titulo="Fatores registrados" itens={data.topTriggers} tone="attention" /> : null}
        {data.topSintomas.length > 0 ? <Barras cardRef={symptomsTarget} titulo="Sintomas comuns" itens={data.topSintomas} tone="secondary" /> : null}
        {data.topMedicamentos.length > 0 ? (
          <Barras cardRef={medicationsTarget} titulo="Medicamentos" itens={data.topMedicamentos} tone="primary" />
        ) : null}

        {SERVIDOR_DE_IA_DISPONIVEL ? (
          <Card padding="sm" className="gap-3">
            <Text variant="heading">Análise qualitativa</Text>
            {analysisLoading ? (
              <LoadingState label="A IA está analisando seus registros…" />
            ) : analysis ? (
              <>
                {ANALYSIS_SECTIONS.map((section) => (
                  <View key={section.key} className="gap-1">
                    <Text variant="caption" weight="semibold" tone="muted">
                      {section.label}
                    </Text>
                    <Text>{analysis[section.key]}</Text>
                  </View>
                ))}
                <Button title="Atualizar análise" variant="secondary" size="md" icon={RefreshCw} onPress={generate} />
              </>
            ) : (
              <>
                <Text tone="muted">
                  {analysisError
                    ? 'Não foi possível gerar a análise agora. Tente de novo em instantes.'
                    : 'Gere uma análise qualitativa dos seus registros com IA.'}
                </Text>
                <Button
                  title={analysisError ? 'Tentar de novo' : 'Gerar análise'}
                  variant="secondary"
                  size="md"
                  onPress={generate}
                />
              </>
            )}
          </Card>
        ) : null}
      </View>

      <Dialog
        visible={tendenciaAberta}
        title={TREND_HELP_TITLE}
        onClose={() => setTendenciaAberta(false)}
        returnFocusTo={tendenciaRef}
        botaoFechar
      >
        {data.trend ? <ExplicacaoDaTendencia trend={data.trend} direcao={direcao} pct={pct} /> : null}
      </Dialog>
    </Screen>
  );
}
