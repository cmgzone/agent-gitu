import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Spaces: isolated copies of the cowork team.
 *
 * A space owns its agents, conversations, threads, missions and every other
 * document section. The store keeps one CoworkData document per space and a
 * tiny registry (this module) that names them and remembers which one is
 * active. The original `cowork.json` stays the default space so upgrading an
 * existing installation does not move or copy anyone's data.
 */

export interface CoworkSpace {
  id: string;
  name: string;
  createdAt: string;
}

export interface SpaceRegistryData {
  activeSpaceId: string;
  spaces: CoworkSpace[];
}

export const DEFAULT_SPACE_ID = 'default';
export const DEFAULT_SPACE_NAME = 'Personal';
/** Spaces are directory names, so ids are deliberately boring. */
const SPACE_ID_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/i;
const MAX_SPACES = 24;
const MAX_SPACE_NAME = 40;

export function sanitizeSpaceName(value: unknown): string {
  const name = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_SPACE_NAME);
  return name || 'Space';
}

export function defaultSpaceRegistry(now = new Date().toISOString()): SpaceRegistryData {
  return {
    activeSpaceId: DEFAULT_SPACE_ID,
    spaces: [{ id: DEFAULT_SPACE_ID, name: DEFAULT_SPACE_NAME, createdAt: now }],
  };
}

/**
 * Where a space's cowork document lives. The default space keeps the original
 * single-document path; every other space gets its own directory with its own
 * avatars beside it.
 */
export function spaceDocumentPath(baseDir: string, spaceId: string): string {
  const safe = SPACE_ID_RE.test(spaceId) ? spaceId : DEFAULT_SPACE_ID;
  return safe === DEFAULT_SPACE_ID
    ? path.join(baseDir, 'cowork.json')
    : path.join(baseDir, 'spaces', safe, 'cowork.json');
}

/** Repair a hand-edited or legacy registry rather than losing every space. */
export function parseSpaceRegistry(raw: unknown): SpaceRegistryData {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const spaces: CoworkSpace[] = [];
  const seen = new Set<string>();
  for (const entry of Array.isArray(source['spaces']) ? source['spaces'] : []) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const id = String(record['id'] ?? '').trim();
    if (!SPACE_ID_RE.test(id) || seen.has(id)) continue;
    seen.add(id);
    const createdAt = typeof record['createdAt'] === 'string' && record['createdAt'] ? record['createdAt'] : new Date().toISOString();
    spaces.push({ id, name: sanitizeSpaceName(record['name']), createdAt });
  }
  if (spaces.length === 0) return defaultSpaceRegistry();
  const requested = String(source['activeSpaceId'] ?? '').trim();
  return {
    activeSpaceId: seen.has(requested) ? requested : spaces[0]!.id,
    spaces,
  };
}

function uniqueName(spaces: CoworkSpace[], requested: unknown, exceptId?: string): string {
  const base = sanitizeSpaceName(requested);
  const taken = new Set(spaces.filter((space) => space.id !== exceptId).map((space) => space.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; n < 100; n++) {
    const candidate = `${base} ${n}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} ${randomBytes(2).toString('hex')}`;
}

/**
 * The persistent list of spaces. Kept separate from CoworkStore so switching
 * a space is one small atomic write, never a rewrite of the team document.
 */
export class SpaceRegistry {
  private cached: SpaceRegistryData | null = null;

  constructor(private readonly filePath: string) {}

  private read(): SpaceRegistryData {
    if (this.cached) return this.cached;
    if (!existsSync(this.filePath)) {
      this.cached = defaultSpaceRegistry();
      return this.cached;
    }
    try {
      this.cached = parseSpaceRegistry(JSON.parse(readFileSync(this.filePath, 'utf8')));
    } catch {
      // A corrupt registry must not take the team down with it; the damaged
      // file is replaced on the next successful write.
      this.cached = defaultSpaceRegistry();
    }
    return this.cached;
  }

  private save(next: SpaceRegistryData): SpaceRegistryData {
    this.cached = next;
    mkdirSync(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    const temporary = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
    try {
      renameSync(temporary, this.filePath);
    } catch {
      // Windows can refuse the rename while another handle holds the file.
      writeFileSync(this.filePath, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
    }
    return next;
  }

  data(): SpaceRegistryData {
    const current = this.read();
    return { activeSpaceId: current.activeSpaceId, spaces: current.spaces.map((space) => ({ ...space })) };
  }

  list(): CoworkSpace[] {
    return this.data().spaces;
  }

  active(): CoworkSpace {
    const current = this.read();
    return current.spaces.find((space) => space.id === current.activeSpaceId) ?? current.spaces[0]!;
  }

  get(id: string): CoworkSpace | undefined {
    return this.read().spaces.find((space) => space.id === id);
  }

  setActive(id: string): CoworkSpace {
    const current = this.read();
    const space = current.spaces.find((entry) => entry.id === id);
    if (!space) throw new Error('Space not found.');
    if (current.activeSpaceId !== id) this.save({ ...current, activeSpaceId: id });
    return space;
  }

  create(requestedName?: unknown): CoworkSpace {
    const current = this.read();
    if (current.spaces.length >= MAX_SPACES) throw new Error(`You can keep up to ${MAX_SPACES} spaces.`);
    const space: CoworkSpace = {
      id: `sp-${randomBytes(4).toString('hex')}`,
      name: uniqueName(current.spaces, requestedName === undefined ? `Space ${current.spaces.length + 1}` : requestedName),
      createdAt: new Date().toISOString(),
    };
    this.save({ ...current, spaces: [...current.spaces, space] });
    return space;
  }

  rename(id: string, requestedName: unknown): CoworkSpace {
    const current = this.read();
    const space = current.spaces.find((entry) => entry.id === id);
    if (!space) throw new Error('Space not found.');
    const name = uniqueName(current.spaces, requestedName, id);
    const renamed = { ...space, name };
    this.save({ ...current, spaces: current.spaces.map((entry) => (entry.id === id ? renamed : entry)) });
    return renamed;
  }

  remove(id: string): { removed: CoworkSpace; active: CoworkSpace } {
    const current = this.read();
    const removed = current.spaces.find((entry) => entry.id === id);
    if (!removed) throw new Error('Space not found.');
    if (id === DEFAULT_SPACE_ID) throw new Error('The original space cannot be deleted.');
    if (current.spaces.length <= 1) throw new Error('Keep at least one space.');
    const remaining = current.spaces.filter((entry) => entry.id !== id);
    const activeSpaceId = current.activeSpaceId === id ? remaining[0]!.id : current.activeSpaceId;
    const saved = this.save({ activeSpaceId, spaces: remaining });
    return { removed, active: saved.spaces.find((space) => space.id === saved.activeSpaceId)! };
  }
}
