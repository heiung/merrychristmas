import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Copy, Feather, RotateCw, TreePine } from 'lucide-react';
import { formatUnlockDateVi } from '../../shared/treeDates';
import {
  createCountdownAnchor,
  formatCountdownLabel,
  getRemainingUnlockMs,
  getWaitingPhrase,
  type ServerCountdownAnchor,
} from '../../shared/treePresentation';
import {
  TREE_LIMITS,
  type CreateWishResponse,
  type GetTreeResponse,
  type TreeWishContent,
} from '../../shared/treeValidation';
import { copyTextToClipboard } from '../lib/clipboard';
import {
  buildCleanUrlWithoutOwnerHash,
  parseOwnerLinkHash,
} from '../lib/ownerLinkHash';
import { soundEngine } from '../lib/soundEngine';
import {
  buildInviteUrl,
  claimTreeOwnership,
  fetchTree,
  fetchWishContent,
  TreeApiError,
} from '../lib/treesApi';
import { getEnvelopeSenderDisplay } from '../three/letters/envelopeSlots';
import type { TreeEnvelopeItem } from '../types/scene';
import { WishComposerModal } from './WishComposerModal';
import { WishReaderModal } from './WishReaderModal';

export interface TreePageProps {
  slug: string;
  hoveredEnvelope?: TreeEnvelopeItem | null;
  onGoHome: () => void;
  /** Syncs public envelope display items for this Tree up to App / <ChristmasScene>. */
  onEnvelopesChange?: (envelopes: TreeEnvelopeItem[]) => void;
  /** Notifies App when an overlay modal (wish composer / reader in Tickets 07 & 09) opens. */
  onModalVisibilityChange?: (isModalOpen: boolean) => void;
  /** Registers TreePage's 3D/2D/keyboard envelope tap handler with App. */
  onRegisterEnvelopeSelect?: (handler: ((envelope: TreeEnvelopeItem) => void) | null) => void;
  /** Triggers 3D envelope flight onto the server-assigned slot and invokes onLanded when finished. */
  onFlyEnvelope?: (envelope: TreeEnvelopeItem, onLanded: () => void) => void;
  /** Triggers 3D envelope open animation for Owner after Unlock time and invokes onOpened when finished. */
  onOpenEnvelope?: (envelope: TreeEnvelopeItem, onOpened: () => void) => boolean | void;
  /** Closes the currently opened 3D envelope and returns camera/scene to the tree. */
  onCloseEnvelope?: () => void;
  /** Optional hook when Guest opens the wish composer. */
  onStartWriteWish?: (treeState: GetTreeResponse) => void;
  /** Optional observer hook when Owner activates an unlocked envelope. */
  onOpenUnlockedEnvelope?: (envelope: TreeEnvelopeItem, treeState: GetTreeResponse) => void;
  /** Optional external reload counter (increment after mutations such as Ticket 11). */
  reloadVersion?: number;
}

type GuestSendState = 'idle' | 'flying' | 'landed';

type TreeLoadState =
  | { status: 'loading' }
  | { status: 'not-found' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: GetTreeResponse; anchor: ServerCountdownAnchor };

type OwnerClaimOutcome = { ok: true } | { ok: false; message: string };

interface PendingOwnerClaim {
  promise: Promise<OwnerClaimOutcome>;
}

/**
 * Deduplicates in-flight Link chủ cây claims across React StrictMode double-mounts
 * after `#chu-cay=...` has already been stripped from `window.location.hash`.
 */
const pendingOwnerClaims = new Map<string, PendingOwnerClaim>();

