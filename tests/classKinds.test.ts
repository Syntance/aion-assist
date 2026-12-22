import { describe, expect, it } from 'vitest';
import { classOverlaySchema, type GameCatalog } from '../src/shared/types';
import { CLASS_INFO, classDefaults, findClassEffect, hpShare, isLowHp } from '../src/renderer/src/components/classOverlay';

describe('class overlays per class', () => {
  it('starts each class with its own main display', () => {
    expect(classDefaults('cleric').party.show).toBe(true);
    expect(classDefaults('chanter').party.show).toBe(true);
    expect(classDefaults('assassin')).toMatchObject({ mainKey: 130000021, stackSlots: 3, secondKey: null });
    expect(classDefaults('gladiator')).toMatchObject({ mainKey: 111000071, stackSlots: 2, expiringSec: 1, enabled: false });
    expect(classDefaults('sorcerer')).toMatchObject({ mainKey: 151100301, stackSlots: 1, mainDisplay: 'main' });
    expect(classDefaults('brawler')).toMatchObject({ mainKey: 190900001, skills: [19160000, 19200000] });
    expect(classDefaults('templar').party.show).toBe(false);
    expect(CLASS_INFO.spiritmaster.alt?.key).toBe(16330000);
  });

  it('reads settings saved before the new options', () => {
    const old = { enabled: true, mainKey: 1, skills: [], stackSlots: 3, size: 56, skillSize: 30, color: null, decimal: false, highlightMax: true, expiringSec: 3, onlyInCombat: false, hideInactive: false, showName: true, showBar: true, alertMax: false, alertSound: false, alertVoice: false };
    const cfg = classOverlaySchema.parse(old);
    expect(cfg).toMatchObject({ secondKey: null, combatHideSec: 10, showEmpty: true, party: { show: false, lowPct: 30 } });
    // the old whole-seconds default gives way to tenths, and there are no extra buffs yet
    expect(cfg).toMatchObject({ tenths: true, extraKeys: [] });
  });

  it("finds the class's own buff by name", () => {
    const cat: GameCatalog = {
      skills: [],
      effects: [
        { key: 9, name: 'Inspiration', icon: null, kind: 'buff', cls: 'chanter' },
        { key: 140800071, name: 'Inspiration', icon: null, kind: 'buff', cls: 'ranger' },
      ],
    };
    expect(findClassEffect(cat, 'ranger', 'Inspiration')).toBe(140800071);
    expect(findClassEffect(cat, 'ranger', 'Nothing')).toBeNull();
    expect(findClassEffect(null, 'ranger', 'Inspiration')).toBeNull();
  });

  it('works out party HP and the low-HP pulse', () => {
    expect(hpShare({ cur: 50, max: 200 })).toBe(0.25);
    expect(hpShare({ cur: null, max: 200 })).toBeNull();
    expect(isLowHp({ cur: 50, max: 200 }, 30)).toBe(true);
    expect(isLowHp({ cur: 100, max: 200 }, 30)).toBe(false);
    // the dead do not pulse
    expect(isLowHp({ cur: 0, max: 200 }, 30)).toBe(false);
  });
});
