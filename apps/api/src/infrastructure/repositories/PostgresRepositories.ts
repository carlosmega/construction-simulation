import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import {
  NotFoundError,
  OptimisticLockError,
  type CatalogBundle,
  type CatalogRepository,
  type CostUnit,
  type CreateProjectInput,
  type DuplicateScenarioInput,
  type ProductivityUnit,
  type Project,
  type ProjectRepository,
  type ProjectType,
  type Resource,
  type ResourceCategory,
  type Scenario,
  type Segment,
  type SimulationResult,
  type UpdateScenarioInput,
  type WorkPhase,
} from '@obrasim/core';
import type { AppDb } from '../db/postgresClient.js';
import * as schema from '../db/schema.js';

export class PostgresCatalogRepository implements CatalogRepository {
  private readonly cache = new Map<string, { expiresAt: number; bundle: CatalogBundle }>();
  private readonly ttlMs = 30_000;

  constructor(private readonly db: AppDb) {}

  public async listProjectTypes(): Promise<ProjectType[]> {
    const rows = await this.db.select().from(schema.projectTypes);
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      currency: r.currency as 'MXN' | 'USD',
      primaryUnit: r.primaryUnit,
      dimensionSchema: r.dimensionSchema,
    }));
  }

  public async getCatalogByProjectTypeCode(code: string): Promise<CatalogBundle | null> {
    const cached = this.cache.get(`code:${code}`);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.bundle;
    }

    const ptRows = await this.db
      .select()
      .from(schema.projectTypes)
      .where(eq(schema.projectTypes.code, code))
      .limit(1);
    const pt = ptRows[0];
    if (!pt) return null;

    const bundle = await this.loadBundleForType(pt);
    this.cache.set(`code:${code}`, { expiresAt: Date.now() + this.ttlMs, bundle });
    this.cache.set(`id:${pt.id}`, { expiresAt: Date.now() + this.ttlMs, bundle });
    return bundle;
  }

  public async getCatalogByProjectTypeId(id: string): Promise<CatalogBundle | null> {
    const cached = this.cache.get(`id:${id}`);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.bundle;
    }

    const ptRows = await this.db
      .select()
      .from(schema.projectTypes)
      .where(eq(schema.projectTypes.id, id))
      .limit(1);
    const pt = ptRows[0];
    if (!pt) return null;

    const bundle = await this.loadBundleForType(pt);
    this.cache.set(`id:${id}`, { expiresAt: Date.now() + this.ttlMs, bundle });
    this.cache.set(`code:${pt.code}`, { expiresAt: Date.now() + this.ttlMs, bundle });
    return bundle;
  }

  private async loadBundleForType(
    pt: typeof schema.projectTypes.$inferSelect,
  ): Promise<CatalogBundle> {
    const [phaseRows, resRows] = await Promise.all([
      this.db
        .select()
        .from(schema.workPhases)
        .where(eq(schema.workPhases.projectTypeId, pt.id))
        .orderBy(asc(schema.workPhases.sequenceOrder)),
      this.db.select().from(schema.resources).where(eq(schema.resources.projectTypeId, pt.id)),
    ]);

    const projectType: ProjectType = {
      id: pt.id,
      code: pt.code,
      name: pt.name,
      description: pt.description,
      currency: pt.currency as 'MXN' | 'USD',
      primaryUnit: pt.primaryUnit,
      dimensionSchema: pt.dimensionSchema,
    };

    const phases: WorkPhase[] = phaseRows.map((p) => ({
      id: p.id,
      projectTypeId: p.projectTypeId,
      code: p.code,
      name: p.name,
      description: p.description,
      sequenceOrder: p.sequenceOrder,
      dependsOnPhaseCodes: p.dependsOnPhaseCodes,
      overlapFactor: p.overlapFactor,
      workUnit: p.workUnit,
      color: p.color,
    }));

    const resources: Resource[] = resRows.map((r) => ({
      id: r.id,
      projectTypeId: r.projectTypeId,
      code: r.code,
      name: r.name,
      shortName: r.shortName,
      category: r.category as ResourceCategory,
      icon: r.icon,
      description: r.description,
      applicablePhaseCodes: r.applicablePhaseCodes,
      unitCostMxn: r.unitCostMxn,
      costUnit: r.costUnit as CostUnit,
      fuelLitersPerHour: r.fuelLitersPerHour ?? undefined,
      fuelCostPerLiterMxn: r.fuelCostPerLiterMxn ?? undefined,
      hoursPerWorkday: r.hoursPerWorkday ?? undefined,
      productivityByPhase: r.productivityByPhase ?? undefined,
      productivityUnit: (r.productivityUnit as ProductivityUnit | null) ?? undefined,
      conditionMultipliers: r.conditionMultipliers ?? undefined,
      isPrimaryProducer: r.isPrimaryProducer ?? false,
      attributes: r.attributes ?? undefined,
    }));

    return { projectType, phases, resources };
  }
}

