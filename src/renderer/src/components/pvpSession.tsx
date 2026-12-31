import { useContext, useEffect, useRef, useState } from 'react';
import type { OverlaySnapshot } from '@shared/types';
import { clock, compact, grouped } from '../format';
import { Panel, PreviewContext } from './Panel';
import { PvpFight } from './pvpFight';

/** Your PvP session at a glance: K/D/A, damage both ways, Abyss Points and the current player fight. */

function Count({ value, label, tone }: { value: number; label: string; tone: string }) {
  return (
    <div className="flex flex-1 flex-col items-center rounded-[6px] bg-row py-1.5">
      <dd className={`num m-0 text-[20px] leading-none font-bold ${tone}`}>{value}</dd>
      <dt className="mt-1 text-[10px] leading-none font-semibold text-ink-dim">{label}</dt>
    </div>
  );
}

const footerButton = 'flex h-6 items-center gap-1.5 rounded-[6px] px-2 font-semibold ring-1 transition-[background-color,color] duration-150';
const footerIdle = 'bg-row text-ink-dim ring-line hover:text-ink';

/** Today's K/D/A (saved with the day), the session's reset and the way to the saved player fights. */
function SessionFooter({ snap, historyOpen, onHistory }: { snap: OverlaySnapshot; historyOpen: boolean; onHistory?: () => void }) {
  const [asking, setAsking] = useState(false);
  const { kills, deaths, assists } = snap.pvp;
  if (asking) {
    return (
      <footer key="ask" className="mt-auto flex items-center justify-between gap-2 border-t border-line bg-panel-head px-2.5 py-1.5 text-[11px] text-ink" role="group" aria-label="Zerowanie sesji">
        <span className="font-semibold">Wyzerować sesję?</span>
        <span className="flex gap-1">
          <button
            type="button"
            className={`${footerButton} bg-bad/20 text-bad ring-bad/60 hover:bg-bad/30`}
            onClick={() => {
              window.overlay.resetPvpSession();
              setAsking(false);
            }}
          >
            Wyzeruj
          </button>
          <button type="button" autoFocus className={`${footerButton} ${footerIdle}`} onClick={() => setAsking(false)}>
            Nie
          </button>
        </span>
      </footer>
    );
  }
  return (
    <footer key="idle" className="mt-auto flex items-center justify-between gap-1.5 border-t border-line bg-panel-head px-2.5 py-1.5 text-[11px] text-ink-dim">
      <span className="num min-w-0 truncate whitespace-nowrap" title="Zabójstwa / zgony / asysty dzisiaj">
        Dziś <b className="font-semibold text-good">{kills}</b>/<b className="font-semibold text-bad">{deaths}</b>/<b className="font-semibold text-ink">{assists}</b>
      </span>
      <span className="flex shrink-0 gap-1">
        {snap.pvp.session && (
          <button type="button" title="Zaczyna sesję od zera" onClick={() => setAsking(true)} className={`${footerButton} ${footerIdle}`}>
            Wyzeruj
          </button>
        )}
        <button
          type="button"
          aria-pressed={historyOpen}
          title="Historia PvP"
          onClick={onHistory}
          className={`${footerButton} ${historyOpen ? 'bg-accent/25 text-accent ring-accent/60' : footerIdle}`}
        >
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2.5 8a5.5 5.5 0 1 0 1.7-4M2.5 2.5v3h3M8 5v3.2l2.2 1.3" />
          </svg>
          Historia
        </button>
      </span>
    </footer>
  );
}

