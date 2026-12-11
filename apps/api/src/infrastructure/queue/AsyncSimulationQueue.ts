import crypto from 'node:crypto';
import type { SimulationJob, SimulationJobQueue, SimulationResult } from '@obrasim/core';

/**
 * Non-blocking concurrent simulation job queue with bounded concurrency.
 * Designed behind the SimulationJobQueue port so it can be swapped for Redis/BullMQ or Worker Threads
 * without modifying any domain or application use cases.
 */
export class BoundedAsyncSimulationQueue implements SimulationJobQueue {
  private readonly jobs = new Map<string, SimulationJob>();
  private readonly pending: Array<{ jobId: string; task: () => Promise<SimulationResult> }> = [];
  private activeCount = 0;

  constructor(private readonly maxConcurrency = 8) {}

  public async enqueue(
    scenarioId: string,
    task: () => Promise<SimulationResult>,
  ): Promise<SimulationJob> {
    const job: SimulationJob = {
      id: `job-${crypto.randomUUID().slice(0, 10)}`,
      scenarioId,
      status: 'queued',
      createdAt: new Date().toISOString(),
    };
    this.jobs.set(job.id, job);
    this.pending.push({ jobId: job.id, task });
    this.drain();
    return { ...job };
  }

  public async getJob(jobId: string): Promise<SimulationJob | null> {
    const job = this.jobs.get(jobId);
    return job ? { ...job } : null;
  }

  private drain(): void {
    while (this.activeCount < this.maxConcurrency && this.pending.length > 0) {
      const next = this.pending.shift()!;
      this.activeCount += 1;
      const job = this.jobs.get(next.jobId);
      if (job) {
        job.status = 'running';
      }

      // Yield to event loop so HTTP requests stay responsive under heavy simulation load
      setImmediate(() => {
        next
          .task()
          .then((result) => {
            const current = this.jobs.get(next.jobId);
            if (current) {
              current.status = 'completed';
              current.result = result;
              current.completedAt = new Date().toISOString();
            }
          })
          .catch((err: unknown) => {
            const current = this.jobs.get(next.jobId);
            if (current) {
              current.status = 'failed';
              current.error = err instanceof Error ? err.message : 'Error de simulación';
              current.completedAt = new Date().toISOString();
            }
          })
          .finally(() => {
            this.activeCount -= 1;
            this.drain();
          });
      });
    }
  }
}
