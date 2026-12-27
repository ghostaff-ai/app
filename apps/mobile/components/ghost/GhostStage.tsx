import { Component, type ComponentRef, type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { Image, View } from 'react-native';
import { GHOSTS } from '@/lib/team';
import { AgentFace } from './AgentFace';
import { GHOST_SHARE } from './camera';
import { downloadLiveGhost } from './downloadLiveGhost';
import type { LiveGhostProps } from './LiveGhost';

// Web: three.js is a third of the app's code, so it is downloaded only when a ghost is about to be seen, never with the
// first load. The ghost's still picture stands where the live one will, at its size, until that one is drawn, and
// stays if it can't be: no connection, code that a new deploy took away, a browser without WebGL.

type LiveGhost = Awaited<ReturnType<typeof downloadLiveGhost>>;
let downloaded: LiveGhost | null = null;

const FAILED = 'No se ha podido dibujar. Recarga la página para volver a intentarlo.';

export function GhostStage(props: LiveGhostProps) {
  const { ghost, appearance, active, zoom, onMissing } = props;
  const [Live, setLive] = useState<LiveGhost | null>(() => downloaded);
  const [drawn, setDrawn] = useState(false);
  const box = useRef<ComponentRef<typeof View>>(null);
  const seen = useSeen(box);

  const onMissingRef = useRef(onMissing);
  onMissingRef.current = onMissing;
  const failed = useCallback((e: unknown) => {
    console.warn('[ghost] could not show it live', e);
    setDrawn(false);
    onMissingRef.current?.(FAILED);
  }, []);

  const wanted = active && seen && !Live;
  useEffect(() => {
    if (!wanted) return;
    let on = true;
    downloadLiveGhost().then(
      (live) => {
        downloaded = live;
        if (on) setLive(() => live);
      },
      (e) => {
        if (on) failed(e);
      },
    );
    return () => {
      on = false;
    };
  }, [wanted, failed]);

  // The pictures are cropped to the ghost; a dressed one's to the bare base, what it wears reaching outside, so the
  // ghost stands where the live one will.
  const [height, setHeight] = useState(0);
  return (
    <View ref={box} testID="ghost-stage" style={{ flex: 1 }} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      <View className="absolute inset-0 items-center justify-center">
        {appearance ? (
          height > 0 ? <AgentFace testID="ghost-still" ghost={ghost} appearance={appearance} size={height * GHOST_SHARE * zoom} fit="base" /> : null
        ) : (
          <Image testID="ghost-still" source={GHOSTS[ghost].picture} style={{ height: `${GHOST_SHARE * zoom * 100}%`, aspectRatio: 1 }} resizeMode="contain" accessibilityIgnoresInvertColors />
        )}
      </View>
      {Live ? (
        <View testID="ghost-live" className={`absolute inset-0 transition-opacity duration-200 motion-reduce:transition-none ${drawn ? 'opacity-100' : 'opacity-0'}`}>
          <Guard onError={failed}>
            <Live {...props} onDrawn={setDrawn} />
          </Guard>
        </View>
      ) : null}
    </View>
  );
}

/** Whether it has been on screen: a folded desk has no width, and a chat under another screen isn't seen. */
function useSeen(box: RefObject<ComponentRef<typeof View> | null>): boolean {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen) return;
    const look = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting && e.boundingClientRect.width > 0)) setSeen(true);
    });
    look.observe(box.current as unknown as Element);
    return () => look.disconnect();
  }, [seen, box]);
  return seen;
}

/** Three.js throws while drawing when the browser gives it no WebGL: the picture stays, not the crash screen. */
class Guard extends Component<{ onError: (e: unknown) => void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(e: unknown) {
    this.props.onError(e);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}
