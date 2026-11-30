import type { LucideIcon } from 'lucide-react-native';
import { ChevronRight } from 'lucide-react-native';
import type { ReactNode, RefObject } from 'react';
import { View } from 'react-native';
import Card from '@/components/ui/Card';
import Chip from '@/components/ui/Chip';
import IconBadge from '@/components/ui/IconBadge';
import Text from '@/components/ui/Text';
import { useColorPalette } from '@/contexts/ColorThemeContext';

export interface MenuItemProps {
  icon: LucideIcon;
  label: string;
  description?: string;
  onPress?: () => void;
  comingSoon?: boolean;
  disabled?: boolean;
  disabledHint?: string;
  action?: ReactNode;
  ref?: RefObject<View | null>;
  className?: string;
}

const DICA_EM_BREVE = 'Esta opção ainda não está disponível';

export default function MenuItem({
  icon,
  label,
  description,
  onPress,
  comingSoon = false,
  disabled = false,
  disabledHint,
  action,
  ref,
  className = '',
}: MenuItemProps) {
  const { roles } = useColorPalette();
  const inativo = comingSoon || disabled;
  const tocavel = !!onPress && !inativo && !action;
  const falado = [label, description, comingSoon ? 'Em breve' : null].filter(Boolean).join('. ');

  const textos = (
    <View className="flex-1 gap-1">
      <Text weight="semibold" tone={inativo ? 'muted' : 'content'}>
        {label}
      </Text>
      {description ? (
        <Text variant="caption" tone="muted">
          {description}
        </Text>
      ) : null}
    </View>
  );

  if (tocavel) {
    return (
      <Card ref={ref} padding="sm" accessibilityLabel={falado} onPress={onPress} className={className}>
        <View className="min-h-12 flex-row items-center gap-3">
          <IconBadge icon={icon} tone="neutral" />
          {textos}
          <ChevronRight size={20} color={roles.contentMuted} />
        </View>
      </Card>
    );
  }

  if (action) {
    return (
      <Card ref={ref} padding="sm" className={className}>
        <View className="min-h-12 flex-row items-center gap-3">
          <View className="flex-1 flex-row items-center gap-3" accessible accessibilityLabel={falado}>
            <IconBadge icon={icon} tone="neutral" />
            {textos}
          </View>
          {action}
        </View>
      </Card>
    );
  }

  return (
    <Card ref={ref} padding="sm" className={className}>
      <View
        accessible
        accessibilityRole={inativo ? 'button' : undefined}
        accessibilityLabel={falado}
        accessibilityState={inativo ? { disabled: true } : undefined}
        accessibilityHint={comingSoon ? DICA_EM_BREVE : disabled ? disabledHint : undefined}
        className="min-h-12 flex-row items-center gap-3"
      >
        <IconBadge icon={icon} tone="neutral" />
        {textos}
        {comingSoon ? <Chip label="Em breve" /> : null}
      </View>
    </Card>
  );
}
