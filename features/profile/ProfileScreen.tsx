import { useRouter } from 'expo-router';
import { Bell, CircleHelp, FileText, LogOut, Settings, Shield, Type, User } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Modal, View } from 'react-native';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Dialog from '@/components/ui/Dialog';
import IconButton from '@/components/ui/IconButton';
import MenuItem from '@/components/ui/MenuItem';
import Screen from '@/components/ui/Screen';
import ScreenHeader from '@/components/ui/ScreenHeader';
import Text from '@/components/ui/Text';
import { useAuth } from '@/contexts/AuthContext';
import { ColorVariableScope, useColorPalette } from '@/contexts/ColorThemeContext';
import { useAppLock } from '@/features/app-lock/AppLockContext';
import AppLockScreen from '@/features/app-lock/AppLockScreen';
import ExportModal from '@/features/profile/ExportModal';
import { usePdfExport } from '@/features/profile/usePdfExport';
import { sessionRepository } from '@/repositories';

export default function ProfileScreen() {
  const { roles } = useColorPalette();
  const { user } = useAuth();
  const router = useRouter();
  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [appLockModalVisible, setAppLockModalVisible] = useState(false);
  const [confirmandoSaida, setConfirmandoSaida] = useState(false);
  const [erroNoRelatorio, setErroNoRelatorio] = useState(false);
  const { config } = useAppLock();
  const { exportPdf, loading: pdfLoading } = usePdfExport();
  const exportarRef = useRef<View>(null);
  const sairRef = useRef<View>(null);

  const nome = user?.user_metadata?.name ? `${user.user_metadata.name}` : 'Visitante';

  const handleExport = async (months: number) => {
    const userName = user?.user_metadata?.name ?? user?.email ?? 'Paciente';
    try {
      await exportPdf(months, userName);
      setExportModalVisible(false);
    } catch {
      setExportModalVisible(false);
      setErroNoRelatorio(true);
    }
  };

  const sair = async () => {
    setConfirmandoSaida(false);
    await sessionRepository.signOut();
  };

  return (
    <Screen scroll>
      <ScreenHeader
        title="Perfil"
        action={<IconButton icon={Settings} tone="content" accessibilityLabel="Configurações" onPress={() => router.push('/settings')} />}
      />

      <View className="gap-4">
        <Card padding="sm">
          <View className="flex-row items-center gap-3" accessible accessibilityLabel={`${nome}${user?.email ? `, ${user.email}` : ''}`}>
            <View className="h-14 w-14 items-center justify-center rounded-full bg-primary-subtle">
              <User size={24} color={roles.primary} />
            </View>
            <View className="flex-1 gap-1">
              <Text variant="heading">{nome}</Text>
              {user?.email ? (
                <Text variant="caption" tone="muted">
                  {user.email}
                </Text>
              ) : null}
            </View>
          </View>
        </Card>

        <MenuItem icon={CircleHelp} label="Ajuda" onPress={() => router.push('/help')} />
        <MenuItem icon={Shield} label="Dados de saúde" description="Perfil médico e alergias" comingSoon />
        <MenuItem
          icon={Type}
          label="Aparência"
          description="Tema, cores, tamanho, fonte e espaçamento"
          onPress={() => router.push('/appearance')}
        />
        <MenuItem
          icon={Bell}
          label="Lembretes"
          description="Adesão e alertas climáticos"
          onPress={() => router.push('/reminders')}
        />
        <MenuItem
          ref={exportarRef}
          icon={FileText}
          label="Exportar dados"
          description="PDF para seu médico"
          onPress={() => setExportModalVisible(true)}
        />
        <MenuItem
          icon={Shield}
          label="Segurança"
          description="PIN e biometria"
          onPress={() => setAppLockModalVisible(true)}
        />

        <Button
          ref={sairRef}
          title="Sair da conta"
          variant="danger"
          icon={LogOut}
          onPress={() => setConfirmandoSaida(true)}
          className="mt-4"
        />
      </View>

      <ExportModal
        visible={exportModalVisible}
        loading={pdfLoading}
        onClose={() => setExportModalVisible(false)}
        onSelect={handleExport}
        returnFocusTo={exportarRef}
      />

      <Dialog
        visible={erroNoRelatorio}
        title="Não foi possível gerar o relatório"
        onClose={() => setErroNoRelatorio(false)}
        returnFocusTo={exportarRef}
        footer={<Button title="Entendi" onPress={() => setErroNoRelatorio(false)} />}
      >
        <Text tone="muted">Tente novamente.</Text>
      </Dialog>

      <Dialog
        visible={confirmandoSaida}
        title="Sair da conta?"
        onClose={() => setConfirmandoSaida(false)}
        returnFocusTo={sairRef}
        footer={
          <View className="flex-row flex-wrap gap-3">
            <Button title="Cancelar" variant="ghost" onPress={() => setConfirmandoSaida(false)} className="flex-grow" />
            <Button title="Sair" variant="danger" onPress={sair} className="flex-grow" />
          </View>
        }
      >
        <Text tone="muted">Você vai precisar entrar de novo para ver seus registros.</Text>
      </Dialog>

      <Modal visible={appLockModalVisible} animationType="slide" onRequestClose={() => setAppLockModalVisible(false)}>
        <ColorVariableScope fill>
          <AppLockScreen mode={config ? 'manage' : 'setup'} onClose={() => setAppLockModalVisible(false)} />
        </ColorVariableScope>
      </Modal>
    </Screen>
  );
}
