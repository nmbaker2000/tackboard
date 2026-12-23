import { describe, expect, it, vi } from 'vitest';
import type { RecipeOption, SearchJob } from '../../../../shared/mealSearch.ts';
import { runSearch } from './searcher.ts';

const options: RecipeOption[] = [{ name: 'Lemon Chicken', url: 'https://example.com/lemon-chicken', why: 'Quick.' }];
const noWait = { wait: async () => {} };

describe('runSearch', () => {
  it('passes each queue status on while it polls, then returns the options', async () => {
    const jobs: SearchJob[] = [
      { id: '1', state: 'working', status: 'Claude is searching recipe sites. This can take a minute…', ahead: 0 },
      { id: '1', state: 'done', query: 'chicken', options },
    ];
    const statuses: string[] = [];
    const first: SearchJob = { id: '1', state: 'working', status: 'Waiting for Claude: queued behind 1 job', ahead: 1 };
    expect(await runSearch(first, async () => jobs.shift()!, (s) => statuses.push(s), noWait)).toEqual(options);
    expect(statuses).toEqual(['Waiting for Claude: queued behind 1 job', 'Claude is searching recipe sites. This can take a minute…']);
  });

  it('throws the failure message', async () => {
    await expect(runSearch({ id: '1', state: 'failed', error: 'Claude isn’t available.' }, vi.fn(), () => {}, noWait)).rejects.toThrow('Claude isn’t available.');
  });

  it('stops polling once cancelled', async () => {
    const poll = vi.fn();
    let cancelled = false;
    const wait = async () => void (cancelled = true);
    expect(await runSearch({ id: '1', state: 'working', status: 'Starting Claude…', ahead: 0 }, poll, () => {}, { wait, cancelled: () => cancelled })).toBeNull();
    expect(poll).not.toHaveBeenCalled();
  });
});