export class PostgresProjectRepository implements ProjectRepository {
  constructor(private readonly db: AppDb) {}

  public async listProjects(): Promise<Project[]> {
    const projectRows = await this.db
      .select()
      .from(schema.projects)
      .orderBy(desc(schema.projects.updatedAt));
    if (projectRows.length === 0) return [];

    const projectIds = projectRows.map((p) => p.id);
    const scenarioRows = await this.db
      .select()
      .from(schema.scenarios)
      .where(inArray(schema.scenarios.projectId, projectIds))
      .orderBy(asc(schema.scenarios.createdAt));

    const scenariosByProject = await this.hydrateScenarios(scenarioRows);

    return projectRows.map((p) => ({
      id: p.id,
      projectTypeId: p.projectTypeId,
      name: p.name,
      description: p.description,
      locationLabel: p.locationLabel,
      scenarios: scenariosByProject.get(p.id) ?? [],
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    }));
  }

  public async getProjectById(projectId: string): Promise<Project | null> {
    const projectRows = await this.db
      .select()
      .from(schema.projects)
      .where(eq(schema.projects.id, projectId))
      .limit(1);
    const p = projectRows[0];
    if (!p) return null;

    const scenarioRows = await this.db
      .select()
      .from(schema.scenarios)
      .where(eq(schema.scenarios.projectId, p.id))
      .orderBy(asc(schema.scenarios.createdAt));

    const scenariosByProject = await this.hydrateScenarios(scenarioRows);

    return {
      id: p.id,
      projectTypeId: p.projectTypeId,
      name: p.name,
      description: p.description,
      locationLabel: p.locationLabel,
      scenarios: scenariosByProject.get(p.id) ?? [],
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  public async getScenarioById(
    scenarioId: string,
  ): Promise<{ project: Project; scenario: Scenario } | null> {
    const scenRows = await this.db
      .select()
      .from(schema.scenarios)
      .where(eq(schema.scenarios.id, scenarioId))
      .limit(1);
    const scenRow = scenRows[0];
    if (!scenRow) return null;

    const project = await this.getProjectById(scenRow.projectId);
    if (!project) return null;
    const scenario = project.scenarios.find((s) => s.id === scenarioId);
    if (!scenario) return null;
    return { project, scenario };
  }

  public async createProject(input: CreateProjectInput): Promise<Project> {
    const projectId = `proj-${crypto.randomUUID().slice(0, 8)}`;
    const scenarioId = `scen-${crypto.randomUUID().slice(0, 8)}`;

    await this.db.transaction(async (tx) => {
      await tx.insert(schema.projects).values({
        id: projectId,
        projectTypeId: input.projectTypeId,
        name: input.name,
        description: input.description,
        locationLabel: input.locationLabel,
      });

      await tx.insert(schema.scenarios).values({
        id: scenarioId,
        projectId,
        name: 'Escenario Base',
        description: 'Configuración inicial del proyecto',
        version: 1,
        isBaseline: true,
      });

      await this.writeSegmentsTx(tx, scenarioId, input.initialSegments);
    });

    const created = await this.getProjectById(projectId);
    if (!created) throw new Error('Error al recuperar el proyecto creado.');
    return created;
  }

  public async updateScenario(input: UpdateScenarioInput): Promise<Scenario> {
    await this.db.transaction(async (tx) => {
      const updatedRows = await tx
        .update(schema.scenarios)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          version: input.expectedVersion + 1,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(schema.scenarios.id, input.scenarioId),
            eq(schema.scenarios.version, input.expectedVersion),
          ),
        )
        .returning();

      if (updatedRows.length === 0) {
        const existing = await tx
          .select({ version: schema.scenarios.version })
          .from(schema.scenarios)
          .where(eq(schema.scenarios.id, input.scenarioId))
          .limit(1);
        if (!existing[0]) {
          throw new NotFoundError(`Escenario "${input.scenarioId}" no encontrado.`);
        }
        throw new OptimisticLockError(input.scenarioId, input.expectedVersion, existing[0].version);
      }

      // Replace segments and allocations atomically inside the same transaction
      await tx.delete(schema.segments).where(eq(schema.segments.scenarioId, input.scenarioId));
      await this.writeSegmentsTx(tx, input.scenarioId, input.segments);
    });

    const loaded = await this.getScenarioById(input.scenarioId);
    if (!loaded) throw new NotFoundError(`Escenario "${input.scenarioId}" no encontrado.`);
    return loaded.scenario;
  }

