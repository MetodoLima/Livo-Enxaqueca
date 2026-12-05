import { useRef, useState, type ReactNode, type Ref } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';
import { useRevelarAcimaDoTeclado } from '@/components/ui/KeyboardAwareScroll';
import Text from '@/components/ui/Text';
import { escalaMaximaDoSistema, estiloDeTexto } from '@/constants/typography';
import { useColorPalette } from '@/contexts/ColorThemeContext';
import { usePreferences } from '@/contexts/PreferencesContext';

export interface TextFieldProps extends Omit<TextInputProps, 'style' | 'placeholderTextColor'> {
  label?: string;
  error?: string;
  hint?: string;
  accessory?: ReactNode;
  className?: string;
  ref?: Ref<TextInput>;
  fieldBoxRef?: Ref<View>;
}

export default function TextField({
  label,
  error,
  hint,
  accessory,
  multiline,
  className = '',
  onFocus,
  onBlur,
  ref,
  fieldBoxRef,
  ...props
}: TextFieldProps) {
  const [focused, setFocused] = useState(false);
  const containerRef = useRef<View>(null);
  const revelar = useRevelarAcimaDoTeclado();
  const { preferencias } = usePreferences();
  const { roles } = useColorPalette();
  const border = error ? 'border-danger' : focused ? 'border-primary' : 'border-line-strong';

  return (
    <View ref={containerRef} className={`gap-2 ${className}`}>
      {label ? (
        <Text variant="caption" weight="semibold" tone="muted">
          {label}
        </Text>
      ) : null}
      <View ref={fieldBoxRef} collapsable={fieldBoxRef ? false : undefined}>
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          placeholderTextColor={roles.contentMuted}
          selectionColor={roles.primary}
          multiline={multiline}
          textAlignVertical={multiline ? 'top' : 'center'}
          onFocus={(e) => {
            setFocused(true);
            revelar(containerRef);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          className={`rounded-md border bg-surface-raised py-3 pl-4 text-content ${accessory ? 'pr-14' : 'pr-4'} ${multiline ? 'min-h-28' : 'min-h-14'} ${border}`}
          style={estiloDeTexto('body', 'regular', preferencias)}
          maxFontSizeMultiplier={escalaMaximaDoSistema(preferencias)}
          {...props}
        />
        {accessory ? <View className="absolute right-2 top-2">{accessory}</View> : null}
      </View>
      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : hint ? (
        <Text variant="caption" tone="muted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}
