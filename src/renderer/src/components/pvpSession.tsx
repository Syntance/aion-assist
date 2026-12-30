import { useContext, useEffect, useRef } from 'react';
import type { OverlaySnapshot } from '@shared/types';
import { clock, compact, grouped } from '../format';
import { ClassIcon } from './ClassIcon';
import { CLASS_VAR } from './effects';
import { Panel, PreviewContext } from './Panel';

/** The PvP outing at a glance: K/D/A, damage both ways, Abyss Points and, on a battlefield, the score list. */

function Count({ value, label, tone }: { value: number; label: string; tone: string }) {
  return (
    <div className="flex flex-1 flex-col items-center rounded-[6px] bg-row py-1.5">
      <dd className={`num m-0 text-[20px] leading-none font-bold ${tone}`}>{value}</dd>
      <dt className="mt-1 text-[10px] leading-none font-semibold text-ink-dim">{label}</dt>
    </div>
  );
}

export function PvpSessionFloater({ snap }: { snap: OverlaySnapshot }) {
  const preview = useContext(PreviewContext);
  const cfg = snap.settings.pvpSession;
  const editMode = !preview && (snap.editMode || snap.altMode);
  const s = snap.pvp.session;
  if (!s && !editMode && !preview) return null;
  const all = (s?.dealt ?? 0) + (s?.taken ?? 0);
  // your own place is always shown, also below the cut
  const ranked = (s?.scores ?? []).map((p, i) => ({ ...p, place: i + 1 }));
  const scores = ranked.filter((p, i) => i < cfg.scoreRows || p.isSelf);
  return (
    <Panel id="pvpSession" title="Sesja PvP" layout={snap.settings.panels.pvpSession} editMode={editMode} aside={s && s.durationMs > 0 && <span className="num">{clock(s.durationMs)}</span>}>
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
          {cfg.showScores && scores.length > 0 && (
            <table className="w-full border-collapse text-[12px]">
              <caption className="sr-only">Wyniki pola bitwy: zabicia, śmierci, asysty</caption>
              <tbody>
                {scores.map((p) => (
                  <tr key={p.id} className={p.isSelf ? 'font-bold text-accent' : ''}>
                    <td className="num w-5 py-0.5 text-right text-ink-mute">{p.place}</td>
                    <td className="py-0.5 pl-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <ClassIcon className={p.className} />
                        <span className="truncate" style={p.isSelf ? undefined : { color: CLASS_VAR(p.className) }}>
                          {p.name ?? 'Nieznany'}
                        </span>
                      </span>
                    </td>
                    <td className="num py-0.5 text-right whitespace-nowrap">
                      {p.kills} / {p.deaths} / {p.assists}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {cfg.showAp && s.apGained > 0 && (
            <p className="num m-0 text-[12px] font-bold text-ink">
              +{grouped(s.apGained)} <span className="font-semibold text-ink-dim">Abyss Points na tej mapie</span>
            </p>
          )}
        </div>
      )}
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
