import type { WorkPhase } from '../entities/projectType.js';
import type { Segment } from '../entities/project.js';
import type {
  CoherenceCheckContext,
  MaterialRequirement,
  PhaseVolumeResult,
  SectorRuleProvider,
  SimulationAlert,
} from './ruleTypes.js';

type TerrainType = 'flat' | 'rolling' | 'mountainous';
type SurfaceType = 'asphalt' | 'concrete' | 'dirt';

const TERRAIN_EARTHWORKS_FACTOR: Record<TerrainType, number> = {
  flat: 1.0,
  rolling: 1.85,
  mountainous: 3.35,
};

const TERRAIN_ROW_EXTRA_WIDTH_M: Record<TerrainType, number> = {
  flat: 6,
  rolling: 10,
  mountainous: 16,
};

const TERRAIN_GUARDRAIL_RATIO: Record<TerrainType, number> = {
  flat: 0.15,
  rolling: 0.45,
  mountainous: 0.85,
};

function getRoadDimensions(segment: Segment) {
  const lengthKm = Math.max(0.1, Number(segment.dimensions.lengthKm ?? 1));
  const lanes = Math.max(1, Math.round(Number(segment.dimensions.lanes ?? 2)));
  const laneWidthM = Math.max(2.8, Number(segment.dimensions.laneWidthM ?? 3.5));
  const terrainType = (segment.dimensions.terrainType as TerrainType) || 'flat';
  const surfaceType = (segment.dimensions.surfaceType as SurfaceType) || 'asphalt';
  return { lengthKm, lanes, laneWidthM, terrainType, surfaceType };
}

/**
 * Road-vertical implementation of SectorRuleProvider.
 * All engineering formulas and coherence checks for roads live here so SimulationEngine stays sector-agnostic.
 */
export class RoadSectorRuleProvider implements SectorRuleProvider {
  public readonly projectTypeCode = 'road';

  public getPrimaryDimensionQuantity(segment: Segment): number {
    return getRoadDimensions(segment).lengthKm;
  }

