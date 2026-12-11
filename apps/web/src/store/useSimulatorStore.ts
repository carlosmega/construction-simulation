import { create } from 'zustand';
import {
  createDefaultRoadProject,
  ROAD_PROJECT_TYPE,
  ROAD_RESOURCES_MXN,
  ROAD_WORK_PHASES,
  SimulationEngine,
  type AlertSuggestedAction,
  type CatalogBundle,
  type GeoPoint,
  type Project,
  type Scenario,
  type ScenarioComparison,
  type Segment,
  type SimulationResult,
} from '@obrasim/core';
import { apiClient } from '../services/apiClient';
import { computePolylineLengthKm, splitPolylineInHalf } from '../utils/geometry';

export type MapStyleMode = 'satellite' | 'topo' | 'streets';
export type LeftTab = 'route' | 'catalog';

export interface ToastMessage {
  id: string;
  kind: 'success' | 'error' | 'info';
  text: string;
}

export interface CorridorPreset {
  id: string;
  name: string;
  location: string;
  center: [number, number];
  zoom: number;
  points: GeoPoint[];
  terrain: 'flat' | 'rolling' | 'mountainous';
  surface: 'asphalt' | 'concrete' | 'dirt';
  lanes: number;
}

export const MEXICO_CORRIDOR_PRESETS: CorridorPreset[] = [
  {
    id: 'preset-qro',
    name: 'Querétaro – San Miguel (Mixto)',
    location: 'Querétaro / Guanajuato',
    center: [-100.53, 20.77],
    zoom: 11,
    points: [
      { lng: -100.448, lat: 20.682 },
      { lng: -100.514, lat: 20.774 },
      { lng: -100.625, lat: 20.861 },
    ],
    terrain: 'rolling',
    surface: 'asphalt',
    lanes: 4,
  },
  {
    id: 'preset-mty',
    name: 'Sierra Monterrey – Saltillo',
    location: 'Nuevo León / Coahuila',
    center: [-100.68, 25.62],
    zoom: 11,
    points: [
      { lng: -100.495, lat: 25.676 },
      { lng: -100.592, lat: 25.635 },
      { lng: -100.688, lat: 25.605 },
      { lng: -100.785, lat: 25.568 },
    ],
    terrain: 'mountainous',
    surface: 'concrete',
    lanes: 4,
  },
  {
    id: 'preset-gdl',
    name: 'Libramiento Sur Guadalajara',
    location: 'Jalisco',
    center: [-103.38, 20.52],
    zoom: 11.5,
    points: [
      { lng: -103.52, lat: 20.545 },
      { lng: -103.43, lat: 20.512 },
      { lng: -103.32, lat: 20.498 },
      { lng: -103.24, lat: 20.532 },
    ],
    terrain: 'flat',
    surface: 'asphalt',
    lanes: 4,
  },
];

const engine = new SimulationEngine();

function evaluateLocally(catalog: CatalogBundle, scenario: Scenario | null): SimulationResult | null {
  if (!scenario) return null;
  return engine.evaluate({
    projectType: catalog.projectType,
    phases: catalog.phases,
    resources: catalog.resources,
    scenario,
  });
}

function makeUid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

interface SimulatorState {
  isLoading: boolean;
  isSaving: boolean;
  storageMode: 'postgres' | 'memory' | 'offline';
  catalog: CatalogBundle;
  projects: Project[];
  activeProjectId: string;
  activeScenarioId: string;
  selectedSegmentId: string | null;
  selectedPhaseCode: string;
  hasUnsavedChanges: boolean;

  // Map & Editor UI state
  mapStyle: MapStyleMode;
  terrain3D: boolean;
  leftTab: LeftTab;
  isDrawingRoute: boolean;
  drawingPoints: GeoPoint[];
  flyToTarget: { lng: number; lat: number; zoom?: number; nonce: number } | null;
  draggingResourceId: string | null;

  // Live simulation result
  simulation: SimulationResult | null;

  // Scenario comparison modal
  isCompareOpen: boolean;
  compareBaseId: string | null;
  compareCandidateId: string | null;
  comparisonResult: ScenarioComparison | null;

  // Toast feedback
  toast: ToastMessage | null;