function consumeOwnerClaimFromLocation(slug: string): PendingOwnerClaim | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const ownerHash = parseOwnerLinkHash(window.location.hash);
  const secret = ownerHash.secret;
  const currentRelativeUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const cleanUrl = buildCleanUrlWithoutOwnerHash(window.location);

  if (cleanUrl !== currentRelativeUrl) {
    window.history.replaceState(null, '', cleanUrl);
  }

  if (secret) {
    const entry: PendingOwnerClaim = {
      promise: claimTreeOwnership(slug, secret)
        .then((): OwnerClaimOutcome => ({ ok: true }))
        .catch((err): OwnerClaimOutcome => ({
          ok: false,
          message: err instanceof TreeApiError ? err.message : 'Link chủ cây không đúng',
        })),
    };

    pendingOwnerClaims.set(slug, entry);
    void entry.promise.finally(() => {
      window.setTimeout(() => {
        if (pendingOwnerClaims.get(slug) === entry) {
          pendingOwnerClaims.delete(slug);
        }
      }, 30_000);
    });
    return entry;
  }

  if (ownerHash.present) {
    // `#chu-cay=` with an empty secret is a broken Link chủ cây (spec §2.7): stay Guest, show notice.
    const entry: PendingOwnerClaim = {
      promise: Promise.resolve({ ok: false, message: 'Link chủ cây không đúng' }),
    };
    pendingOwnerClaims.set(slug, entry);
    return entry;
  }

  return pendingOwnerClaims.get(slug) ?? null;
}

/**
 * Converts `GET /api/trees/:slug` response wishes into display-only 3D envelope items.
 * Unread status is exposed strictly for Owner after Unlock time.
 */
export function toTreeEnvelopeItems(data: GetTreeResponse): TreeEnvelopeItem[] {
  const showUnread = data.viewer === 'owner' && data.unlocked;
  return data.wishes.map((wish) => ({
    id: wish.id,
    slot: wish.slot,
    senderName: wish.guestName,
    recipientName: data.tree.ownerName,
    template: wish.template,
    unread: showUnread ? wish.read === false : undefined,
  }));
}

