import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type {
  DimensionFieldDefinition,
  DimensionValues,
  GeoPoint,
  SimulationResult,
} from '@obrasim/core';

export const projectTypes = pgTable('project_types', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  currency: text('currency').notNull().default('MXN'),
  primaryUnit: text('primary_unit').notNull(),
  dimensionSchema: jsonb('dimension_schema').$type<DimensionFieldDefinition[]>().notNull(),
});

export const workPhases = pgTable('work_phases', {
  id: text('id').primaryKey(),
  projectTypeId: text('project_type_id')
    .notNull()
    .references(() => projectTypes.id, { onDelete: 'cascade' }),
  code: text('code').notNull(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  sequenceOrder: integer('sequence_order').notNull(),
  dependsOnPhaseCodes: jsonb('depends_on_phase_codes').$type<string[]>().notNull(),
  overlapFactor: doublePrecision('overlap_factor').notNull().default(0),
  workUnit: text('work_unit').notNull(),
  color: text('color').notNull(),
});

export const resources = pgTable('resources', {
  id: text('id').primaryKey(),
  projectTypeId: text('project_type_id')
    .notNull()
    .references(() => projectTypes.id, { onDelete: 'cascade' }),
  code: text('code').notNull(),
  name: text('name').notNull(),
  shortName: text('short_name').notNull(),
  category: text('category').notNull(),
  icon: text('icon').notNull(),
  description: text('description').notNull(),
  applicablePhaseCodes: jsonb('applicable_phase_codes').$type<string[]>().notNull(),
  unitCostMxn: doublePrecision('unit_cost_mxn').notNull(),
  costUnit: text('cost_unit').notNull(),
  fuelLitersPerHour: doublePrecision('fuel_liters_per_hour'),
  fuelCostPerLiterMxn: doublePrecision('fuel_cost_per_liter_mxn'),
  hoursPerWorkday: doublePrecision('hours_per_workday'),
  productivityByPhase: jsonb('productivity_by_phase').$type<Record<string, number>>(),
  productivityUnit: text('productivity_unit'),
  conditionMultipliers: jsonb('condition_multipliers').$type<Record<string, number>>(),
  isPrimaryProducer: boolean('is_primary_producer').default(false),
  attributes: jsonb('attributes').$type<Record<string, unknown>>(),
});

export const projects = pgTable('projects', {
  id: text('id').primaryKey(),
  projectTypeId: text('project_type_id')
    .notNull()
    .references(() => projectTypes.id),
  name: text('name').notNull(),
  description: text('description').notNull(),
  locationLabel: text('location_label').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const scenarios = pgTable('scenarios', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  version: integer('version').notNull().default(1),
  isBaseline: boolean('is_baseline').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const segments = pgTable('segments', {
  id: text('id').primaryKey(),
  scenarioId: text('scenario_id')
    .notNull()
    .references(() => scenarios.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  orderIndex: integer('order_index').notNull(),
  geometry: jsonb('geometry').$type<GeoPoint[]>().notNull(),
  dimensions: jsonb('dimensions').$type<DimensionValues>().notNull(),
});

export const resourceAllocations = pgTable('resource_allocations', {
  id: text('id').primaryKey(),
  segmentId: text('segment_id')
    .notNull()
    .references(() => segments.id, { onDelete: 'cascade' }),
  phaseCode: text('phase_code').notNull(),
  resourceId: text('resource_id')
    .notNull()
    .references(() => resources.id),
  quantity: doublePrecision('quantity').notNull(),
  customUnitCostMxn: doublePrecision('custom_unit_cost_mxn'),
});

export const simulationSnapshots = pgTable('simulation_snapshots', {
  id: text('id').primaryKey(),
  scenarioId: text('scenario_id')
    .notNull()
    .references(() => scenarios.id, { onDelete: 'cascade' }),
  scenarioVersion: integer('scenario_version').notNull(),
  resultJson: jsonb('result_json').$type<SimulationResult>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
