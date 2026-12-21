import { describe, expect, it } from 'vitest';
import { acceleratorLabel, buildAccelerator, DEFAULT_HOTKEYS, isValidAccelerator, splitAccelerator } from '../src/shared/keys';
import { onlySent } from '../src/shared/patch';
import { DEFAULT_SETTINGS, panelPatchSchema, settingsPatchSchema, settingsSchema } from '../src/shared/types';

describe('panel settings', () => {
  it('a partial layout patch keeps only what was sent', () => {
    const raw = { id: 'meter', layout: { x: 10, y: 20, w: 300 } };
    const patch = panelPatchSchema.parse(raw);
    expect(onlySent(patch.layout, raw.layout)).toEqual({ x: 10, y: 20, w: 300 });
    expect(panelPatchSchema.parse({ id: 'meter', layout: { pinned: true } }).layout).toEqual({ pinned: true });
  });

  it('a settings patch does not reset unrelated fields to their defaults', () => {
    const raw = { opacity: 0.5 };
    const parsed = settingsPatchSchema.parse(raw);
    // zod fills defaults for absent fields; onlySent drops them again
    expect(parsed.showLobby).toBe(true);
    expect(onlySent(parsed, raw)).toEqual({ opacity: 0.5 });
  });

  it('settings saved before pinning and shortcuts existed load with defaults', () => {
    const old = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Record<string, unknown>;
    for (const panel of Object.values(old.panels as Record<string, Record<string, unknown>>)) delete panel.pinned;
    delete old.hotkeys;
    const loaded = settingsSchema.parse(old);
    expect(Object.values(loaded.panels).every((p) => p.pinned === false)).toBe(true);
    expect(loaded.hotkeys).toEqual(DEFAULT_HOTKEYS);
  });

  it('settings from before the floaters load with them switched off and default options', () => {
    const old = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Record<string, unknown>;
    const panels = old.panels as Record<string, unknown>;
    delete panels.boss;
    delete panels.alerts;
    delete panels.summary;
    delete old.bossFloater;
    delete old.alerts;
    delete old.summary;
    const loaded = settingsSchema.parse(old);
    expect([loaded.panels.boss.visible, loaded.panels.alerts.visible, loaded.panels.summary.visible]).toEqual([false, false, false]);
    expect(loaded.alerts.bossHpSteps).toEqual([50, 30, 10]);
    expect(loaded.bossFloater.barColor).toBe('#d2453c');
    expect(loaded.summary.autoHideSec).toBe(30);
  });

  it('rejects broken floater options', () => {
    expect(settingsPatchSchema.safeParse({ alerts: { ...DEFAULT_SETTINGS.alerts, bossHpSteps: [0] } }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ bossFloater: { ...DEFAULT_SETTINGS.bossFloater, barColor: 'red' } }).success).toBe(false);
  });
});

describe('global shortcuts', () => {
  it('accepts one to three modifiers plus a letter, digit or F key', () => {
    expect(isValidAccelerator('Control+Shift+K')).toBe(true);
    expect(isValidAccelerator('Control+Alt+P')).toBe(true);
    expect(isValidAccelerator('Alt+F9')).toBe(true);
    expect(isValidAccelerator('Control+Alt+Shift+7')).toBe(true);
  });

  it('rejects a bare key, unknown keys, repeated modifiers and non-accelerators', () => {
    expect(isValidAccelerator('K')).toBe(false);
    expect(isValidAccelerator('Control')).toBe(false);
    expect(isValidAccelerator('Control+Control+K')).toBe(false);
    expect(isValidAccelerator('Control+Space')).toBe(false);
    expect(isValidAccelerator('Super+K')).toBe(false);
    expect(isValidAccelerator('')).toBe(false);
  });

  it('builds, splits and labels accelerators in a fixed order', () => {
    expect(buildAccelerator(['Shift', 'Control'], 'K')).toBe('Control+Shift+K');
    expect(splitAccelerator('Control+Alt+P')).toEqual({ modifiers: ['Control', 'Alt'], key: 'P' });
    expect(acceleratorLabel('Control+Shift+K')).toBe('Ctrl + Shift + K');
  });

  it('a settings patch with an invalid shortcut is rejected', () => {
    expect(settingsPatchSchema.safeParse({ hotkeys: { pin: 'K', edit: 'Control+Shift+L' } }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ hotkeys: { pin: 'Control+Alt+P', edit: 'Control+Shift+L' } }).success).toBe(true);
  });
});

describe('colour settings', () => {
  it('an older settings object without colours gets the defaults, and only #rrggbb values are accepted', async () => {
    const { settingsSchema, settingsPatchSchema, DEFAULT_SETTINGS } = await import('../src/shared/types');
    const { colors: _drop, ...old } = DEFAULT_SETTINGS;
    void _drop;
    const parsed = settingsSchema.parse(old);
    expect(parsed.colors).toEqual({ classes: {}, self: null, tagBg: '#f269cb', tagText: '#2a0a1d' });
    expect(settingsPatchSchema.safeParse({ colors: { classes: { gladiator: '#ff0000' }, self: '#00ff00', tagBg: '#112233', tagText: '#ffffff' } }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ colors: { classes: { gladiator: 'red' }, self: null, tagBg: '#112233', tagText: '#ffffff' } }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ colors: { classes: { dragon: '#ff0000' }, self: null, tagBg: '#112233', tagText: '#ffffff' } }).success).toBe(false);
  });
});

describe('per-window pin shortcuts', () => {
  it('default to none, accept valid accelerators for known windows and reject the rest', () => {
    expect(DEFAULT_SETTINGS.panelHotkeys).toEqual({});
    expect(settingsPatchSchema.safeParse({ panelHotkeys: { meter: 'Control+Alt+1', pets: 'Shift+F5' } }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ panelHotkeys: { meter: 'K' } }).success).toBe(false); // needs a modifier
    expect(settingsPatchSchema.safeParse({ panelHotkeys: { dragon: 'Control+Alt+1' } }).success).toBe(false);
  });
});
