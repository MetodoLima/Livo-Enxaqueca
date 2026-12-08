import { CircleHelp } from 'lucide-react-native';
import { useRef } from 'react';
import type { View } from 'react-native';
import Button from '@/components/ui/Button';
import { useOpenTutorial } from './TutorialProvider';
import type { TutorialPage } from './helpContent';

export default function PageHelpButton({ page, label }: { page: TutorialPage; label: string }) {
  const ref = useRef<View>(null);
  const open = useOpenTutorial();
  return <Button ref={ref} title="Ajuda" accessibilityLabel={label} icon={CircleHelp}
    size="md" variant="ghost" disabled={!open} onPress={() => open?.(page, ref)} />;
}
