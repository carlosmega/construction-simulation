import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { z, ZodError } from 'zod';
import { NotFoundError, OptimisticLockError, type SimulationUseCases } from '@obrasim/core';

const geoPointSchema = z.object({
  lng: z.number().min(-180).max(180),
  lat: z.number().min(-90).max(90),
});

const allocationSchema = z.object({
  id: z.string().min(1),
  segmentId: z.string().min(1),
  phaseCode: z.string().min(1),
  resourceId: z.string().min(1),
  quantity: z.number().min(0),
  customUnitCostMxn: z.number().positive().optional(),
});

const segmentSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  orderIndex: z.number().int().min(0),
  geometry: z.array(geoPointSchema).min(1),
  dimensions: z.record(z.union([z.number(), z.string(), z.boolean()])),
  allocations: z.array(allocationSchema),
});

const createProjectSchema = z.object({
  projectTypeId: z.string().min(1),
  name: z.string().min(1).max(160),
  description: z.string().max(1000).default(''),
  locationLabel: z.string().max(160).default('México'),
  initialSegments: z.array(segmentSchema).min(1),
});

const updateScenarioSchema = z.object({
  expectedVersion: z.number().int().min(1),
  name: z.string().min(1).max(160).optional(),
  description: z.string().max(1000).optional(),
  segments: z.array(segmentSchema),
});

const duplicateScenarioSchema = z.object({
  newName: z.string().min(1).max(160),
  newDescription: z.string().max(1000).optional(),
});

const evaluateTransientSchema = z.object({
  projectTypeCode: z.string().default('road'),
  scenario: z.object({
    id: z.string().default('transient'),
    name: z.string().default('Vista Previa'),
    version: z.number().int().default(1),
    segments: z.array(segmentSchema),
  }),
});

export interface ServerDeps {
  useCases: SimulationUseCases;
  storageMode: 'postgres' | 'memory';
}

export async function buildServer(deps: ServerDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
  });

  await app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  });

  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        message: 'Datos de entrada inválidos.',
        details: error.flatten(),
      });
    }
    if (error instanceof NotFoundError) {
      return reply.status(404).send({
        error: 'NOT_FOUND',
        message: error.message,
      });
    }
    if (error instanceof OptimisticLockError) {
      return reply.status(409).send({
        error: 'OPTIMISTIC_LOCK_CONFLICT',
        message: error.message,
        currentVersion: error.currentVersion,
      });
    }
    app.log.error(error);
    return reply.status(500).send({
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Error interno al procesar la simulación.',
    });
  });

  // Health & status
  app.get('/api/health', async () => ({
    status: 'ok',
    storage: deps.storageMode,
    timestamp: new Date().toISOString(),
  }));

  // Sector-agnostic catalog (phases, resources, dimensionSchema)
  app.get<{ Params: { projectTypeCode: string } }>(
    '/api/catalog/:projectTypeCode',
    async (req) => {
      return deps.useCases.getCatalog(req.params.projectTypeCode || 'road');
    },
  );

  // Projects CRUD
  app.get('/api/projects', async () => {
    const items = await deps.useCases.listProjects();
    return { projects: items };
  });

  app.get<{ Params: { projectId: string } }>('/api/projects/:projectId', async (req) => {
    return deps.useCases.getProject(req.params.projectId);
  });

  app.post('/api/projects', async (req, reply) => {
    const body = createProjectSchema.parse(req.body);
    const created = await deps.useCases.createProject(body);
    return reply.status(201).send(created);
  });

  // Scenarios: update (with optimistic locking), duplicate, delete, compare
  app.get<{ Querystring: { baseId?: string; candidateId?: string } }>(
    '/api/scenarios/compare',
    async (req, reply) => {
      const { baseId, candidateId } = req.query;
      if (!baseId || !candidateId) {
        return reply.status(400).send({
          error: 'VALIDATION_ERROR',
          message: 'Se requieren los parámetros query baseId y candidateId.',
        });
      }
      return deps.useCases.compareScenarios(baseId, candidateId);
    },
  );

  app.put<{ Params: { scenarioId: string } }>('/api/scenarios/:scenarioId', async (req) => {
    const body = updateScenarioSchema.parse(req.body);
    return deps.useCases.updateScenario({
      scenarioId: req.params.scenarioId,
      ...body,
    });
  });

  app.post<{ Params: { scenarioId: string } }>(
    '/api/scenarios/:scenarioId/duplicate',
    async (req, reply) => {
      const body = duplicateScenarioSchema.parse(req.body);
      const duplicated = await deps.useCases.duplicateScenario({
        sourceScenarioId: req.params.scenarioId,
        ...body,
      });
      return reply.status(201).send(duplicated);
    },
  );

  app.delete<{ Params: { scenarioId: string } }>(
    '/api/scenarios/:scenarioId',
    async (req, reply) => {
      await deps.useCases.deleteScenario(req.params.scenarioId);
      return reply.status(204).send();
    },
  );

  // Simulations: synchronous, transient, and async queued execution
  app.post<{ Params: { scenarioId: string } }>(
    '/api/scenarios/:scenarioId/simulate',
    async (req) => {
      return deps.useCases.simulateScenario(req.params.scenarioId);
    },
  );

  app.post<{ Params: { scenarioId: string } }>(
    '/api/scenarios/:scenarioId/simulate-async',
    async (req, reply) => {
      const job = await deps.useCases.enqueueAsyncSimulation(req.params.scenarioId);
      return reply.status(202).send(job);
    },
  );

  app.get<{ Params: { jobId: string } }>('/api/simulations/jobs/:jobId', async (req) => {
    return deps.useCases.getAsyncSimulationJob(req.params.jobId);
  });

  app.post('/api/simulations/evaluate', async (req) => {
    const body = evaluateTransientSchema.parse(req.body);
    return deps.useCases.evaluateTransient(body.projectTypeCode, body.scenario);
  });

  return app;
}
