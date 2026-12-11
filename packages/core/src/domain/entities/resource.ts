export type ResourceCategory = 'machinery' | 'material' | 'labor';

export type CostUnit = 'hour' | 'day' | 'm3' | 'ton' | 'liter' | 'unit' | 'm' | 'km';

export type ProductivityUnit = 'ha/day' | 'm3/day' | 'm2/day' | 'km/day' | 'unit/day';

/**
 * Polymorphic, sector-agnostic construction resource (machinery, material, or labor crew).
 */
export interface Resource {
  id: string;
  projectTypeId: string;
  code: string;
  name: string;
  shortName: string;
  category: ResourceCategory;
  icon: string;
  description: string;
  applicablePhaseCodes: string[];
  unitCostMxn: number;
  costUnit: CostUnit;
  /** Applicable to machinery: fuel consumption in liters/hour */
  fuelLitersPerHour?: number;
  /** Reference diesel/fuel cost in MXN/liter */
  fuelCostPerLiterMxn?: number;
  /** Standard operational hours per workday (default 8) */
  hoursPerWorkday?: number;
  /** Productivity contribution in the phase's workUnit per workday */
  productivityByPhase?: Record<string, number>;
  productivityUnit?: ProductivityUnit;
  /** Performance multiplier by terrain or site condition (e.g., flat=1, rolling=0.78, mountainous=0.52) */
  conditionMultipliers?: Record<string, number>;
  /** Whether this resource can execute phase work independently (driver of duration) */
  isPrimaryProducer?: boolean;
  /** Extensible vertical-specific attributes */
  attributes?: Record<string, unknown>;
}
