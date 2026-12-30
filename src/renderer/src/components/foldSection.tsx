import type { ReactNode } from 'react';
import type { OverlaySnapshot, PvpSection } from '@shared/types';

/** A part of the PvP session window that slides open and shut from its header; the choice is saved. */
export function FoldSection({
  id,
  snap,
  title,
  tone,
  aside,
  folded,
  children,
}: {
  id: PvpSection;
  snap: OverlaySnapshot;
  title: string;
  tone: string;
  /** Right side of the header while the section is open. */
  aside?: ReactNode;
  /** Right side of the header while it is shut: the section in one number. */
  folded: ReactNode;
  children: ReactNode;
}) {
  const cfg = snap.settings.pvpSession;
  const open = !cfg.folded.includes(id);
  const toggle = (): void => window.overlay.updateSettings({ pvpSession: { ...cfg, folded: open ? [...cfg.folded, id] : cfg.folded.filter((f) => f !== id) } });
  return (
    <section aria-label={title}>
      <h3 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          title={open ? 'Zwiń' : 'Rozwiń'}
          onClick={toggle}
          className="-mx-1 flex w-[calc(100%+8px)] items-center gap-1.5 rounded-[5px] px-1 py-1 text-left text-[11px] font-semibold text-ink-dim transition-[background-color] duration-150 hover:bg-row focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        >
          <svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-90' : ''}`} aria-hidden="true">
            <path d="M6 3.500 10.500 8 6 12.500" />
          </svg>
          <span className={tone}>{title}</span>
          <span className="num ml-auto whitespace-nowrap">{open ? aside : folded}</span>
        </button>
      </h3>
      <div className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`} inert={!open}>
        <div className="min-h-0 overflow-hidden">
          <div className="pt-1">{children}</div>
        </div>
      </div>
    </section>
  );
}
