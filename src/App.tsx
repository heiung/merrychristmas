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
import { SAMPLE_LETTERS } from './data/sampleLetters';
import type {
  EnvelopePlacement,
  QualityConfig,
  TreeEnvelopeItem,
} from './types/scene';
import { probeWebGLAndQuality } from './three/gpuTier';
import { fetchLetterBySlug, loadSavedLetters, saveLocalLetter } from './lib/lettersApi';
import { soundEngine } from './lib/soundEngine';
import { useReducedMotion } from './hooks/useReducedMotion';
import { useTreeEnvelopeFlow } from './hooks/useTreeEnvelopeFlow';
import { HudOverlay, WolloNavbar, type ActiveTab } from './components/HudOverlay';
import { TabPanels } from './components/TabPanels';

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
const NoWebGLFallback = lazy(() =>
  import('./components/NoWebGLFallback').then((m) => ({ default: m.NoWebGLFallback })),
);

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

function getSlugFromPathname(pathname: string): string | null {
  const relativePath =
    BASE_PREFIX && pathname.startsWith(BASE_PREFIX)
      ? pathname.slice(BASE_PREFIX.length) || '/'
      : pathname;
  const match = /^\/thu\/([^/]+)\/?$/.exec(relativePath);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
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

  const [webglStatus, setWebglStatus] = useState<'checking' | 'ready' | 'unsupported' | 'context-lost'>(
    'checking',
  );
  const [quality, setQuality] = useState<QualityConfig | null>(null);
  const [mountScene, setMountScene] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('tree');
  const [savedLetters, setSavedLetters] = useState<LetterRecord[]>(() => loadSavedLetters());
  const [recipientLetter, setRecipientLetter] = useState<LetterRecord | null>(null);
  const [recipientBannerDismissed, setRecipientBannerDismissed] = useState(false);
  const [notFoundSlug, setNotFoundSlug] = useState<string | null>(null);

  const [readerLetter, setReaderLetter] = useState<LetterRecord | null>(null);

  const [composerOpen, setComposerOpen] = useState(false);
  const [composerLoaded, setComposerLoaded] = useState(false);
  const [composerInitialTemplate, setComposerInitialTemplate] = useState<TemplateId | undefined>(undefined);
  const [replyRecipient, setReplyRecipient] = useState<string | undefined>(undefined);
  const [shareLetter, setShareLetter] = useState<LetterRecord | null>(null);
  const [shareLoaded, setShareLoaded] = useState(false);
  const [readerLoaded, setReaderLoaded] = useState(false);

  const [autoRotateEnabled, setAutoRotateEnabled] = useState(true);
  const [audioEnabled, setAudioEnabled] = useState(() => soundEngine.isEnabled());

  const pendingFlyLetterRef = useRef<LetterRecord | null>(null);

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

  // Assign legacy 1:1 letters to sequential slots 0..N-1 in order
  const envelopes = useMemo(
    () => allLetters.map((letter, slot) => toTreeEnvelope(letter, slot)),
    [allLetters],
  );

  const handleOpenComplete = useCallback((envelope: TreeEnvelopeItem) => {
    const target = lettersBySlugRef.current.get(envelope.id);
    if (target) {
      setReaderLetter(target);
    }
  }, []);

  const handleFlyComplete = useCallback((envelope: TreeEnvelopeItem) => {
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
    envelopes,
    isSceneReady: webglStatus === 'ready',
    reducedMotion,
    onOpenComplete: handleOpenComplete,
    onFlyComplete: handleFlyComplete,
  });

  const highlightedSlug = recipientLetter?.slug ?? null;

  // Resolve `/thu/:slug` route on initial load and browser back/forward navigation
  const resolveRoute = useCallback(async (pathname: string) => {
    const slug = getSlugFromPathname(pathname);
    if (!slug) {
      setRecipientLetter(null);
      setRecipientBannerDismissed(false);
      setNotFoundSlug(null);
      return;
    }

    setActiveTab('tree');
    setNotFoundSlug(null);
    setRecipientBannerDismissed(false);
    const found = await fetchLetterBySlug(slug);
    if (found) {
      setRecipientLetter(found);
      if (!found.isSample) {
        saveLocalLetter(found);
        setSavedLetters(loadSavedLetters());
      }
    } else {
      setRecipientLetter(null);
      setNotFoundSlug(slug);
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
    if (!recipientLetter || envelopeFlow.anchors.length === 0) return;
    if (hasAutoFocusedRef.current === recipientLetter.slug) return;
    hasAutoFocusedRef.current = recipientLetter.slug;
    const match = envelopeFlow.placements.find((p) => p.envelope.id === recipientLetter.slug);
    if (match) {
      setActiveTab('tree');
      envelopeFlow.focusSlot(match.envelope.slot);
    }
  }, [recipientLetter, envelopeFlow.anchors.length, envelopeFlow.placements, envelopeFlow.focusSlot]);

  useEffect(() => {
    if (composerOpen) setComposerLoaded(true);
  }, [composerOpen]);
  useEffect(() => {
    if (shareLetter) setShareLoaded(true);
  }, [shareLetter]);
  useEffect(() => {
    if (readerLetter) setReaderLoaded(true);
  }, [readerLetter]);

  const isAnyModalOpen = composerOpen || readerLetter !== null || shareLetter !== null;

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
      if (envelopeFlow.isAnimating) return;
      setActiveTab('tree');
      setComposerOpen(false);
      setShareLetter(null);
      envelopeFlow.openEnvelope(placement.envelope);
    },
    [envelopeFlow.isAnimating, envelopeFlow.openEnvelope],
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
  }, []);

  const handleUserInteract = useCallback(() => {
    envelopeFlow.handleUserInteract(isAnyModalOpen || activeTab !== 'tree');
  }, [envelopeFlow.handleUserInteract, isAnyModalOpen, activeTab]);

  const hoveredLetter = envelopeFlow.hoveredEnvelope
    ? lettersBySlug.get(envelopeFlow.hoveredEnvelope.id) ?? null
    : null;

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#050914] text-[#241718]">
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

      <main id="main-content" className="relative h-full w-full">
        {webglStatus === 'checking' || webglStatus === 'ready' ? (
          <div className="absolute inset-0">
            {mountScene && webglStatus === 'ready' && quality ? (
              <SceneErrorBoundary onError={handleContextLost}>
                <Suspense fallback={<SceneLoadingBackdrop />}>
                  <ChristmasScene
                    quality={quality}
                    envelopes={envelopes}
                    hoveredEnvelopeId={envelopeFlow.hoveredEnvelope?.id ?? null}
                    focusedEnvelopeId={envelopeFlow.focusedEnvelopeId}
                    openingEnvelopeId={envelopeFlow.openingEnvelopeId}
                    focusAnchor={envelopeFlow.focusAnchor}
                    flyingEnvelope={envelopeFlow.flyingEnvelope}
                    autoRotateEnabled={autoRotateEnabled}
                    isModalOpen={isAnyModalOpen || activeTab !== 'tree'}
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
            )}
          </div>
        ) : (
          <div className="absolute inset-0 bg-[#FFFDF9]">
            <Suspense fallback={<SceneLoadingBackdrop />}>
              <NoWebGLFallback
                letters={allLetters}
                onSelectLetter={handleSelectLetterDirect}
                onOpenComposer={() => handleOpenComposer()}
                reason={webglStatus === 'context-lost' ? 'context-lost' : 'unsupported'}
              />
            </Suspense>
          </div>
        )}

        {(webglStatus === 'checking' || webglStatus === 'ready') &&
          activeTab === 'tree' &&
          !isAnyModalOpen && (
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
              }}
            />
          )}
      </main>

      <TabPanels
        activeTab={activeTab}
        disabled={isAnyModalOpen}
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
    </div>
  );
}

export default App;
