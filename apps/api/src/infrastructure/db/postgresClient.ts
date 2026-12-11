import { Pool } from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import {
  createDefaultRoadProject,
  ROAD_PROJECT_TYPE,
  ROAD_RESOURCES_MXN,
  ROAD_WORK_PHASES,
} from '@obrasim/core';
import * as schema from './schema.js';

export type AppDb = NodePgDatabase<typeof schema>;

export interface DbConnection {
  pool: Pool;
  db: AppDb;
}

export function createPostgresConnection(connectionString: string): DbConnection {
  const pool = new Pool({
    connectionString,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  const db = drizzle(pool, { schema });
  return { pool, db };
}

/**
 * Ensures tables exist idempotently and seeds the Mexican road catalog & sample corridor if empty.
 */
export async function bootstrapPostgresSchemaAndSeed(pool: Pool, db: AppDb): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS project_types (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'MXN',
      primary_unit TEXT NOT NULL,
      dimension_schema JSONB NOT NULL
    );

    CREATE TABLE IF NOT EXISTS work_phases (
      id TEXT PRIMARY KEY,
      project_type_id TEXT NOT NULL REFERENCES project_types(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      sequence_order INTEGER NOT NULL,
      depends_on_phase_codes JSONB NOT NULL,
      overlap_factor DOUBLE PRECISION NOT NULL DEFAULT 0,
      work_unit TEXT NOT NULL,
      color TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS resources (
      id TEXT PRIMARY KEY,
      project_type_id TEXT NOT NULL REFERENCES project_types(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      short_name TEXT NOT NULL,
      category TEXT NOT NULL,
      icon TEXT NOT NULL,
      description TEXT NOT NULL,
      applicable_phase_codes JSONB NOT NULL,
      unit_cost_mxn DOUBLE PRECISION NOT NULL,
      cost_unit TEXT NOT NULL,
      fuel_liters_per_hour DOUBLE PRECISION,
      fuel_cost_per_liter_mxn DOUBLE PRECISION,
      hours_per_workday DOUBLE PRECISION,
      productivity_by_phase JSONB,
      productivity_unit TEXT,
      condition_multipliers JSONB,
      is_primary_producer BOOLEAN DEFAULT FALSE,
      attributes JSONB
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      project_type_id TEXT NOT NULL REFERENCES project_types(id),
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      location_label TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS scenarios (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      is_baseline BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS segments (
      id TEXT PRIMARY KEY,
      scenario_id TEXT NOT NULL REFERENCES scenarios(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      order_index INTEGER NOT NULL,
      geometry JSONB NOT NULL,
      dimensions JSONB NOT NULL
    );

    CREATE TABLE IF NOT EXISTS resource_allocations (
      id TEXT PRIMARY KEY,
      segment_id TEXT NOT NULL REFERENCES segments(id) ON DELETE CASCADE,
      phase_code TEXT NOT NULL,
      resource_id TEXT NOT NULL REFERENCES resources(id),
      quantity DOUBLE PRECISION NOT NULL,
      custom_unit_cost_mxn DOUBLE PRECISION
    );

    CREATE TABLE IF NOT EXISTS simulation_snapshots (
      id TEXT PRIMARY KEY,
      scenario_id TEXT NOT NULL REFERENCES scenarios(id) ON DELETE CASCADE,
      scenario_version INTEGER NOT NULL,
      result_json JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_scenarios_project_id ON scenarios(project_id);
    CREATE INDEX IF NOT EXISTS idx_segments_scenario_id ON segments(scenario_id);
    CREATE INDEX IF NOT EXISTS idx_allocations_segment_id ON resource_allocations(segment_id);
  `);

  // Seed ProjectType (Road)
  await db
    .insert(schema.projectTypes)
    .values({
      id: ROAD_PROJECT_TYPE.id,
      code: ROAD_PROJECT_TYPE.code,
      name: ROAD_PROJECT_TYPE.name,
      description: ROAD_PROJECT_TYPE.description,
      currency: ROAD_PROJECT_TYPE.currency,
      primaryUnit: ROAD_PROJECT_TYPE.primaryUnit,
      dimensionSchema: ROAD_PROJECT_TYPE.dimensionSchema,
    })
    .onConflictDoNothing();

  // Seed WorkPhases
  for (const phase of ROAD_WORK_PHASES) {
    await db
      .insert(schema.workPhases)
      .values({
        id: phase.id,
        projectTypeId: phase.projectTypeId,
        code: phase.code,
        name: phase.name,
        description: phase.description,
        sequenceOrder: phase.sequenceOrder,
        dependsOnPhaseCodes: phase.dependsOnPhaseCodes,
        overlapFactor: phase.overlapFactor,
        workUnit: phase.workUnit,
        color: phase.color,
      })
      .onConflictDoNothing();
  }

  // Seed Resources (MXN)
  for (const res of ROAD_RESOURCES_MXN) {
    await db
      .insert(schema.resources)
      .values({
        id: res.id,
        projectTypeId: res.projectTypeId,
        code: res.code,
        name: res.name,
        shortName: res.shortName,
        category: res.category,
        icon: res.icon,
        description: res.description,
        applicablePhaseCodes: res.applicablePhaseCodes,
        unitCostMxn: res.unitCostMxn,
        costUnit: res.costUnit,
        fuelLitersPerHour: res.fuelLitersPerHour ?? null,
        fuelCostPerLiterMxn: res.fuelCostPerLiterMxn ?? null,
        hoursPerWorkday: res.hoursPerWorkday ?? null,
        productivityByPhase: res.productivityByPhase ?? null,
        productivityUnit: res.productivityUnit ?? null,
        conditionMultipliers: res.conditionMultipliers ?? null,
        isPrimaryProducer: res.isPrimaryProducer ?? false,
        attributes: res.attributes ?? null,
      })
      .onConflictDoNothing();
  }

  // Seed default project if no projects exist
  const existingProjects = await db.select({ id: schema.projects.id }).from(schema.projects).limit(1);
  if (existingProjects.length === 0) {
    const defaultProj = createDefaultRoadProject();
    await db.transaction(async (tx) => {
      await tx.insert(schema.projects).values({
        id: defaultProj.id,
        projectTypeId: defaultProj.projectTypeId,
        name: defaultProj.name,
        description: defaultProj.description,
        locationLabel: defaultProj.locationLabel,
      });

      for (const scen of defaultProj.scenarios) {
        await tx.insert(schema.scenarios).values({
          id: scen.id,
          projectId: defaultProj.id,
          name: scen.name,
          description: scen.description,
          version: scen.version,
          isBaseline: scen.isBaseline,
        });

        for (const seg of scen.segments) {
          const segId = `${scen.id}-${seg.id}`;
          await tx.insert(schema.segments).values({
            id: segId,
            scenarioId: scen.id,
            name: seg.name,
            orderIndex: seg.orderIndex,
            geometry: seg.geometry,
            dimensions: seg.dimensions,
          });

          if (seg.allocations.length > 0) {
            await tx.insert(schema.resourceAllocations).values(
              seg.allocations.map((a) => ({
                id: `${scen.id}-${a.id}`,
                segmentId: segId,
                phaseCode: a.phaseCode,
                resourceId: a.resourceId,
                quantity: a.quantity,
                customUnitCostMxn: a.customUnitCostMxn ?? null,
              })),
            );
          }
        }
      }
    });
  }
}
