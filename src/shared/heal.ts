/**
 * Which rows of the DPS table get a heal badge, by the user's options (Settings -> Leczenie): your own healing and the healing of the
 * other players can be switched on separately, and token healing can be left out.
 */

export interface HealPrefs {
  showHeal: boolean;
  healSelf: boolean;
  healOthers: boolean;
  /** What a badge shows: the amount, the heal per second, or both. */
  healValue: 'total' | 'hps' | 'both';
  /** Leave out healing below this share of what the whole party healed (a damage dealer's lifesteal next to a cleric). */
  healHideSmall: boolean;
}

/** Below this share of the party's healing a badge counts as token healing. */
export const SMALL_HEAL_SHARE = 0.05;

export interface HealBadge {
  heal: number;
  hps: number;
}

/** One entry per row, in the same order: the badge to show, or null for none. */
export function healBadges(rows: readonly { isSelf: boolean; heal: number; hps: number }[], prefs: HealPrefs): (HealBadge | null)[] {
  if (!prefs.showHeal) return rows.map(() => null);
  const party = rows.reduce((sum, r) => sum + r.heal, 0);
  return rows.map((r) => {
    if (r.heal <= 0) return null;
    if (!(r.isSelf ? prefs.healSelf : prefs.healOthers)) return null;
    if (prefs.healHideSmall && party > 0 && r.heal / party < SMALL_HEAL_SHARE) return null;
    return { heal: r.heal, hps: r.hps };
  });
}
