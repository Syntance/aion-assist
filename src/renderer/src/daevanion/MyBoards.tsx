import { btn, Section } from './ui';

/** Loading what the player has unlocked: every board from the character page, or one board from the game screen. */
export function MyBoards({ board, owned, reading, message, onAll, onScreen, onClear }: { board: string; owned: number; reading: boolean; message: string | null; onAll: () => void; onScreen: () => void; onClear: () => void }) {
  return (
    <Section
      title="Twoja tablica"
      aside={
        owned > 0 ? (
          <button type="button" className="text-[11px] font-semibold text-ink-dim hover:text-ink hover:underline" title="Usuwa oznaczenia posiadanych glifów na wszystkich planszach" onClick={onClear}>
            Wyczyść
          </button>
        ) : null
      }
    >
      <button type="button" className="rounded-[8px] bg-accent px-3 py-2 text-[13px] font-bold text-panel-head hover:brightness-110 disabled:opacity-60" disabled={reading} onClick={onAll}>
        {reading ? 'Wczytuję…' : owned > 0 ? 'Wczytaj ponownie' : 'Wczytaj moją tablicę'}
      </button>
      <p className="m-0 text-[11px] leading-snug text-ink-dim" role="status" aria-live="polite">
        {message ?? (owned > 0 ? `Oznaczone jako posiadane: ${owned} glifów.` : 'Zaznaczy odblokowane glify na wszystkich planszach. Dane pochodzą z profilu twojej postaci na oficjalnej stronie gry.')}
      </p>
      <button type="button" className={btn} disabled={reading} title="Otwórz tę planszę w grze. Aplikacja zrobi jeden zrzut ekranu i zaznaczy glify, które już masz." onClick={onScreen}>
        Tylko {board}, z ekranu gry
      </button>
    </Section>
  );
}