  // Actions
  initialize: () => Promise<void>;
  selectProject: (projectId: string) => void;
  selectScenario: (scenarioId: string) => void;
  selectSegment: (segmentId: string | null) => void;
  selectPhase: (phaseCode: string) => void;
  setMapStyle: (style: MapStyleMode) => void;
  toggleTerrain3D: () => void;
  setLeftTab: (tab: LeftTab) => void;
  setDraggingResource: (resourceId: string | null) => void;
  flyTo: (lng: number, lat: number, zoom?: number) => void;
  clearToast: () => void;
  showToast: (kind: ToastMessage['kind'], text: string) => void;

  // Drawing Point A -> Point B on real map
  startDrawingRoute: () => void;
  addDrawingPoint: (pt: GeoPoint) => void;
  undoDrawingPoint: () => void;
  cancelDrawingRoute: () => void;
  finishDrawingRoute: () => void;
  applyCorridorPreset: (preset: CorridorPreset) => void;

  // Segment & Resource editing (real-time recalculation)
  updateSegmentMeta: (segmentId: string, patch: { name?: string }) => void;
  updateSegmentDimension: (
    segmentId: string,
    key: string,
    value: number | string | boolean,
  ) => void;
  splitSegment: (segmentId: string) => void;
  deleteSegment: (segmentId: string) => void;
  assignResource: (
    segmentId: string,
    phaseCode: string,
    resourceId: string,
    deltaQty?: number,
  ) => void;
  setResourceQuantity: (
    segmentId: string,
    phaseCode: string,
    resourceId: string,
    quantity: number,
  ) => void;
  applyAlertSuggestedAction: (action: AlertSuggestedAction) => void;

  // Persistence & Scenario management
  saveActiveScenario: () => Promise<void>;
  duplicateActiveScenario: (newName: string) => Promise<void>;
  deleteScenarioById: (scenarioId: string) => Promise<void>;
  openCompareModal: () => void;
  closeCompareModal: () => void;
  setComparePair: (baseId: string, candidateId: string) => void;
}

const fallbackCatalog: CatalogBundle = {
  projectType: ROAD_PROJECT_TYPE,
  phases: ROAD_WORK_PHASES,
  resources: ROAD_RESOURCES_MXN,
};

function getActiveScenarioFrom(
  projects: Project[],
  projectId: string,
  scenarioId: string,
): Scenario | null {
  const proj = projects.find((p) => p.id === projectId);
  if (!proj) return null;
  return proj.scenarios.find((s) => s.id === scenarioId) ?? proj.scenarios[0] ?? null;
}

function mutateActiveScenario(
  state: SimulatorState,
  updater: (scenario: Scenario) => Scenario,
): Partial<SimulatorState> {
  const projects = state.projects.map((p) => {
    if (p.id !== state.activeProjectId) return p;
    return {
      ...p,
      scenarios: p.scenarios.map((s) => (s.id === state.activeScenarioId ? updater(s) : s)),
    };
  });
  const activeScenario = getActiveScenarioFrom(
    projects,
    state.activeProjectId,
    state.activeScenarioId,
  );
  const simulation = evaluateLocally(state.catalog, activeScenario);
  return {
    projects,
    simulation,
    hasUnsavedChanges: true,
  };
}

const LOCAL_STORAGE_KEY = 'obrasim:projects:v1';

function loadLocalProjects(): Project[] | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Project[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function saveLocalProjects(projects: Project[]): void {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(projects));
  } catch {
    // ignore quota errors
  }
}

