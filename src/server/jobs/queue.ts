/**
 * Background job port. Slow work after a scan (pricing now; cropping,
 * embeddings and publishing later) runs here so tool calls return fast.
 *
 * The in-process adapter is enough for one instance. With several Cloud Run
 * instances, swap it for Cloud Tasks or Pub/Sub behind the same interface;
 * handlers are written to be idempotent so redelivery is safe.
 */

export type Job = {
  type: string;
  /** Jobs with the same key are collapsed while one is pending. */
  key: string;
  payload: Record<string, unknown>;
};

export type JobHandler = (payload: Record<string, unknown>) => Promise<void>;

export interface JobQueue {
  register(type: string, handler: JobHandler): void;
  enqueue(job: Job): void;
}

type QueuedJob = Job & { attempt: number };

export class InProcessJobQueue implements JobQueue {
  private handlers = new Map<string, JobHandler>();
  private pending: QueuedJob[] = [];
  private pendingKeys = new Set<string>();
  private running = 0;

  constructor(
    private readonly concurrency = 2,
    private readonly maxAttempts = 3,
  ) {}

  register(type: string, handler: JobHandler) {
    this.handlers.set(type, handler);
  }

  enqueue(job: Job) {
    if (this.pendingKeys.has(job.key)) return;
    this.pendingKeys.add(job.key);
    this.pending.push({ ...job, attempt: 1 });
    this.drain();
  }

  private drain() {
    while (this.running < this.concurrency && this.pending.length) {
      const job = this.pending.shift()!;
      this.running += 1;
      void this.run(job).finally(() => {
        this.running -= 1;
        this.drain();
      });
    }
  }

  private async run(job: QueuedJob) {
    const handler = this.handlers.get(job.type);
    if (!handler) {
      console.error(JSON.stringify({ kind: "job", type: job.type, error: "no handler" }));
      this.pendingKeys.delete(job.key);
      return;
    }

    try {
      await handler(job.payload);
      this.pendingKeys.delete(job.key);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (job.attempt >= this.maxAttempts) {
        this.pendingKeys.delete(job.key);
        console.error(JSON.stringify({ kind: "job", type: job.type, key: job.key, error: message, gaveUp: true }));
        return;
      }
      const delay = 1000 * 2 ** (job.attempt - 1);
      setTimeout(() => {
        this.pending.push({ ...job, attempt: job.attempt + 1 });
        this.drain();
      }, delay);
    }
  }
}
