import { useState } from 'react';
import { iconUrl } from '@shared/types';

/** Two letters standing in for an icon the game data does not have (or that failed to load). */
export const initials = (name: string | null, id: number): string => {
  if (!name) return String(id).slice(-3);
  const words = name.replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
};

/** A skill or effect icon from the game's official icon server, with letters as the fallback. Decorative: the name is next to it or in the title. */
export function GameIcon({ icon, name, id, size, className = '' }: { icon: string | null; name: string | null; id: number; size: number; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const url = iconUrl(icon);
  if (url && failed !== url) {
    return <img src={url} alt="" width={size} height={size} loading="lazy" draggable={false} className={`block shrink-0 ${className}`} onError={() => setFailed(url)} />;
  }
  return (
    <span className={`grid shrink-0 place-items-center font-bold ${className}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.34) }} aria-hidden="true">
      {initials(name, id)}
    </span>
  );
}
