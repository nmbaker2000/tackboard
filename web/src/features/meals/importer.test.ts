import { describe, expect, it, vi } from 'vitest';
import type { ImportedRecipe, ImportJob } from '../../../../shared/mealImport.ts';
import { hostOf, runImport } from './importer.ts';

const draft: ImportedRecipe = { name: 'Soup', ingredients: [], steps: [], tags: [], parsedFrom: 'claude' };
const noWait = { wait: async () => {} };

describe('runImport', () => {
  it('returns a draft that finished straight away without polling', async () => {
    const poll = vi.fn();
    expect(await runImport(async () => ({ id: '1', state: 'done', draft }), poll, () => {}, noWait)).toEqual(draft);
    expect(poll).not.toHaveBeenCalled();
  });

  it('passes each status on while it polls', async () => {
    const jobs: ImportJob[] = [
      { id: '1', state: 'working', status: 'Waiting for Claude: queued behind 1 job' },
      { id: '1', state: 'done', draft },
    ];
    const statuses: string[] = [];
    const result = await runImport(async () => ({ id: '1', state: 'working', status: 'Loading the page…' }), async () => jobs.shift()!, (s) => statuses.push(s), noWait);
    expect(result).toEqual(draft);
    expect(statuses).toEqual(['Loading the page…', 'Waiting for Claude: queued behind 1 job']);
  });

  it('throws the failure message', async () => {
    await expect(runImport(async () => ({ id: '1', state: 'failed', error: 'No recipe found.' }), vi.fn(), () => {}, noWait)).rejects.toThrow('No recipe found.');
  });

  it('stops polling once cancelled', async () => {
    let closed = false;
    const poll = vi.fn(async (): Promise<ImportJob> => ({ id: '1', state: 'working', status: 'Running' }));
    const result = runImport(async () => ({ id: '1', state: 'working', status: 'Running' }), poll, () => {}, { cancelled: () => closed, wait: async () => void (closed = true) });
    expect(await result).toBeNull();
    expect(poll).not.toHaveBeenCalled();
  });
});

describe('hostOf', () => {
  it('shortens a link to its site', () => {
    expect(hostOf('https://www.allrecipes.com/recipe/1')).toBe('allrecipes.com');
    expect(hostOf('nope')).toBe('');
    expect(hostOf()).toBe('');
  });
});
