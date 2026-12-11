export interface GeoPoint {
  lng: number;
  lat: number;
}

export type DimensionFieldType = 'number' | 'enum' | 'boolean';

export interface DimensionOption {
  value: string;
  label: string;
}

export interface DimensionFieldDefinition {
  key: string;
  label: string;
  type: DimensionFieldType;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  defaultValue: number | string | boolean;
  options?: DimensionOption[];
}

/**
 * Sector-agnostic project vertical definition (e.g., "road", future "telecom_tower", "mining_pit").
 */
export interface ProjectType {
  id: string;
  code: string;
  name: string;
  description: string;
  currency: 'MXN' | 'USD';
  primaryUnit: string;
  dimensionSchema: DimensionFieldDefinition[];
}

/**
 * Ordered phase belonging to a ProjectType (e.g., Clearing -> Earthworks -> Paving -> Signaling).
 */
export interface WorkPhase {
  id: string;
  projectTypeId: string;
  code: string;
  name: string;
  description: string;
  sequenceOrder: number;
  dependsOnPhaseCodes: string[];
  /**
   * 0 = strictly sequential (starts when dependency finishes).
   * 0.35 = can start once 65% of the dependency phase is complete (fast-tracking).
   */
  overlapFactor: number;
  workUnit: string;
  color: string;
}
