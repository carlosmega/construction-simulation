import { SimulationEngine, SimulationUseCases } from '@obrasim/core';
import {
  bootstrapPostgresSchemaAndSeed,
  createPostgresConnection,
} from './infrastructure/db/postgresClient.js';
import {
  PostgresCatalogRepository,
  PostgresProjectRepository,
} from './infrastructure/repositories/PostgresRepositories.js';
import {
  InMemoryCatalogRepository,
  InMemoryProjectRepository,
} from './infrastructure/repositories/InMemoryRepositories.js';
import { BoundedAsyncSimulationQueue } from './infrastructure/queue/AsyncSimulationQueue.js';
import { buildServer } from './infrastructure/http/server.js';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '0.0.0.0';
const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgres://obrasim:obrasim_dev_password@localhost:5432/obrasim';

async function start() {
  const engine = new SimulationEngine();
  const jobQueue = new BoundedAsyncSimulationQueue(8);

  let storageMode: 'postgres' | 'memory' = 'postgres';
  let useCases: SimulationUseCases;

  try {
    const { pool, db } = createPostgresConnection(DATABASE_URL);
    await bootstrapPostgresSchemaAndSeed(pool, db);
    const catalogRepo = new PostgresCatalogRepository(db);
    const projectRepo = new PostgresProjectRepository(db);
    useCases = new SimulationUseCases(catalogRepo, projectRepo, engine, jobQueue);
    console.log('✅ Conectado a PostgreSQL 16 (Drizzle ORM) y catálogo MXN inicializado.');
  } catch (err) {
    console.warn(
      '⚠️ No se pudo conectar a PostgreSQL; iniciando en modo memoria (Clean Architecture fallback):',
      err instanceof Error ? err.message : err,
    );
    storageMode = 'memory';
    useCases = new SimulationUseCases(
      new InMemoryCatalogRepository(),
      new InMemoryProjectRepository(true),
      engine,
      jobQueue,
    );
  }

  const server = await buildServer({ useCases, storageMode });

  await server.listen({ port: PORT, host: HOST });
  console.log(`🚀 ObraSim API (Fastify) escuchando en http://localhost:${PORT} [${storageMode}]`);
}

start().catch((err) => {
  console.error('Error fatal al iniciar API:', err);
  process.exit(1);
});
