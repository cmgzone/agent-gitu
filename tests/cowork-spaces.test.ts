import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CoworkStore, type CoworkAgent } from '../src/cowork/store.js';
import { CoworkMemory } from '../src/cowork/memory.js';
import { MemoryStore } from '../src/memory/memory-store.js';
import {
  DEFAULT_SPACE_ID,
  SpaceRegistry,
  parseSpaceRegistry,
  sanitizeSpaceName,
  spaceDocumentPath,
} from '../src/cowork/spaces.js';

function storeFor(dir: string): CoworkStore {
  return new CoworkStore(path.join(dir, 'cowork.json'), undefined, {
    spacesRegistryPath: path.join(dir, 'spaces.json'),
  });
}

describe('cowork spaces', () => {
  it('repairs a hand-edited registry instead of losing the team', () => {
    expect(sanitizeSpaceName('  Design   team  ')).toBe('Design team');
    expect(sanitizeSpaceName('')).toBe('Space');

    const parsed = parseSpaceRegistry({
      activeSpaceId: 'missing',
      spaces: [
        { id: 'default', name: 'Personal', createdAt: '2026-01-01T00:00:00.000Z' },
        { id: 'default', name: 'Duplicate', createdAt: '2026-01-02T00:00:00.000Z' },
        { id: '../escape', name: 'Nope' },
        null,
        { id: 'sp-work', name: '  Work  ' },
      ],
    });
    expect(parsed.spaces).toEqual([
      { id: 'default', name: 'Personal', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'sp-work', name: 'Work', createdAt: expect.any(String) },
    ]);
    expect(parsed.activeSpaceId).toBe('default');

    const empty = parseSpaceRegistry({ spaces: [] });
    expect(empty.spaces[0]!.id).toBe(DEFAULT_SPACE_ID);
    expect(empty.activeSpaceId).toBe(DEFAULT_SPACE_ID);
  });

  it('keeps the legacy cowork.json as the default space and gives every other space its own document', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'gitu-spaces-'));
    const registry = new SpaceRegistry(path.join(dir, 'spaces.json'));
    const work = registry.create('Work');
    registry.setActive(work.id);

    expect(spaceDocumentPath(dir, DEFAULT_SPACE_ID)).toBe(path.join(dir, 'cowork.json'));
    expect(spaceDocumentPath(dir, work.id)).toBe(path.join(dir, 'spaces', work.id, 'cowork.json'));
    // Invalid ids can never escape the cowork directory.
    expect(spaceDocumentPath(dir, '../escape')).toBe(path.join(dir, 'cowork.json'));
  });

  it('switches agents, conversations and threads with the space', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'gitu-spaces-'));
    const store = storeFor(dir);

    expect(store.activeSpace()?.id).toBe(DEFAULT_SPACE_ID);
    const personal = store.saveAgent({
      name: 'Maya',
      systemPrompt: 'Personal assistant.',
      allowWrites: false,
    });
    expect(store.listAgents().map((agent) => agent.name)).toEqual(['Maya']);

    const work = store.createSpace('Work');
    store.switchSpace(work.id);
    expect(store.activeSpace()?.name).toBe('Work');
    expect(store.listAgents()).toEqual([]);

    const coworker = store.saveAgent({
      name: 'Forge',
      systemPrompt: 'Ship production code.',
      allowWrites: true,
    });
    const conversation = store.saveConversation({ kind: 'dm', memberIds: [coworker.id], title: 'Forge' });
    const thread = store.addThread({ conversationId: conversation.id, title: 'Release train' });
    expect(thread?.title).toBe('Release train');
    expect(store.listConversations()).toHaveLength(1);

    store.switchSpace(DEFAULT_SPACE_ID);
    expect(store.listAgents().map((agent) => agent.name)).toEqual(['Maya']);
    expect(store.listConversations()).toEqual([]);

    store.switchSpace(work.id);
    expect(store.listAgents().map((agent) => agent.id)).toEqual([coworker.id]);
    expect(store.getConversation(conversation.id)?.title).toBe('Forge');
    expect(store.getThread(conversation.id, thread!.id)?.title).toBe('Release train');

    // Each document really is on disk at its own path.
    expect(existsSync(path.join(dir, 'cowork.json'))).toBe(true);
    expect(existsSync(path.join(dir, 'spaces', work.id, 'cowork.json'))).toBe(true);
    expect(JSON.parse(readFileSync(path.join(dir, 'spaces.json'), 'utf8')).activeSpaceId).toBe(work.id);

    // The personal document never received the work-space teammate.
    expect(JSON.parse(readFileSync(path.join(dir, 'cowork.json'), 'utf8')).agents).toHaveLength(1);
  });

  it('keeps private memory per space even when agents share a name', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'gitu-spaces-'));
    const personal = new CoworkMemory(MemoryStore.forProject(dir), path.basename(dir));
    const work = personal.scopedFor('sp-work');
    const maya = { name: 'Maya' } as CoworkAgent;

    personal.remember(maya, 'Prefers short replies.');
    work.remember(maya, 'Reviews release notes on Fridays.');

    expect(personal.recall(maya)).toContain('Prefers short replies.');
    expect(personal.recall(maya)).not.toContain('Reviews release notes');
    expect(work.recall(maya)).toContain('Reviews release notes');
    expect(work.recall(maya)).not.toContain('Prefers short replies.');
  });

  it('deletes a space with its document but never the original one', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'gitu-spaces-'));
    const store = storeFor(dir);
    const work = store.createSpace('Work');
    store.switchSpace(work.id);
    store.saveAgent({ name: 'Scout', systemPrompt: 'Research.' });
    expect(existsSync(path.join(dir, 'spaces', work.id, 'cowork.json'))).toBe(true);

    const active = store.deleteSpace(work.id);
    expect(active.id).toBe(DEFAULT_SPACE_ID);
    expect(store.listSpaces().map((space) => space.name)).toEqual(['Personal']);
    expect(existsSync(path.join(dir, 'spaces', work.id))).toBe(false);
    expect(() => store.deleteSpace(DEFAULT_SPACE_ID)).toThrow(/original space/i);
  });
});
