import type {
  CatalogBundle,
  Project,
  Scenario,
  ScenarioComparison,
  Segment,
  SimulationResult,
} from '@obrasim/core';

const API_BASE = '/api';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({ message: res.statusText }));
    const err = new Error(payload.message || `HTTP ${res.status}`) as Error & {
      status?: number;
      code?: string;
      currentVersion?: number;
    };
    err.status = res.status;
    err.code = payload.error;
    err.currentVersion = payload.currentVersion;
    throw err;
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export const apiClient = {
  getHealth: () => request<{ status: string; storage: 'postgres' | 'memory' }>('/health'),
  getCatalog: (code = 'road') => request<CatalogBundle>(`/catalog/${code}`),
  listProjects: () => request<{ projects: Project[] }>('/projects'),
  createProject: (body: {
    projectTypeId: string;
    name: string;
    description: string;
    locationLabel: string;
    initialSegments: Segment[];
  }) =>
    request<Project>('/projects', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateScenario: (
    scenarioId: string,
    body: { expectedVersion: number; name?: string; description?: string; segments: Segment[] },
  ) =>
    request<{ scenario: Scenario; simulation: SimulationResult }>(`/scenarios/${scenarioId}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  duplicateScenario: (scenarioId: string, body: { newName: string; newDescription?: string }) =>
    request<{ scenario: Scenario; simulation: SimulationResult }>(
      `/scenarios/${scenarioId}/duplicate`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ),
  deleteScenario: (scenarioId: string) =>
    request<void>(`/scenarios/${scenarioId}`, { method: 'DELETE' }),
  compareScenarios: (baseId: string, candidateId: string) =>
    request<ScenarioComparison>(
      `/scenarios/compare?baseId=${encodeURIComponent(baseId)}&candidateId=${encodeURIComponent(candidateId)}`,
    ),
};
