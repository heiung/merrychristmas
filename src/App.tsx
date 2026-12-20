import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import type { TreeSummary } from '../shared/treeValidation';
import type {
  EnvelopePlacement,
  QualityConfig,
  TreeEnvelopeItem,
} from './types/scene';
import { probeWebGLAndQuality } from './three/gpuTier';
import { parseAppRoute, type AppRoute } from './lib/appRoute';
import { soundEngine } from './lib/soundEngine';
import { buildTreePath } from './lib/treesApi';
import { useReducedMotion } from './hooks/useReducedMotion';
import { useTreeEnvelopeFlow } from './hooks/useTreeEnvelopeFlow';
import { CreateTreeFlow } from './components/CreateTreeFlow';
import { MinimalHeader } from './components/MinimalHeader';
import { MyTreesList } from './components/MyTreesList';
import { NoWebGLFallback } from './components/NoWebGLFallback';
import { TreePage } from './components/TreePage';

const ChristmasScene = lazy(() => import('./three/ChristmasScene'));

const EMPTY_ENVELOPES: TreeEnvelopeItem[] = [];
const HOME_PATH = '/';

interface SceneErrorBoundaryProps {
  children: ReactNode;
  onError: () => void;
}

interface SceneErrorBoundaryState {
  hasError: boolean;
}

