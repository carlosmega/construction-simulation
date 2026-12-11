import React, { useMemo } from 'react';
import { ArrowRight, GitCompare, X } from 'lucide-react';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { formatMxn } from '../../utils/formatters';

function deltaClass(value: number, lowerIsBetter = true): string {
  if (value === 0) return 'delta-neutral';
  const isGood = lowerIsBetter ? value < 0 : value > 0;
  return isGood ? 'delta-good' : 'delta-bad';
}

function signed(val: number, suffix = ''): string {
  const prefix = val > 0 ? '+' : '';
  return `${prefix}${val}${suffix}`;
}

export const ScenarioCompareModal: React.FC = () => {
  const {
    isCompareOpen,
    projects,
    activeProjectId,
    compareBaseId,
    compareCandidateId,
    comparisonResult,
    closeCompareModal,
    setComparePair,
  } = useSimulatorStore();

  const scenarios = useMemo(() => {
    const p = projects.find((pr) => pr.id === activeProjectId);
    return p?.scenarios ?? [];
  }, [projects, activeProjectId]);

  if (!isCompareOpen || !comparisonResult) return null;

  const { base, candidate } = comparisonResult;

  return (
    <div className="modal-backdrop" onClick={closeCompareModal} role="dialog" aria-modal="true">
      <div className="modal-card" onClick={(e) => e.stopPropagation()} id="scenario-compare-modal">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <GitCompare size={18} />
            <div>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
                Comparador de Escenarios (Costo vs. Plazo)
              </h2>
              <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                Evalúa el impacto financiero y en días laborales de modificar maquinaria o trazo
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={closeCompareModal}
            aria-label="Cerrar comparador"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* Scenario Selectors */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr auto 1fr',
              gap: 10,
              alignItems: 'center',
            }}
          >
            <div className="field">
              <label htmlFor="compare-base-select">Escenario Base (A)</label>
              <select
                id="compare-base-select"
                className="select"
                value={compareBaseId ?? ''}
                onChange={(e) => setComparePair(e.target.value, compareCandidateId ?? '')}
              >
                {scenarios.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.name}
                  </option>
                ))}
              </select>
            </div>
            <ArrowRight size={18} style={{ color: 'var(--ink-muted)', marginTop: 16 }} />
            <div className="field">
              <label htmlFor="compare-candidate-select">Escenario Alternativo (B)</label>
              <select
                id="compare-candidate-select"
                className="select"
                value={compareCandidateId ?? ''}
                onChange={(e) => setComparePair(compareBaseId ?? '', e.target.value)}
              >
                {scenarios.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Executive Verdict */}
          <div
            className="card-subtle"
            style={{
              borderLeft: '4px solid var(--accent-teal)',
              fontSize: 13,
              fontWeight: 600,
              color: 'var(--ink-primary)',
            }}
          >
            {comparisonResult.summaryVerdict}
          </div>

          {/* KPI Deltas */}
          <div className="compare-kpi-grid">
            <div className="compare-kpi-box">
              <div className="section-title">Costo Total (MXN)</div>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800, marginTop: 6 }}>
                {formatMxn(candidate.costs.totalMxn, true)}
              </div>
              <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className={`delta-badge ${deltaClass(comparisonResult.costDeltaMxn, true)}`}>
                  {comparisonResult.costDeltaMxn > 0 ? '+' : ''}
                  {formatMxn(comparisonResult.costDeltaMxn, true)} (
                  {signed(comparisonResult.costDeltaPct, '%')})
                </span>
              </div>
              <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 4 }}>
                Base: {formatMxn(base.costs.totalMxn, true)}
              </div>
            </div>

            <div className="compare-kpi-box">
              <div className="section-title">Plazo de Ejecución</div>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800, marginTop: 6 }}>
                {candidate.totalDurationDays} días
              </div>
              <div style={{ marginTop: 6 }}>
                <span className={`delta-badge ${deltaClass(comparisonResult.daysDelta, true)}`}>
                  {signed(comparisonResult.daysDelta, ' días')} (
                  {signed(comparisonResult.daysDeltaPct, '%')})
                </span>
              </div>
              <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 4 }}>
                Base: {base.totalDurationDays} días (~{base.estimatedMonths} meses)
              </div>
            </div>

            <div className="compare-kpi-box">
              <div className="section-title">Costo por Kilómetro</div>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800, marginTop: 6 }}>
                {formatMxn(candidate.costPerPrimaryUnitMxn, true)}
              </div>
              <div style={{ marginTop: 6 }}>
                <span
                  className={`delta-badge ${deltaClass(comparisonResult.costPerUnitDeltaMxn, true)}`}
                >
                  {comparisonResult.costPerUnitDeltaMxn > 0 ? '+' : ''}
                  {formatMxn(comparisonResult.costPerUnitDeltaMxn, true)}/km
                </span>
              </div>
              <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 4 }}>
                Base: {formatMxn(base.costPerPrimaryUnitMxn, true)}/km
              </div>
            </div>
          </div>

          {/* Category Breakdown Comparison */}
          <div>
            <div className="section-title" style={{ marginBottom: 8 }}>
              Comparativa por Categoría
            </div>
            <table className="compare-table">
              <thead>
                <tr>
                  <th>Categoría</th>
                  <th className="num">Base (A)</th>
                  <th className="num">Alternativo (B)</th>
                  <th className="num">Diferencia</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ['Materiales / Insumos', comparisonResult.categoryDeltas.materials],
                    ['Maquinaria (Renta)', comparisonResult.categoryDeltas.machinery],
                    ['Combustible (Diésel)', comparisonResult.categoryDeltas.fuel],
                    ['Mano de Obra', comparisonResult.categoryDeltas.labor],
                  ] as const
                ).map(([label, d]) => (
                  <tr key={label}>
                    <td style={{ fontWeight: 600 }}>{label}</td>
                    <td className="num">{formatMxn(d.baseMxn, true)}</td>
                    <td className="num">{formatMxn(d.candidateMxn, true)}</td>
                    <td className="num">
                      <span className={`delta-badge ${deltaClass(d.deltaMxn, true)}`}>
                        {d.deltaMxn > 0 ? '+' : ''}
                        {formatMxn(d.deltaMxn, true)} ({signed(d.deltaPct, '%')})
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phase Comparison */}
          <div>
            <div className="section-title" style={{ marginBottom: 8 }}>
              Impacto por Fase de Obra
            </div>
            <table className="compare-table">
              <thead>
                <tr>
                  <th>Fase</th>
                  <th className="num">Días (A → B)</th>
                  <th className="num">Δ Plazo</th>
                  <th className="num">Δ Costo MXN</th>
                </tr>
              </thead>
              <tbody>
                {comparisonResult.phaseDeltas.map((p) => (
                  <tr key={p.phaseCode}>
                    <td style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 7 }}>
                      <span className="phase-dot" style={{ background: p.color }} />
                      {p.phaseName}
                    </td>
                    <td className="num">
                      {p.baseDays}d → {p.candidateDays}d
                    </td>
                    <td className="num">
                      <span className={`delta-badge ${deltaClass(p.daysDelta, true)}`}>
                        {signed(p.daysDelta, 'd')}
                      </span>
                    </td>
                    <td className="num">
                      <span className={`delta-badge ${deltaClass(p.costDeltaMxn, true)}`}>
                        {p.costDeltaMxn > 0 ? '+' : ''}
                        {formatMxn(p.costDeltaMxn, true)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