export const useSimulatorStore = create<SimulatorState>((set, get) => ({
  isLoading: true,
  isSaving: false,
  storageMode: 'postgres',
  catalog: fallbackCatalog,
  projects: [],
  activeProjectId: '',
  activeScenarioId: '',
  selectedSegmentId: null,
  selectedPhaseCode: 'earthworks',
  hasUnsavedChanges: false,

  mapStyle: 'satellite',
  terrain3D: false,
  leftTab: 'route',
  isDrawingRoute: false,
  drawingPoints: [],
  flyToTarget: null,
  draggingResourceId: null,

  simulation: null,

  isCompareOpen: false,
  compareBaseId: null,
  compareCandidateId: null,
  comparisonResult: null,

  toast: null,

  showToast: (kind, text) => {
    const id = makeUid('toast');
    set({ toast: { id, kind, text } });
    setTimeout(() => {
      if (get().toast?.id === id) {
        set({ toast: null });
      }
    }, 4200);
  },

  clearToast: () => set({ toast: null }),

  initialize: async () => {
    set({ isLoading: true });
    if (import.meta.env.VITE_STATIC_MODE === 'true') {
      const savedLocal = loadLocalProjects();
      const projects = savedLocal ?? [createDefaultRoadProject()];
      const activeProject = projects[0]!;
      const activeScenario = activeProject.scenarios[0]!;
      set({
        isLoading: false,
        storageMode: 'offline',
        catalog: fallbackCatalog,
        projects,
        activeProjectId: activeProject.id,
        activeScenarioId: activeScenario.id,
        selectedSegmentId: activeScenario.segments[0]?.id ?? null,
        simulation: evaluateLocally(fallbackCatalog, activeScenario),
        hasUnsavedChanges: false,
      });
      return;
    }
    try {
      const [health, catalog, projectsRes] = await Promise.all([
        apiClient.getHealth(),
        apiClient.getCatalog('road'),
        apiClient.listProjects(),
      ]);

      const projects =
        projectsRes.projects.length > 0 ? projectsRes.projects : [createDefaultRoadProject()];
      const activeProject = projects[0]!;
      const activeScenario = activeProject.scenarios[0]!;
      const simulation = evaluateLocally(catalog, activeScenario);

      set({
        isLoading: false,
        storageMode: health.storage,
        catalog,
        projects,
        activeProjectId: activeProject.id,
        activeScenarioId: activeScenario.id,
        selectedSegmentId: activeScenario.segments[0]?.id ?? null,
        simulation,
        hasUnsavedChanges: false,
      });
    } catch {
      const savedLocal = loadLocalProjects();
      const projects = savedLocal ?? [createDefaultRoadProject()];
      const activeProject = projects[0]!;
      const activeScenario = activeProject.scenarios[0]!;
      set({
        isLoading: false,
        storageMode: 'offline',
        catalog: fallbackCatalog,
        projects,
        activeProjectId: activeProject.id,
        activeScenarioId: activeScenario.id,
        selectedSegmentId: activeScenario.segments[0]?.id ?? null,
        simulation: evaluateLocally(fallbackCatalog, activeScenario),
        hasUnsavedChanges: false,
      });
    }
  },

  selectProject: (projectId) => {
    const { projects, catalog } = get();
    const proj = projects.find((p) => p.id === projectId);
    if (!proj || !proj.scenarios[0]) return;
    const scen = proj.scenarios[0];
    set({
      activeProjectId: proj.id,
      activeScenarioId: scen.id,
      selectedSegmentId: scen.segments[0]?.id ?? null,
      simulation: evaluateLocally(catalog, scen),
      hasUnsavedChanges: false,
    });
  },

  selectScenario: (scenarioId) => {
    const { projects, activeProjectId, catalog } = get();
    const scen = getActiveScenarioFrom(projects, activeProjectId, scenarioId);
    if (!scen) return;
    set({
      activeScenarioId: scen.id,
      selectedSegmentId: scen.segments[0]?.id ?? null,
      simulation: evaluateLocally(catalog, scen),
      hasUnsavedChanges: false,
    });
  },

  selectSegment: (segmentId) => set({ selectedSegmentId: segmentId }),
  selectPhase: (phaseCode) => set({ selectedPhaseCode: phaseCode }),
  setMapStyle: (mapStyle) => set({ mapStyle }),
  toggleTerrain3D: () => set((s) => ({ terrain3D: !s.terrain3D })),
  setLeftTab: (leftTab) => set({ leftTab }),
  setDraggingResource: (draggingResourceId) => set({ draggingResourceId }),
  flyTo: (lng, lat, zoom) =>
    set({ flyToTarget: { lng, lat, zoom, nonce: Date.now() + Math.random() } }),

  startDrawingRoute: () => {
    set({ isDrawingRoute: true, drawingPoints: [], leftTab: 'route' });
    get().showToast(
      'info',
      'Haz clic en el mapa para marcar Punto A, puntos intermedios y Punto B.',
    );
  },

  addDrawingPoint: (pt) =>
    set((s) => ({
      drawingPoints: [...s.drawingPoints, pt],
    })),

  undoDrawingPoint: () =>
    set((s) => ({
      drawingPoints: s.drawingPoints.slice(0, -1),
    })),

  cancelDrawingRoute: () => set({ isDrawingRoute: false, drawingPoints: [] }),

  finishDrawingRoute: () => {
    const state = get();
    if (state.drawingPoints.length < 2) {
      state.showToast('error', 'Marca al menos Punto A y Punto B (2 puntos) en el mapa.');
      return;
    }
    const lengthKm = Math.max(0.2, computePolylineLengthKm(state.drawingPoints));
    const newSegId = makeUid('seg');
    const newSegment: Segment = {
      id: newSegId,
      name: `Tramo Principal (${lengthKm.toFixed(1)} km)`,
      orderIndex: 0,
      geometry: state.drawingPoints,
      dimensions: {
        lengthKm,
        lanes: 2,
        laneWidthM: 3.5,
        terrainType: 'rolling',
        surfaceType: 'asphalt',
      },
      allocations: [
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'clearing', resourceId: 'res-bulldozer', quantity: 1 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'clearing', resourceId: 'res-crew-clearing', quantity: 1 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'earthworks', resourceId: 'res-excavator', quantity: 2 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'earthworks', resourceId: 'res-motorgrader', quantity: 1 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'earthworks', resourceId: 'res-dump-truck', quantity: 4 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'earthworks', resourceId: 'res-crew-earthworks', quantity: 1 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'paving', resourceId: 'res-asphalt-paver', quantity: 1 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'paving', resourceId: 'res-dump-truck', quantity: 3 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'paving', resourceId: 'res-compactor', quantity: 1 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'paving', resourceId: 'res-crew-paving', quantity: 1 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'signaling', resourceId: 'res-striping-truck', quantity: 1 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'signaling', resourceId: 'res-crew-signaling', quantity: 1 },
      ],
    };

    set((s) => ({
      ...mutateActiveScenario(s, (scen) => ({
        ...scen,
        segments: [newSegment],
      })),
      isDrawingRoute: false,
      drawingPoints: [],
      selectedSegmentId: newSegId,
    }));
    get().showToast('success', `Nueva ruta trazada: ${lengthKm.toFixed(2)} km reales.`);
  },

  applyCorridorPreset: (preset) => {
    const lengthKm = Math.max(0.5, computePolylineLengthKm(preset.points));
    const newSegId = makeUid('seg');
    const paverResId =
      preset.surface === 'concrete' ? 'res-concrete-paver' : 'res-asphalt-paver';

    const newSegment: Segment = {
      id: newSegId,
      name: `Tramo 1 — ${preset.name}`,
      orderIndex: 0,
      geometry: preset.points,
      dimensions: {
        lengthKm,
        lanes: preset.lanes,
        laneWidthM: 3.5,
        terrainType: preset.terrain,
        surfaceType: preset.surface,
      },
      allocations: [
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'clearing', resourceId: 'res-bulldozer', quantity: 2 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'clearing', resourceId: 'res-crew-clearing', quantity: 1 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'earthworks', resourceId: 'res-excavator', quantity: 2 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'earthworks', resourceId: 'res-motorgrader', quantity: 2 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'earthworks', resourceId: 'res-dump-truck', quantity: 6 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'earthworks', resourceId: 'res-crew-earthworks', quantity: 2 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'paving', resourceId: paverResId, quantity: 1 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'paving', resourceId: 'res-dump-truck', quantity: 4 },
        ...(preset.surface === 'asphalt'
          ? [{ id: makeUid('al'), segmentId: newSegId, phaseCode: 'paving', resourceId: 'res-compactor', quantity: 2 }]
          : []),
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'paving', resourceId: 'res-crew-paving', quantity: 1 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'signaling', resourceId: 'res-striping-truck', quantity: 1 },
        { id: makeUid('al'), segmentId: newSegId, phaseCode: 'signaling', resourceId: 'res-crew-signaling', quantity: 1 },
      ],
    };

    set((s) => ({
      ...mutateActiveScenario(s, (scen) => ({
        ...scen,
        segments: [newSegment],
      })),
      selectedSegmentId: newSegId,
      isDrawingRoute: false,
      drawingPoints: [],
      flyToTarget: {
        lng: preset.center[0],
        lat: preset.center[1],
        zoom: preset.zoom,
        nonce: Date.now() + Math.random(),
      },
    }));
    get().showToast('info', `Corredor "${preset.name}" cargado (${lengthKm.toFixed(1)} km).`);
  },

  updateSegmentMeta: (segmentId, patch) => {
    set((s) =>
      mutateActiveScenario(s, (scen) => ({
        ...scen,
        segments: scen.segments.map((seg) =>
          seg.id === segmentId ? { ...seg, ...patch } : seg,
        ),
      })),
    );
  },

  updateSegmentDimension: (segmentId, key, value) => {
    set((s) =>
      mutateActiveScenario(s, (scen) => ({
        ...scen,
        segments: scen.segments.map((seg) =>
          seg.id === segmentId
            ? { ...seg, dimensions: { ...seg.dimensions, [key]: value } }
            : seg,
        ),
      })),
    );
  },

  splitSegment: (segmentId) => {
    const state = get();
    const activeScen = getActiveScenarioFrom(
      state.projects,
      state.activeProjectId,
      state.activeScenarioId,
    );
    const target = activeScen?.segments.find((s) => s.id === segmentId);
    if (!target || target.geometry.length < 2) return;

    const [geomA, geomB] = splitPolylineInHalf(target.geometry);
    const lenA = Math.max(0.2, computePolylineLengthKm(geomA));
    const lenB = Math.max(0.2, computePolylineLengthKm(geomB));
    const idB = makeUid('seg');

    const segA: Segment = {
      ...target,
      name: `${target.name} (A)`,
      geometry: geomA,
      dimensions: { ...target.dimensions, lengthKm: lenA },
    };
    const segB: Segment = {
      ...structuredClone(target),
      id: idB,
      name: `${target.name} (B)`,
      geometry: geomB,
      dimensions: { ...target.dimensions, lengthKm: lenB },
      allocations: target.allocations.map((a) => ({
        ...a,
        id: makeUid('al'),
        segmentId: idB,
      })),
    };

    set((s) =>
      mutateActiveScenario(s, (scen) => {
        const idx = scen.segments.findIndex((seg) => seg.id === segmentId);
        if (idx === -1) return scen;
        const next = [...scen.segments];
        next.splice(idx, 1, segA, segB);
        return {
          ...scen,
          segments: next.map((seg, i) => ({ ...seg, orderIndex: i })),
        };
      }),
    );
    get().showToast(
      'success',
      `Tramo dividido en 2 secciones (${lenA.toFixed(1)} km + ${lenB.toFixed(1)} km).`,
    );
  },

  deleteSegment: (segmentId) => {
    const state = get();
    const activeScen = getActiveScenarioFrom(
      state.projects,
      state.activeProjectId,
      state.activeScenarioId,
    );
    if (!activeScen || activeScen.segments.length <= 1) {
      state.showToast('error', 'El escenario debe tener al menos un tramo activo.');
      return;
    }

    const remaining = activeScen.segments
      .filter((seg) => seg.id !== segmentId)
      .map((seg, i) => ({ ...seg, orderIndex: i }));

    set((s) => ({
      ...mutateActiveScenario(s, (scen) => ({
        ...scen,
        segments: remaining,
      })),
      selectedSegmentId: remaining[0]?.id ?? null,
    }));
  },

  assignResource: (segmentId, phaseCode, resourceId, deltaQty = 1) => {
    set((s) =>
      mutateActiveScenario(s, (scen) => ({
        ...scen,
        segments: scen.segments.map((seg) => {
          if (seg.id !== segmentId) return seg;
          const existing = seg.allocations.find(
            (a) => a.phaseCode === phaseCode && a.resourceId === resourceId,
          );
          if (existing) {
            const nextQty = Math.max(0, existing.quantity + deltaQty);
            return {
              ...seg,
              allocations:
                nextQty === 0
                  ? seg.allocations.filter((a) => a.id !== existing.id)
                  : seg.allocations.map((a) =>
                      a.id === existing.id ? { ...a, quantity: nextQty } : a,
                    ),
            };
          }
          if (deltaQty <= 0) return seg;
          return {
            ...seg,
            allocations: [
              ...seg.allocations,
              {
                id: makeUid('al'),
                segmentId,
                phaseCode,
                resourceId,
                quantity: deltaQty,
              },
            ],
          };
        }),
      })),
    );
  },

  setResourceQuantity: (segmentId, phaseCode, resourceId, quantity) => {
    const cleanQty = Math.max(0, quantity);
    set((s) =>
      mutateActiveScenario(s, (scen) => ({
        ...scen,
        segments: scen.segments.map((seg) => {
          if (seg.id !== segmentId) return seg;
          const existing = seg.allocations.find(
            (a) => a.phaseCode === phaseCode && a.resourceId === resourceId,
          );
          if (cleanQty === 0) {
            return {
              ...seg,
              allocations: seg.allocations.filter(
                (a) => !(a.phaseCode === phaseCode && a.resourceId === resourceId),
              ),
            };
          }
          if (existing) {
            return {
              ...seg,
              allocations: seg.allocations.map((a) =>
                a.id === existing.id ? { ...a, quantity: cleanQty } : a,
              ),
            };
          }
          return {
            ...seg,
            allocations: [
              ...seg.allocations,
              { id: makeUid('al'), segmentId, phaseCode, resourceId, quantity: cleanQty },
            ],
          };
        }),
      })),
    );
  },

  applyAlertSuggestedAction: (action) => {
    const { catalog, assignResource, showToast } = get();
    const res = catalog.resources.find((r) => r.code === action.resourceCode);
    if (!res) return;
    if (action.type === 'ADD_RESOURCE') {
      assignResource(action.segmentId, action.phaseCode, res.id, action.quantity);
      showToast('success', `Se asignó +${action.quantity} ${res.shortName}.`);
    }
  },

  saveActiveScenario: async () => {
    const state = get();
    const scen = getActiveScenarioFrom(
      state.projects,
      state.activeProjectId,
      state.activeScenarioId,
    );
    if (!scen) return;

    if (state.storageMode === 'offline') {
      const bumped = state.projects.map((p) =>
        p.id !== state.activeProjectId
          ? p
          : {
              ...p,
              scenarios: p.scenarios.map((sc) =>
                sc.id === scen.id
                  ? { ...sc, version: sc.version + 1, updatedAt: new Date().toISOString() }
                  : sc,
              ),
            },
      );
      saveLocalProjects(bumped);
      set({ projects: bumped, hasUnsavedChanges: false });
      get().showToast('success', `Escenario guardado (v${scen.version + 1}) en este navegador.`);
      return;
    }

    set({ isSaving: true });
    try {
      const { scenario: saved, simulation } = await apiClient.updateScenario(scen.id, {
        expectedVersion: scen.version,
        name: scen.name,
        description: scen.description,
        segments: scen.segments,
      });
      set((s) => ({
        isSaving: false,
        hasUnsavedChanges: false,
        simulation,
        projects: s.projects.map((p) =>
          p.id !== s.activeProjectId
            ? p
            : {
                ...p,
                scenarios: p.scenarios.map((sc) => (sc.id === saved.id ? saved : sc)),
              },
        ),
      }));
      get().showToast('success', `Escenario guardado (v${saved.version}) en base de datos.`);
    } catch (err) {
      set({ isSaving: false });
      const apiErr = err as Error & { status?: number };
      if (apiErr.status === 409) {
        get().showToast(
          'error',
          'Conflicto de concurrencia: otro usuario actualizó este escenario. Recarga para sincronizar.',
        );
      } else {
        get().showToast('error', `Error al guardar: ${apiErr.message}`);
      }
    }
  },

  duplicateActiveScenario: async (newName) => {
    const state = get();
    const scen = getActiveScenarioFrom(
      state.projects,
      state.activeProjectId,
      state.activeScenarioId,
    );
    if (!scen) return;

    if (state.storageMode === 'offline') {
      const cloned: Scenario = {
        ...structuredClone(scen),
        id: makeUid('scen'),
        name: newName,
        isBaseline: false,
        version: 1,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const nextProjects = state.projects.map((p) =>
        p.id !== state.activeProjectId ? p : { ...p, scenarios: [...p.scenarios, cloned] },
      );
      saveLocalProjects(nextProjects);
      set((s) => ({
        projects: nextProjects,
        activeScenarioId: cloned.id,
        selectedSegmentId: cloned.segments[0]?.id ?? null,
        simulation: evaluateLocally(s.catalog, cloned),
        hasUnsavedChanges: false,
      }));
      get().showToast('success', `Escenario "${cloned.name}" creado y guardado en tu navegador.`);
      return;
    }

    // Save pending edits first if dirty so duplicate carries latest state
    if (state.hasUnsavedChanges) {
      await get().saveActiveScenario();
    }

    try {
      const { scenario: created, simulation } = await apiClient.duplicateScenario(scen.id, {
        newName,
        newDescription: `Comparativa clonada desde ${scen.name}`,
      });
      set((s) => ({
        projects: s.projects.map((p) =>
          p.id !== s.activeProjectId ? p : { ...p, scenarios: [...p.scenarios, created] },
        ),
        activeScenarioId: created.id,
        selectedSegmentId: created.segments[0]?.id ?? null,
        simulation,
        hasUnsavedChanges: false,
      }));
      get().showToast('success', `Escenario "${created.name}" creado y activo.`);
    } catch {
      const cloned: Scenario = {
        ...structuredClone(scen),
        id: makeUid('scen'),
        name: newName,
        isBaseline: false,
        version: 1,
      };
      const nextProjects = state.projects.map((p) =>
        p.id !== state.activeProjectId ? p : { ...p, scenarios: [...p.scenarios, cloned] },
      );
      saveLocalProjects(nextProjects);
      set((s) => ({
        projects: nextProjects,
        activeScenarioId: cloned.id,
        simulation: evaluateLocally(s.catalog, cloned),
      }));
    }
  },

  deleteScenarioById: async (scenarioId) => {
    const state = get();
    const proj = state.projects.find((p) => p.id === state.activeProjectId);
    if (!proj || proj.scenarios.length <= 1) {
      state.showToast('error', 'No puedes eliminar el único escenario del proyecto.');
      return;
    }
    if (state.storageMode !== 'offline') {
      try {
        await apiClient.deleteScenario(scenarioId);
      } catch {
        // ignore if offline
      }
    }
    const nextScenarios = proj.scenarios.filter((s) => s.id !== scenarioId);
    const nextActive = nextScenarios[0]!;
    const nextProjects = state.projects.map((p) =>
      p.id === state.activeProjectId ? { ...p, scenarios: nextScenarios } : p,
    );
    if (state.storageMode === 'offline') {
      saveLocalProjects(nextProjects);
    }
    set((s) => ({
      projects: nextProjects,
      activeScenarioId: nextActive.id,
      selectedSegmentId: nextActive.segments[0]?.id ?? null,
      simulation: evaluateLocally(s.catalog, nextActive),
    }));
    get().showToast('info', 'Escenario eliminado.');
  },

  openCompareModal: () => {
    const state = get();
    const proj = state.projects.find((p) => p.id === state.activeProjectId);
    if (!proj || proj.scenarios.length < 2) {
      state.showToast(
        'info',
        'Duplica el escenario actual primero para comparar dos configuraciones lado a lado.',
      );
      return;
    }
    const base = proj.scenarios[0]!;
    const candidate =
      proj.scenarios.find((s) => s.id !== base.id && s.id === state.activeScenarioId) ??
      proj.scenarios[1]!;

    const baseSim = evaluateLocally(state.catalog, base)!;
    const candSim = evaluateLocally(state.catalog, candidate)!;
    const comparisonResult = engine.compare(baseSim, candSim);

    set({
      isCompareOpen: true,
      compareBaseId: base.id,
      compareCandidateId: candidate.id,
      comparisonResult,
    });
  },

  closeCompareModal: () => set({ isCompareOpen: false }),

  setComparePair: (baseId, candidateId) => {
    const state = get();
    const proj = state.projects.find((p) => p.id === state.activeProjectId);
    if (!proj) return;
    const base = proj.scenarios.find((s) => s.id === baseId);
    const cand = proj.scenarios.find((s) => s.id === candidateId);
    if (!base || !cand) return;
    const baseSim = evaluateLocally(state.catalog, base)!;
    const candSim = evaluateLocally(state.catalog, cand)!;
    set({
      compareBaseId: baseId,
      compareCandidateId: candidateId,
      comparisonResult: engine.compare(baseSim, candSim),
    });
  },
}));
