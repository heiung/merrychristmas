import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import type { LetterRecord, TemplateId } from '../shared/letterValidation';
import type { TreeSummary } from '../shared/treeValidation';
import { SAMPLE_LETTERS } from './data/sampleLetters';
import type {
  EnvelopePlacement,
  QualityConfig,
  TreeEnvelopeItem,
} from './types/scene';
import { probeWebGLAndQuality } from './three/gpuTier';
import { fetchLetterBySlug, loadSavedLetters, saveLocalLetter } from './lib/lettersApi';
import { soundEngine } from './lib/soundEngine';
import { buildTreePath } from './lib/treesApi';
import { useReducedMotion } from './hooks/useReducedMotion';
import { useTreeEnvelopeFlow } from './hooks/useTreeEnvelopeFlow';
import { CreateTreeFlow } from './components/CreateTreeFlow';
import { HudOverlay, WolloNavbar, type ActiveTab } from './components/HudOverlay';
import { MinimalHeader } from './components/MinimalHeader';
import { MyTreesList } from './components/MyTreesList';
import { NoWebGLFallback } from './components/NoWebGLFallback';
import { TabPanels } from './components/TabPanels';
import { TreePage } from './components/TreePage';

const ChristmasScene = lazy(() => import('./three/ChristmasScene'));
const ComposerModal = lazy(() =>
  import('./components/ComposerModal').then((m) => ({ default: m.ComposerModal })),
);
const LetterReaderModal = lazy(() =>
  import('./components/LetterReaderModal').then((m) => ({ default: m.LetterReaderModal })),
);
const ShareLinkModal = lazy(() =>
  import('./components/ShareLinkModal').then((m) => ({ default: m.ShareLinkModal })),
);

const EMPTY_ENVELOPES: TreeEnvelopeItem[] = [];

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

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
const HOME_PATH = BASE_PREFIX ? `${BASE_PREFIX}/` : '/';

export type AppRoute =
  | { kind: 'home' }
  | { kind: 'tree'; slug: string }
  | { kind: 'legacy-letter'; slug: string };

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function parseAppRoute(pathname: string): AppRoute {
  const relativePath =
    BASE_PREFIX && pathname.startsWith(BASE_PREFIX)
      ? pathname.slice(BASE_PREFIX.length) || '/'
      : pathname;

  const treeMatch = /^\/cay\/([^/]+)\/?$/.exec(relativePath);
  if (treeMatch) {
    return { kind: 'tree', slug: decodePathSegment(treeMatch[1]) };
  }

  const legacyMatch = /^\/thu\/([^/]+)\/?$/.exec(relativePath);
  if (legacyMatch) {
    return { kind: 'legacy-letter', slug: decodePathSegment(legacyMatch[1]) };
  }

  return { kind: 'home' };
}

function mergeLetters(saved: LetterRecord[], recipientLetter: LetterRecord | null): LetterRecord[] {
  const map = new Map<string, LetterRecord>();
  if (recipientLetter) {
    map.set(recipientLetter.slug, recipientLetter);
  }
  for (const letter of saved) {
    if (!map.has(letter.slug)) {
      map.set(letter.slug, letter);
    }
  }
  for (const sample of SAMPLE_LETTERS) {
    if (!map.has(sample.slug)) {
      map.set(sample.slug, sample);
    }
  }
  return Array.from(map.values());
}

