import React, { useMemo, useState } from 'react';
import {
  Compass,
  Minus,
  Pencil,
  Plus,
  Scissors,
  Trash2,
} from 'lucide-react';
import {
  MEXICO_CORRIDOR_PRESETS,
  useSimulatorStore,
} from '../../store/useSimulatorStore';
import { computePolylineMidpoint } from '../../utils/geometry';
import { formatMxn, surfaceLabel, terrainLabel } from '../../utils/formatters';

export const RouteEditorPanel: React.FC = () => {
  const {
    projects,
    activeProjectId,
    activeScenarioId,
    selectedSegmentId,
    selectedPhaseCode,
    catalog,
    simulation,
    draggingResourceId,
    selectSegment,
    selectPhase,
    startDrawingRoute,
    applyCorridorPreset,
    updateSegmentMeta,
    updateSegmentDimension,
    splitSegment,
    deleteSegment,
    assignResource,
    setDraggingResource,
    setLeftTab,
    flyTo,
  } = useSimulatorStore();

  const [hoverPhase, setHoverPhase] = useState<string | null>(null);

  const activeScenario = useMemo(() => {
    const p = projects.find((pr) => pr.id === activeProjectId);
    return p?.scenarios.find((sc) => sc.id === activeScenarioId) ?? null;
  }, [projects, activeProjectId, activeScenarioId]);

  const selectedSegment =
    activeScenario?.segments.find((s) => s.id === selectedSegmentId) ??
    activeScenario?.segments[0] ??
    null;

  const selectedSegSim = simulation?.segments.find((s) => s.segmentId === selectedSegment?.id);
  const resourcesById = useMemo(
    () => new Map(catalog.resources.map((r) => [r.id, r])),
    [catalog.resources],
  );

  if (!activeScenario) return null;

  return (
    <div className="panel-scroll">
      {/* Quick Actions & Mexico Corridor Presets */}
      <div className="card-subtle" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="section-header">
          <h2 className="section-title">Trazo Geográfico (México)</h2>
          <button
            type="button"
            className="btn btn-amber btn-xs"
            onClick={startDrawingRoute}
            id="btn-panel-draw-route"
          >
            <Pencil size={12} /> Trazar A → B
          </button>
        </div>
        <div className="filter-chips">
          {MEXICO_CORRIDOR_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="chip"
              onClick={() => applyCorridorPreset(preset)}
              title={`Cargar corredor real en ${preset.location}`}
            >
              <Compass size={11} style={{ marginRight: 4, verticalAlign: -1 }} />
              {preset.name.split(' (')[0]}
            </button>
          ))}
        </div>
      </div>

      {/* Segments List */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="section-header">
          <h2 className="section-title">
            Tramos de Carretera ({activeScenario.segments.length})
          </h2>
          {selectedSegment && (
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => splitSegment(selectedSegment.id)}
              id="btn-split-segment"
              title="Divide el tramo seleccionado en dos secciones independientes"
            >
              <Scissors size={12} /> Dividir Tramo
            </button>
          )}
        </div>

        <div className="segment-list">
          {activeScenario.segments.map((seg) => {
            const sim = simulation?.segments.find((s) => s.segmentId === seg.id);
            const isSelected = seg.id === selectedSegment?.id;
            return (
              <button
                key={seg.id}
                type="button"
                className={`segment-row ${isSelected ? 'selected' : ''}`}
                onClick={() => {
                  selectSegment(seg.id);
                  const mid = computePolylineMidpoint(seg.geometry);
                  flyTo(mid.lng, mid.lat, 12.2);
                }}
              >
                <div>
                  <div className="segment-row-name">{seg.name}</div>
                  <div className="segment-row-meta">
                    <span className="mono">{Number(seg.dimensions.lengthKm ?? 0).toFixed(1)} km</span>
                    <span>·</span>
                    <span>{terrainLabel(String(seg.dimensions.terrainType ?? 'flat'))}</span>
                    <span>·</span>
                    <span>{surfaceLabel(String(seg.dimensions.surfaceType ?? 'asphalt'))}</span>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="mono" style={{ fontSize: 12, fontWeight: 700 }}>
                    {sim ? formatMxn(sim.costs.totalMxn, true) : '—'}
                  </div>
                  <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                    {sim ? `${sim.durationDays} días` : ''}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Segment Parameters */}
      {selectedSegment && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="section-header">
            <h2 className="section-title">Parámetros del Tramo</h2>
            {activeScenario.segments.length > 1 && (
              <button
                type="button"
                className="btn btn-danger-ghost btn-xs"
                onClick={() => deleteSegment(selectedSegment.id)}
                title="Eliminar tramo"
              >
                <Trash2 size={12} /> Quitar
              </button>
            )}
          </div>

          <div className="form-grid">
            <div className="field full">
              <label htmlFor="seg-name-input">Nombre del Tramo</label>
              <input
                id="seg-name-input"
                className="input"
                value={selectedSegment.name}
                onChange={(e) => updateSegmentMeta(selectedSegment.id, { name: e.target.value })}
              />
            </div>

            <div className="field">
              <label htmlFor="seg-length-input">Longitud (km)</label>
              <input
                id="seg-length-input"
                type="number"
                className="input mono"
                min={0.1}
                max={250}
                step={0.1}
                value={Number(selectedSegment.dimensions.lengthKm ?? 1)}
                onChange={(e) =>
                  updateSegmentDimension(
                    selectedSegment.id,
                    'lengthKm',
                    Math.max(0.1, Number(e.target.value) || 0.1),
                  )
                }
              />
            </div>

            <div className="field">
              <label htmlFor="seg-lanes-input">Carriles</label>
              <select
                id="seg-lanes-input"
                className="select mono"
                value={Number(selectedSegment.dimensions.lanes ?? 2)}
                onChange={(e) =>
                  updateSegmentDimension(selectedSegment.id, 'lanes', Number(e.target.value))
                }
              >
                {[1, 2, 3, 4, 6, 8].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'carril' : 'carriles'}
                  </option>
                ))}
              </select>
            </div>

            <div className="field full">
              <label>Tipo de Terreno</label>
              <div className="segmented-control">
                {(
                  [
                    { value: 'flat', label: 'Plano' },
                    { value: 'rolling', label: 'Lomerío' },
                    { value: 'mountainous', label: 'Montañoso' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`seg-btn ${selectedSegment.dimensions.terrainType === opt.value ? 'active' : ''}`}
                    onClick={() =>
                      updateSegmentDimension(selectedSegment.id, 'terrainType', opt.value)
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field full">
              <label>Superficie de Rodamiento</label>
              <div className="segmented-control">
                {(
                  [
                    { value: 'asphalt', label: 'Asfalto' },
                    { value: 'concrete', label: 'Concreto' },
                    { value: 'dirt', label: 'Terracería' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`seg-btn ${selectedSegment.dimensions.surfaceType === opt.value ? 'active' : ''}`}
                    onClick={() =>
                      updateSegmentDimension(selectedSegment.id, 'surfaceType', opt.value)
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Assigned Machinery & Crews by Phase (with Drop Zones) */}
      {selectedSegment && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="section-header">
            <h2 className="section-title">Recursos Asignados por Fase</h2>
            <button
              type="button"
              className="btn btn-teal btn-xs"
              onClick={() => setLeftTab('catalog')}
              id="btn-open-catalog-from-route"
            >
              <Plus size={12} /> Catálogo
            </button>
          </div>

          <div className="phase-accordion">
            {catalog.phases.map((phase) => {
              const phaseSim = selectedSegSim?.phases.find((p) => p.phaseCode === phase.code);
              const allocs = selectedSegment.allocations.filter(
                (a) => a.phaseCode === phase.code && a.quantity > 0,
              );
              const isDropTarget = hoverPhase === phase.code;

              return (
                <div
                  key={phase.code}
                  className={`phase-box ${isDropTarget ? 'drop-hover' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setHoverPhase(phase.code);
                  }}
                  onDragLeave={() => setHoverPhase(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setHoverPhase(null);
                    const resId =
                      e.dataTransfer.getData('text/obrasim-resource') || draggingResourceId;
                    if (!resId) return;
                    assignResource(selectedSegment.id, phase.code, resId, 1);
                    setDraggingResource(null);
                  }}
                >
                  <div
                    className="phase-box-head"
                    onClick={() => selectPhase(phase.code)}
                    style={{
                      borderLeft: `3px solid ${phase.color}`,
                      opacity: phaseSim && !phaseSim.isActive ? 0.55 : 1,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <span className="phase-dot" style={{ background: phase.color }} />
                      <span style={{ fontSize: 12, fontWeight: 700 }}>{phase.name}</span>
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                      {phaseSim?.isActive
                        ? `${phaseSim.durationDays}d · ${formatMxn(phaseSim.costs.totalMxn, true)}`
                        : 'No aplica'}
                    </div>
                  </div>

                  {phaseSim?.isActive !== false && (
                    <div className="phase-box-body">
                      {allocs.length === 0 ? (
                        <div
                          style={{
                            fontSize: 11.5,
                            color: 'var(--ink-muted)',
                            textAlign: 'center',
                            padding: '6px 4px',
                          }}
                        >
                          Sin maquinaria/cuadrilla. Arrastra desde Catálogo o{' '}
                          <button
                            type="button"
                            className="btn-ghost"
                            style={{
                              border: 'none',
                              padding: 0,
                              color: 'var(--accent-amber-dark)',
                              fontWeight: 700,
                              cursor: 'pointer',
                              textDecoration: 'underline',
                            }}
                            onClick={() => {
                              selectPhase(phase.code);
                              setLeftTab('catalog');
                            }}
                          >
                            asignar ahora
                          </button>
                          .
                        </div>
                      ) : (
                        allocs.map((alloc) => {
                          const res = resourcesById.get(alloc.resourceId);
                          if (!res) return null;
                          return (
                            <div key={alloc.id} className="alloc-row">
                              <div>
                                <div style={{ fontWeight: 700, fontSize: 12 }}>{res.shortName}</div>
                                <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                                  {formatMxn(res.unitCostMxn)}/{res.costUnit === 'hour' ? 'hr' : res.costUnit}
                                </div>
                              </div>
                              <div className="qty-stepper">
                                <button
                                  type="button"
                                  className="qty-btn"
                                  aria-label={`Reducir ${res.shortName}`}
                                  onClick={() =>
                                    assignResource(selectedSegment.id, phase.code, res.id, -1)
                                  }
                                >
                                  <Minus size={12} />
                                </button>
                                <span className="qty-val">{alloc.quantity}</span>
                                <button
                                  type="button"
                                  className="qty-btn"
                                  aria-label={`Aumentar ${res.shortName}`}
                                  onClick={() =>
                                    assignResource(selectedSegment.id, phase.code, res.id, 1)
                                  }
                                >
                                  <Plus size={12} />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}

                      {selectedPhaseCode === phase.code && phaseSim && (
                        <div
                          className="mono"
                          style={{
                            fontSize: 10.5,
                            color: 'var(--ink-muted)',
                            paddingTop: 3,
                            borderTop: '1px dashed var(--border-subtle)',
                            display: 'flex',
                            justifyContent: 'space-between',
                          }}
                        >
                          <span>
                            Vol: {phaseSim.workVolume.toLocaleString('es-MX')} {phaseSim.workUnit}
                          </span>
                          <span>
                            Rend: {phaseSim.effectiveDailyOutput.toLocaleString('es-MX')} {phaseSim.workUnit}/día
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
