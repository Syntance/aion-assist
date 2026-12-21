import { describe, expect, it } from 'vitest';
import { ttkText } from '../src/renderer/src/format';

describe('time to kill', () => {
  it('is seconds up to a minute and minutes after that', () => {
    expect(ttkText(null)).toBe('—');
    expect(ttkText(0.2)).toBe('1 s');
    expect(ttkText(42.4)).toBe('42 s');
    expect(ttkText(60)).toBe('60 s');
    expect(ttkText(61)).toBe('1 min 01 s');
    expect(ttkText(125)).toBe('2 min 05 s');
    expect(ttkText(180)).toBe('3 min');
  });
});