  public computePhaseVolumes(segment: Segment, phases: WorkPhase[]): PhaseVolumeResult[] {
    const { lengthKm, lanes, laneWidthM, terrainType, surfaceType } = getRoadDimensions(segment);
    const lengthM = lengthKm * 1000;
    const shoulderWidthM = lanes >= 4 ? 3.5 : 2.0;
    const crownWidthM = lanes * laneWidthM + shoulderWidthM;
    const rowWidthM = crownWidthM + (TERRAIN_ROW_EXTRA_WIDTH_M[terrainType] ?? 6);
    const terrainFactor = TERRAIN_EARTHWORKS_FACTOR[terrainType] ?? 1.0;

    return phases.map((phase): PhaseVolumeResult => {
      switch (phase.code) {
        case 'clearing': {
          // Right-of-way area in hectares
          const hectares = Number(((lengthM * rowWidthM) / 10_000).toFixed(2));
          return {
            phaseCode: phase.code,
            workVolume: hectares,
            workUnit: 'ha',
            isActive: hectares > 0,
            autoMaterials: [],
            conditionKey: terrainType,
          };
        }

        case 'earthworks': {
          // Cut/fill + embankment + subbase + base volume in m3
          const baseCutFillM3PerKm = crownWidthM * 620 * terrainFactor;
          const subbaseThicknessM = surfaceType === 'dirt' ? 0.25 : 0.22;
          const baseThicknessM = surfaceType === 'dirt' ? 0.15 : 0.18;

          const subbaseM3 = Math.round(lengthM * (crownWidthM + 0.8) * subbaseThicknessM);
          const baseM3 = Math.round(lengthM * (crownWidthM + 0.4) * baseThicknessM);
          const cutFillM3 = Math.round(lengthKm * baseCutFillM3PerKm);
          const totalEarthworksM3 = cutFillM3 + subbaseM3 + baseM3;
          const waterM3 = Math.round((subbaseM3 + baseM3) * 0.16);

          const autoMaterials: MaterialRequirement[] = [
            {
              resourceCode: 'subbase_hidraulica',
              quantity: subbaseM3,
              unit: 'm3',
              formulaDescription: `${lengthKm.toFixed(1)} km × ${(crownWidthM + 0.8).toFixed(1)} m × ${subbaseThicknessM} m`,
            },
            {
              resourceCode: 'base_hidraulica',
              quantity: baseM3,
              unit: 'm3',
              formulaDescription: `${lengthKm.toFixed(1)} km × ${(crownWidthM + 0.4).toFixed(1)} m × ${baseThicknessM} m`,
            },
            {
              resourceCode: 'agua_compactacion',
              quantity: waterM3,
              unit: 'm3',
              formulaDescription: `16% del volumen granular (${(subbaseM3 + baseM3).toLocaleString('es-MX')} m³)`,
            },
          ];

          return {
            phaseCode: phase.code,
            workVolume: totalEarthworksM3,
            workUnit: 'm3',
            isActive: true,
            autoMaterials,
            conditionKey: terrainType,
          };
        }

        case 'paving': {
          if (surfaceType === 'dirt') {
            return {
              phaseCode: phase.code,
              workVolume: 0,
              workUnit: 'm2',
              isActive: false,
              autoMaterials: [],
              conditionKey: terrainType,
            };
          }

          const pavedAreaM2 = Math.round(lengthM * crownWidthM);
          const autoMaterials: MaterialRequirement[] = [];

          if (surfaceType === 'asphalt') {
            // 12 cm hot mix asphalt at 2.35 t/m3 + 5% terrain waste
            const wasteFactor = terrainType === 'mountainous' ? 1.07 : 1.03;
            const asphaltTons = Math.round(pavedAreaM2 * 0.12 * 2.35 * wasteFactor);
            const emulsionLiters = Math.round(pavedAreaM2 * 2.2);
            autoMaterials.push(
              {
                resourceCode: 'mezcla_asfaltica',
                quantity: asphaltTons,
                unit: 'ton',
                formulaDescription: `${pavedAreaM2.toLocaleString('es-MX')} m² × 0.12 m × 2.35 t/m³`,
              },
              {
                resourceCode: 'emulsion_asfaltica',
                quantity: emulsionLiters,
                unit: 'liter',
                formulaDescription: `${pavedAreaM2.toLocaleString('es-MX')} m² × 2.2 L/m² (impregnación y liga)`,
              },
            );
          } else if (surfaceType === 'concrete') {
            // 24 cm rigid pavement MR-45 + dowel/tie-bar steel
            const concreteM3 = Math.round(pavedAreaM2 * 0.24 * 1.04);
            const steelTons = Number((pavedAreaM2 * 0.0075).toFixed(1));
            autoMaterials.push(
              {
                resourceCode: 'concreto_hidraulico',
                quantity: concreteM3,
                unit: 'm3',
                formulaDescription: `${pavedAreaM2.toLocaleString('es-MX')} m² × 0.24 m (losa MR-45)`,
              },
              {
                resourceCode: 'acero_refuerzo',
                quantity: steelTons,
                unit: 'ton',
                formulaDescription: `${pavedAreaM2.toLocaleString('es-MX')} m² × 7.5 kg/m² (pasajuntas)`,
              },
            );
          }

          return {
            phaseCode: phase.code,
            workVolume: pavedAreaM2,
            workUnit: 'm2',
            isActive: true,
            autoMaterials,
            conditionKey: terrainType,
          };
        }

        case 'signaling': {
          const paintLiters = Math.round(lengthKm * (lanes + 1) * 58);
          const verticalSigns = Math.max(4, Math.round(lengthKm * (terrainType === 'mountainous' ? 12 : 7)));
          const guardrailM = Math.round(lengthM * 2 * (TERRAIN_GUARDRAIL_RATIO[terrainType] ?? 0.2));

          const autoMaterials: MaterialRequirement[] = [
            {
              resourceCode: 'pintura_termoplastica',
              quantity: surfaceType === 'dirt' ? 0 : paintLiters,
              unit: 'liter',
              formulaDescription: `${lengthKm.toFixed(1)} km × ${lanes + 1} líneas × 58 L/km`,
            },
            {
              resourceCode: 'senalamiento_vertical',
              quantity: verticalSigns,
              unit: 'unit',
              formulaDescription: `${terrainType === 'mountainous' ? 12 : 7} señales SCT/km`,
            },
            {
              resourceCode: 'defensa_metalica',
              quantity: guardrailM,
              unit: 'm',
              formulaDescription: `Cobertura ${(TERRAIN_GUARDRAIL_RATIO[terrainType] * 100).toFixed(0)}% ambos lados`,
            },
          ].filter((m) => m.quantity > 0);

          return {
            phaseCode: phase.code,
            workVolume: Number(lengthKm.toFixed(2)),
            workUnit: 'km',
            isActive: true,
            autoMaterials,
            conditionKey: terrainType,
          };
        }

        default:
          return {
            phaseCode: phase.code,
            workVolume: 0,
            workUnit: phase.workUnit,
            isActive: false,
            autoMaterials: [],
            conditionKey: terrainType,
          };
      }
    });
  }

