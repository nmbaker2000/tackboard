// One Claude process at a time. Jobs run in the order they were added; anything that
// calls Claude (feature requests, recipe import/search) waits its turn here.

export type JobStatus =
  | { state: 'queued'; label: string; ahead: number; text: string }
  | { state: 'running'; label: string; text: string };

interface Job {
  id: number;
  label: string;
  run: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

export function queuedText(ahead: number): string {
  return `Queued behind ${ahead} ${ahead === 1 ? 'job' : 'jobs'}`;
}

export class ClaudeQueue {
  private nextId = 1;
  private waiting: Job[] = [];
  private running: Job | null = null;

  /** Adds a job. `id` can be passed to `status()` while the promise is pending. */
  enqueue<T>(label: string, run: () => Promise<T>): { id: number; done: Promise<T> } {
    const id = this.nextId++;
    const done = new Promise<T>((resolve, reject) => {
      this.waiting.push({ id, label, run, resolve: resolve as (value: unknown) => void, reject });
    });
    this.pump();
    return { id, done };
  }

  run<T>(label: string, run: () => Promise<T>): Promise<T> {
    return this.enqueue(label, run).done;
  }

  /** Where a job is, or null once it has finished (or never existed). */
  status(id: number): JobStatus | null {
    if (this.running?.id === id) return { state: 'running', label: this.running.label, text: 'Running' };
    const index = this.waiting.findIndex((job) => job.id === id);
    if (index < 0) return null;
    const ahead = index + (this.running ? 1 : 0);
    return { state: 'queued', label: this.waiting[index].label, ahead, text: queuedText(ahead) };
  }

  /** The whole queue, running job first. */
  snapshot(): { running: string | null; queued: string[] } {
    return { running: this.running?.label ?? null, queued: this.waiting.map((job) => job.label) };
  }

  private pump() {
    if (this.running) return;
    const job = this.waiting.shift();
    if (!job) return;
    this.running = job;
    Promise.resolve()
      .then(job.run)
      .then(job.resolve, job.reject)
      .finally(() => {
        this.running = null;
        this.pump();
      });
  }
}
