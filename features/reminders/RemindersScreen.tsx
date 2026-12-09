import { useRouter } from 'expo-router';
import {
  Bell,
  CircleAlert,
  CircleCheck,
  CloudSun,
  Info,
  MapPin,
  ThermometerSun,
  WifiOff,
} from 'lucide-react-native';
import { AccessibilityInfo, ActivityIndicator, Linking, Switch, View } from 'react-native';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ChoiceGroup, { type ChoiceOption } from '@/components/ui/ChoiceGroup';
import Chip from '@/components/ui/Chip';
import IconBadge from '@/components/ui/IconBadge';
import Notice from '@/components/ui/Notice';
import Screen from '@/components/ui/Screen';
import ScreenHeader from '@/components/ui/ScreenHeader';
import SwitchRow from '@/components/ui/SwitchRow';
import Text from '@/components/ui/Text';
import TimeField from '@/components/ui/TimeField';
import { useColorPalette } from '@/contexts/ColorThemeContext';
import { useAdherenceReminders } from '@/features/reminders/AdherenceRemindersContext';
import {
  WEEKDAY_OPTIONS,
  formatReminderTime,
  summarizeAdherenceSchedule,
  type ReminderFrequency,
  type Weekday,
} from '@/features/reminders/adherenceConfig';
import { useWeatherAlerts } from '@/features/reminders/useWeatherAlerts';
import { ALERTAS_CLIMA_DISPONIVEL } from '@/lib/notifications';

const SEM_SUPORTE = 'Os lembretes ainda não funcionam nesta versão do app';

const FREQUENCY_OPTIONS: readonly ChoiceOption<ReminderFrequency>[] = [
  { value: 'daily', label: 'Todos os dias' },
  { value: 'specific-days', label: 'Dias específicos' },
];

