import { router, useLocalSearchParams } from 'expo-router';
import { DecisionView } from '@/components/DecisionView';
import { ZoomScreen } from '@/components/ZoomScreen';

const back = () => (router.canGoBack() ? router.back() : router.navigate('/'));

// One decision on its own screen: on the phone, and when a desktop opens a link to it. From its card in a
// chat (`zoom`) it grows out of the card and shrinks back into it.
export default function DecisionScreen() {
  const { id, zoom } = useLocalSearchParams<{ id: string; zoom?: string }>();
  if (!zoom) return <DecisionView id={id} onClose={back} />;
  return <ZoomScreen onClosed={back}>{(close) => <DecisionView id={id} onClose={close} />}</ZoomScreen>;
}
