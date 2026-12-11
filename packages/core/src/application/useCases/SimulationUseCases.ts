import type { Project, Scenario, Segment } from '../../domain/entities/project.js';
import {
  SimulationEngine,
  type ScenarioComparison,
  type SimulationResult,
} from '../../domain/services/SimulationEngine.js';
import {
  NotFoundError,
  type CatalogBundle,
  type CatalogRepository,
  type CreateProjectInput,
  type DuplicateScenarioInput,
  type ProjectRepository,
  type SimulationJob,
  type SimulationJobQueue,
  type UpdateScenarioInput,
} from '../ports/repositories.js';

export class SimulationUseCases {
  constructor(
    private readonly catalogRepo: CatalogRepository,
    private readonly projectRepo: ProjectRepository,
    private readonly engine: SimulationEngine = new SimulationEngine(),
    private readonly jobQueue?: SimulationJobQueue,
  ) {}

  public async getCatalog(projectTypeCode = 'road'): Promise<CatalogBundle> {
    const bundle = await this.catalogRepo.getCatalogByProjectTypeCode(projectTypeCode);
    if (!bundle) {
      throw new NotFoundError(`Tipo de proyecto "${projectTypeCode}" no encontrado.`);
    }
    return bundle;
  }

  public async listProjects(): Promise<Project[]> {
    return this.projectRepo.listProjects();
  }

  public async getProject(projectId: string): Promise<Project> {
    const project = await this.projectRepo.getProjectById(projectId);
    if (!project) {
      throw new NotFoundError(`Proyecto "${projectId}" no encontrado.`);
    }
    return project;
  }

  public async createProject(input: CreateProjectInput): Promise<Project> {
    return this.projectRepo.createProject(input);
  }

  public async updateScenario(input: UpdateScenarioInput): Promise<{
    scenario: Scenario;
    simulation: SimulationResult;
  }> {
    const updated = await this.projectRepo.updateScenario(input);
    const loaded = await this.projectRepo.getScenarioById(updated.id);
    if (!loaded) {
      throw new NotFoundError(`Escenario "${updated.id}" no encontrado tras actualizar.`);
    }
    const catalog = await this.catalogRepo.getCatalogByProjectTypeId(loaded.project.projectTypeId);
    if (!catalog) {
      throw new NotFoundError(`Catálogo para tipo "${loaded.project.projectTypeId}" no encontrado.`);
    }

    const simulation = this.engine.evaluate({
      projectType: catalog.projectType,
      phases: catalog.phases,
      resources: catalog.resources,
      scenario: updated,
    });

    await this.projectRepo.saveSimulationSnapshot(updated.id, updated.version, simulation);
    return { scenario: updated, simulation };
  }

  public async duplicateScenario(input: DuplicateScenarioInput): Promise<{
    scenario: Scenario;
    simulation: SimulationResult;
  }> {
    const duplicated = await this.projectRepo.duplicateScenario(input);
    const simulation = await this.simulateScenario(duplicated.id);
    return { scenario: duplicated, simulation };
  }

  public async deleteScenario(scenarioId: string): Promise<void> {
    await this.projectRepo.deleteScenario(scenarioId);
  }

  public async simulateScenario(scenarioId: string): Promise<SimulationResult> {
    const loaded = await this.projectRepo.getScenarioById(scenarioId);
    if (!loaded) {
      throw new NotFoundError(`Escenario "${scenarioId}" no encontrado.`);
    }
    const catalog = await this.catalogRepo.getCatalogByProjectTypeId(loaded.project.projectTypeId);
    if (!catalog) {
      throw new NotFoundError(`Catálogo para tipo "${loaded.project.projectTypeId}" no encontrado.`);
    }

    const result = this.engine.evaluate({
      projectType: catalog.projectType,
      phases: catalog.phases,
      resources: catalog.resources,
      scenario: loaded.scenario,
    });

    await this.projectRepo.saveSimulationSnapshot(loaded.scenario.id, loaded.scenario.version, result);
    return result;
  }

  /**
   * Stateless ad-hoc evaluation (for rapid preview without persisting to database).
   */
  public async evaluateTransient(
    projectTypeCode: string,
    scenario: { id: string; name: string; version: number; segments: Segment[] },
  ): Promise<SimulationResult> {
    const catalog = await this.getCatalog(projectTypeCode);
    return this.engine.evaluate({
      projectType: catalog.projectType,
      phases: catalog.phases,
      resources: catalog.resources,
      scenario: {
        id: scenario.id,
        projectId: 'transient',
        name: scenario.name,
        description: '',
        version: scenario.version,
        isBaseline: false,
        segments: scenario.segments,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    });
  }

  public async enqueueAsyncSimulation(scenarioId: string): Promise<SimulationJob> {
    if (!this.jobQueue) {
      throw new Error('SimulationJobQueue no configurada en el entorno actual.');
    }
    return this.jobQueue.enqueue(scenarioId, () => this.simulateScenario(scenarioId));
  }

  public async getAsyncSimulationJob(jobId: string): Promise<SimulationJob> {
    if (!this.jobQueue) {
      throw new Error('SimulationJobQueue no configurada en el entorno actual.');
    }
    const job = await this.jobQueue.getJob(jobId);
    if (!job) {
      throw new NotFoundError(`Trabajo de simulación "${jobId}" no encontrado.`);
    }
    return job;
  }

  public async compareScenarios(
    baseScenarioId: string,
    candidateScenarioId: string,
  ): Promise<ScenarioComparison> {
    const [base, candidate] = await Promise.all([
      this.simulateScenario(baseScenarioId),
      this.simulateScenario(candidateScenarioId),
    ]);
    return this.engine.compare(base, candidate);
  }
}
