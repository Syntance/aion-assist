import { useContext, useEffect, useRef } from 'react';
import type { FlightMode, OverlaySnapshot } from '@shared/types';
import { speak } from './floaters';
import { Panel, PreviewContext } from './Panel';

/** How long the wings last, in seconds of the way you fly right now. */

const LABEL: Record<FlightMode, string> = { glide: 'Szybowanie', forward: 'Lot', sprint: 'Sprint' };
const OTHERS: Record<FlightMode, FlightMode[]> = { glide: ['forward', 'sprint'], forward: ['glide', 'sprint'], sprint: ['glide', 'forward'] };
const sec = (ms: number): string => `${Math.floor(ms / 1000)} s`;

export function FlightFloater({ snap }: { snap: OverlaySnapshot }) {
  const preview = useContext(PreviewContext);
  const cfg = snap.settings.flight;
  const editMode = !preview && (snap.editMode || snap.altMode);
  const f = snap.flight;
  const mode = f?.mode ?? 'forward';
  const left = f ? f.leftMs[mode] : null;
  const low = f !== null && f.flying && left !== null && left < cfg.warnSec * 1000;
  // once per flight: armed again when the gauge is back above the limit
  const warned = useRef(false);
  const alerts = snap.settings.alerts;
  useEffect(() => {
    if (!low) {
      if (left !== null && left > (cfg.warnSec + 3) * 1000) warned.current = false;
      return;
    }
    if (warned.current || preview) return;
    warned.current = true;
    if (cfg.voice) speak('Kończy się lot', alerts);
  }, [low, left, cfg.voice, cfg.warnSec, alerts, preview]);

  const show = f !== null && (f.flying || !cfg.hideFull || f.pct < 0.995);
  if (!show && !editMode && !preview) return null;
  return (
    <Panel id="flight" title="Czas lotu" layout={snap.settings.panels.flight} editMode={editMode} bare>
      <div className="flex flex-col items-center gap-1 p-1.5">
        {!f || left === null ? (
          <p className="on-game m-0 text-[11px] text-ink-dim">Pokaże się po wejściu do gry, gdy użyjesz skrzydeł.</p>
        ) : (
          <>
            <p className="on-game num m-0 flex items-baseline gap-2">
              <span className={`text-[24px] leading-none font-bold ${low ? 'text-bad' : 'text-ink'}`}>{sec(left)}</span>
              <span className="text-[11.5px] font-semibold text-ink-dim">
                {LABEL[mode]}, z {sec(f.totalMs[mode])}
              </span>
            </p>
            <span className="block h-1 w-full overflow-hidden rounded-full bg-black/50" aria-hidden="true">
              <span className={`block h-full rounded-full ${low ? 'bg-bad' : 'bg-accent'}`} style={{ width: `${f.pct * 100}%` }} />
            </span>
            {cfg.showOthers && (
              <p className="on-game num m-0 flex gap-3 text-[11px] font-semibold text-ink-dim">
                {OTHERS[mode].map((m) => (
                  <span key={m}>
                    {LABEL[m]} <b className="text-ink">{sec(f.leftMs[m])}</b>
                  </span>
                ))}
              </p>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}
