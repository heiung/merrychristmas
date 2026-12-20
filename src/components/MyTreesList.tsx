import { useEffect, useState, type MouseEvent } from 'react';
import { Calendar, ChevronRight, TreePine } from 'lucide-react';
import { formatUnlockDateVi } from '../../shared/treeDates';
import type { TreeSummary } from '../../shared/treeValidation';
import { soundEngine } from '../lib/soundEngine';
import { buildTreePath, fetchMyTrees } from '../lib/treesApi';

export interface MyTreesListProps {
  onSelectTree: (tree: TreeSummary) => void;
}

export function MyTreesList({ onSelectTree }: MyTreesListProps) {
  const [trees, setTrees] = useState<TreeSummary[]>([]);

  useEffect(() => {
    const controller = new AbortController();

    void fetchMyTrees({ signal: controller.signal })
      .then((ownedTrees) => {
        if (!controller.signal.aborted) {
          setTrees(ownedTrees);
        }
      })
      .catch(() => {
        // Stay hidden if the request is aborted or fails; never fall back to localStorage.
      });

    return () => {
      controller.abort();
    };
  }, []);

  if (trees.length === 0) {
    return null;
  }

  const handleLinkClick = (event: MouseEvent<HTMLAnchorElement>, tree: TreeSummary) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    event.preventDefault();
    soundEngine.playSoftTap();
    onSelectTree(tree);
  };

  return (
    <section
      aria-labelledby="my-trees-heading"
      className="stage-panel-enter card-stage-glass pointer-events-auto w-full max-w-[440px] px-4 py-3 text-left"
    >
      <h2
        id="my-trees-heading"
        className="flex items-center gap-2 font-display text-[1.25rem] font-bold leading-snug text-[#C41E2E] sm:text-[1.35rem]"
      >
        <TreePine className="h-5 w-5 shrink-0 text-[#C41E2E]" aria-hidden="true" />
        <span>Cây của tôi</span>
      </h2>

      <ul className="scroll-contain mt-3 flex max-h-[11.5rem] flex-col gap-2 overflow-y-auto pr-0.5 sm:max-h-[14rem]">
        {trees.map((tree) => (
          <li key={tree.slug}>
            <a
              href={buildTreePath(tree.slug)}
              onClick={(event) => handleLinkClick(event, tree)}
              className="group flex min-h-[56px] w-full items-center justify-between gap-3 rounded-2xl border border-[#EED9DC]/90 bg-white/72 px-4 py-2.5 text-left transition-colors hover:border-[#C41E2E] hover:bg-white/92 active:scale-[0.99] motion-reduce:active:scale-100"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-display text-[1.0625rem] font-bold leading-snug text-[#A81624]">
                  {`Cây thông của ${tree.ownerName}`}
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 text-[1rem] font-semibold leading-[1.4] text-[#4A383A]">
                  <Calendar className="h-4 w-4 shrink-0 text-[#A81624]" aria-hidden="true" />
                  <span>{`Mở ngày ${formatUnlockDateVi(tree.unlockDate)}`}</span>
                </span>
              </span>
              <ChevronRight
                className="h-5 w-5 shrink-0 text-[#C41E2E] transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
                aria-hidden="true"
              />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