  public async duplicateScenario(input: DuplicateScenarioInput): Promise<Scenario> {
    const source = await this.getScenarioById(input.sourceScenarioId);
    if (!source) {
      throw new NotFoundError(`Escenario origen "${input.sourceScenarioId}" no encontrado.`);
    }

    const newScenarioId = `scen-${crypto.randomUUID().slice(0, 8)}`;

    await this.db.transaction(async (tx) => {
      await tx.insert(schema.scenarios).values({
        id: newScenarioId,
        projectId: source.project.id,
        name: input.newName,
        description: input.newDescription ?? `Clonado de ${source.scenario.name}`,
        version: 1,
        isBaseline: false,
      });

      const clonedSegments: Segment[] = source.scenario.segments.map((seg, idx) => {
        const newSegId = `seg-${crypto.randomUUID().slice(0, 8)}`;
        return {
          ...seg,
          id: newSegId,
          orderIndex: idx,
          allocations: seg.allocations.map((alloc) => ({
            ...alloc,
            id: `alloc-${crypto.randomUUID().slice(0, 8)}`,
            segmentId: newSegId,
          })),
        };
      });

      await this.writeSegmentsTx(tx, newScenarioId, clonedSegments);
    });

    const created = await this.getScenarioById(newScenarioId);
    if (!created) throw new Error('Error al recuperar el escenario duplicado.');
    return created.scenario;
  }

  public async deleteScenario(scenarioId: string): Promise<void> {
    const deleted = await this.db
      .delete(schema.scenarios)
      .where(eq(schema.scenarios.id, scenarioId))
      .returning({ id: schema.scenarios.id });
    if (deleted.length === 0) {
      throw new NotFoundError(`Escenario "${scenarioId}" no encontrado.`);
    }
  }

  public async saveSimulationSnapshot(
    scenarioId: string,
    version: number,
    result: SimulationResult,
  ): Promise<void> {
    await this.db.insert(schema.simulationSnapshots).values({
      id: `snap-${crypto.randomUUID().slice(0, 10)}`,
      scenarioId,
      scenarioVersion: version,
      resultJson: result,
    });
  }

  private async writeSegmentsTx(
    tx: Parameters<Parameters<AppDb['transaction']>[0]>[0],
    scenarioId: string,
    segs: Segment[],
  ): Promise<void> {
    for (let idx = 0; idx < segs.length; idx++) {
      const seg = segs[idx]!;
      const segId = seg.id || `seg-${crypto.randomUUID().slice(0, 8)}`;
      await tx.insert(schema.segments).values({
        id: segId,
        scenarioId,
        name: seg.name,
        orderIndex: idx,
        geometry: seg.geometry,
        dimensions: seg.dimensions,
      });

      if (seg.allocations.length > 0) {
        await tx.insert(schema.resourceAllocations).values(
          seg.allocations.map((alloc) => ({
            id: alloc.id || `alloc-${crypto.randomUUID().slice(0, 8)}`,
            segmentId: segId,
            phaseCode: alloc.phaseCode,
            resourceId: alloc.resourceId,
            quantity: alloc.quantity,
            customUnitCostMxn: alloc.customUnitCostMxn ?? null,
          })),
        );
      }
    }
  }

  private async hydrateScenarios(
    scenarioRows: (typeof schema.scenarios.$inferSelect)[],
  ): Promise<Map<string, Scenario[]>> {
    const map = new Map<string, Scenario[]>();
    if (scenarioRows.length === 0) return map;

    const scenarioIds = scenarioRows.map((s) => s.id);
    const segmentRows = await this.db
      .select()
      .from(schema.segments)
      .where(inArray(schema.segments.scenarioId, scenarioIds))
      .orderBy(asc(schema.segments.orderIndex));

    const segmentIds = segmentRows.map((s) => s.id);
    const allocRows =
      segmentIds.length > 0
        ? await this.db
            .select()
            .from(schema.resourceAllocations)
            .where(inArray(schema.resourceAllocations.segmentId, segmentIds))
        : [];

    const allocsBySegment = new Map<string, Segment['allocations']>();
    for (const a of allocRows) {
      const list = allocsBySegment.get(a.segmentId) ?? [];
      list.push({
        id: a.id,
        segmentId: a.segmentId,
        phaseCode: a.phaseCode,
        resourceId: a.resourceId,
        quantity: a.quantity,
        customUnitCostMxn: a.customUnitCostMxn ?? undefined,
      });
      allocsBySegment.set(a.segmentId, list);
    }

    const segmentsByScenario = new Map<string, Segment[]>();
    for (const seg of segmentRows) {
      const list = segmentsByScenario.get(seg.scenarioId) ?? [];
      list.push({
        id: seg.id,
        name: seg.name,
        orderIndex: seg.orderIndex,
        geometry: seg.geometry,
        dimensions: seg.dimensions,
        allocations: allocsBySegment.get(seg.id) ?? [],
      });
      segmentsByScenario.set(seg.scenarioId, list);
    }

    for (const row of scenarioRows) {
      const list = map.get(row.projectId) ?? [];
      list.push({
        id: row.id,
        projectId: row.projectId,
        name: row.name,
        description: row.description,
        version: row.version,
        isBaseline: row.isBaseline,
        segments: segmentsByScenario.get(row.id) ?? [],
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      });
      map.set(row.projectId, list);
    }

    return map;
  }
}