export function PvpSessionFloater({
  snap,
  onDetail,
  onHistory,
  historyOpen = false,
}: {
  snap: OverlaySnapshot;
  onDetail?: (name: string, source: string) => void;
  onHistory?: () => void;
  historyOpen?: boolean;
}) {
  const preview = useContext(PreviewContext);
  const cfg = snap.settings.pvpSession;
  const editMode = !preview && (snap.editMode || snap.altMode);
  const s = snap.pvp.session;
  if (!s && !editMode && !preview) return null;
  const all = (s?.dealt ?? 0) + (s?.taken ?? 0);
  return (
    <Panel id="pvpSession" title="Sesja PvP" layout={snap.settings.panels.pvpSession} editMode={editMode} aside={s && s.durationMs > 0 && <span className="num" title={`Czas walki z graczami od ${new Date(s.startedAt).toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short' })}`}>{clock(s.durationMs)}</span>}>
      {!s ? (
        <p className="m-0 p-2.5 text-[11px] text-ink-mute">Zacznie się od pierwszej wymiany ciosów z graczem.</p>
      ) : (
        <div className="flex flex-col gap-2 p-2">
          <dl className="m-0 flex gap-1">
            <Count value={s.kills} label="Zabicia" tone="text-good" />
            <Count value={s.deaths} label="Śmierci" tone="text-bad" />
            <Count value={s.assists} label="Asysty" tone="text-ink" />
          </dl>
          {cfg.showDamage && (
            <div className="flex flex-col gap-1 text-[11.5px] text-ink-dim">
              <div className="flex justify-between">
                <span>
                  Zadane <b className="num text-good">{compact(s.dealt)}</b>
                </span>
                <span>
                  Otrzymane <b className="num text-bad">{compact(s.taken)}</b>
                </span>
              </div>
              <div className="flex h-1 overflow-hidden rounded-full bg-row" aria-hidden="true">
                <span className="bg-good" style={{ width: `${all > 0 ? (s.dealt / all) * 100 : 0}%` }} />
                <span className="flex-1" style={{ background: all > 0 ? 'var(--color-bad)' : undefined }} />
              </div>
              <div className="flex justify-between gap-3">
                <span className="num shrink-0">{compact(s.dps)} DPS</span>
                {s.lastKiller && <span className="min-w-0 truncate">Ostatnio zabił cię {s.lastKiller}</span>}
              </div>
            </div>
          )}
          <PvpFight snap={snap} onDetail={onDetail} />
          {cfg.showAp && s.apGained > 0 && (
            <p className="num m-0 text-[12px] font-bold text-ink">
              +{grouped(s.apGained)} <span className="font-semibold text-ink-dim">Abyss Points</span>
            </p>
          )}
        </div>
      )}
      <SessionFooter snap={snap} historyOpen={historyOpen} onHistory={onHistory} />
    </Panel>
  );
}

let audio: AudioContext | null = null;
const context = (): AudioContext => (audio ??= new AudioContext());

/** Two short bell tones; every kill in a row starts higher (up to the eighth). */
export function playStreak(streak: number, volume: number): void {
  const ctx = context();
  const root = 392 * 2 ** (Math.min(7, Math.max(0, streak - 1)) / 6);
  [1, 1.5].forEach((ratio, i) => tone(ctx, root * ratio, i * 0.09, 0.35, volume));
}

/** A soft double chime for timers. */
export function playChime(volume: number): void {
  const ctx = context();
  tone(ctx, 660, 0, 0.5, volume);
  tone(ctx, 880, 0.18, 0.6, volume);
}

function tone(ctx: AudioContext, frequency: number, after: number, length: number, volume: number): void {
  const at = ctx.currentTime + after;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume * 0.5), at + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + length + 0.05);
}

export function useStreakSound(snap: OverlaySnapshot | null): void {
  const session = snap?.pvp.session ?? null;
  const cfg = snap?.settings.pvpSession;
  const last = useRef<number | null>(null);
  const kills = session?.kills ?? 0;
  const streak = session?.streak ?? 0;
  useEffect(() => {
    if (!cfg) return;
    if (last.current !== null && kills > last.current && cfg.streakSound) playStreak(streak, cfg.streakVolume);
    last.current = kills;
  }, [kills, streak, cfg]);
}
