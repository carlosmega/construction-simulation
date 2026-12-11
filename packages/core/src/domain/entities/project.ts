import type { GeoPoint } from './projectType.js';

export type DimensionValues = Record<string, number | string | boolean>;

export interface ResourceAllocation {
  id: string;
  segmentId: string;
  phaseCode: string;
  resourceId: string;
  quantity: number;
  /** Optional user override for unit cost in MXN */
  customUnitCostMxn?: number;
}

/**
 * A spatial/logical subdivision of a project scenario.
 * For roads, each segment is a contiguous section between km markers with its own terrain/surface/lanes.
 */
export interface Segment {
  id: string;
  name: string;
  orderIndex: number;
  geometry: GeoPoint[];
  dimensions: DimensionValues;
  allocations: ResourceAllocation[];
}

export interface Scenario {
  id: string;
  projectId: string;
  name: string;
  description: string;
  /** Optimistic locking version incremented on every persisted mutation */
  version: number;
  isBaseline: boolean;
  segments: Segment[];
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  id: string;
  projectTypeId: string;
  name: string;
  description: string;
  locationLabel: string;
  scenarios: Scenario[];
  createdAt: string;
  updatedAt: string;
}