function toTreeEnvelope(letter: LetterRecord, slot: number): TreeEnvelopeItem {
  return {
    id: letter.slug,
    slot,
    senderName: letter.sender,
    recipientName: letter.recipient,
    template: letter.template,
  };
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

  const [route, setRoute] = useState<AppRoute>(() =>
    parseAppRoute(window.location.pathname),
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

  // Legacy 1:1 `/thu/:slug` route state (retained until Ticket 14 removes it)
  const [activeTab, setActiveTab] = useState<ActiveTab>('tree');
  const [savedLetters, setSavedLetters] = useState<LetterRecord[]>(() => loadSavedLetters());
  const [recipientLetter, setRecipientLetter] = useState<LetterRecord | null>(null);
  const [recipientBannerDismissed, setRecipientBannerDismissed] = useState(false);
  const [notFoundSlug, setNotFoundSlug] = useState<string | null>(null);
  const [readerLetter, setReaderLetter] = useState<LetterRecord | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerLoaded, setComposerLoaded] = useState(false);
  const [composerInitialTemplate, setComposerInitialTemplate] = useState<TemplateId | undefined>(
    undefined,
  );
  const [replyRecipient, setReplyRecipient] = useState<string | undefined>(undefined);
  const [shareLetter, setShareLetter] = useState<LetterRecord | null>(null);
  const [shareLoaded, setShareLoaded] = useState(false);
  const [readerLoaded, setReaderLoaded] = useState(false);

  const [autoRotateEnabled, setAutoRotateEnabled] = useState(true);
  const [audioEnabled, setAudioEnabled] = useState(() => soundEngine.isEnabled());

  const pendingFlyLetterRef = useRef<LetterRecord | null>(null);
  const pendingTreeFlyCallbackRef = useRef<{ envelopeId: string; onLanded: () => void } | null>(
    null,
  );
  const pendingTreeOpenCallbackRef = useRef<{ envelopeId: string; onOpened: () => void } | null>(
    null,
  );

  const isLegacyRoute = route.kind === 'legacy-letter';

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

  const allLetters = useMemo(
    () => mergeLetters(savedLetters, recipientLetter),
    [savedLetters, recipientLetter],
  );

  const lettersBySlug = useMemo(
    () => new Map(allLetters.map((letter) => [letter.slug, letter])),
    [allLetters],
  );
  const lettersBySlugRef = useRef(lettersBySlug);
  lettersBySlugRef.current = lettersBySlug;

  // Legacy `/thu/:slug` route mounts sample/saved envelopes; `/cay/:slug` mounts Tree envelopes; Home `/` renders an empty 3D tree
  const legacyEnvelopes = useMemo(
    () => allLetters.map((letter, slot) => toTreeEnvelope(letter, slot)),
    [allLetters],
  );
  const sceneEnvelopes = isLegacyRoute
    ? legacyEnvelopes
    : route.kind === 'tree'
      ? treeEnvelopes
      : EMPTY_ENVELOPES;

  const handleOpenComplete = useCallback((envelope: TreeEnvelopeItem) => {
    if (pendingTreeOpenCallbackRef.current?.envelopeId === envelope.id) {
      const { onOpened } = pendingTreeOpenCallbackRef.current;
      pendingTreeOpenCallbackRef.current = null;
      onOpened();
      return;
    }

    const target = lettersBySlugRef.current.get(envelope.id);
    if (target) {
      setReaderLetter(target);
    }
  }, []);

  const handleFlyComplete = useCallback((envelope: TreeEnvelopeItem) => {
    if (pendingTreeFlyCallbackRef.current?.envelopeId === envelope.id) {
      const { onLanded } = pendingTreeFlyCallbackRef.current;
      pendingTreeFlyCallbackRef.current = null;
      onLanded();
      return;
    }

    const landed =
      pendingFlyLetterRef.current?.slug === envelope.id
        ? pendingFlyLetterRef.current
        : lettersBySlugRef.current.get(envelope.id) ?? null;
    pendingFlyLetterRef.current = null;
    if (landed) {
      setShareLetter(landed);
    }
  }, []);

  const envelopeFlow = useTreeEnvelopeFlow({
    envelopes: sceneEnvelopes,
    isSceneReady: webglStatus === 'ready',
    reducedMotion,
    onOpenComplete: handleOpenComplete,
    onFlyComplete: handleFlyComplete,
  });

  const highlightedSlug = recipientLetter?.slug ?? null;

  // Resolve pathname on initial load and browser back/forward navigation
  const resolveRoute = useCallback(async (pathname: string) => {
    const parsed = parseAppRoute(pathname);
    pendingTreeFlyCallbackRef.current = null;
    pendingTreeOpenCallbackRef.current = null;
    setRoute(parsed);

    if (parsed.kind !== 'legacy-letter') {
      setRecipientLetter(null);
      setRecipientBannerDismissed(false);
      setNotFoundSlug(null);
      setReaderLetter(null);
      setComposerOpen(false);
      setShareLetter(null);
      setActiveTab('tree');
      return;
    }

    setActiveTab('tree');
    setNotFoundSlug(null);
    setRecipientBannerDismissed(false);
    const found = await fetchLetterBySlug(parsed.slug);
    if (found) {
      setRecipientLetter(found);
      if (!found.isSample) {
        saveLocalLetter(found);
        setSavedLetters(loadSavedLetters());
      }
    } else {
      setRecipientLetter(null);
      setNotFoundSlug(parsed.slug);
    }
  }, []);

  useEffect(() => {
    void resolveRoute(window.location.pathname);
    const onPopState = () => {
      void resolveRoute(window.location.pathname);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [resolveRoute]);

  // Aim camera at recipient letter when visiting `/thu/:slug`
  const hasAutoFocusedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isLegacyRoute || !recipientLetter || envelopeFlow.anchors.length === 0) return;
    if (hasAutoFocusedRef.current === recipientLetter.slug) return;
    hasAutoFocusedRef.current = recipientLetter.slug;
    const match = envelopeFlow.placements.find((p) => p.envelope.id === recipientLetter.slug);
    if (match) {
      setActiveTab('tree');
      envelopeFlow.focusSlot(match.envelope.slot);
    }
  }, [
    isLegacyRoute,
    recipientLetter,
    envelopeFlow.anchors.length,
    envelopeFlow.placements,
    envelopeFlow.focusSlot,
  ]);

  useEffect(() => {
    if (composerOpen) setComposerLoaded(true);
  }, [composerOpen]);
  useEffect(() => {
    if (shareLetter) setShareLoaded(true);
  }, [shareLetter]);
  useEffect(() => {
    if (readerLetter) setReaderLoaded(true);
  }, [readerLetter]);

  const isLegacyModalOpen = composerOpen || readerLetter !== null || shareLetter !== null;
  const isSceneModalOpen = isLegacyRoute
    ? isLegacyModalOpen || activeTab !== 'tree'
    : route.kind === 'home'
      ? createFlowModalOpen
      : treeModalOpen;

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

  const handleChangeTab = useCallback(
    (tab: ActiveTab) => {
      soundEngine.playSoftTap();
      envelopeFlow.handleHoverChange(null);
      setActiveTab(tab);
    },
    [envelopeFlow.handleHoverChange],
  );

  const handleSelectPlacement = useCallback(
    (placement: EnvelopePlacement) => {
      if (route.kind === 'tree') {
        if (envelopeFlow.isAnimating) return;
        treeSelectEnvelopeRef.current?.(placement.envelope);
        return;
      }
      if (!isLegacyRoute || envelopeFlow.isAnimating) return;
      setActiveTab('tree');
      setComposerOpen(false);
      setShareLetter(null);
      envelopeFlow.openEnvelope(placement.envelope);
    },
    [route.kind, isLegacyRoute, envelopeFlow.isAnimating, envelopeFlow.openEnvelope],
  );

  const handleSelectFallbackEnvelope = useCallback(
    (envelope: TreeEnvelopeItem) => {
      if (route.kind === 'tree') {
        treeSelectEnvelopeRef.current?.(envelope);
        return;
      }
      if (!isLegacyRoute) return;
      const target = lettersBySlugRef.current.get(envelope.id);
      if (target) {
        soundEngine.playSoftTap();
        setActiveTab('tree');
        setComposerOpen(false);
        setShareLetter(null);
        setReaderLetter(target);
      }
    },
    [route.kind, isLegacyRoute],
  );

  const handleSelectLetterDirect = useCallback(
    (letter: LetterRecord) => {
      soundEngine.playSoftTap();
      setActiveTab('tree');
      const found = envelopeFlow.placements.find((p) => p.envelope.id === letter.slug);
      if (found && webglStatus === 'ready') {
        handleSelectPlacement(found);
      } else {
        setReaderLetter(letter);
      }
    },
    [envelopeFlow.placements, webglStatus, handleSelectPlacement],
  );

  const handleCloseReader = useCallback(() => {
    setReaderLetter(null);
    envelopeFlow.closeEnvelope();
  }, [envelopeFlow.closeEnvelope]);

  const handleOpenComposer = useCallback((templateId?: TemplateId) => {
    soundEngine.playSoftTap();
    setReplyRecipient(undefined);
    setComposerInitialTemplate(templateId);
    setActiveTab('tree');
    setShareLetter(null);
    setComposerOpen(true);
  }, []);

  const handleReply = useCallback(
    (senderName: string) => {
      soundEngine.playSoftTap();
      setReaderLetter(null);
      envelopeFlow.closeEnvelope();
      setComposerInitialTemplate(undefined);
      setReplyRecipient(senderName);
      setActiveTab('tree');
      setComposerOpen(true);
    },
    [envelopeFlow.closeEnvelope],
  );

  const handleSubmitSuccess = useCallback(
    (letter: LetterRecord) => {
      saveLocalLetter(letter);
      const nextSaved = loadSavedLetters();
      setSavedLetters(nextSaved);
      setRecipientLetter(letter);
      setRecipientBannerDismissed(true);
      setNotFoundSlug(null);
      setComposerOpen(false);
      setComposerInitialTemplate(undefined);
      setReplyRecipient(undefined);
      setActiveTab('tree');

      const nextPath = `${BASE_PREFIX}/thu/${encodeURIComponent(letter.slug)}`;
      if (window.location.pathname !== nextPath) {
        window.history.pushState({}, '', nextPath);
      }
      hasAutoFocusedRef.current = letter.slug;

      pendingFlyLetterRef.current = letter;
      envelopeFlow.flyEnvelope(toTreeEnvelope(letter, 0));
    },
    [envelopeFlow.flyEnvelope],
  );

  const handleToggleAudio = useCallback(async () => {
    const next = await soundEngine.toggle();
    setAudioEnabled(next);
  }, []);

  const handleToggleAutoRotate = useCallback(() => {
    soundEngine.playSoftTap();
    setAutoRotateEnabled((prev) => !prev);
  }, []);

  const handleFocusRecipientLetter = useCallback(() => {
    if (!recipientLetter) return;
    const match = envelopeFlow.placements.find((p) => p.envelope.id === recipientLetter.slug);
    if (match) {
      handleSelectPlacement(match);
    } else {
      setReaderLetter(recipientLetter);
    }
  }, [recipientLetter, envelopeFlow.placements, handleSelectPlacement]);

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

  const hoveredLetter =
    isLegacyRoute && envelopeFlow.hoveredEnvelope
      ? lettersBySlug.get(envelopeFlow.hoveredEnvelope.id) ?? null
      : null;

  const is3DStageActive = webglStatus === 'checking' || webglStatus === 'ready';

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#050914] text-[#241718]">
      {isLegacyRoute ? (
        <WolloNavbar
          activeTab={activeTab}
          letterCount={allLetters.length}
          autoRotateEnabled={autoRotateEnabled}
          audioEnabled={audioEnabled}
          reducedMotion={reducedMotion}
          onChangeTab={handleChangeTab}
          onToggleAutoRotate={handleToggleAutoRotate}
          onToggleAudio={() => void handleToggleAudio()}
          onOpenComposer={() => handleOpenComposer()}
        />
      ) : (
        <MinimalHeader
          autoRotateEnabled={autoRotateEnabled}
          audioEnabled={audioEnabled}
          reducedMotion={reducedMotion}
          showAutoRotate={is3DStageActive}
          onToggleAutoRotate={handleToggleAutoRotate}
          onToggleAudio={() => void handleToggleAudio()}
        />
      )}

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

        {isLegacyRoute &&
          (webglStatus === 'checking' || webglStatus === 'ready') &&
          activeTab === 'tree' &&
          !isLegacyModalOpen && (
            <HudOverlay
              hoveredLetter={hoveredLetter}
              recipientLetter={
                recipientLetter && !recipientBannerDismissed && !envelopeFlow.flyingEnvelope
                  ? recipientLetter
                  : null
              }
              notFoundSlug={notFoundSlug}
              onFocusRecipientLetter={handleFocusRecipientLetter}
              onDismissRecipientBanner={() => setRecipientBannerDismissed(true)}
              onDismissNotFound={() => {
                setNotFoundSlug(null);
                if (window.location.pathname !== HOME_PATH) {
                  window.history.replaceState({}, '', HOME_PATH);
                }
                setRoute({ kind: 'home' });
              }}
            />
          )}
      </main>

      {isLegacyRoute && (
        <>
          <TabPanels
            activeTab={activeTab}
            disabled={isLegacyModalOpen}
            letters={allLetters}
            activeSlug={readerLetter?.slug ?? envelopeFlow.openingEnvelopeId}
            highlightedSlug={highlightedSlug}
            onClose={() => setActiveTab('tree')}
            onChangeTab={handleChangeTab}
            onSelectLetter={handleSelectLetterDirect}
            onOpenComposer={handleOpenComposer}
          />

          <Suspense fallback={null}>
            {composerLoaded && (
              <ComposerModal
                isOpen={composerOpen}
                initialRecipient={replyRecipient}
                initialTemplate={composerInitialTemplate}
                onClose={() => {
                  setComposerOpen(false);
                  setComposerInitialTemplate(undefined);
                  setReplyRecipient(undefined);
                }}
                onSubmitSuccess={handleSubmitSuccess}
              />
            )}

            {readerLoaded && (
              <LetterReaderModal
                letter={readerLetter}
                onClose={handleCloseReader}
                onReply={handleReply}
              />
            )}

            {shareLoaded && (
              <ShareLinkModal
                letter={shareLetter}
                onClose={() => setShareLetter(null)}
                onPreviewLetter={(letter) => {
                  setShareLetter(null);
                  handleSelectLetterDirect(letter);
                }}
              />
            )}
          </Suspense>
        </>
      )}
    </div>
  );
}

export default App;
