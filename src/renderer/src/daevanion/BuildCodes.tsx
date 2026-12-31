import { useState } from 'react';
import { decodeBuild, encodeBuild } from '@shared/daevanion/codec';
import { profileKey, type DaevanionProfile, type OptimizerState } from '@shared/daevanion/planner';
import { btn, seg } from './ui';

/** Saved presets and build codes of the player's own optimization: save, share, import. */
export function BuildCodes({
  state,
  setState,
  profile,
  onMessage,
}: {
  state: OptimizerState;
  setState: (fn: (s: OptimizerState) => OptimizerState) => void;
  profile: DaevanionProfile;
  onMessage: (m: string) => void;
}) {
  const [panel, setPanel] = useState<'presets' | 'share' | 'import' | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const toggle = (p: typeof panel) => setPanel((cur) => (cur === p ? null : p));
  const current = () => encodeBuild({ region: state.region, cls: state.cls, profile });
  const apply = async (text: string): Promise<boolean> => {
    const build = await decodeBuild(text);
    if (!build) return false;
    setState((s) => ({ ...s, region: build.region, cls: build.cls, profiles: { ...s.profiles, [profileKey(build.region, build.cls)]: build.profile } }));
    return true;
  };
  return (
    <div className="relative flex flex-wrap items-center gap-1.5">
        <button type="button" className={seg(panel === 'presets')} aria-expanded={panel === 'presets'} onClick={() => toggle('presets')}>
          Presety
        </button>
        <button
          type="button"
          className={seg(panel === 'share')}
          aria-expanded={panel === 'share'}
          onClick={() => {
            toggle('share');
            void current().then((c) => {
              setCode(c);
              void navigator.clipboard.writeText(c).then(
                () => onMessage('Kod buildu skopiowany do schowka.'),
                () => onMessage('Skopiuj kod z pola „Udostępnij”.'),
              );
            });
          }}
        >
          Udostępnij
        </button>
        <button type="button" className={seg(panel === 'import')} aria-expanded={panel === 'import'} onClick={() => toggle('import')}>
          Importuj
        </button>
      {panel && (
        <div className="absolute right-0 top-full z-20 mt-1 flex w-[420px] flex-col gap-2 rounded-[10px] bg-panel-head p-3 shadow-[0_10px_28px_oklch(0.1_0.02_255/0.6)] ring-1 ring-line">
          {panel === 'presets' && (
            <>
              <form
                className="flex gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = name.trim().slice(0, 40);
                  if (!n) return;
                  void current().then((c) => {
                    setState((s) => ({ ...s, presets: [{ name: n, code: c, savedAt: Date.now() }, ...s.presets.filter((p) => p.name !== n)].slice(0, 50) }));
                    setName('');
                    onMessage(`Zapisano preset „${n}”.`);
                  });
                }}
              >
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Nazwa presetu" aria-label="Nazwa presetu" className="min-w-0 flex-1 rounded-[6px] border border-line bg-row px-2 py-1.5 text-[12px] text-ink" />
                <button type="submit" className={btn}>
                  Zapisz obecny
                </button>
              </form>
              {state.presets.length === 0 ? (
                <p className="m-0 text-[12px] text-ink-dim">Brak zapisanych presetów.</p>
              ) : (
                <ul className="m-0 flex max-h-64 list-none flex-col gap-1 overflow-y-auto p-0">
                  {state.presets.map((p) => (
                    <li key={p.name} className="flex items-center gap-1.5 rounded-[6px] bg-row px-2 py-1 text-[12px]">
                      <span className="min-w-0 flex-1 truncate">{p.name}</span>
                      <button
                        type="button"
                        className={btn}
                        onClick={() => void apply(p.code).then((ok) => onMessage(ok ? `Wczytano preset „${p.name}”.` : 'Ten preset jest uszkodzony.'))}
                      >
                        Wczytaj
                      </button>
                      <button type="button" className={`${btn} text-bad`} aria-label={`Usuń preset ${p.name}`} onClick={() => setState((s) => ({ ...s, presets: s.presets.filter((x) => x.name !== p.name) }))}>
                        Usuń
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {panel === 'share' && (
            <>
              <p className="m-0 text-[12px] text-ink-dim">Kod całego buildu tej klasy (oznaczenia, budżety, statystyki, ścieżki). Wklej go w „Importuj”.</p>
              <textarea readOnly value={code} rows={4} aria-label="Kod buildu" className="w-full resize-none rounded-[6px] border border-line bg-row p-2 font-mono text-[11px] text-ink" onFocus={(e) => e.currentTarget.select()} />
            </>
          )}
          {panel === 'import' && (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void apply(code).then((ok) => {
                  onMessage(ok ? 'Build zaimportowany.' : 'To nie jest poprawny kod buildu Daevanion.');
                  if (ok) setPanel(null);
                });
              }}
            >
              <textarea value={code} onChange={(e) => setCode(e.target.value)} rows={4} maxLength={20000} placeholder="DAEV1.…" aria-label="Kod buildu do importu" className="w-full resize-none rounded-[6px] border border-line bg-row p-2 font-mono text-[11px] text-ink" />
              <button type="submit" className={btn}>
                Importuj build
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
