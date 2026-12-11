import { describe, expect, it } from 'vitest';
import { SimulationEngine, SimulationUseCases } from '@obrasim/core';
import {
  InMemoryCatalogRepository,
  InMemoryProjectRepository,
} from '../repositories/InMemoryRepositories.js';
import { BoundedAsyncSimulationQueue } from '../queue/AsyncSimulationQueue.js';
import { buildServer } from './server.js';

async function createTestApp() {
  const useCases = new SimulationUseCases(
    new InMemoryCatalogRepository(),
    new InMemoryProjectRepository(true),
    new SimulationEngine(),
    new BoundedAsyncSimulationQueue(4),
  );
  return buildServer({ useCases, storageMode: 'memory' });
}

describe('ObraSim Fastify API', () => {
  it('serves the MXN road catalog and default Mexican corridor project', async () => {
    const app = await createTestApp();

    const catalogRes = await app.inject({ method: 'GET', url: '/api/catalog/road' });
    expect(catalogRes.statusCode).toBe(200);
    const catalog = catalogRes.json();
    expect(catalog.projectType.currency).toBe('MXN');
    expect(catalog.phases).toHaveLength(4);
    expect(catalog.resources.length).toBeGreaterThan(15);

    const projectsRes = await app.inject({ method: 'GET', url: '/api/projects' });
    expect(projectsRes.statusCode).toBe(200);
    expect(projectsRes.json().projects).toHaveLength(1);
  });

  it('enforces optimistic locking (409 Conflict) on concurrent stale scenario updates', async () => {
    const app = await createTestApp();
    const projectsRes = await app.inject({ method: 'GET', url: '/api/projects' });
    const scenario = projectsRes.json().projects[0].scenarios[0];

    // First valid update bumps version 1 -> 2
    const okRes = await app.inject({
      method: 'PUT',
      url: `/api/scenarios/${scenario.id}`,
      payload: {
        expectedVersion: 1,
        name: 'Escenario Base Actualizado',
        segments: scenario.segments,
      },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json().scenario.version).toBe(2);

    // Second concurrent client still using stale version 1 gets 409 Conflict
    const conflictRes = await app.inject({
      method: 'PUT',
      url: `/api/scenarios/${scenario.id}`,
      payload: {
        expectedVersion: 1,
        name: 'Escritura Concurrente Obsoleta',
        segments: scenario.segments,
      },
    });
    expect(conflictRes.statusCode).toBe(409);
    expect(conflictRes.json().error).toBe('OPTIMISTIC_LOCK_CONFLICT');
    expect(conflictRes.json().currentVersion).toBe(2);
  });

  it('handles parallel concurrent simulations and async queued jobs cleanly', async () => {
    const app = await createTestApp();

    // 10 simultaneous scenario comparisons / simulations
    const parallelCalls = Array.from({ length: 10 }, () =>
      app.inject({
        method: 'GET',
        url: '/api/scenarios/compare?baseId=scen-qro-base&candidateId=scen-qro-fast',
      }),
    );
    const results = await Promise.all(parallelCalls);
    for (const r of results) {
      expect(r.statusCode).toBe(200);
      expect(r.json().daysDelta).toBeLessThan(0);
    }

    // Async simulation queue job
    const enqueueRes = await app.inject({
      method: 'POST',
      url: '/api/scenarios/scen-qro-base/simulate-async',
    });
    expect(enqueueRes.statusCode).toBe(202);
    const { id: jobId } = enqueueRes.json();

    await new Promise((resolve) => setTimeout(resolve, 30));
    const pollRes = await app.inject({
      method: 'GET',
      url: `/api/simulations/jobs/${jobId}`,
    });
    expect(pollRes.statusCode).toBe(200);
    expect(pollRes.json().status).toBe('completed');
    expect(pollRes.json().result.costs.totalMxn).toBeGreaterThan(0);
  });

  it('duplicates a scenario and allows independent comparison', async () => {
    const app = await createTestApp();
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/scenarios/scen-qro-base/duplicate',
      payload: { newName: 'Copia Personalizada' },
    });
    expect(dupRes.statusCode).toBe(201);
    const created = dupRes.json();
    expect(created.scenario.name).toBe('Copia Personalizada');
    expect(created.simulation.costs.totalMxn).toBeGreaterThan(0);
  });
});