class SceneErrorBoundary extends Component<SceneErrorBoundaryProps, SceneErrorBoundaryState> {
  state: SceneErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): SceneErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    this.props.onError();
  }

  render() {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

function SceneLoadingBackdrop() {
  return (
    <div
      className="winter-backdrop absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center"
      role="status"
      aria-live="polite"
    >
      <svg
        width="44"
        height="44"
        viewBox="0 0 48 48"
        fill="none"
        className="loading-star-pulse text-gold-bright"
        aria-hidden="true"
      >
        <path
          d="M24 3L27.5 18.5L43 24L27.5 29.5L24 45L20.5 29.5L5 24L20.5 18.5L24 3Z"
          fill="currentColor"
          fillOpacity="0.9"
        />
        <circle cx="24" cy="24" r="4.5" fill="#FFF7DF" />
      </svg>
      <p className="font-display text-xl font-bold tracking-wide text-snow/90">
        Đang thắp sáng cây thông…
      </p>
    </div>
  );
}

export function App() {
  const reducedMotion = useReducedMotion();

  const [route, setRoute] = useState<AppRoute>(
    () => parseAppRoute(window.location.pathname).route,
  );
  const [createFlowModalOpen, setCreateFlowModalOpen] = useState(false);
  const [treeEnvelopes, setTreeEnvelopes] = useState<TreeEnvelopeItem[]>(EMPTY_ENVELOPES);
  const [treeModalOpen, setTreeModalOpen] = useState(false);
  const treeSelectEnvelopeRef = useRef<((envelope: TreeEnvelopeItem) => void) | null>(null);

  const [webglStatus, setWebglStatus] = useState<
    'checking' | 'ready' | 'unsupported' | 'context-lost'
  >('checking');
  const [quality, setQuality] = useState<QualityConfig | null>(null);
  const [mountScene, setMountScene] = useState(false);

  const [autoRotateEnabled, setAutoRotateEnabled] = useState(true);
  const [audioEnabled, setAudioEnabled] = useState(() => soundEngine.isEnabled());

  const pendingTreeFlyCallbackRef = useRef<{ envelopeId: string; onLanded: () => void } | null>(
    null,
  );
  const pendingTreeOpenCallbackRef = useRef<{ envelopeId: string; onOpened: () => void } | null>(
    null,
  );

  // Probe WebGL and mount the 3D scene after initial paint
  useEffect(() => {
    let cancelled = false;
    const runProbe = () => {
      if (cancelled) return;
      const result = probeWebGLAndQuality();
      if (cancelled) return;
      setQuality(result.quality);
      setWebglStatus(result.supported ? 'ready' : 'unsupported');
      setMountScene(result.supported);
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(runProbe, { timeout: 150 });
      return () => {
        cancelled = true;
        win.cancelIdleCallback?.(idleId);
      };
    }

    const timerId = window.setTimeout(runProbe, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, []);

  const sceneEnvelopes = route.kind === 'tree' ? treeEnvelopes : EMPTY_ENVELOPES;

  const handleOpenComplete = useCallback((envelope: TreeEnvelopeItem) => {
    if (pendingTreeOpenCallbackRef.current?.envelopeId === envelope.id) {
      const { onOpened } = pendingTreeOpenCallbackRef.current;
      pendingTreeOpenCallbackRef.current = null;
      onOpened();
    }
  }, []);

  const handleFlyComplete = useCallback((envelope: TreeEnvelopeItem) => {
    if (pendingTreeFlyCallbackRef.current?.envelopeId === envelope.id) {
      const { onLanded } = pendingTreeFlyCallbackRef.current;
      pendingTreeFlyCallbackRef.current = null;
      onLanded();
    }
  }, []);

  const envelopeFlow = useTreeEnvelopeFlow({
    envelopes: sceneEnvelopes,
    isSceneReady: webglStatus === 'ready',
    reducedMotion,
    onOpenComplete: handleOpenComplete,
    onFlyComplete: handleFlyComplete,
  });

  // Resolve pathname on initial load and browser back/forward navigation.
  // Any legacy `/thu/*` path redirects cleanly to `/` via history.replaceState.
  const resolveRoute = useCallback((pathname: string) => {
    const parsed = parseAppRoute(pathname);
    pendingTreeFlyCallbackRef.current = null;
    pendingTreeOpenCallbackRef.current = null;

    if (parsed.shouldRedirectToHome) {
      window.history.replaceState(null, '', HOME_PATH);
    }

    setRoute(parsed.route);
  }, []);

  useEffect(() => {
    resolveRoute(window.location.pathname);
    const onPopState = () => {
      resolveRoute(window.location.pathname);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [resolveRoute]);

  const isSceneModalOpen = route.kind === 'home' ? createFlowModalOpen : treeModalOpen;

  const handleNavigateToTree = useCallback((tree: TreeSummary) => {
    setCreateFlowModalOpen(false);
    const nextPath = buildTreePath(tree.slug);
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute({ kind: 'tree', slug: tree.slug });
  }, []);

  const handleNavigateHome = useCallback(() => {
    soundEngine.playSoftTap();
    pendingTreeFlyCallbackRef.current = null;
    pendingTreeOpenCallbackRef.current = null;
    envelopeFlow.reset();
    setCreateFlowModalOpen(false);
    setTreeModalOpen(false);
    if (window.location.pathname !== HOME_PATH) {
      window.history.pushState({}, '', HOME_PATH);
    }
    setRoute({ kind: 'home' });
  }, [envelopeFlow.reset]);

  const handleFlyTreeEnvelope = useCallback(
    (envelope: TreeEnvelopeItem, onLanded: () => void) => {
      pendingTreeFlyCallbackRef.current = { envelopeId: envelope.id, onLanded };
      envelopeFlow.flyEnvelope(envelope);
    },
    [envelopeFlow.flyEnvelope],
  );

  const handleOpenTreeEnvelope = useCallback(
    (envelope: TreeEnvelopeItem, onOpened: () => void): boolean => {
      if (envelopeFlow.isAnimating) {
        return false;
      }
      pendingTreeOpenCallbackRef.current = { envelopeId: envelope.id, onOpened };
      envelopeFlow.openEnvelope(envelope);
      return true;
    },
    [envelopeFlow.isAnimating, envelopeFlow.openEnvelope],
  );

  const handleCloseTreeEnvelope = useCallback(() => {
    pendingTreeOpenCallbackRef.current = null;
    envelopeFlow.closeEnvelope();
  }, [envelopeFlow.closeEnvelope]);

  const handleRegisterTreeEnvelopeSelect = useCallback(
    (handler: ((envelope: TreeEnvelopeItem) => void) | null) => {
      treeSelectEnvelopeRef.current = handler;
    },
    [],
  );

  const handleSelectPlacement = useCallback(
    (placement: EnvelopePlacement) => {
      if (route.kind !== 'tree' || envelopeFlow.isAnimating) return;
      treeSelectEnvelopeRef.current?.(placement.envelope);
    },
    [route.kind, envelopeFlow.isAnimating],
  );

  const handleSelectFallbackEnvelope = useCallback(
    (envelope: TreeEnvelopeItem) => {
      if (route.kind !== 'tree') return;
      treeSelectEnvelopeRef.current?.(envelope);
    },
    [route.kind],
  );

  const handleToggleAudio = useCallback(async () => {
    const next = await soundEngine.toggle();
    setAudioEnabled(next);
  }, []);

  const handleToggleAutoRotate = useCallback(() => {
    soundEngine.playSoftTap();
    setAutoRotateEnabled((prev) => !prev);
  }, []);

  const handleContextLost = useCallback(() => {
    setWebglStatus('context-lost');
    envelopeFlow.reset();
    if (pendingTreeFlyCallbackRef.current) {
      const { onLanded } = pendingTreeFlyCallbackRef.current;
      pendingTreeFlyCallbackRef.current = null;
      onLanded();
    }
    if (pendingTreeOpenCallbackRef.current) {
      const { onOpened } = pendingTreeOpenCallbackRef.current;
      pendingTreeOpenCallbackRef.current = null;
      onOpened();
    }
  }, [envelopeFlow.reset]);

  const handleUserInteract = useCallback(() => {
    envelopeFlow.handleUserInteract(isSceneModalOpen);
  }, [envelopeFlow.handleUserInteract, isSceneModalOpen]);

  const is3DStageActive = webglStatus === 'checking' || webglStatus === 'ready';

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#050914] text-[#241718]">
      <MinimalHeader
        autoRotateEnabled={autoRotateEnabled}
        audioEnabled={audioEnabled}
        reducedMotion={reducedMotion}
        showAutoRotate={is3DStageActive}
        onToggleAutoRotate={handleToggleAutoRotate}
        onToggleAudio={() => void handleToggleAudio()}
      />

      <main id="main-content" className="relative h-full w-full">
        <div className="absolute inset-0">
          {is3DStageActive ? (
            mountScene && webglStatus === 'ready' && quality ? (
              <SceneErrorBoundary onError={handleContextLost}>
                <Suspense fallback={<SceneLoadingBackdrop />}>
                  <ChristmasScene
                    quality={quality}
                    envelopes={sceneEnvelopes}
                    hoveredEnvelopeId={envelopeFlow.hoveredEnvelope?.id ?? null}
                    focusedEnvelopeId={envelopeFlow.focusedEnvelopeId}
                    openingEnvelopeId={envelopeFlow.openingEnvelopeId}
                    focusAnchor={envelopeFlow.focusAnchor}
                    flyingEnvelope={envelopeFlow.flyingEnvelope}
                    autoRotateEnabled={autoRotateEnabled}
                    isModalOpen={isSceneModalOpen}
                    reducedMotion={reducedMotion}
                    onAnchorsReady={envelopeFlow.handleAnchorsReady}
                    onHoverChange={envelopeFlow.handleHoverChange}
                    onFocusEnvelopeChange={envelopeFlow.handleFocusEnvelopeChange}
                    onSelectPlacement={handleSelectPlacement}
                    onOpenComplete={envelopeFlow.handleOpenComplete}
                    onFlyingLanded={envelopeFlow.handleFlyingLanded}
                    onContextLost={handleContextLost}
                    onUserInteract={handleUserInteract}
                  />
                </Suspense>
              </SceneErrorBoundary>
            ) : (
              <SceneLoadingBackdrop />
            )
          ) : (
            <NoWebGLFallback
              mode={route.kind === 'home' ? 'home' : 'tree'}
              envelopes={sceneEnvelopes}
              onSelectEnvelope={handleSelectFallbackEnvelope}
              reason={webglStatus === 'context-lost' ? 'context-lost' : 'unsupported'}
            />
          )}
        </div>

        {route.kind === 'home' && (
          <CreateTreeFlow
            onNavigateToTree={handleNavigateToTree}
            onModalVisibilityChange={setCreateFlowModalOpen}
            belowWelcomeSlot={<MyTreesList onSelectTree={handleNavigateToTree} />}
          />
        )}

        {route.kind === 'tree' && (
          <TreePage
            slug={route.slug}
            hoveredEnvelope={envelopeFlow.hoveredEnvelope}
            onGoHome={handleNavigateHome}
            onEnvelopesChange={setTreeEnvelopes}
            onModalVisibilityChange={setTreeModalOpen}
            onRegisterEnvelopeSelect={handleRegisterTreeEnvelopeSelect}
            onFlyEnvelope={handleFlyTreeEnvelope}
            onOpenEnvelope={handleOpenTreeEnvelope}
            onCloseEnvelope={handleCloseTreeEnvelope}
          />
        )}
      </main>
    </div>
  );
}

export default App;
