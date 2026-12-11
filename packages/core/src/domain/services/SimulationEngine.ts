import type { ProjectType, WorkPhase } from '../entities/projectType.js';
import type { Resource } from '../entities/resource.js';
import type { Scenario } from '../entities/project.js';
import type { PhaseVolumeResult, SimulationAlert } from '../rules/ruleTypes.js';
import { SectorRuleRegistry } from '../rules/ruleRegistry.js';

export interface CostBreakdown {
  machineryMxn: number;
  fuelMxn: number;
  materialsMxn: number;
  laborMxn: number;
  totalMxn: number;
}

export interface MaterialEstimateLine {
  resourceId: string;
  resourceCode: string;
  name: string;
  quantity: number;
  unit: string;
  unitCostMxn: number;
  totalCostMxn: number;
  isAutoCalculated: boolean;
  formulaDescription: string;
}

export interface PhaseSimulationResult {
  phaseCode: string;
  phaseName: string;
  color: string;
  workVolume: number;
  workUnit: string;
  isActive: boolean;
  hasPrimaryProducer: boolean;
  effectiveDailyOutput: number;
  durationDays: number;
  startDay: number;
  endDay: number;
  costs: CostBreakdown;
  materials: MaterialEstimateLine[];
  assignedMachineryCount: number;
  assignedLaborCount: number;
}

export interface SegmentSimulationResult {
  segmentId: string;
  segmentName: string;
  primaryQuantity: number;
  primaryUnit: string;
  costs: CostBreakdown;
  costPerPrimaryUnitMxn: number;
  durationDays: number;
  phases: PhaseSimulationResult[];
}

export interface GlobalPhaseSchedule {
  phaseCode: string;
  phaseName: string;
  color: string;
  startDay: number;
  endDay: number;
  durationDays: number;
  totalCostMxn: number;
  workVolume: number;
  workUnit: string;
}

export interface SimulationResult {
  scenarioId: string;
  scenarioName: string;
  scenarioVersion: number;
  projectTypeCode: string;
  currency: 'MXN' | 'USD';
  totalPrimaryQuantity: number;
  primaryUnit: string;
  costs: CostBreakdown;
  costPerPrimaryUnitMxn: number;
  totalDurationDays: number;
  estimatedMonths: number;
  segments: SegmentSimulationResult[];
  phaseTimeline: GlobalPhaseSchedule[];
  alerts: SimulationAlert[];
  computedAt: string;
}

export interface SimulationInput {
  projectType: ProjectType;
  phases: WorkPhase[];
  resources: Resource[];
  scenario: Scenario;
}

export interface CategoryDelta {
  baseMxn: number;
  candidateMxn: number;
  deltaMxn: number;
  deltaPct: number;
}

export interface PhaseComparisonDelta {
  phaseCode: string;
  phaseName: string;
  color: string;
  baseCostMxn: number;
  candidateCostMxn: number;
  costDeltaMxn: number;
  baseDays: number;
  candidateDays: number;
  daysDelta: number;
}

export interface ScenarioComparison {
  base: SimulationResult;
  candidate: SimulationResult;
  costDeltaMxn: number;
  costDeltaPct: number;
  daysDelta: number;
  daysDeltaPct: number;
  costPerUnitDeltaMxn: number;
  categoryDeltas: {
    machinery: CategoryDelta;
    fuel: CategoryDelta;
    materials: CategoryDelta;
    labor: CategoryDelta;
  };
  phaseDeltas: PhaseComparisonDelta[];
  summaryVerdict: string;
}

function emptyCosts(): CostBreakdown {
  return {
    machineryMxn: 0,
    fuelMxn: 0,
    materialsMxn: 0,
    laborMxn: 0,
    totalMxn: 0,
  };
}

function addCosts(a: CostBreakdown, b: CostBreakdown): CostBreakdown {
  const machineryMxn = Math.round(a.machineryMxn + b.machineryMxn);
  const fuelMxn = Math.round(a.fuelMxn + b.fuelMxn);
  const materialsMxn = Math.round(a.materialsMxn + b.materialsMxn);
  const laborMxn = Math.round(a.laborMxn + b.laborMxn);
  return {
    machineryMxn,
    fuelMxn,
    materialsMxn,
    laborMxn,
    totalMxn: machineryMxn + fuelMxn + materialsMxn + laborMxn,
  };
}

