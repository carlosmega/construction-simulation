import type { ProjectType, WorkPhase } from '../../domain/entities/projectType.js';
import type { Resource } from '../../domain/entities/resource.js';
import type { Project, Scenario, Segment } from '../../domain/entities/project.js';
import type { SimulationResult } from '../../domain/services/SimulationEngine.js';

export class NotFoundError extends Error {
  public readonly statusCode = 404;
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class OptimisticLockError extends Error {
  public readonly statusCode = 409;
  public readonly currentVersion: number;
  constructor(scenarioId: string, expectedVersion: number, currentVersion: number) {
    super(
      `Conflicto de concurrencia en escenario ${scenarioId}: se esperaba versión ${expectedVersion}, pero la versión actual es ${currentVersion}.`,
    );
    this.name = 'OptimisticLockError';
    this.currentVersion = currentVersion;
  }
}

export interface CatalogBundle {
  projectType: ProjectType;
  phases: WorkPhase[];
  resources: Resource[];
}

export interface CatalogRepository {
  listProjectTypes(): Promise<ProjectType[]>;
  getCatalogByProjectTypeCode(code: string): Promise<CatalogBundle | null>;
  getCatalogByProjectTypeId(id: string): Promise<CatalogBundle | null>;
}

export interface CreateProjectInput {
  projectTypeId: string;
  name: string;
  description: string;
  locationLabel: string;
  initialSegments: Segment[];
}

export interface UpdateScenarioInput {
  scenarioId: string;
  expectedVersion: number;
  name?: string;
  description?: string;
  segments: Segment[];
}

export interface DuplicateScenarioInput {
  sourceScenarioId: string;
  newName: string;
  newDescription?: string;
}

export interface ProjectRepository {
  listProjects(): Promise<Project[]>;
  getProjectById(projectId: string): Promise<Project | null>;
  getScenarioById(scenarioId: string): Promise<{ project: Project; scenario: Scenario } | null>;
  createProject(input: CreateProjectInput): Promise<Project>;
  updateScenario(input: UpdateScenarioInput): Promise<Scenario>;
  duplicateScenario(input: DuplicateScenarioInput): Promise<Scenario>;
  deleteScenario(scenarioId: string): Promise<void>;
  saveSimulationSnapshot(scenarioId: string, version: number, result: SimulationResult): Promise<void>;
}

export type SimulationJobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface SimulationJob {
  id: string;
  scenarioId: string;
  status: SimulationJobStatus;
  result?: SimulationResult;
  error?: string;
  createdAt: string;
  completedAt?: string;
}

export interface SimulationJobQueue {
  enqueue(scenarioId: string, task: () => Promise<SimulationResult>): Promise<SimulationJob>;
  getJob(jobId: string): Promise<SimulationJob | null>;
}
