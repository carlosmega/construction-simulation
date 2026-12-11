import React, { useEffect, useState } from 'react';
import { BarChart3, Hammer, Map as MapIcon, SlidersHorizontal } from 'lucide-react';
import { useSimulatorStore } from './store/useSimulatorStore';
import { TopHeader } from './features/scenarios/TopHeader';
import { RoadMapCanvas } from './features/map/RoadMapCanvas';
import { RouteEditorPanel } from './features/workbench/RouteEditorPanel';
import { ResourceCatalogPanel } from './features/workbench/ResourceCatalogPanel';
import { LiveEstimatorPanel } from './features/estimator/LiveEstimatorPanel';
import { ScenarioCompareModal } from './features/scenarios/ScenarioCompareModal';

type MobilePane = 'map' | 'editor' | 'estimator';

export const App: React.FC = () => {
  const { initialize, leftTab, setLeftTab, toast } = useSimulatorStore();
  const [mobilePane, setMobilePane] = useState<MobilePane>('map');

  useEffect(() => {
    void initialize();
  }, [initialize]);

  return (
    <div className="app-shell">
      <TopHeader />

      <main className={`workspace-body mobile-pane-${mobilePane}`}>
        {/* Left Workbench: Route/Segments & MXN Resource Catalog */}
        <aside className="dock-panel dock-left" aria-label="Editor de trazo y catálogo">
          <div className="panel-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'route'}
              className={`panel-tab ${leftTab === 'route' ? 'active' : ''}`}
              onClick={() => setLeftTab('route')}
              id="tab-route-editor"
            >
              <MapIcon size={14} /> Trazo y Tramos
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'catalog'}
              className={`panel-tab ${leftTab === 'catalog' ? 'active' : ''}`}
              onClick={() => setLeftTab('catalog')}
              id="tab-resource-catalog"
            >
              <Hammer size={14} /> Catálogo MXN
            </button>
          </div>

          {leftTab === 'route' ? <RouteEditorPanel /> : <ResourceCatalogPanel />}
        </aside>

        {/* Centerpiece: Real Interactive Geographic Map */}
        <section className="map-section" aria-label="Mapa geográfico interactivo de obra">
          <RoadMapCanvas />
        </section>

        {/* Right Always-Visible Live Estimator */}
        <aside className="dock-panel dock-right" aria-label="Presupuesto y simulación en vivo">
          <LiveEstimatorPanel />
        </aside>
      </main>

      {/* Mobile / Narrow-Screen Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="Navegación móvil">
        <button
          type="button"
          className={`mobile-nav-btn ${mobilePane === 'map' ? 'active' : ''}`}
          onClick={() => setMobilePane('map')}
        >
          <MapIcon size={16} />
          <span>Mapa</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${mobilePane === 'editor' ? 'active' : ''}`}
          onClick={() => setMobilePane('editor')}
        >
          <SlidersHorizontal size={16} />
          <span>Trazo y Catálogo</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${mobilePane === 'estimator' ? 'active' : ''}`}
          onClick={() => setMobilePane('estimator')}
        >
          <BarChart3 size={16} />
          <span>Presupuesto MXN</span>
        </button>
      </nav>

      <ScenarioCompareModal />

      {toast && (
        <div className={`toast ${toast.kind}`} role="status">
          {toast.text}
        </div>
      )}
    </div>
  );
};