  public evaluateCoherenceRules(context: CoherenceCheckContext): SimulationAlert[] {
    const alerts: SimulationAlert[] = [];

    for (const segment of context.scenario.segments) {
      const { surfaceType } = getRoadDimensions(segment);
      const segVols = context.segmentVolumes.get(segment.id);
      if (!segVols) continue;

      const countByPhaseAndCode = (phaseCode: string, resourceCode: string): number => {
        return segment.allocations.reduce((sum, alloc) => {
          if (alloc.phaseCode !== phaseCode) return sum;
          const res = context.resourcesById.get(alloc.resourceId);
          return res?.code === resourceCode ? sum + alloc.quantity : sum;
        }, 0);
      };

      const hasCategoryInPhase = (phaseCode: string, category: 'machinery' | 'labor'): boolean => {
        return segment.allocations.some((alloc) => {
          if (alloc.phaseCode !== phaseCode || alloc.quantity <= 0) return false;
          return context.resourcesById.get(alloc.resourceId)?.category === category;
        });
      };

      const hasPrimaryProducerInPhase = (phaseCode: string): boolean => {
        return segment.allocations.some((alloc) => {
          if (alloc.phaseCode !== phaseCode || alloc.quantity <= 0) return false;
          const res = context.resourcesById.get(alloc.resourceId);
          return Boolean(res?.isPrimaryProducer && (res.productivityByPhase?.[phaseCode] ?? 0) > 0);
        });
      };

      // 1. Check every active phase has at least one primary producer
      for (const phase of context.phases) {
        const vol = segVols.get(phase.code);
        if (!vol || !vol.isActive || vol.workVolume <= 0) continue;

        if (!hasPrimaryProducerInPhase(phase.code)) {
          const suggestedResourceCode =
            phase.code === 'clearing'
              ? 'tractor_buldozer'
              : phase.code === 'earthworks'
                ? 'excavadora'
                : phase.code === 'paving'
                  ? surfaceType === 'concrete'
                    ? 'pavimentadora_concreto'
                    : 'pavimentadora_asfalto'
                  : 'camion_pintarayas';

          alerts.push({
            id: `missing-producer-${segment.id}-${phase.code}`,
            code: 'MISSING_PHASE_PRODUCER',
            severity: 'error',
            segmentId: segment.id,
            segmentName: segment.name,
            phaseCode: phase.code,
            title: `Falta maquinaria en ${phase.name}`,
            message: `${segment.name} requiere ejecutar ${vol.workVolume.toLocaleString('es-MX')} ${vol.workUnit} de ${phase.name}, pero no tiene equipo principal asignado.`,
            suggestedAction: {
              label: 'Asignar equipo sugerido',
              type: 'ADD_RESOURCE',
              segmentId: segment.id,
              phaseCode: phase.code,
              resourceCode: suggestedResourceCode,
              quantity: 1,
            },
          });
        }
      }

      // 2. Paving coherence: Paver requires dump trucks & compactor (for asphalt)
      const asphaltPavers = countByPhaseAndCode('paving', 'pavimentadora_asfalto');
      const concretePavers = countByPhaseAndCode('paving', 'pavimentadora_concreto');
      const pavingTrucks = countByPhaseAndCode('paving', 'camion_volteo');
      const pavingCompactors = countByPhaseAndCode('paving', 'compactador_rodillo');
      const totalPavers = asphaltPavers + concretePavers;

      if (totalPavers > 0 && pavingTrucks < totalPavers * 2) {
        const needed = totalPavers * 2 - pavingTrucks;
        alerts.push({
          id: `paver-trucks-${segment.id}`,
          code: 'PAVER_NEEDS_TRUCKS',
          severity: 'error',
          segmentId: segment.id,
          segmentName: segment.name,
          phaseCode: 'paving',
          title: 'Faltan camiones de volteo para pavimentación',
          message: `En ${segment.name} tienes ${totalPavers} pavimentadora(s) pero solo ${pavingTrucks} camión(es) de volteo. Se recomiendan al menos ${totalPavers * 2} para suministro continuo.`,
          suggestedAction: {
            label: `Agregar ${needed} Volteo(s)`,
            type: 'ADD_RESOURCE',
            segmentId: segment.id,
            phaseCode: 'paving',
            resourceCode: 'camion_volteo',
            quantity: needed,
          },
        });
      }

      if (asphaltPavers > 0 && pavingCompactors === 0) {
        alerts.push({
          id: `asphalt-compactor-${segment.id}`,
          code: 'ASPHALT_NEEDS_COMPACTOR',
          severity: 'warning',
          segmentId: segment.id,
          segmentName: segment.name,
          phaseCode: 'paving',
          title: 'Falta compactador en carpeta asfáltica',
          message: `${segment.name} tiene pavimentadora de asfalto sin compactador vibratorio para sellar la carpeta.`,
          suggestedAction: {
            label: 'Agregar Compactador',
            type: 'ADD_RESOURCE',
            segmentId: segment.id,
            phaseCode: 'paving',
            resourceCode: 'compactador_rodillo',
            quantity: 1,
          },
        });
      }

      // 3. Surface mismatch rules
      if (surfaceType === 'concrete' && asphaltPavers > 0 && concretePavers === 0) {
        alerts.push({
          id: `surface-mismatch-concrete-${segment.id}`,
          code: 'SURFACE_EQUIPMENT_MISMATCH',
          severity: 'warning',
          segmentId: segment.id,
          segmentName: segment.name,
          phaseCode: 'paving',
          title: 'Pavimentadora incompatible con Concreto Hidráulico',
          message: `${segment.name} está configurado con superficie de Concreto MR-45, pero tiene asignada una pavimentadora de asfalto.`,
          suggestedAction: {
            label: 'Agregar Pavim. Concreto',
            type: 'ADD_RESOURCE',
            segmentId: segment.id,
            phaseCode: 'paving',
            resourceCode: 'pavimentadora_concreto',
            quantity: 1,
          },
        });
      }

      if (surfaceType === 'asphalt' && concretePavers > 0 && asphaltPavers === 0) {
        alerts.push({
          id: `surface-mismatch-asphalt-${segment.id}`,
          code: 'SURFACE_EQUIPMENT_MISMATCH',
          severity: 'warning',
          segmentId: segment.id,
          segmentName: segment.name,
          phaseCode: 'paving',
          title: 'Pavimentadora incompatible con Asfalto',
          message: `${segment.name} tiene superficie de Asfalto, pero tiene asignada pavimentadora de cimbra deslizante para concreto.`,
          suggestedAction: {
            label: 'Agregar Pavim. Asfalto',
            type: 'ADD_RESOURCE',
            segmentId: segment.id,
            phaseCode: 'paving',
            resourceCode: 'pavimentadora_asfalto',
            quantity: 1,
          },
        });
      }

      if (surfaceType === 'dirt' && totalPavers > 0) {
        alerts.push({
          id: `dirt-with-paver-${segment.id}`,
          code: 'UNUSED_PAVING_EQUIPMENT',
          severity: 'warning',
          segmentId: segment.id,
          segmentName: segment.name,
          phaseCode: 'paving',
          title: 'Pavimentadora asignada en camino de Terracería',
          message: `${segment.name} es de terracería/revestimiento; no requiere pavimentadora ni mezcla asfáltica.`,
        });
      }

      // 4. Earthworks coherence: Excavator needs haul trucks & grader
      const excavators = countByPhaseAndCode('earthworks', 'excavadora');
      const earthTrucks = countByPhaseAndCode('earthworks', 'camion_volteo');
      const graders = countByPhaseAndCode('earthworks', 'motoconformadora');

      if (excavators > 0 && earthTrucks === 0) {
        alerts.push({
          id: `earthworks-trucks-${segment.id}`,
          code: 'EXCAVATOR_NEEDS_TRUCKS',
          severity: 'warning',
          segmentId: segment.id,
          segmentName: segment.name,
          phaseCode: 'earthworks',
          title: 'Excavadoras sin camiones de acarreo',
          message: `En ${segment.name} hay ${excavators} excavadora(s) en Terracería pero ningún camión de volteo para retiro/acarreo de material.`,
          suggestedAction: {
            label: 'Agregar 2 Volteos',
            type: 'ADD_RESOURCE',
            segmentId: segment.id,
            phaseCode: 'earthworks',
            resourceCode: 'camion_volteo',
            quantity: 2,
          },
        });
      }

      if (excavators > 0 && graders === 0) {
        alerts.push({
          id: `earthworks-grader-${segment.id}`,
          code: 'EARTHWORKS_NEEDS_GRADER',
          severity: 'info',
          segmentId: segment.id,
          segmentName: segment.name,
          phaseCode: 'earthworks',
          title: 'Sin motoconformadora para afinamiento de rasante',
          message: `Agregar una motoconformadora en ${segment.name} mejora el rendimiento y garantiza nivelación de sub-base.`,
          suggestedAction: {
            label: 'Agregar Motoconformadora',
            type: 'ADD_RESOURCE',
            segmentId: segment.id,
            phaseCode: 'earthworks',
            resourceCode: 'motoconformadora',
            quantity: 1,
          },
        });
      }

      // 5. Machinery without labor support crew
      for (const phase of context.phases) {
        const vol = segVols.get(phase.code);
        if (!vol?.isActive) continue;
        if (hasCategoryInPhase(phase.code, 'machinery') && !hasCategoryInPhase(phase.code, 'labor')) {
          const crewCode =
            phase.code === 'clearing'
              ? 'cuadrilla_desmonte'
              : phase.code === 'earthworks'
                ? 'cuadrilla_terraceria'
                : phase.code === 'paving'
                  ? 'cuadrilla_pavimentacion'
                  : 'cuadrilla_senalizacion';
          alerts.push({
            id: `no-crew-${segment.id}-${phase.code}`,
            code: 'MACHINERY_WITHOUT_CREW',
            severity: 'warning',
            segmentId: segment.id,
            segmentName: segment.name,
            phaseCode: phase.code,
            title: `Falta cuadrilla de apoyo en ${phase.name}`,
            message: `${segment.name} tiene maquinaria en ${phase.name} sin cuadrilla de control/operación asignada.`,
            suggestedAction: {
              label: 'Asignar Cuadrilla',
              type: 'ADD_RESOURCE',
              segmentId: segment.id,
              phaseCode: phase.code,
              resourceCode: crewCode,
              quantity: 1,
            },
          });
        }
      }
    }

    // 6. Global critical bottleneck insight
    if (context.totalDurationDays > 20) {
      let maxPhaseCode = '';
      let maxPhaseDays = 0;
      for (const [phaseCode, days] of context.phaseGlobalDurations.entries()) {
        if (days > maxPhaseDays) {
          maxPhaseDays = days;
          maxPhaseCode = phaseCode;
        }
      }
      const share = maxPhaseDays / Math.max(1, context.totalDurationDays);
      if (share >= 0.55 && maxPhaseCode) {
        const phase = context.phases.find((p) => p.code === maxPhaseCode);
        alerts.push({
          id: `bottleneck-${maxPhaseCode}`,
          code: 'SCHEDULE_BOTTLENECK',
          severity: 'info',
          phaseCode: maxPhaseCode,
          title: `Cuello de botella en ${phase?.name ?? maxPhaseCode}`,
          message: `${phase?.name ?? maxPhaseCode} concentra ${Math.round(share * 100)}% del plazo (${maxPhaseDays} días). Reforzar flota en esta fase reducirá el tiempo total de obra.`,
        });
      }
    }

    // Sort: errors first, then warnings, then info
    const rank = { error: 0, warning: 1, info: 2 };
    return alerts.sort((a, b) => rank[a.severity] - rank[b.severity]);
  }
}