/**
 * Diminishing returns curve when crowding too many units of the same equipment in a single work front.
 * Keeps fleet scaling realistic: 1-2 units = 100%, 3-4 units = ~94%, 5+ units gradually taper.
 */
function fleetEfficiencyFactor(quantity: number): number {
  if (quantity <= 2) return 1.0;
  if (quantity <= 4) return 0.94;
  if (quantity <= 8) return 0.87;
  return 0.8;
}

function pctDelta(base: number, candidate: number): number {
  if (base === 0) return candidate === 0 ? 0 : 100;
  return Number((((candidate - base) / base) * 100).toFixed(1));
}

/**
 * Stateless, deterministic, framework-agnostic Pricing & Scheduling Simulation Engine.
 */
export class SimulationEngine {
  private readonly ruleRegistry: SectorRuleRegistry;

  constructor(ruleRegistry = new SectorRuleRegistry()) {
    this.ruleRegistry = ruleRegistry;
  }

  public evaluate(input: SimulationInput): SimulationResult {
    const { projectType, phases, resources, scenario } = input;
    const ruleProvider = this.ruleRegistry.get(projectType.code);

    const orderedPhases = [...phases].sort((a, b) => a.sequenceOrder - b.sequenceOrder);
    const resourcesById = new Map<string, Resource>(resources.map((r) => [r.id, r]));
    const resourcesByCode = new Map<string, Resource>(resources.map((r) => [r.code, r]));

    const segmentVolumesMap = new Map<string, Map<string, PhaseVolumeResult>>();
    const phaseDurationsBySegment = new Map<string, Map<string, number>>();

    const segmentResults: SegmentSimulationResult[] = [];
    let totalCosts = emptyCosts();
    let totalPrimaryQuantity = 0;

    // Global phase accumulators
    const globalPhaseStart = new Map<string, number>();
    const globalPhaseEnd = new Map<string, number>();
    const globalPhaseCost = new Map<string, number>();
    const globalPhaseVolume = new Map<string, number>();

    for (const segment of scenario.segments) {
      const primaryQty = ruleProvider.getPrimaryDimensionQuantity(segment);
      totalPrimaryQuantity += primaryQty;

      const phaseVolumes = ruleProvider.computePhaseVolumes(segment, orderedPhases);
      const volMap = new Map(phaseVolumes.map((v) => [v.phaseCode, v]));
      segmentVolumesMap.set(segment.id, volMap);

      const segPhaseDurations = new Map<string, number>();
      const segPhaseStart = new Map<string, number>();
      const segPhaseEnd = new Map<string, number>();

      const phaseResults: PhaseSimulationResult[] = [];
      let segCosts = emptyCosts();

      for (const phase of orderedPhases) {
        const vol = volMap.get(phase.code) ?? {
          phaseCode: phase.code,
          workVolume: 0,
          workUnit: phase.workUnit,
          isActive: false,
          autoMaterials: [],
          conditionKey: 'flat',
        };

        const phaseAllocations = segment.allocations.filter(
          (a) => a.phaseCode === phase.code && a.quantity > 0,
        );

        // 1. Compute Materials (auto-estimated by engineering formulas + any extra manual material allocations)
        const materials: MaterialEstimateLine[] = [];
        let materialsMxn = 0;

        for (const req of vol.autoMaterials) {
          const matResource = resourcesByCode.get(req.resourceCode);
          if (!matResource) continue;
          const totalCostMxn = Math.round(req.quantity * matResource.unitCostMxn);
          materialsMxn += totalCostMxn;
          materials.push({
            resourceId: matResource.id,
            resourceCode: matResource.code,
            name: matResource.name,
            quantity: req.quantity,
            unit: req.unit,
            unitCostMxn: matResource.unitCostMxn,
            totalCostMxn,
            isAutoCalculated: true,
            formulaDescription: req.formulaDescription,
          });
        }

        for (const alloc of phaseAllocations) {
          const res = resourcesById.get(alloc.resourceId);
          if (!res || res.category !== 'material') continue;
          const unitCost = alloc.customUnitCostMxn ?? res.unitCostMxn;
          const totalCostMxn = Math.round(alloc.quantity * unitCost);
          materialsMxn += totalCostMxn;
          materials.push({
            resourceId: res.id,
            resourceCode: res.code,
            name: `${res.name} (Adicional)`,
            quantity: alloc.quantity,
            unit: res.costUnit,
            unitCostMxn: unitCost,
            totalCostMxn,
            isAutoCalculated: false,
            formulaDescription: 'Insumo adicional asignado manualmente',
          });
        }

        // 2. Compute Effective Daily Productivity & Duration
        let primaryDailyOutput = 0;
        let supportBoost = 0;
        let hasPrimaryProducer = false;
        let assignedMachineryCount = 0;
        let assignedLaborCount = 0;

        for (const alloc of phaseAllocations) {
          const res = resourcesById.get(alloc.resourceId);
          if (!res) continue;

          if (res.category === 'machinery') {
            assignedMachineryCount += alloc.quantity;
          } else if (res.category === 'labor') {
            assignedLaborCount += alloc.quantity;
          }

          const baseRate = res.productivityByPhase?.[phase.code] ?? 0;
          if (baseRate <= 0) continue;

          const condMult = res.conditionMultipliers?.[vol.conditionKey] ?? 1.0;
          const effMult = fleetEfficiencyFactor(alloc.quantity);
          const contribution = baseRate * alloc.quantity * condMult * effMult;

          if (res.isPrimaryProducer) {
            hasPrimaryProducer = true;
            primaryDailyOutput += contribution;
          } else {
            // Support machinery (dump trucks, compactors) increases net front throughput up to +35%
            supportBoost += contribution * 0.25;
          }
        }

        const effectiveDailyOutput = hasPrimaryProducer
          ? Number((primaryDailyOutput + Math.min(supportBoost, primaryDailyOutput * 0.35)).toFixed(2))
          : 0;

        let durationDays = 0;
        if (vol.isActive && vol.workVolume > 0) {
          if (effectiveDailyOutput > 0) {
            durationDays = Math.max(1, Math.ceil(vol.workVolume / effectiveDailyOutput));
          } else {
            // Fallback baseline estimate when phase has no producer assigned yet (flagged by coherence alert)
            durationDays = 0;
          }
        }

        // 3. Compute Machinery, Fuel, and Labor costs based on phase duration
        let machineryMxn = 0;
        let fuelMxn = 0;
        let laborMxn = 0;

        // If durationDays is 0 because machinery isn't assigned yet, still bill 1 day preview for non-primary resources if present
        const billableDays = durationDays > 0 ? durationDays : vol.isActive && phaseAllocations.length > 0 ? 1 : 0;

        for (const alloc of phaseAllocations) {
          const res = resourcesById.get(alloc.resourceId);
          if (!res || res.category === 'material') continue;

          const unitCost = alloc.customUnitCostMxn ?? res.unitCostMxn;
          const hoursPerDay = res.hoursPerWorkday ?? 8;

          if (res.category === 'machinery') {
            const dailyRent = res.costUnit === 'hour' ? unitCost * hoursPerDay : unitCost;
            machineryMxn += Math.round(dailyRent * alloc.quantity * billableDays);

            const fuelLitersPerHr = res.fuelLitersPerHour ?? 0;
            const fuelPrice = res.fuelCostPerLiterMxn ?? 25.4;
            fuelMxn += Math.round(fuelLitersPerHr * hoursPerDay * fuelPrice * alloc.quantity * billableDays);
          } else if (res.category === 'labor') {
            const dailyLabor = res.costUnit === 'hour' ? unitCost * hoursPerDay : unitCost;
            laborMxn += Math.round(dailyLabor * alloc.quantity * billableDays);
          }
        }

        const phaseCosts: CostBreakdown = {
          machineryMxn,
          fuelMxn,
          materialsMxn,
          laborMxn,
          totalMxn: machineryMxn + fuelMxn + materialsMxn + laborMxn,
        };

        // 4. Phase Scheduling (respecting dependsOnPhaseCodes & overlapFactor)
        let startDay = 0;
        for (const depCode of phase.dependsOnPhaseCodes) {
          const depStart = segPhaseStart.get(depCode) ?? 0;
          const depEnd = segPhaseEnd.get(depCode) ?? 0;
          const depDur = Math.max(0, depEnd - depStart);
          const overlapDays = Math.floor(depDur * phase.overlapFactor);
          const earliestFromDep = Math.max(depStart, depEnd - overlapDays);
          if (earliestFromDep > startDay) {
            startDay = earliestFromDep;
          }
        }
        const endDay = startDay + durationDays;

        segPhaseDurations.set(phase.code, durationDays);
        segPhaseStart.set(phase.code, startDay);
        segPhaseEnd.set(phase.code, endDay);

        // Accumulate global schedule bounds (segments execute as parallel work fronts)
        if (vol.isActive) {
          const prevStart = globalPhaseStart.get(phase.code);
          const prevEnd = globalPhaseEnd.get(phase.code);
          globalPhaseStart.set(phase.code, prevStart === undefined ? startDay : Math.min(prevStart, startDay));
          globalPhaseEnd.set(phase.code, prevEnd === undefined ? endDay : Math.max(prevEnd, endDay));
          globalPhaseCost.set(phase.code, (globalPhaseCost.get(phase.code) ?? 0) + phaseCosts.totalMxn);
          globalPhaseVolume.set(phase.code, (globalPhaseVolume.get(phase.code) ?? 0) + vol.workVolume);
        }

        segCosts = addCosts(segCosts, phaseCosts);

        phaseResults.push({
          phaseCode: phase.code,
          phaseName: phase.name,
          color: phase.color,
          workVolume: vol.workVolume,
          workUnit: vol.workUnit,
          isActive: vol.isActive,
          hasPrimaryProducer,
          effectiveDailyOutput,
          durationDays,
          startDay,
          endDay,
          costs: phaseCosts,
          materials,
          assignedMachineryCount,
          assignedLaborCount,
        });
      }

      phaseDurationsBySegment.set(segment.id, segPhaseDurations);
      const segDurationDays = Math.max(0, ...phaseResults.map((p) => p.endDay));
      totalCosts = addCosts(totalCosts, segCosts);

      segmentResults.push({
        segmentId: segment.id,
        segmentName: segment.name,
        primaryQuantity: Number(primaryQty.toFixed(2)),
        primaryUnit: projectType.primaryUnit,
        costs: segCosts,
        costPerPrimaryUnitMxn: primaryQty > 0 ? Math.round(segCosts.totalMxn / primaryQty) : 0,
        durationDays: segDurationDays,
        phases: phaseResults,
      });
    }

    const totalDurationDays = Math.max(0, ...segmentResults.map((s) => s.durationDays));
    const phaseTimeline: GlobalPhaseSchedule[] = orderedPhases.map((phase) => {
      const startDay = globalPhaseStart.get(phase.code) ?? 0;
      const endDay = globalPhaseEnd.get(phase.code) ?? 0;
      return {
        phaseCode: phase.code,
        phaseName: phase.name,
        color: phase.color,
        startDay,
        endDay,
        durationDays: Math.max(0, endDay - startDay),
        totalCostMxn: globalPhaseCost.get(phase.code) ?? 0,
        workVolume: Number((globalPhaseVolume.get(phase.code) ?? 0).toFixed(2)),
        workUnit: phase.workUnit,
      };
    });

    const phaseGlobalDurations = new Map(phaseTimeline.map((pt) => [pt.phaseCode, pt.durationDays]));

    const alerts = ruleProvider.evaluateCoherenceRules({
      projectType,
      phases: orderedPhases,
      resourcesById,
      resourcesByCode,
      scenario,
      segmentVolumes: segmentVolumesMap,
      phaseDurationsBySegment,
      totalDurationDays,
      phaseGlobalDurations,
    });

    return {
      scenarioId: scenario.id,
      scenarioName: scenario.name,
      scenarioVersion: scenario.version,
      projectTypeCode: projectType.code,
      currency: projectType.currency,
      totalPrimaryQuantity: Number(totalPrimaryQuantity.toFixed(2)),
      primaryUnit: projectType.primaryUnit,
      costs: totalCosts,
      costPerPrimaryUnitMxn:
        totalPrimaryQuantity > 0 ? Math.round(totalCosts.totalMxn / totalPrimaryQuantity) : 0,
      totalDurationDays,
      estimatedMonths: Number((totalDurationDays / 22).toFixed(1)),
      segments: segmentResults,
      phaseTimeline,
      alerts,
      computedAt: new Date().toISOString(),
    };
  }

