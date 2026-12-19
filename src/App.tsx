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
  ActiveLetterPlacement,
  BranchAnchor,
  FlyingLetterState,
  QualityConfig,
} from './types/scene';
import { probeWebGLAndQuality } from './three/gpuTier';
import { assignLettersToAnchors } from './three/letters/HangingLettersGroup';
import { fetchLetterBySlug, loadSavedLetters, saveLocalLetter } from './lib/lettersApi';
import { soundEngine } from './lib/soundEngine';
import { useReducedMotion } from './hooks/useReducedMotion';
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

  const [anchors, setAnchors] = useState<BranchAnchor[]>([]);
  const [hoveredLetter, setHoveredLetter] = useState<LetterRecord | null>(null);
  const [openingSlug, setOpeningSlug] = useState<string | null>(null);
  const [focusAnchor, setFocusAnchor] = useState<BranchAnchor | null>(null);
  const [readerLetter, setReaderLetter] = useState<LetterRecord | null>(null);

  const [composerOpen, setComposerOpen] = useState(false);
  const [composerLoaded, setComposerLoaded] = useState(false);
  const [composerInitialTemplate, setComposerInitialTemplate] = useState<TemplateId | undefined>(undefined);
  const [replyRecipient, setReplyRecipient] = useState<string | undefined>(undefined);
  const [shareLetter, setShareLetter] = useState<LetterRecord | null>(null);
  const [shareLoaded, setShareLoaded] = useState(false);
  const [readerLoaded, setReaderLoaded] = useState(false);
  const [flyingLetter, setFlyingLetter] = useState<FlyingLetterState | null>(null);

  const [autoRotateEnabled, setAutoRotateEnabled] = useState(true);
  const [audioEnabled, setAudioEnabled] = useState(() => soundEngine.isEnabled());

  const paperTimerRef = useRef<number | null>(null);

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

  useEffect(() => {
    return () => {
      if (paperTimerRef.current !== null) {
        window.clearTimeout(paperTimerRef.current);
      }
    };
  }, []);

  const allLetters = useMemo(
    () => mergeLetters(savedLetters, recipientLetter),
    [savedLetters, recipientLetter],
  );

  const highlightedSlug = recipientLetter?.slug ?? null;

  const placements = useMemo(
    () => assignLettersToAnchors(allLetters, anchors, highlightedSlug),
    [allLetters, anchors, highlightedSlug],
  );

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
    if (!recipientLetter || anchors.length === 0) return;
    if (hasAutoFocusedRef.current === recipientLetter.slug) return;
    hasAutoFocusedRef.current = recipientLetter.slug;
    const match = placements.find((p) => p.letter.slug === recipientLetter.slug);
    if (match) {
      setActiveTab('tree');
      setFocusAnchor(match.anchor);
    }
  }, [recipientLetter, anchors, placements]);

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

  const handleAnchorsReady = useCallback((nextAnchors: BranchAnchor[]) => {
    setAnchors(nextAnchors);
  }, []);

  const handleChangeTab = useCallback((tab: ActiveTab) => {
    soundEngine.playSoftTap();
    setHoveredLetter(null);
    setActiveTab(tab);
  }, []);

  const openPlacement = useCallback(
    (placement: ActiveLetterPlacement) => {
      if (openingSlug || flyingLetter) return;
      soundEngine.playBellChime();
      setHoveredLetter(null);
      setActiveTab('tree');
      setComposerOpen(false);
      setShareLetter(null);

      if (webglStatus !== 'ready') {
        setReaderLetter(placement.letter);
        return;
      }

      setFocusAnchor(placement.anchor);
      setOpeningSlug(placement.letter.slug);

      if (paperTimerRef.current !== null) {
        window.clearTimeout(paperTimerRef.current);
      }
      paperTimerRef.current = window.setTimeout(() => {
        soundEngine.playPaperSlide();
      }, 360);
    },
    [openingSlug, flyingLetter, webglStatus],
  );

  const handleSelectLetterDirect = useCallback(
    (letter: LetterRecord) => {
      soundEngine.playSoftTap();
      setActiveTab('tree');
      const found = placements.find((p) => p.letter.slug === letter.slug);
      if (found && webglStatus === 'ready') {
        openPlacement(found);
      } else {
        setReaderLetter(letter);
      }
    },
    [placements, webglStatus, openPlacement],
  );

  const handleOpenComplete = useCallback(
    (slug: string) => {
      const target = allLetters.find((l) => l.slug === slug);
      if (target) {
        setReaderLetter(target);
      }
    },
    [allLetters],
  );

  const handleCloseReader = useCallback(() => {
    setReaderLetter(null);
    setOpeningSlug(null);
    setFocusAnchor(null);
  }, []);

  const handleOpenComposer = useCallback((templateId?: TemplateId) => {
    soundEngine.playSoftTap();
    setReplyRecipient(undefined);
    setComposerInitialTemplate(templateId);
    setActiveTab('tree');
    setShareLetter(null);
    setComposerOpen(true);
  }, []);

  const handleReply = useCallback((senderName: string) => {
    soundEngine.playSoftTap();
    setReaderLetter(null);
    setOpeningSlug(null);
    setFocusAnchor(null);
    setComposerInitialTemplate(undefined);
    setReplyRecipient(senderName);
    setActiveTab('tree');
    setComposerOpen(true);
  }, []);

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

      if (webglStatus !== 'ready' || anchors.length === 0) {
        soundEngine.playSendChime();
        setShareLetter(letter);
        return;
      }

      soundEngine.playSendChime();
      const targetAnchor = anchors[0];
      setFocusAnchor(null);
      setFlyingLetter({
        letter,
        targetAnchor,
        startedAt: performance.now(),
      });
    },
    [webglStatus, anchors],
  );

  const handleFlyingLanded = useCallback((letter: LetterRecord) => {
    setFlyingLetter(null);
    setShareLetter(letter);
  }, []);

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
    const match = placements.find((p) => p.letter.slug === recipientLetter.slug);
    if (match) {
      openPlacement(match);
    } else {
      setReaderLetter(recipientLetter);
    }
  }, [recipientLetter, placements, openPlacement]);

  const handleContextLost = useCallback(() => {
    setWebglStatus('context-lost');
  }, []);

  const handleUserInteract = useCallback(() => {
    if (!openingSlug && !isAnyModalOpen && activeTab === 'tree') {
      setFocusAnchor(null);
    }
  }, [openingSlug, isAnyModalOpen, activeTab]);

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
                    letters={allLetters}
                    highlightedSlug={highlightedSlug}
                    hoveredSlug={hoveredLetter?.slug ?? null}
                    openingSlug={openingSlug}
                    focusAnchor={focusAnchor}
                    flyingLetter={flyingLetter}
                    autoRotateEnabled={autoRotateEnabled}
                    isModalOpen={isAnyModalOpen || activeTab !== 'tree'}
                    reducedMotion={reducedMotion}
                    onAnchorsReady={handleAnchorsReady}
                    onHoverChange={setHoveredLetter}
                    onSelectPlacement={openPlacement}
                    onOpenComplete={handleOpenComplete}
                    onFlyingLanded={handleFlyingLanded}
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
                recipientLetter && !recipientBannerDismissed && !flyingLetter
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
        activeSlug={readerLetter?.slug ?? openingSlug}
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
