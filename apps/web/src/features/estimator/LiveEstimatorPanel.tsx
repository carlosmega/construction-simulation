import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Info,
  Sparkles,
} from 'lucide-react';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { formatMxn, formatNumber } from '../../utils/formatters';

export const LiveEstimatorPanel: React.FC = () => {
  const { simulation, applyAlertSuggestedAction } = useSimulatorStore();
  const [showBom, setShowBom] = useState(false);

  const aggregatedMaterials = useMemo(() => {
    if (!simulation) return [];
    const map = new Map<
      string,
      { name: string; unit: string; quantity: number; unitCostMxn: number; totalCostMxn: number }
    >();
    for (const seg of simulation.segments) {
      for (const phase of seg.phases) {
        for (const mat of phase.materials) {
          const existing = map.get(mat.resourceCode);
          if (existing) {
            existing.quantity += mat.quantity;
            existing.totalCostMxn += mat.totalCostMxn;
          } else {
            map.set(mat.resourceCode, {
              name: mat.name,
              unit: mat.unit,
              quantity: mat.quantity,
              unitCostMxn: mat.unitCostMxn,
              totalCostMxn: mat.totalCostMxn,
            });
          }
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => b.totalCostMxn - a.totalCostMxn);
  }, [simulation]);

  if (!simulation) {
    return (
      <div className="panel-scroll">
        <div className="card-subtle" style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
          Calculando simulación...
        </div>
      </div>
    );
  }

  const total = Math.max(1, simulation.costs.totalMxn);
  const categories = [
    {
      key: 'materials',
      label: 'Materiales / Insumos',
      value: simulation.costs.materialsMxn,
      color: 'var(--cat-materials)',
    },
    {
      key: 'machinery',
      label: 'Maquinaria (Renta)',
      value: simulation.costs.machineryMxn,
      color: 'var(--cat-machinery)',
    },
    {
      key: 'fuel',
      label: 'Combustible (Diésel)',
      value: simulation.costs.fuelMxn,
      color: 'var(--cat-fuel)',
    },
    {
      key: 'labor',
      label: 'Mano de Obra (Cuadrillas)',
      value: simulation.costs.laborMxn,
      color: 'var(--cat-labor)',
    },
  ];

  const maxTimelineDay = Math.max(1, simulation.totalDurationDays);
  const errorCount = simulation.alerts.filter((a) => a.severity === 'error').length;
  const warningCount = simulation.alerts.filter((a) => a.severity === 'warning').length;

  return (
    <div className="panel-scroll" id="live-estimator-panel">
      {/* Hero Budget & Duration Card */}
      <div className="kpi-hero">
        <div>
          <div className="kpi-hero-label">Presupuesto Estimado en Vivo (MXN)</div>
          <div className="kpi-hero-amount" id="kpi-total-cost">
            {formatMxn(simulation.costs.totalMxn, true)}
          </div>
          <div className="kpi-hero-sub">
            {formatMxn(simulation.costs.totalMxn)} · {simulation.totalPrimaryQuantity.toFixed(1)}{' '}
            {simulation.primaryUnit}
          </div>
        </div>

        <div className="kpi-hero-grid">
          <div>
            <div className="kpi-mini-val" id="kpi-duration-days">
              {simulation.totalDurationDays} días
            </div>
            <div className="kpi-mini-label">
              ~{simulation.estimatedMonths} meses (22d/mes)
            </div>
          </div>
          <div>
            <div className="kpi-mini-val">
              {formatMxn(simulation.costPerPrimaryUnitMxn, true)}
            </div>
            <div className="kpi-mini-label">Costo promedio / km</div>
          </div>
        </div>
      </div>

      {/* Category Breakdown */}
      <div className="card">
        <div className="section-header" style={{ marginBottom: 8 }}>
          <h2 className="section-title">Desglose de Costos</h2>
          <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
            MXN
          </span>
        </div>

        <div className="stacked-bar" aria-label="Distribución porcentual de costos">
          {categories.map((cat) => {
            const pct = (cat.value / total) * 100;
            if (pct <= 0) return null;
            return (
              <div
                key={cat.key}
                style={{ width: `${pct}%`, background: cat.color }}
                title={`${cat.label}: ${formatMxn(cat.value)} (${pct.toFixed(1)}%)`}
              />
            );
          })}
        </div>

        <div className="breakdown-list">
          {categories.map((cat) => {
            const pct = (cat.value / total) * 100;
            return (
              <div key={cat.key} className="breakdown-row">
                <span className="breakdown-left">
                  <span className="cat-dot" style={{ background: cat.color }} />
                  <span>{cat.label}</span>
                </span>
                <span className="mono" style={{ fontWeight: 700, fontSize: 12 }}>
                  {formatMxn(cat.value, true)}{' '}
                  <span style={{ color: 'var(--ink-muted)', fontWeight: 500 }}>
                    ({pct.toFixed(0)}%)
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Phase Schedule / Mini Gantt */}
      <div className="card">
        <div className="section-header" style={{ marginBottom: 10 }}>
          <h2 className="section-title">Cronograma por Fases</h2>
          <span
            className="mono"
            style={{
              fontSize: 11,
              color: 'var(--ink-muted)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <Clock size={12} /> {simulation.totalDurationDays}d
          </span>
        </div>

        <div className="gantt-list">
          {simulation.phaseTimeline.map((phase) => {
            const leftPct = (phase.startDay / maxTimelineDay) * 100;
            const widthPct = Math.max(2, (phase.durationDays / maxTimelineDay) * 100);
            return (
              <div key={phase.phaseCode} className="gantt-row">
                <div className="gantt-head">
                  <span>{phase.phaseName}</span>
                  <span className="mono" style={{ color: 'var(--ink-secondary)' }}>
                    D{phase.startDay}–D{phase.endDay} ({phase.durationDays}d)
                  </span>
                </div>
                <div className="gantt-track">
                  {phase.durationDays > 0 && (
                    <div
                      className="gantt-bar"
                      style={{
                        left: `${leftPct}%`,
                        width: `${Math.min(100 - leftPct, widthPct)}%`,
                        background: phase.color,
                      }}
                    />
                  )}
                </div>
                <div
                  className="mono"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 10.5,
                    color: 'var(--ink-muted)',
                  }}
                >
                  <span>
                    {formatNumber(phase.workVolume, phase.workUnit === 'ha' || phase.workUnit === 'km' ? 1 : 0)}{' '}
                    {phase.workUnit}
                  </span>
                  <span>{formatMxn(phase.totalCostMxn, true)}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Auto-calculated Materials BOM (Expandable) */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <button
          type="button"
          onClick={() => setShowBom((v) => !v)}
          style={{
            width: '100%',
            padding: '10px 12px',
            border: 'none',
            background: 'transparent',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            cursor: 'pointer',
          }}
        >
          <span className="section-title">
            Insumos Auto-Calculados ({aggregatedMaterials.length})
          </span>
          {showBom ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>

        {showBom && (
          <div
            style={{
              padding: '0 12px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              borderTop: '1px solid var(--border-subtle)',
              paddingTop: 8,
            }}
          >
            {aggregatedMaterials.map((mat) => (
              <div
                key={mat.name}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 8,
                  fontSize: 11.5,
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{mat.name}</div>
                  <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                    {formatNumber(mat.quantity)} {mat.unit} × {formatMxn(mat.unitCostMxn)}
                  </div>
                </div>
                <div className="mono" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                  {formatMxn(mat.totalCostMxn, true)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Coherence Alerts */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="section-header">
          <h2 className="section-title">Alertas de Coherencia ({simulation.alerts.length})</h2>
          <div style={{ display: 'flex', gap: 6, fontSize: 11, fontWeight: 700 }}>
            {errorCount > 0 && <span style={{ color: 'var(--status-error)' }}>{errorCount} críticas</span>}
            {warningCount > 0 && <span style={{ color: 'var(--status-warning)' }}>{warningCount} avisos</span>}
          </div>
        </div>

        {simulation.alerts.length === 0 ? (
          <div
            className="card-subtle"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              color: 'var(--status-success)',
              background: 'var(--status-success-bg)',
              borderColor: 'rgba(21, 128, 61, 0.2)',
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            <CheckCircle2 size={16} />
            Flota, fases e insumos balanceados sin conflictos.
          </div>
        ) : (
          <div className="alert-list">
            {simulation.alerts.map((alert) => (
              <div key={alert.id} className={`alert-card ${alert.severity}`}>
                <div className="alert-title">
                  {alert.severity === 'error' ? (
                    <AlertOctagon size={14} />
                  ) : alert.severity === 'warning' ? (
                    <AlertTriangle size={14} />
                  ) : (
                    <Info size={14} />
                  )}
                  <span>{alert.title}</span>
                </div>
                <div className="alert-msg">{alert.message}</div>
                {alert.suggestedAction && (
                  <div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-xs"
                      onClick={() => applyAlertSuggestedAction(alert.suggestedAction!)}
                    >
                      <Sparkles size={11} /> {alert.suggestedAction.label}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
