import { z } from 'zod';
import { CLASS_NAMES, type ClassName } from '../types';
import { boardsFor, type DaevanionRegion } from './boards';
import { profileSchema, type DaevanionProfile } from './planner';

/**
 * Share codes: a build (region, class, marks, budgets, stat choices, plans) as one line of text.
 * "DAEV1." + base64url(deflate-raw(JSON)). Decoding validates everything and drops glyph ids that are not on the class's boards.
 */

const PREFIX = 'DAEV1.';
const MAX_CODE = 20_000;
const MAX_JSON = 400_000;

const payloadSchema = z.object({
  v: z.literal(1),
  region: z.enum(['global', 'kr']),
  cls: z.enum(CLASS_NAMES),
  profile: profileSchema,
});

export interface SharedBuild {
  region: DaevanionRegion;
  cls: ClassName;
  profile: DaevanionProfile;
}

const toBase64Url = (bytes: Uint8Array): string => {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromBase64Url = (text: string): Uint8Array | null => {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream, limit: number): Promise<Uint8Array | null> {
  const reader = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(stream).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export async function encodeBuild(build: SharedBuild): Promise<string> {
  const json = JSON.stringify({ v: 1, region: build.region, cls: build.cls, profile: build.profile });
  const packed = await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw'), MAX_JSON);
  if (!packed) throw new Error('build too large');
  return PREFIX + toBase64Url(packed);
}

export async function decodeBuild(code: string): Promise<SharedBuild | null> {
  const text = code.trim();
  if (!text.startsWith(PREFIX) || text.length > MAX_CODE) return null;
  try {
    const bytes = fromBase64Url(text.slice(PREFIX.length));
    if (!bytes || bytes.length === 0) return null;
    const json = await pipe(bytes, new DecompressionStream('deflate-raw'), MAX_JSON);
    if (!json) return null;
    const parsed = payloadSchema.safeParse(JSON.parse(new TextDecoder().decode(json)));
    if (!parsed.success) return null;
    const { region, cls, profile } = parsed.data;
    const boards = boardsFor(region, cls);
    const ids = new Set(boards.flatMap((b) => b.nodes.filter((n) => !n.start).map((n) => n.id)));
    const marks = Object.fromEntries(Object.entries(profile.marks).filter(([id]) => ids.has(Number(id))));
    const board = boards.some((b) => b.id === profile.board) ? profile.board : (boards[0]?.id ?? 0);
    const scopes = Object.fromEntries(
      Object.entries(profile.scopes).map(([k, s]) => [k, { ...s, plan: s.plan && s.plan.steps.every((id) => ids.has(id)) ? s.plan : null }]),
    );
    return { region, cls, profile: { ...profile, marks, board, scopes } };
  } catch {
    return null;
  }
}
