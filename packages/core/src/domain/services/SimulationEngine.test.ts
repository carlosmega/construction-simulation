import { describe, expect, it } from 'vitest';
import {
  createDefaultRoadProject,
  ROAD_PROJECT_TYPE,
  ROAD_RESOURCES_MXN,
  ROAD_WORK_PHASES,
  SectorRuleRegistry,
  SimulationEngine,
  type ProjectType,
  type Resource,
  type Scenario,
  type SectorRuleProvider,
  type WorkPhase,
} from '../../index.js';

describe('SimulationEngine (Clean Domain Core)', () => {
  const engine = new SimulationEngine();

  it('evaluates the default Mexican road corridor with realistic MXN breakdown and schedule', () => {
    const project = createDefaultRoadProject();
    const baseScenario = project.scenarios[0]!;

    const result = engine.evaluate({
      projectType: ROAD_PROJECT_TYPE,
      phases: ROAD_WORK_PHASES,
      resources: ROAD_RESOURCES_MXN,
      scenario: baseScenario,
    });

    expect(result.currency).toBe('MXN');
    expect(result.totalPrimaryQuantity).toBeCloseTo(26.9, 1);
    expect(result.costs.totalMxn).toBeGreaterThan(100_000_000);
    expect(result.costs.materialsMxn).toBeGreaterThan(0);
    expect(result.costs.machineryMxn).toBeGreaterThan(0);
    expect(result.costs.fuelMxn).toBeGreaterThan(0);
    expect(result.costs.laborMxn).toBeGreaterThan(0);
    expect(result.costs.totalMxn).toBe(
      result.costs.machineryMxn +
        result.costs.fuelMxn +
        result.costs.materialsMxn +
        result.costs.laborMxn,
    );
    expect(result.totalDurationDays).toBeGreaterThan(30);
    expect(result.segments).toHaveLength(3);
    expect(result.phaseTimeline).toHaveLength(4);
  });

  it('compares 2 excavators vs 4 excavators scenarios and shows shorter duration', () => {
    const project = createDefaultRoadProject();
    const baseRes = engine.evaluate({
      projectType: ROAD_PROJECT_TYPE,
      phases: ROAD_WORK_PHASES,
      resources: ROAD_RESOURCES_MXN,
      scenario: project.scenarios[0]!,
    });
    const fastRes = engine.evaluate({
      projectType: ROAD_PROJECT_TYPE,
      phases: ROAD_WORK_PHASES,
      resources: ROAD_RESOURCES_MXN,
      scenario: project.scenarios[1]!,
    });

    const comparison = engine.compare(baseRes, fastRes);
    expect(comparison.daysDelta).toBeLessThan(0);
    expect(comparison.daysDeltaPct).toBeLessThan(0);
    expect(comparison.summaryVerdict).toContain('Reduce el plazo');
  });

  it('emits coherence alerts when paver lacks dump trucks or earthworks lacks machinery', () => {
    const brokenScenario: Scenario = {
      id: 'scen-broken',
      projectId: 'p1',
      name: 'Incompleto',
      description: '',
      version: 1,
      isBaseline: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      segments: [
        {
          id: 'seg-test',
          name: 'Tramo Prueba',
          orderIndex: 0,
          geometry: [
            { lng: -100.4, lat: 20.6 },
            { lng: -100.3, lat: 20.65 },
          ],
          dimensions: {
            lengthKm: 10,
            lanes: 2,
            laneWidthM: 3.5,
            terrainType: 'rolling',
            surfaceType: 'concrete',
          },
          allocations: [
            // Paver assigned WITHOUT dump trucks, AND wrong surface type (asphalt paver on concrete)
            {
              id: 'a1',
              segmentId: 'seg-test',
              phaseCode: 'paving',
              resourceId: 'res-asphalt-paver',
              quantity: 1,
            },
          ],
        },
      ],
    };

    const result = engine.evaluate({
      projectType: ROAD_PROJECT_TYPE,
      phases: ROAD_WORK_PHASES,
      resources: ROAD_RESOURCES_MXN,
      scenario: brokenScenario,
    });

    const alertCodes = result.alerts.map((a) => a.code);
    expect(alertCodes).toContain('MISSING_PHASE_PRODUCER');
    expect(alertCodes).toContain('PAVER_NEEDS_TRUCKS');
    expect(alertCodes).toContain('SURFACE_EQUIPMENT_MISMATCH');
  });

  it('skips paving phase automatically on dirt (terracería) segments', () => {
    const dirtScenario: Scenario = {
      id: 'scen-dirt',
      projectId: 'p2',
      name: 'Camino Rural',
      description: '',
      version: 1,
      isBaseline: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      segments: [
        {
          id: 'seg-dirt',
          name: 'Camino Rural 5 km',
          orderIndex: 0,
          geometry: [
            { lng: -99.1, lat: 19.4 },
            { lng: -99.05, lat: 19.42 },
          ],
          dimensions: {
            lengthKm: 5,
            lanes: 2,
            laneWidthM: 3.5,
            terrainType: 'flat',
            surfaceType: 'dirt',
          },
          allocations: [
            { id: 'd1', segmentId: 'seg-dirt', phaseCode: 'clearing', resourceId: 'res-bulldozer', quantity: 1 },
            { id: 'd2', segmentId: 'seg-dirt', phaseCode: 'earthworks', resourceId: 'res-motorgrader', quantity: 1 },
            { id: 'd3', segmentId: 'seg-dirt', phaseCode: 'signaling', resourceId: 'res-crew-signaling', quantity: 1 },
          ],
        },
      ],
    };

    const result = engine.evaluate({
      projectType: ROAD_PROJECT_TYPE,
      phases: ROAD_WORK_PHASES,
      resources: ROAD_RESOURCES_MXN,
      scenario: dirtScenario,
    });

    const pavingPhase = result.segments[0]!.phases.find((p) => p.phaseCode === 'paving')!;
    expect(pavingPhase.isActive).toBe(false);
    expect(pavingPhase.workVolume).toBe(0);
    expect(pavingPhase.materials).toHaveLength(0);
  });

  it('supports registering a new vertical (telecom_tower) without modifying SimulationEngine', () => {
    const telecomProvider: SectorRuleProvider = {
      projectTypeCode: 'telecom_tower',
      getPrimaryDimensionQuantity: (seg) => Number(seg.dimensions.towers ?? 1),
      computePhaseVolumes: (seg, phases) =>
        phases.map((p) => ({
          phaseCode: p.code,
          workVolume: Number(seg.dimensions.towers ?? 1),
          workUnit: 'tower',
          isActive: true,
          autoMaterials: [],
          conditionKey: 'standard',
        })),
      evaluateCoherenceRules: () => [],
    };

    const registry = new SectorRuleRegistry();
    registry.register(telecomProvider);
    const multiEngine = new SimulationEngine(registry);

    const telecomType: ProjectType = {
      id: 'pt-telecom',
      code: 'telecom_tower',
      name: 'Instalación de Antenas',
      description: 'Torres 5G',
      currency: 'MXN',
      primaryUnit: 'torre',
      dimensionSchema: [],
    };
    const telecomPhases: WorkPhase[] = [
      {
        id: 'ph-erect',
        projectTypeId: 'pt-telecom',
        code: 'erection',
        name: 'Montaje de Torre',
        description: '',
        sequenceOrder: 1,
        dependsOnPhaseCodes: [],
        overlapFactor: 0,
        workUnit: 'tower',
        color: '#0284C7',
      },
    ];
    const crane: Resource = {
      id: 'res-crane',
      projectTypeId: 'pt-telecom',
      code: 'grua',
      name: 'Grúa 60T',
      shortName: 'Grúa',
      category: 'machinery',
      icon: 'crane',
      description: '',
      applicablePhaseCodes: ['erection'],
      unitCostMxn: 4000,
      costUnit: 'hour',
      hoursPerWorkday: 8,
      fuelLitersPerHour: 20,
      fuelCostPerLiterMxn: 25,
      productivityByPhase: { erection: 0.5 },
      isPrimaryProducer: true,
    };

    const res = multiEngine.evaluate({
      projectType: telecomType,
      phases: telecomPhases,
      resources: [crane],
      scenario: {
        id: 's-tel',
        projectId: 'p-tel',
        name: 'Sitio Norte',
        description: '',
        version: 1,
        isBaseline: true,
        createdAt: '',
        updatedAt: '',
        segments: [
          {
            id: 'site-1',
            name: 'Cerro Azul',
            orderIndex: 0,
            geometry: [{ lng: -100, lat: 20 }],
            dimensions: { towers: 2 },
            allocations: [
              { id: 'a-tel', segmentId: 'site-1', phaseCode: 'erection', resourceId: 'res-crane', quantity: 1 },
            ],
          },
        ],
      },
    });

    expect(res.totalDurationDays).toBe(4);
    expect(res.costs.machineryMxn).toBe(4 * 8 * 4000);
  });
});