export function TreePage({
  slug,
  hoveredEnvelope = null,
  onGoHome,
  onEnvelopesChange,
  onModalVisibilityChange,
  onRegisterEnvelopeSelect,
  onFlyEnvelope,
  onOpenEnvelope,
  onCloseEnvelope,
  onStartWriteWish,
  onOpenUnlockedEnvelope,
  reloadVersion = 0,
}: TreePageProps) {
  const [loadState, setLoadState] = useState<TreeLoadState>({ status: 'loading' });
  const [remainingMs, setRemainingMs] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [sendState, setSendState] = useState<GuestSendState>('idle');
  const [readingWish, setReadingWish] = useState<TreeWishContent | null>(null);
  const [cardCollapsed, setCardCollapsed] = useState(false);

  const toastTimerRef = useRef<number | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const readWishAbortRef = useRef<AbortController | null>(null);
  const isOpeningWishRef = useRef(false);
  const readingWishRef = useRef<TreeWishContent | null>(readingWish);
  readingWishRef.current = readingWish;
  const loadStateRef = useRef<TreeLoadState>(loadState);
  loadStateRef.current = loadState;
  const isMountedRef = useRef(true);
  const needsRefreshOnComposerCloseRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const hadActiveRead = isOpeningWishRef.current || readingWishRef.current !== null;
    readWishAbortRef.current?.abort();
    readWishAbortRef.current = null;
    isOpeningWishRef.current = false;
    setReadingWish(null);
    needsRefreshOnComposerCloseRef.current = false;
    setComposerOpen(false);
    setSendState('idle');
    setCardCollapsed(false);
    if (hadActiveRead) {
      onCloseEnvelope?.();
    }
  }, [slug, onCloseEnvelope]);

  useEffect(() => {
    onModalVisibilityChange?.(composerOpen || readingWish !== null);
  }, [composerOpen, readingWish, onModalVisibilityChange]);

  const showToast = useCallback((message: string, durationMs = 2400) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, durationMs);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      activeAbortRef.current?.abort();
      readWishAbortRef.current?.abort();
    };
  }, []);

  const loadTree = useCallback(
    async (options: { silent?: boolean } = {}) => {
      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;

      if (!options.silent) {
        setLoadState({ status: 'loading' });
      }

      try {
        let claimNotice: string | null = null;
        const pendingClaim = consumeOwnerClaimFromLocation(slug);
        if (pendingClaim) {
          const claimOutcome = await pendingClaim.promise;
          if (controller.signal.aborted) return;
          if (pendingOwnerClaims.get(slug) === pendingClaim) {
            pendingOwnerClaims.delete(slug);
          }
          if (!claimOutcome.ok) {
            claimNotice = claimOutcome.message;
          }
        }

        const data = await fetchTree(slug, { signal: controller.signal });
        if (controller.signal.aborted) return;

        const capturedAtPerfMs = performance.now();
        const anchor = createCountdownAnchor(data.unlockAt, data.serverNow, capturedAtPerfMs);
        setRemainingMs(getRemainingUnlockMs(anchor, capturedAtPerfMs));
        setLoadState({ status: 'ready', data, anchor });
        if (claimNotice) {
          showToast(claimNotice, 4500);
        }
      } catch (err) {
        if (controller.signal.aborted) return;

        if (err instanceof TreeApiError && (err.status === 404 || err.status === 400)) {
          setLoadState({ status: 'not-found' });
          return;
        }

        const message =
          err instanceof TreeApiError
            ? err.message
            : 'Không thể tải thông tin cây thông lúc này. Vui lòng thử lại sau.';
        if (!options.silent) {
          setLoadState({ status: 'error', message });
        } else {
          showToast(message);
        }
      }
    },
    [slug, showToast],
  );

  useEffect(() => {
    void loadTree();
  }, [loadTree, reloadVersion]);

  useEffect(() => {
    const onHashChange = () => {
      if (parseOwnerLinkHash(window.location.hash).present) {
        void loadTree();
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [loadTree]);

  // Keep 3D scene envelopes synced with the loaded Tree
  const envelopes = useMemo(
    () => (loadState.status === 'ready' ? toTreeEnvelopeItems(loadState.data) : []),
    [loadState],
  );

  useEffect(() => {
    onEnvelopesChange?.(envelopes);
  }, [envelopes, onEnvelopesChange]);

  useEffect(() => {
    return () => {
      onEnvelopesChange?.([]);
      onModalVisibilityChange?.(false);
      onRegisterEnvelopeSelect?.(null);
    };
  }, [onEnvelopesChange, onModalVisibilityChange, onRegisterEnvelopeSelect]);

  const handleCloseWishReader = useCallback(() => {
    setReadingWish(null);
    onCloseEnvelope?.();
  }, [onCloseEnvelope]);

  // Register envelope tap handler for 3D clicks, 2D fallback list, & keyboard navigation
  const handleEnvelopeSelect = useCallback(
    (envelope: TreeEnvelopeItem) => {
      const current = loadStateRef.current;
      if (current.status !== 'ready') return;

      const { data } = current;
      if (data.viewer !== 'owner') {
        soundEngine.playSoftTap();
        showToast('Lời chúc này đã được niêm phong 🔒');
        return;
      }

      if (!data.unlocked) {
        soundEngine.playSoftTap();
        showToast(getWaitingPhrase(data.tree.unlockDate));
        return;
      }

      if (isOpeningWishRef.current || readingWishRef.current !== null) {
        return;
      }

      isOpeningWishRef.current = true;
      onOpenUnlockedEnvelope?.(envelope, data);

      readWishAbortRef.current?.abort();
      const controller = new AbortController();
      readWishAbortRef.current = controller;

      const animPromise = new Promise<void>((resolve) => {
        if (onOpenEnvelope) {
          const started = onOpenEnvelope(envelope, resolve);
          if (started === false) {
            resolve();
          }
        } else {
          soundEngine.playBellChime();
          resolve();
        }
      });

      const fetchPromise = fetchWishContent(data.tree.slug, envelope.id, {
        signal: controller.signal,
      });

      void Promise.all([fetchPromise, animPromise])
        .then(([response]) => {
          if (controller.signal.aborted || !isMountedRef.current) {
            onCloseEnvelope?.();
            return;
          }

          setLoadState((prev) => {
            if (prev.status !== 'ready') return prev;
            return {
              ...prev,
              data: {
                ...prev.data,
                wishes: prev.data.wishes.map((w) =>
                  w.id === response.wish.id ? { ...w, read: true } : w,
                ),
              },
            };
          });
          setReadingWish(response.wish);
        })
        .catch((err) => {
          onCloseEnvelope?.();
          if (controller.signal.aborted || !isMountedRef.current) {
            return;
          }

          if (err instanceof TreeApiError && err.code === 'locked') {
            showToast(getWaitingPhrase(data.tree.unlockDate));
            void loadTree({ silent: true });
            return;
          }

          if (err instanceof TreeApiError && err.code === 'not_owner') {
            showToast('Lời chúc này đã được niêm phong 🔒');
            void loadTree({ silent: true });
            return;
          }

          showToast(
            err instanceof TreeApiError
              ? err.message
              : 'Không thể mở lời chúc lúc này. Vui lòng thử lại nhé.',
          );
        })
        .finally(() => {
          if (readWishAbortRef.current === controller) {
            readWishAbortRef.current = null;
          }
          isOpeningWishRef.current = false;
        });
    },
    [loadTree, onCloseEnvelope, onOpenEnvelope, onOpenUnlockedEnvelope, showToast],
  );

  useEffect(() => {
    onRegisterEnvelopeSelect?.(handleEnvelopeSelect);
    return () => onRegisterEnvelopeSelect?.(null);
  }, [handleEnvelopeSelect, onRegisterEnvelopeSelect]);

  // Monotonic server-anchored countdown for Owner before unlock
  useEffect(() => {
    if (loadState.status !== 'ready') return;
    if (loadState.data.viewer !== 'owner' || loadState.data.unlocked) return;

    const { anchor } = loadState;
    const initialMs = getRemainingUnlockMs(anchor, performance.now());
    setRemainingMs(initialMs);

    if (initialMs <= 0) {
      const retryTimer = window.setTimeout(() => {
        void loadTree({ silent: true });
      }, 600);
      return () => window.clearTimeout(retryTimer);
    }

    let lastDisplayedSecond = Math.floor(initialMs / 1000);
    let triggeredRefetch = false;

    const intervalId = window.setInterval(() => {
      const nextMs = getRemainingUnlockMs(anchor, performance.now());
      if (nextMs <= 0) {
        setRemainingMs(0);
        if (!triggeredRefetch) {
          triggeredRefetch = true;
          window.clearInterval(intervalId);
          void loadTree({ silent: true });
        }
        return;
      }

      const nextSecond = Math.floor(nextMs / 1000);
      if (nextSecond !== lastDisplayedSecond) {
        lastDisplayedSecond = nextSecond;
        setRemainingMs(nextMs);
      }
    }, 250);

    return () => window.clearInterval(intervalId);
  }, [loadState, loadTree]);

  const handleCopyInviteLink = async (treeSlug: string) => {
    soundEngine.playSoftTap();
    const copied = await copyTextToClipboard(buildInviteUrl(treeSlug));
    showToast(copied ? 'Đã sao chép Link mời' : 'Không thể sao chép Link mời');
  };

  const handleWriteWishClick = (data: GetTreeResponse) => {
    soundEngine.playSoftTap();
    needsRefreshOnComposerCloseRef.current = false;
    setSendState('idle');
    setComposerOpen(true);
    onStartWriteWish?.(data);
  };

  const handleWishConflict = useCallback(() => {
    needsRefreshOnComposerCloseRef.current = true;
  }, []);

  const handleCloseComposer = useCallback(() => {
    setComposerOpen(false);
    if (needsRefreshOnComposerCloseRef.current) {
      needsRefreshOnComposerCloseRef.current = false;
      void loadTree({ silent: true });
    }
  }, [loadTree]);

  const handleWishCreated = useCallback(
    (result: CreateWishResponse) => {
      const current = loadStateRef.current;
      needsRefreshOnComposerCloseRef.current = false;
      setComposerOpen(false);

      if (current.status !== 'ready') {
        setSendState('landed');
        return;
      }

      const ownerName = current.data.tree.ownerName;

      // Append the persisted wish onto its server-assigned fixed slot immediately
      setLoadState((prev) => {
        if (prev.status !== 'ready') return prev;
        const existingWithoutNew = prev.data.wishes.filter((w) => w.id !== result.wish.id);
        const nextWishes = [...existingWithoutNew, result.wish].sort((a, b) => a.slot - b.slot);
        return {
          ...prev,
          data: {
            ...prev.data,
            wishes: nextWishes,
            guestWishesUsed:
              result.guestWishesUsed !== undefined
                ? result.guestWishesUsed
                : prev.data.guestWishesUsed,
          },
        };
      });

      const envelopeItem: TreeEnvelopeItem = {
        id: result.wish.id,
        slot: result.wish.slot,
        senderName: result.wish.guestName,
        recipientName: ownerName,
        template: result.wish.template,
      };

      // Other Guests may have filled slots meanwhile: re-sync the authoritative count so
      // "Viết thêm" never shows on a Tree that is actually full (spec §2.4).
      const refreshAfterLanding = () => {
        if (!isMountedRef.current) return;
        setCardCollapsed(false);
        setSendState('landed');
        void loadTree({ silent: true });
      };

      if (onFlyEnvelope) {
        setSendState('flying');
        onFlyEnvelope(envelopeItem, refreshAfterLanding);
      } else {
        refreshAfterLanding();
      }
    },
    [onFlyEnvelope, loadTree],
  );

  const toastBanner = toast ? (
    <div
      role="status"
      aria-live="polite"
      className="pill-red pointer-events-none fixed left-1/2 top-1/2 z-[60] max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 px-6 py-3 text-center text-[1.05rem] font-extrabold"
    >
      {toast}
    </div>
  ) : null;

  if (loadState.status === 'loading') {
    return (
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
        <section
          role="status"
          aria-live="polite"
          className="card-stage-glass pointer-events-auto w-full max-w-[440px] px-5 py-3.5 text-center"
        >
          <p className="text-[1rem] font-bold text-[#1E1214] [text-shadow:0_1px_8px_rgba(255,255,255,0.65)]">
            Đang tải cây thông…
          </p>
        </section>
      </div>
    );
  }

  if (loadState.status === 'not-found') {
    return (
      <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center p-4">
        <section
          aria-label="Không tìm thấy cây thông"
          className="card-glass pointer-events-auto w-full max-w-[490px] px-6 py-6 text-center"
        >
          <p className="eyebrow-pill">Không tìm thấy cây</p>
          <h1 className="mt-3 font-display text-[1.6rem] font-bold leading-snug text-[#C41E2E] sm:text-[1.75rem]">
            Cây thông này không tồn tại
          </h1>
          <p className="mt-2 text-[1.05rem] font-semibold leading-[1.55] text-[#2D1D1F]">
            Đường dẫn có thể bị sai hoặc thiếu ký tự. Bạn hãy kiểm tra lại Link mời, hoặc tự tạo một cây thông mới nhé.
          </p>
          <button
            type="button"
            onClick={onGoHome}
            className="btn-crimson mt-5 inline-flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-full px-7 text-[1.08rem] font-extrabold cursor-pointer sm:w-auto"
          >
            <TreePine className="h-5 w-5 text-[#FFE184]" aria-hidden="true" />
            <span>Tạo cây thông của bạn</span>
          </button>
        </section>
      </div>
    );
  }

  if (loadState.status === 'error') {
    return (
      <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center p-4">
        <section
          role="alert"
          aria-label="Lỗi tải cây thông"
          className="card-glass pointer-events-auto w-full max-w-[490px] px-6 py-6 text-center"
        >
          <p className="eyebrow-pill">Không thể tải cây</p>
          <h1 className="mt-3 font-display text-[1.55rem] font-bold leading-snug text-[#C41E2E] sm:text-[1.7rem]">
            Đã có sự cố kết nối
          </h1>
          <p className="alert-error mt-3">{loadState.message}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                soundEngine.playSoftTap();
                void loadTree();
              }}
              className="btn-crimson inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-6 text-[1.025rem] font-extrabold cursor-pointer"
            >
              <RotateCw className="h-4 w-4" aria-hidden="true" />
              <span>Thử lại</span>
            </button>
            <button
              type="button"
              onClick={onGoHome}
              className="btn-outline inline-flex min-h-[48px] items-center justify-center px-5 text-[1rem] font-bold cursor-pointer"
            >
              Về trang chủ
            </button>
          </div>
        </section>
      </div>
    );
  }

  const { data } = loadState;
  const wishCount = data.wishes.length;
  // Slots are allocated smallest-free-first and never freed, so the highest known slot
  // proves at least `slot + 1` wishes exist even before a refetch (e.g. we just took slot 13).
  const knownWishCount = Math.max(
    wishCount,
    data.wishes.reduce((max, wish) => Math.max(max, wish.slot + 1), 0),
  );
  const unreadCount =
    data.viewer === 'owner' && data.unlocked
      ? data.wishes.filter((wish) => wish.read === false).length
      : 0;
  const hoverChip = hoveredEnvelope ? (
    <div className="pill-red pointer-events-none fixed left-1/2 top-32 z-30 max-w-[calc(100vw-2rem)] -translate-x-1/2 px-5 py-2 text-[1.02rem] font-extrabold whitespace-nowrap sm:top-24">
      {`từ ${getEnvelopeSenderDisplay(hoveredEnvelope.senderName)}`}
      {data.viewer === 'owner' && data.unlocked
        ? hoveredEnvelope.unread
          ? ' · ✨ Chưa đọc'
          : ''
        : ' · 🔒'}
    </div>
  ) : null;

  if (data.viewer === 'owner') {
    const waitingPhrase = getWaitingPhrase(data.tree.unlockDate);

    return (
      <>
        {toastBanner}
        {hoverChip}

        <div
          data-testid="tree-status-pill"
          className="pill-red pointer-events-none fixed left-1/2 top-[calc(max(0.85rem,env(safe-area-inset-top,0px))+3.5rem)] z-20 max-w-[calc(100vw-2rem)] -translate-x-1/2 px-5 py-2.5 text-center text-[1.05rem] font-extrabold whitespace-nowrap sm:top-[max(1.1rem,env(safe-area-inset-top,0px))] sm:text-[1.125rem]"
        >
          <span className="tabular-nums">
            {data.unlocked ? '🎉 Cây đã mở' : formatCountdownLabel(remainingMs)}
          </span>
        </div>

        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
          {cardCollapsed ? (
            <div className="stage-panel-enter pointer-events-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyInviteLink(data.tree.slug)}
                className="btn-stage-glass inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-5 text-[0.98rem] font-extrabold cursor-pointer"
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>Sao chép Link mời</span>
              </button>
              <button
                type="button"
                aria-expanded={false}
                aria-label="Mở rộng bảng cây của bạn"
                title="Hiện bảng cây của bạn"
                onClick={() => {
                  soundEngine.playSoftTap();
                  setCardCollapsed(false);
                }}
                className="btn-stage-glass inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full cursor-pointer"
              >
                <ChevronUp className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <section
              aria-label="Cây của bạn"
              className="stage-panel-enter card-stage-glass pointer-events-auto relative w-full max-w-[440px] px-5 py-4 text-center"
            >
              <button
                type="button"
                aria-expanded={true}
                aria-label="Thu gọn bảng cây của bạn"
                title="Thu gọn để ngắm cây"
                onClick={() => {
                  soundEngine.playSoftTap();
                  setCardCollapsed(true);
                }}
                className="btn-stage-glass absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-full cursor-pointer"
              >
                <ChevronDown className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
              </button>

              <div className="px-10">
                <p className="eyebrow-pill">Cây của bạn</p>
              </div>
              <h1 className="mt-2 font-display text-[1.35rem] font-bold leading-snug text-[#B81626] [text-shadow:0_1px_10px_rgba(255,255,255,0.72)] sm:text-[1.5rem]">
                {wishCount === 0
                  ? 'Chưa có lời chúc nào'
                  : `${wishCount} lời chúc đang treo trên cây`}
              </h1>
              <p
                className={`mt-1.5 text-[0.96rem] font-bold leading-[1.48] [text-shadow:0_1px_8px_rgba(255,255,255,0.65)] sm:text-[1rem] ${
                  data.unlocked && unreadCount > 0 ? 'text-[#B01626]' : 'text-[#1E1214]'
                }`}
              >
                {data.unlocked
                  ? wishCount === 0
                    ? 'Chia sẻ Link mời để bạn bè treo lời chúc lên cây nhé!'
                    : unreadCount > 0
                      ? `✨ ${unreadCount} thư chưa đọc đang nhấp nháy. Chạm vào phong bì để đọc.`
                      : 'Bạn đã đọc hết rồi 💛'
                  : waitingPhrase}
              </p>
              <button
                type="button"
                onClick={() => void handleCopyInviteLink(data.tree.slug)}
                className="btn-outline mt-3 inline-flex min-h-[46px] items-center justify-center gap-2 px-6 text-[0.98rem] font-extrabold cursor-pointer"
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>Sao chép Link mời</span>
              </button>
            </section>
          )}
        </div>

        <WishReaderModal
          wish={readingWish}
          ownerName={data.tree.ownerName}
          onClose={handleCloseWishReader}
        />
      </>
    );
  }

  const remainingSlots = Math.max(0, data.capacity - knownWishCount);
  const isFull = remainingSlots <= 0;
  const guestWishesUsed = data.guestWishesUsed ?? 0;
  const canWriteMore = !isFull && guestWishesUsed < TREE_LIMITS.wishesPerDevice;

  return (
    <>
      {toastBanner}
      {hoverChip}

      {sendState === 'landed' ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
          {cardCollapsed ? (
            <div className="stage-panel-enter pointer-events-auto flex items-center gap-2">
              <button
                type="button"
                onClick={onGoHome}
                className="btn-crimson inline-flex min-h-[48px] items-center justify-center rounded-full px-6 text-[1rem] font-extrabold cursor-pointer"
              >
                Tạo cây của bạn
              </button>
              <button
                type="button"
                aria-expanded={false}
                aria-label="Mở rộng thông báo"
                title="Hiện thông báo"
                onClick={() => {
                  soundEngine.playSoftTap();
                  setCardCollapsed(false);
                }}
                className="btn-stage-glass inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full cursor-pointer"
              >
                <ChevronUp className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <section
              aria-label={`Đã treo lời chúc lên cây của ${data.tree.ownerName}`}
              className="stage-panel-enter card-stage-glass pointer-events-auto relative w-full max-w-[440px] px-5 py-4 text-center"
            >
              <button
                type="button"
                aria-expanded={true}
                aria-label="Thu gọn thông báo"
                title="Thu gọn để ngắm cây"
                onClick={() => {
                  soundEngine.playSoftTap();
                  setCardCollapsed(true);
                }}
                className="btn-stage-glass absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-full cursor-pointer"
              >
                <ChevronDown className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
              </button>

              <h1 className="px-10 font-display text-[1.35rem] font-bold leading-snug text-[#B81626] [text-shadow:0_1px_10px_rgba(255,255,255,0.72)] break-words sm:text-[1.45rem]">
                {`Đã treo lời chúc lên cây của ${data.tree.ownerName} 🎉`}
              </h1>
              <p className="mt-1.5 text-[0.96rem] font-bold text-[#1E1214] [text-shadow:0_1px_8px_rgba(255,255,255,0.65)] sm:text-[1rem]">
                {`${data.tree.ownerName} sẽ mở vào ngày ${formatUnlockDateVi(data.tree.unlockDate)}.`}
              </p>
              <div className="mt-3.5 flex flex-wrap justify-center gap-2.5">
                {canWriteMore && (
                  <button
                    type="button"
                    onClick={() => handleWriteWishClick(data)}
                    className="btn-outline inline-flex min-h-[46px] items-center justify-center px-5 text-[0.98rem] font-bold cursor-pointer"
                  >
                    Viết thêm
                  </button>
                )}
                <button
                  type="button"
                  onClick={onGoHome}
                  className="btn-crimson inline-flex min-h-[46px] items-center justify-center rounded-xl px-6 text-[1.02rem] font-extrabold cursor-pointer"
                >
                  Tạo cây của bạn
                </button>
              </div>
            </section>
          )}
        </div>
      ) : sendState === 'idle' ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
          {cardCollapsed ? (
            <div className="stage-panel-enter pointer-events-auto flex items-center gap-2">
              {!isFull ? (
                <button
                  type="button"
                  disabled={!canWriteMore}
                  onClick={() => handleWriteWishClick(data)}
                  className="btn-crimson inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-6 text-[1rem] font-extrabold cursor-pointer disabled:cursor-not-allowed disabled:opacity-55"
                >
                  <Feather className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {canWriteMore
                      ? `Viết thư cho ${data.tree.ownerName}`
                      : 'Bạn đã gửi đủ 2 lời chúc'}
                  </span>
                </button>
              ) : (
                <span className="pill-red inline-flex min-h-[48px] items-center px-5 py-2.5 text-[0.98rem] font-extrabold">
                  Cây đã đầy
                </span>
              )}
              <button
                type="button"
                aria-expanded={false}
                aria-label="Mở rộng thông tin cây"
                title="Hiện thông tin cây"
                onClick={() => {
                  soundEngine.playSoftTap();
                  setCardCollapsed(false);
                }}
                className="btn-stage-glass inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full cursor-pointer"
              >
                <ChevronUp className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <section
              aria-label={`Cây thông của ${data.tree.ownerName}`}
              className="stage-panel-enter card-stage-glass pointer-events-auto relative w-full max-w-[440px] px-5 py-4 text-center"
            >
              <button
                type="button"
                aria-expanded={true}
                aria-label="Thu gọn thông tin cây"
                title="Thu gọn để ngắm cây"
                onClick={() => {
                  soundEngine.playSoftTap();
                  setCardCollapsed(true);
                }}
                className="btn-stage-glass absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-full cursor-pointer"
              >
                <ChevronDown className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
              </button>

              <div className="px-10">
                <h1 className="eyebrow-pill max-w-full break-words">
                  {`Cây thông của ${data.tree.ownerName}`}
                </h1>
              </div>
              {data.tree.greeting && (
                <p className="mt-2.5 font-serif text-[1.12rem] font-semibold italic leading-[1.45] text-[#7D121F] [text-shadow:0_1px_8px_rgba(255,255,255,0.72)] break-words sm:text-[1.2rem]">
                  {`“${data.tree.greeting}”`}
                </p>
              )}
              <p
                className={`mt-2 text-[0.96rem] font-bold [text-shadow:0_1px_8px_rgba(255,255,255,0.65)] ${
                  isFull ? 'text-[#B81626]' : 'text-[#1E1214]'
                }`}
              >
                {isFull ? 'Cây đã đầy' : `${knownWishCount} lời chúc · còn ${remainingSlots} chỗ`}
              </p>
              {!isFull && (
                <button
                  type="button"
                  disabled={!canWriteMore}
                  onClick={() => handleWriteWishClick(data)}
                  className="btn-crimson mt-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-full px-7 text-[1.04rem] font-extrabold cursor-pointer disabled:cursor-not-allowed disabled:opacity-55 sm:w-auto"
                >
                  <Feather className="h-5 w-5" aria-hidden="true" />
                  <span>
                    {canWriteMore
                      ? `Viết thư cho ${data.tree.ownerName}`
                      : 'Bạn đã gửi đủ 2 lời chúc'}
                  </span>
                </button>
              )}
            </section>
          )}
        </div>
      ) : null}

      <WishComposerModal
        isOpen={composerOpen}
        treeSlug={data.tree.slug}
        ownerName={data.tree.ownerName}
        onClose={handleCloseComposer}
        onWishCreated={handleWishCreated}
        onWishConflict={handleWishConflict}
      />
    </>
  );
}
