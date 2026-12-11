import type { ProjectType, WorkPhase } from '../entities/projectType.js';
import type { Resource } from '../entities/resource.js';
import type { Segment, Scenario } from '../entities/project.js';

export interface MaterialRequirement {
  resourceCode: string;
  quantity: number;
  unit: string;
  formulaDescription: string;
}

export interface PhaseVolumeResult {
  phaseCode: string;
  workVolume: number;
  workUnit: string;
  isActive: boolean;
  autoMaterials: MaterialRequirement[];
  conditionKey: string;
}

export type AlertSeverity = 'error' | 'warning' | 'info';

export interface AlertSuggestedAction {
  label: string;
  type: 'ADD_RESOURCE' | 'REMOVE_RESOURCE';
  segmentId: string;
  phaseCode: string;
  resourceCode: string;
  quantity: number;
}

export interface SimulationAlert {
  id: string;
  code: string;
  severity: AlertSeverity;
  segmentId?: string;
  segmentName?: string;
  phaseCode?: string;
  title: string;
  message: string;
  suggestedAction?: AlertSuggestedAction;
}

export interface CoherenceCheckContext {
  projectType: ProjectType;
  phases: WorkPhase[];
  resourcesById: Map<string, Resource>;
  resourcesByCode: Map<string, Resource>;
  scenario: Scenario;
  segmentVolumes: Map<string, Map<string, PhaseVolumeResult>>;
  phaseDurationsBySegment: Map<string, Map<string, number>>;
  totalDurationDays: number;
  phaseGlobalDurations: Map<string, number>;
}

/**
 * Strategy interface implemented per ProjectType vertical (e.g., 'road', future 'telecom_tower', 'mining_pit').
 * Keeps SimulationEngine 100% sector-agnostic.
 */
export interface SectorRuleProvider {
  readonly projectTypeCode: string;
  computePhaseVolumes(segment: Segment, phases: WorkPhase[]): PhaseVolumeResult[];
  evaluateCoherenceRules(context: CoherenceCheckContext): SimulationAlert[];
  getPrimaryDimensionQuantity(segment: Segment): number;
}