export default function RemindersScreen() {
  const router = useRouter();
  const { roles } = useColorPalette();
  const {
    climaAtivo,
    carregando,
    atualizando,
    isOnline,
    erroCarga,
    aviso,
    precisaConfiguracoes,
    recarregar,
    alternar,
    abrirConfiguracoes,
  } = useWeatherAlerts();
  const {
    settings,
    ready,
    nativeSupported,
    permissionBlocked,
    registeredToday,
    toggleEnabled,
    setTime,
    setFrequency,
    toggleWeekday,
  } = useAdherenceReminders();

  const handleToggle = async (next: boolean) => {
    const active = await toggleEnabled(next);
    if (next && !active) {
      AccessibilityInfo.announceForAccessibility(
        nativeSupported
          ? 'Permissão de notificações necessária para ativar os lembretes'
          : SEM_SUPORTE,
      );
      return;
    }
    AccessibilityInfo.announceForAccessibility(
      active ? 'Lembretes de adesão ativados' : 'Lembretes de adesão desativados',
    );
  };

  const handleTimeChange = (horario: { hora: number; minuto: number } | null) => {
    if (!horario) return;
    void setTime(horario.hora, horario.minuto);
    AccessibilityInfo.announceForAccessibility(
      `Horário do lembrete alterado para ${formatReminderTime(horario.hora, horario.minuto)}`,
    );
  };

  const handleFrequencyChange = (nextFrequency: ReminderFrequency) => {
    void setFrequency(nextFrequency);
    AccessibilityInfo.announceForAccessibility(
      nextFrequency === 'daily'
        ? 'Frequência alterada para todos os dias'
        : 'Frequência alterada para dias específicos da semana',
    );
  };

  const handleWeekdayPress = (day: Weekday, fullName: string, wasChecked: boolean) => {
    void toggleWeekday(day);
    AccessibilityInfo.announceForAccessibility(
      wasChecked ? `${fullName} desmarcado` : `${fullName} marcado`,
    );
  };

  const trackColor = { false: roles.surfaceRaised, true: roles.primaryStrong };
  const scheduleSummary = summarizeAdherenceSchedule(settings);

  return (
    <Screen scroll>
      <ScreenHeader
        title="Lembretes"
        subtitle="Personalize seus avisos do Livo"
        onBack={() => router.back()}
      />

      <View className="gap-6">
        <Card padding="md" className="gap-5">
          <View className="flex-row items-center gap-3">
            <IconBadge icon={Bell} tone="primary" />
            <View className="flex-1 gap-1">
              <Text variant="heading">Lembretes de adesão</Text>
              <Text variant="caption" tone="muted">
                {scheduleSummary}
              </Text>
            </View>
            <Switch
              value={settings.enabled}
              onValueChange={handleToggle}
              disabled={!ready || !nativeSupported}
              trackColor={trackColor}
              thumbColor={roles.content}
              ios_backgroundColor={roles.surfaceRaised}
              accessibilityLabel="Ativar lembretes de adesão"
              accessibilityHint={
                !nativeSupported
                  ? SEM_SUPORTE
                  : !ready
                    ? 'Aguarde, carregando seus lembretes'
                    : 'Envia uma notificação suave no horário escolhido quando você ainda não tiver registrado o dia'
              }
            />
          </View>

          <Text tone="muted">
            Um lembrete gentil para registrar como foi o seu dia. Se você já tiver feito o registro do dia no Livo, o lembrete de hoje é cancelado automaticamente.
          </Text>

          {!nativeSupported ? (
            <Notice icon={Info} tone="attention">
              {`${SEM_SUPORTE}.`}
            </Notice>
          ) : null}

          {permissionBlocked ? (
            <View className="gap-3">
              <Notice icon={Info} tone="attention">
                As notificações estão desativadas para o Livo neste aparelho. Ative nas configurações do sistema para receber seus lembretes.
              </Notice>
              <Button
                title="Abrir configurações do aparelho"
                variant="secondary"
                onPress={() => void Linking.openSettings()}
              />
            </View>
          ) : null}

          {settings.enabled && registeredToday ? (
            <Notice icon={CircleCheck} tone="primary">
              Você já registrou o seu dia hoje, então não enviaremos o lembrete de hoje.
            </Notice>
          ) : null}

          <View className="gap-4">
            <TimeField
              label="Horário do lembrete"
              title="Horário do lembrete"
              value={{ hora: settings.hour, minuto: settings.minute }}
              initial={{ hora: 20, minuto: 0 }}
              clearable={false}
              onChange={handleTimeChange}
            />

            <ChoiceGroup
              label="Frequência"
              options={FREQUENCY_OPTIONS}
              value={settings.frequency}
              onChange={handleFrequencyChange}
            />

            {settings.frequency === 'specific-days' ? (
              <View className="gap-3">
                <Text weight="semibold">Dias da semana</Text>
                <View
                  role="group"
                  accessibilityLabel="Dias da semana para o lembrete"
                  className="flex-row flex-wrap gap-2"
                >
                  {WEEKDAY_OPTIONS.map((day) => {
                    const checked = settings.weekdays.includes(day.value);
                    return (
                      <Chip
                        key={day.value}
                        label={day.short}
                        accessibilityLabel={day.full}
                        tone="primary"
                        selected={checked}
                        onPress={() => handleWeekdayPress(day.value, day.full, checked)}
                      />
                    );
                  })}
                </View>

                {settings.weekdays.length === 0 ? (
                  <Notice icon={Info} tone="attention">
                    Escolha pelo menos um dia da semana para receber os lembretes.
                  </Notice>
                ) : null}
              </View>
            ) : null}
          </View>
        </Card>

        {ALERTAS_CLIMA_DISPONIVEL ? (
          <Card padding="md" className="gap-4">
            <View className="flex-row items-center gap-3">
              <IconBadge icon={CloudSun} tone="attention" />
              <View className="flex-1 gap-1">
                <Text variant="heading">Alertas relacionados ao clima</Text>
                <Text variant="caption" tone="muted">
                  Condições climáticas da sua região
                </Text>
              </View>
            </View>

            <Text>
              Avisos sobre mudanças e extremos climáticos que podem ser relevantes para o acompanhamento da enxaqueca.
            </Text>

            <Notice icon={ThermometerSun} tone="attention">
              Exemplo: Alerta de calor! A sensação térmica prevista é de 40 °C. Fique atento às condições climáticas e mantenha-se hidratado.
            </Notice>

            <View className="flex-row items-center gap-2">
              <MapPin size={16} color={roles.contentMuted} />
              <Text variant="caption" tone="muted" className="flex-1">
                Os alertas usam sua localização aproximada da última vez que você abriu o Livo. Se o app ficar mais de um dia sem ser aberto, os alertas param até você abrir de novo.
              </Text>
            </View>

            {!isOnline ? (
              <Notice icon={WifiOff} tone="attention">
                Sem internet. Conecte-se para ativar ou desativar os alertas climáticos.
              </Notice>
            ) : null}

            {erroCarga ? (
              <View className="gap-3">
                <Notice icon={CircleAlert} tone="danger">
                  {erroCarga}
                </Notice>
                <Button title="Tentar novamente" variant="secondary" onPress={() => void recarregar()} />
              </View>
            ) : carregando ? (
              <View
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel="Carregando preferência de alertas climáticos"
                className="min-h-12 flex-row items-center justify-center gap-3 py-2"
              >
                <ActivityIndicator size="small" color={roles.primary} />
                <Text variant="caption" tone="muted">
                  Carregando configuração...
                </Text>
              </View>
            ) : (
              <View className="gap-3">
                <SwitchRow
                  label="Alertas de calor intenso"
                  description={atualizando ? 'Atualizando configuração...' : 'Receba avisos quando houver calor intenso na sua região'}
                  value={climaAtivo}
                  onValueChange={(valor) => void alternar(valor)}
                  disabled={atualizando || !isOnline}
                  disabledHint={
                    !isOnline
                      ? 'Precisa de internet. Conecte-se para ativar ou desativar os alertas'
                      : 'Aguarde, salvando sua escolha'
                  }
                />

                {atualizando ? (
                  <View
                    accessible
                    accessibilityRole="progressbar"
                    accessibilityLabel="Salvando preferência de alertas climáticos"
                    className="flex-row items-center gap-2"
                  >
                    <ActivityIndicator size="small" color={roles.primary} />
                    <Text variant="caption" tone="muted">
                      Configurando permissões e localização...
                    </Text>
                  </View>
                ) : null}

                {aviso ? (
                  <View className="gap-3">
                    <Notice icon={CircleAlert} tone="attention">
                      {aviso}
                    </Notice>
                    {precisaConfiguracoes ? (
                      <Button
                        title="Abrir configurações do aparelho"
                        variant="secondary"
                        onPress={abrirConfiguracoes}
                      />
                    ) : null}
                  </View>
                ) : null}
              </View>
            )}
          </Card>
        ) : null}
      </View>
    </Screen>
  );
}