  public compare(base: SimulationResult, candidate: SimulationResult): ScenarioComparison {
    const costDeltaMxn = candidate.costs.totalMxn - base.costs.totalMxn;
    const costDeltaPct = pctDelta(base.costs.totalMxn, candidate.costs.totalMxn);
    const daysDelta = candidate.totalDurationDays - base.totalDurationDays;
    const daysDeltaPct = pctDelta(base.totalDurationDays, candidate.totalDurationDays);
    const costPerUnitDeltaMxn = candidate.costPerPrimaryUnitMxn - base.costPerPrimaryUnitMxn;

    const makeCategoryDelta = (baseMxn: number, candidateMxn: number): CategoryDelta => ({
      baseMxn,
      candidateMxn,
      deltaMxn: candidateMxn - baseMxn,
      deltaPct: pctDelta(baseMxn, candidateMxn),
    });

    const phaseDeltas: PhaseComparisonDelta[] = base.phaseTimeline.map((bp) => {
      const cp = candidate.phaseTimeline.find((p) => p.phaseCode === bp.phaseCode);
      const candCost = cp?.totalCostMxn ?? 0;
      const candDays = cp?.durationDays ?? 0;
      return {
        phaseCode: bp.phaseCode,
        phaseName: bp.phaseName,
        color: bp.color,
        baseCostMxn: bp.totalCostMxn,
        candidateCostMxn: candCost,
        costDeltaMxn: candCost - bp.totalCostMxn,
        baseDays: bp.durationDays,
        candidateDays: candDays,
        daysDelta: candDays - bp.durationDays,
      };
    });

    const costAbsM = (Math.abs(costDeltaMxn) / 1_000_000).toFixed(2);
    const daysText =
      daysDelta < 0
        ? `Reduce el plazo en ${Math.abs(daysDelta)} días (${daysDeltaPct}%)`
        : daysDelta > 0
          ? `Aumenta el plazo en +${daysDelta} días (+${daysDeltaPct}%)`
          : 'Mantiene el mismo plazo de ejecución';

    const costText =
      costDeltaMxn < 0
        ? `ahorrando $${costAbsM}M MXN (${costDeltaPct}%)`
        : costDeltaMxn > 0
          ? `con un incremento de +$${costAbsM}M MXN (+${costDeltaPct}%)`
          : 'sin cambio en costo total';

    return {
      base,
      candidate,
      costDeltaMxn,
      costDeltaPct,
      daysDelta,
      daysDeltaPct,
      costPerUnitDeltaMxn,
      categoryDeltas: {
        machinery: makeCategoryDelta(base.costs.machineryMxn, candidate.costs.machineryMxn),
        fuel: makeCategoryDelta(base.costs.fuelMxn, candidate.costs.fuelMxn),
        materials: makeCategoryDelta(base.costs.materialsMxn, candidate.costs.materialsMxn),
        labor: makeCategoryDelta(base.costs.laborMxn, candidate.costs.laborMxn),
      },
      phaseDeltas,
      summaryVerdict: `${daysText}, ${costText}.`,
    };
  }
}
