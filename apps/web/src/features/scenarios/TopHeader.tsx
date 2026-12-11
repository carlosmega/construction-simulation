import React, { useMemo, useState } from 'react';
import {
  Copy,
  Database,
  GitCompare,
  Route,
  Save,
} from 'lucide-react';
import { useSimulatorStore } from '../../store/useSimulatorStore';

export const TopHeader: React.FC = () => {
  const {
    projects,
    activeProjectId,
    activeScenarioId,
    storageMode,
    hasUnsavedChanges,
    isSaving,
    selectScenario,
    saveActiveScenario,
    duplicateActiveScenario,
    openCompareModal,
  } = useSimulatorStore();

  const [showDuplicatePrompt, setShowDuplicatePrompt] = useState(false);
  const [dupName, setDupName] = useState('');

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId],
  );
  const activeScenario = activeProject?.scenarios.find((s) => s.id === activeScenarioId) ?? null;

  const handleOpenDuplicate = () => {
    setDupName(`${activeScenario?.name ?? 'Escenario'} (Copia)`);
    setShowDuplicatePrompt(true);
  };

  const handleConfirmDuplicate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dupName.trim()) return;
    setShowDuplicatePrompt(false);
    await duplicateActiveScenario(dupName.trim());
  };

  return (
    <>
      <header className="topbar">
        <div className="topbar-brand">
          <div className="brand-mark">
            <Route size={19} />
          </div>
          <div>
            <h1 className="brand-title">ObraSim</h1>
            <div className="brand-sub">
              {activeProject ? activeProject.name : 'Simulador de Obra Civil · Carreteras MXN'}
            </div>
          </div>
        </div>

        <div className="topbar-center">
          <div className="scenario-select-wrap">
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-muted)' }}>
              ESCENARIO:
            </span>
            <select
              id="scenario-switcher"
              className="scenario-select"
              value={activeScenarioId}
              onChange={(e) => selectScenario(e.target.value)}
            >
              {(activeProject?.scenarios ?? []).map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.name} (v{sc.version})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleOpenDuplicate}
            id="btn-duplicate-scenario"
            title="Clonar escenario actual para probar otra combinación de maquinaria"
          >
            <Copy size={14} /> Duplicar
          </button>

          <button
            type="button"
            className="btn btn-teal"
            onClick={openCompareModal}
            id="btn-compare-scenarios"
          >
            <GitCompare size={14} /> Comparar A vs B
          </button>
        </div>

        <div className="topbar-actions">
          <span
            className="storage-chip"
            title={
              storageMode === 'postgres'
                ? 'Conectado a Fastify + PostgreSQL 16 (Optimistic Locking)'
                : storageMode === 'memory'
                  ? 'API Fastify en modo memoria'
                  : 'Cálculo local activo'
            }
          >
            <span className={`storage-dot ${storageMode === 'offline' ? 'offline' : ''}`} />
            <Database size={12} />
            {storageMode === 'postgres'
              ? 'PostgreSQL'
              : storageMode === 'memory'
                ? 'API Memoria'
                : 'Local'}
          </span>

          <button
            type="button"
            className={`btn ${hasUnsavedChanges ? 'btn-amber' : 'btn-primary'}`}
            onClick={() => void saveActiveScenario()}
            disabled={isSaving || storageMode === 'offline'}
            id="btn-save-scenario"
          >
            <Save size={14} />
            {isSaving ? 'Guardando...' : hasUnsavedChanges ? 'Guardar Cambios' : 'Guardado'}
          </button>
        </div>
      </header>

      {showDuplicatePrompt && (
        <div
          className="modal-backdrop"
          onClick={() => setShowDuplicatePrompt(false)}
          role="dialog"
          aria-modal="true"
        >
          <form
            className="modal-card"
            style={{ maxWidth: 440 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleConfirmDuplicate}
          >
            <div className="modal-header">
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>Duplicar Escenario</h2>
            </div>
            <div className="modal-body">
              <div className="field">
                <label htmlFor="dup-scenario-name">Nombre del nuevo escenario</label>
                <input
                  id="dup-scenario-name"
                  className="input"
                  value={dupName}
                  onChange={(e) => setDupName(e.target.value)}
                  autoFocus
                  placeholder="Ej. Flota Reforzada (4 Excavadoras)"
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowDuplicatePrompt(false)}
                >
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary" id="btn-confirm-duplicate">
                  Crear Copia
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
