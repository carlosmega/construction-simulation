import React, { useMemo, useState } from 'react';
import {
  Fuel,
  GripVertical,
  Hammer,
  Package,
  Plus,
  Users,
} from 'lucide-react';
import type { ResourceCategory } from '@obrasim/core';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { costUnitLabel, formatMxn } from '../../utils/formatters';

export const ResourceCatalogPanel: React.FC = () => {
  const {
    catalog,
    projects,
    activeProjectId,
    activeScenarioId,
    selectedSegmentId,
    selectedPhaseCode,
    selectPhase,
    assignResource,
    setDraggingResource,
    showToast,
  } = useSimulatorStore();

  const [categoryFilter, setCategoryFilter] = useState<'all' | ResourceCategory>('machinery');
  const [phaseFilter, setPhaseFilter] = useState<string>('all');

  const activeScenario = useMemo(() => {
    const p = projects.find((pr) => pr.id === activeProjectId);
    return p?.scenarios.find((sc) => sc.id === activeScenarioId) ?? null;
  }, [projects, activeProjectId, activeScenarioId]);

  const targetSegment =
    activeScenario?.segments.find((s) => s.id === selectedSegmentId) ??
    activeScenario?.segments[0] ??
    null;

  const filteredResources = useMemo(() => {
    return catalog.resources.filter((res) => {
      if (categoryFilter !== 'all' && res.category !== categoryFilter) return false;
      if (phaseFilter !== 'all' && !res.applicablePhaseCodes.includes(phaseFilter)) return false;
      return true;
    });
  }, [catalog.resources, categoryFilter, phaseFilter]);

  const handleQuickAssign = (resourceId: string) => {
    if (!targetSegment) return;
    const res = catalog.resources.find((r) => r.id === resourceId);
    if (!res) return;

    const targetPhase =
      phaseFilter !== 'all' && res.applicablePhaseCodes.includes(phaseFilter)
        ? phaseFilter
        : res.applicablePhaseCodes.includes(selectedPhaseCode)
          ? selectedPhaseCode
          : (res.applicablePhaseCodes[0] ?? 'earthworks');

    selectPhase(targetPhase);
    assignResource(targetSegment.id, targetPhase, res.id, 1);
    showToast('success', `+1 ${res.shortName} asignado a ${targetSegment.name}.`);
  };

  return (
    <div className="panel-scroll">
      <div className="card-subtle" style={{ fontSize: 11.5, color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
        <strong>Arrastra</strong> cualquier equipo al <strong>mapa</strong> o haz clic en{' '}
        <strong>+ Asignar</strong> para sumarlo a{' '}
        <span style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
          {targetSegment?.name ?? 'tu tramo'}
        </span>
        . Los insumos base se calculan solos por volumen; aquí también puedes agregar extras.
      </div>

      {/* Category Filter */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div className="section-title">Categoría de Recurso</div>
        <div className="filter-chips">
          <button
            type="button"
            className={`chip ${categoryFilter === 'machinery' ? 'active' : ''}`}
            onClick={() => setCategoryFilter('machinery')}
          >
            <Hammer size={11} style={{ marginRight: 4, verticalAlign: -1 }} /> Maquinaria
          </button>
          <button
            type="button"
            className={`chip ${categoryFilter === 'labor' ? 'active' : ''}`}
            onClick={() => setCategoryFilter('labor')}
          >
            <Users size={11} style={{ marginRight: 4, verticalAlign: -1 }} /> Cuadrillas
          </button>
          <button
            type="button"
            className={`chip ${categoryFilter === 'material' ? 'active' : ''}`}
            onClick={() => setCategoryFilter('material')}
          >
            <Package size={11} style={{ marginRight: 4, verticalAlign: -1 }} /> Materiales
          </button>
          <button
            type="button"
            className={`chip ${categoryFilter === 'all' ? 'active' : ''}`}
            onClick={() => setCategoryFilter('all')}
          >
            Todos
          </button>
        </div>
      </div>

      {/* Phase Filter */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div className="section-title">Filtrar por Fase</div>
        <div className="filter-chips">
          <button
            type="button"
            className={`chip ${phaseFilter === 'all' ? 'active' : ''}`}
            onClick={() => setPhaseFilter('all')}
          >
            Todas
          </button>
          {catalog.phases.map((p) => (
            <button
              key={p.code}
              type="button"
              className={`chip ${phaseFilter === p.code ? 'active' : ''}`}
              onClick={() => setPhaseFilter(p.code)}
            >
              {p.name.split(' ')[0]}
            </button>
          ))}
        </div>
      </div>

      {/* Draggable Resource Cards */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {filteredResources.map((res) => {
          const prodEntries = res.productivityByPhase
            ? Object.entries(res.productivityByPhase)
            : [];
          const preferredProd =
            (phaseFilter !== 'all'
              ? prodEntries.find(([code]) => code === phaseFilter)
              : prodEntries.find(([code]) => code === 'earthworks')) ?? prodEntries[0] ?? null;
          const prodPhaseUnit = preferredProd
            ? catalog.phases.find((p) => p.code === preferredProd[0])?.workUnit ?? 'u'
            : '';
          const currentQty =
            targetSegment?.allocations
              .filter((a) => a.resourceId === res.id)
              .reduce((sum, a) => sum + a.quantity, 0) ?? 0;

          return (
            <div
              key={res.id}
              className="resource-card"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('text/obrasim-resource', res.id);
                e.dataTransfer.effectAllowed = 'copy';
                setDraggingResource(res.id);
              }}
              onDragEnd={() => setDraggingResource(null)}
            >
              <div className="resource-card-top">
                <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                  <GripVertical
                    size={15}
                    style={{ color: 'var(--ink-subtle)', marginTop: 2, flexShrink: 0 }}
                  />
                  <div>
                    <div className="resource-name">{res.name}</div>
                    <div className="resource-desc">{res.description}</div>
                  </div>
                </div>
              </div>

              <div className="resource-metrics">
                <span className="metric-tag" style={{ color: 'var(--accent-slate)' }}>
                  {formatMxn(res.unitCostMxn)}/{costUnitLabel(res.costUnit)}
                </span>
                {res.fuelLitersPerHour && (
                  <span className="metric-tag">
                    <Fuel size={10} style={{ marginRight: 3, verticalAlign: -1 }} />
                    {res.fuelLitersPerHour} L/hr
                  </span>
                )}
                {preferredProd && (
                  <span className="metric-tag" style={{ color: 'var(--accent-teal)' }}>
                    {preferredProd[1].toLocaleString('es-MX')} {prodPhaseUnit}/día
                  </span>
                )}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginTop: 2,
                }}
              >
                <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                  {currentQty > 0 ? (
                    <strong style={{ color: 'var(--accent-teal)' }}>
                      En tramo: {currentQty}
                    </strong>
                  ) : (
                    res.applicablePhaseCodes
                      .map(
                        (code) =>
                          catalog.phases.find((p) => p.code === code)?.name.split(' ')[0] ?? code,
                      )
                      .join(' · ')
                  )}
                </span>
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  onClick={() => handleQuickAssign(res.id)}
                >
                  <Plus size={12} /> Asignar
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
