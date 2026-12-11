import crypto from 'node:crypto';
import {
  createDefaultRoadProject,
  NotFoundError,
  OptimisticLockError,
  ROAD_PROJECT_TYPE,
  ROAD_RESOURCES_MXN,
  ROAD_WORK_PHASES,
  type CatalogBundle,
  type CatalogRepository,
  type CreateProjectInput,
  type DuplicateScenarioInput,
  type Project,
  type ProjectRepository,
  type ProjectType,
  type Scenario,
  type SimulationResult,
  type UpdateScenarioInput,
} from '@obrasim/core';

/**
 * In-memory implementation of CatalogRepository and ProjectRepository.
 * Ideal for fast automated tests without external database dependencies.
 */
export class InMemoryCatalogRepository implements CatalogRepository {
  private readonly bundle: CatalogBundle = {
    projectType: ROAD_PROJECT_TYPE,
    phases: ROAD_WORK_PHASES,
    resources: ROAD_RESOURCES_MXN,
  };

  public async listProjectTypes(): Promise<ProjectType[]> {
    return [structuredClone(this.bundle.projectType)];
  }

  public async getCatalogByProjectTypeCode(code: string): Promise<CatalogBundle | null> {
    return code === this.bundle.projectType.code ? structuredClone(this.bundle) : null;
  }

  public async getCatalogByProjectTypeId(id: string): Promise<CatalogBundle | null> {
    return id === this.bundle.projectType.id ? structuredClone(this.bundle) : null;
  }
}

export class InMemoryProjectRepository implements ProjectRepository {
  private readonly projects = new Map<string, Project>();
  public readonly snapshots: Array<{ scenarioId: string; version: number; result: SimulationResult }> = [];

  constructor(seedDefault = true) {
    if (seedDefault) {
      const proj = createDefaultRoadProject();
      this.projects.set(proj.id, proj);
    }
  }

  public async listProjects(): Promise<Project[]> {
    return Array.from(this.projects.values()).map((p) => structuredClone(p));
  }

  public async getProjectById(projectId: string): Promise<Project | null> {
    const p = this.projects.get(projectId);
    return p ? structuredClone(p) : null;
  }

  public async getScenarioById(
    scenarioId: string,
  ): Promise<{ project: Project; scenario: Scenario } | null> {
    for (const proj of this.projects.values()) {
      const scen = proj.scenarios.find((s) => s.id === scenarioId);
      if (scen) {
        return { project: structuredClone(proj), scenario: structuredClone(scen) };
      }
    }
    return null;
  }

  public async createProject(input: CreateProjectInput): Promise<Project> {
    const now = new Date().toISOString();
    const projectId = `proj-${crypto.randomUUID().slice(0, 8)}`;
    const scenarioId = `scen-${crypto.randomUUID().slice(0, 8)}`;
    const proj: Project = {
      id: projectId,
      projectTypeId: input.projectTypeId,
      name: input.name,
      description: input.description,
      locationLabel: input.locationLabel,
      createdAt: now,
      updatedAt: now,
      scenarios: [
        {
          id: scenarioId,
          projectId,
          name: 'Escenario Base',
          description: 'Configuración inicial del proyecto',
          version: 1,
          isBaseline: true,
          segments: structuredClone(input.initialSegments),
          createdAt: now,
          updatedAt: now,
        },
      ],
    };
    this.projects.set(proj.id, proj);
    return structuredClone(proj);
  }

  public async updateScenario(input: UpdateScenarioInput): Promise<Scenario> {
    for (const proj of this.projects.values()) {
      const idx = proj.scenarios.findIndex((s) => s.id === input.scenarioId);
      if (idx === -1) continue;
      const existing = proj.scenarios[idx]!;
      if (existing.version !== input.expectedVersion) {
        throw new OptimisticLockError(input.scenarioId, input.expectedVersion, existing.version);
      }
      const updated: Scenario = {
        ...existing,
        name: input.name ?? existing.name,
        description: input.description ?? existing.description,
        version: existing.version + 1,
        segments: structuredClone(input.segments),
        updatedAt: new Date().toISOString(),
      };
      proj.scenarios[idx] = updated;
      proj.updatedAt = updated.updatedAt;
      return structuredClone(updated);
    }
    throw new NotFoundError(`Escenario "${input.scenarioId}" no encontrado.`);
  }

  public async duplicateScenario(input: DuplicateScenarioInput): Promise<Scenario> {
    for (const proj of this.projects.values()) {
      const source = proj.scenarios.find((s) => s.id === input.sourceScenarioId);
      if (!source) continue;
      const now = new Date().toISOString();
      const newId = `scen-${crypto.randomUUID().slice(0, 8)}`;
      const cloned: Scenario = {
        ...structuredClone(source),
        id: newId,
        name: input.newName,
        description: input.newDescription ?? `Clonado de ${source.name}`,
        version: 1,
        isBaseline: false,
        createdAt: now,
        updatedAt: now,
      };
      proj.scenarios.push(cloned);
      proj.updatedAt = now;
      return structuredClone(cloned);
    }
    throw new NotFoundError(`Escenario origen "${input.sourceScenarioId}" no encontrado.`);
  }

  public async deleteScenario(scenarioId: string): Promise<void> {
    for (const proj of this.projects.values()) {
      const idx = proj.scenarios.findIndex((s) => s.id === scenarioId);
      if (idx !== -1) {
        proj.scenarios.splice(idx, 1);
        return;
      }
    }
    throw new NotFoundError(`Escenario "${scenarioId}" no encontrado.`);
  }

  public async saveSimulationSnapshot(
    scenarioId: string,
    version: number,
    result: SimulationResult,
  ): Promise<void> {
    this.snapshots.push({ scenarioId, version, result });
  }
}
