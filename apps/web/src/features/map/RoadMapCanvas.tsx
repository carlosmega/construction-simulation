import React, { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Check,
  Layers,
  MapPin,
  Mountain,
  Pencil,
  Satellite,
  Undo2,
  X,
} from 'lucide-react';
import type { Scenario } from '@obrasim/core';
import { useSimulatorStore, type MapStyleMode } from '../../store/useSimulatorStore';
import { computePolylineLengthKm, computePolylineMidpoint } from '../../utils/geometry';
import { formatMxn, terrainLabel } from '../../utils/formatters';

function buildMapStyle(mode: MapStyleMode, terrain3D: boolean): StyleSpecification {
  const sources: StyleSpecification['sources'] = {};
  const layers: StyleSpecification['layers'] = [];

  if (mode === 'satellite') {
    sources['esri-satellite'] = {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 18,
      attribution: 'Imágenes satelitales © Esri, Maxar, Earthstar Geographics',
    };
    sources['esri-labels'] = {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 18,
    };
    layers.push(
      { id: 'bg-sat', type: 'raster', source: 'esri-satellite' },
      { id: 'bg-labels', type: 'raster', source: 'esri-labels', paint: { 'raster-opacity': 0.9 } },
    );
  } else if (mode === 'topo') {
    sources['opentopo'] = {
      type: 'raster',
      tiles: ['https://tile.opentopomap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 17,
      attribution: 'Mapa topográfico © OpenTopoMap (CC-BY-SA), SRTM',
    };
    layers.push({ id: 'bg-topo', type: 'raster', source: 'opentopo' });
  } else {
    sources['carto-voyager'] = {
      type: 'raster',
      tiles: [
        'https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
        'https://b.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap contributors, © CARTO',
    };
    layers.push({ id: 'bg-streets', type: 'raster', source: 'carto-voyager' });
  }

  if (terrain3D) {
    sources['terrain-dem'] = {
      type: 'raster-dem',
      tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
      encoding: 'terrarium',
      tileSize: 256,
      maxzoom: 15,
    };
  }

  return {
    version: 8,
    sources,
    layers,
    ...(terrain3D ? { terrain: { source: 'terrain-dem', exaggeration: 1.55 } } : {}),
  };
}

function surfaceStrokeColor(surfaceType: string): string {
  switch (surfaceType) {
    case 'concrete':
      return '#e2e8f0';
    case 'dirt':
      return '#b45309';
    default:
      return '#1e293b';
  }
}

export const RoadMapCanvas: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const [isDragOverMap, setIsDragOverMap] = useState(false);

  const {
    projects,
    activeProjectId,
    activeScenarioId,
    selectedSegmentId,
    selectedPhaseCode,
    catalog,
    simulation,
    mapStyle,
    terrain3D,
    isDrawingRoute,
    drawingPoints,
    flyToTarget,
    draggingResourceId,
    setMapStyle,
    toggleTerrain3D,
    selectSegment,
    startDrawingRoute,
    addDrawingPoint,
    undoDrawingPoint,
    cancelDrawingRoute,
    finishDrawingRoute,
    assignResource,
    setDraggingResource,
    showToast,
  } = useSimulatorStore();

  const activeScenario: Scenario | null = useMemo(() => {
    const p = projects.find((pr) => pr.id === activeProjectId);
    return p?.scenarios.find((sc) => sc.id === activeScenarioId) ?? null;
  }, [projects, activeProjectId, activeScenarioId]);

  // Ref for drawing mode inside MapLibre click listener
  const isDrawingRef = useRef(isDrawingRoute);
  isDrawingRef.current = isDrawingRoute;

  // Initialize MapLibre GL JS instance once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: buildMapStyle(mapStyle, terrain3D),
      center: [-100.535, 20.772], // Querétaro -> San Miguel corridor, México
      zoom: 11.2,
      pitch: terrain3D ? 52 : 0,
      bearing: 0,
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }), 'bottom-right');

    map.on('load', () => {
      setMapReady(true);
    });

    map.on('click', (e) => {
      if (isDrawingRef.current) {
        addDrawingPoint({
          lng: Number(e.lngLat.lng.toFixed(6)),
          lat: Number(e.lngLat.lat.toFixed(6)),
        });
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(containerRef.current);

    mapRef.current = map;
    return () => {
      resizeObserver.disconnect();
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Auto-frame the active scenario corridor cleanly on initial load / scenario switch
  const lastFittedScenarioRef = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !activeScenario) return;
    const fitKey = `${activeScenario.id}:${activeScenario.segments.length}`;
    if (lastFittedScenarioRef.current === fitKey) return;
    const allPts = activeScenario.segments.flatMap((s) => s.geometry);
    if (allPts.length < 2) return;
    const bounds = new maplibregl.LngLatBounds();
    for (const pt of allPts) bounds.extend([pt.lng, pt.lat]);
    map.fitBounds(bounds, {
      padding: { top: 96, bottom: 92, left: 96, right: 96 },
      maxZoom: 11.4,
      duration: 600,
    });
    lastFittedScenarioRef.current = fitKey;
  }, [mapReady, activeScenario]);

  // Switch basemap style or 3D terrain cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    setMapReady(false);
    map.setStyle(buildMapStyle(mapStyle, terrain3D));
    map.once('styledata', () => {
      map.easeTo({ pitch: terrain3D ? 52 : 0, duration: 550 });
      setMapReady(true);
    });
  }, [mapStyle, terrain3D]);

  // Fly camera when preset or segment requests it
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToTarget) return;
    map.flyTo({
      center: [flyToTarget.lng, flyToTarget.lat],
      zoom: flyToTarget.zoom ?? 12.2,
      duration: 900,
    });
  }, [flyToTarget]);

  // Update cursor when drawing
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = isDrawingRoute ? 'crosshair' : '';
  }, [isDrawingRoute]);

  // Render highway segments GeoJSON + interactive HTML markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !activeScenario) return;

    const segmentFeatures = activeScenario.segments
      .filter((seg) => seg.geometry.length >= 2)
      .map((seg) => ({
        type: 'Feature' as const,
        properties: {
          id: seg.id,
          name: seg.name,
          isSelected: seg.id === selectedSegmentId,
          surfaceColor: surfaceStrokeColor(String(seg.dimensions.surfaceType ?? 'asphalt')),
          surfaceType: String(seg.dimensions.surfaceType ?? 'asphalt'),
        },
        geometry: {
          type: 'LineString' as const,
          coordinates: seg.geometry.map((pt) => [pt.lng, pt.lat]),
        },
      }));

    const roadGeoJson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: segmentFeatures,
    };

    const existingSource = map.getSource('road-segments') as maplibregl.GeoJSONSource | undefined;
    if (existingSource) {
      existingSource.setData(roadGeoJson);
    } else {
      map.addSource('road-segments', { type: 'geojson', data: roadGeoJson });

      // Selection halo glow
      map.addLayer({
        id: 'road-selected-halo',
        type: 'line',
        source: 'road-segments',
        filter: ['==', ['get', 'isSelected'], true],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#f59e0b',
          'line-width': 16,
          'line-opacity': 0.45,
        },
      });

      // Outer road casing
      map.addLayer({
        id: 'road-casing',
        type: 'line',
        source: 'road-segments',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': 10.5,
          'line-opacity': 0.92,
        },
      });

      // Surface body
      map.addLayer({
        id: 'road-surface',
        type: 'line',
        source: 'road-segments',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'surfaceColor'],
          'line-width': 7,
        },
      });

      // Dashed highway center line
      map.addLayer({
        id: 'road-centerline',
        type: 'line',
        source: 'road-segments',
        layout: { 'line-cap': 'butt', 'line-join': 'round' },
        paint: {
          'line-color': '#fbbf24',
          'line-width': 1.6,
          'line-dasharray': [2.5, 2.5],
        },
      });

      map.on('click', 'road-surface', (e) => {
        if (isDrawingRef.current) return;
        const clickedId = e.features?.[0]?.properties?.id;
        if (typeof clickedId === 'string') {
          selectSegment(clickedId);
        }
      });

      map.on('mouseenter', 'road-surface', () => {
        if (!isDrawingRef.current) map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'road-surface', () => {
        if (!isDrawingRef.current) map.getCanvas().style.cursor = '';
      });
    }

    // Drawing draft preview layer
    const draftGeoJson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features:
        drawingPoints.length >= 2
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'LineString',
                  coordinates: drawingPoints.map((p) => [p.lng, p.lat]),
                },
              },
            ]
          : [],
    };
    const draftSrc = map.getSource('draft-route') as maplibregl.GeoJSONSource | undefined;
    if (draftSrc) {
      draftSrc.setData(draftGeoJson);
    } else {
      map.addSource('draft-route', { type: 'geojson', data: draftGeoJson });
      map.addLayer({
        id: 'draft-route-line',
        type: 'line',
        source: 'draft-route',
        paint: {
          'line-color': '#f59e0b',
          'line-width': 5,
          'line-dasharray': [2, 1.5],
        },
      });
    }

    // Rebuild custom HTML markers (Point A, Point B, Segment Badges, Drawing vertices)
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    if (isDrawingRoute) {
      drawingPoints.forEach((pt, idx) => {
        const el = document.createElement('div');
        el.className = `map-endpoint-pin ${idx === 0 ? 'point-a' : 'point-b'}`;
        el.textContent = idx === 0 ? 'Punto A' : idx === drawingPoints.length - 1 ? 'Punto B' : `P${idx + 1}`;
        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([pt.lng, pt.lat])
          .addTo(map);
        markersRef.current.push(marker);
      });
      return;
    }

    const firstSeg = activeScenario.segments[0];
    const lastSeg = activeScenario.segments[activeScenario.segments.length - 1];
    const startPt = firstSeg?.geometry[0];
    const endPt = lastSeg?.geometry[lastSeg.geometry.length - 1];

    if (startPt) {
      const elA = document.createElement('div');
      elA.className = 'map-endpoint-pin point-a';
      elA.textContent = 'A · Inicio (PK 0+000)';
      markersRef.current.push(
        new maplibregl.Marker({ element: elA, anchor: 'bottom' })
          .setLngLat([startPt.lng, startPt.lat])
          .addTo(map),
      );
    }

    if (endPt) {
      const totalKm = simulation?.totalPrimaryQuantity ?? 0;
      const elB = document.createElement('div');
      elB.className = 'map-endpoint-pin point-b';
      elB.textContent = `B · Fin (PK ${totalKm.toFixed(1)} km)`;
      markersRef.current.push(
        new maplibregl.Marker({ element: elB, anchor: 'bottom' })
          .setLngLat([endPt.lng, endPt.lat])
          .addTo(map),
      );
    }

    // Segment live badges positioned at real midpoints
    for (const seg of activeScenario.segments) {
      if (seg.geometry.length < 2) continue;
      const mid = computePolylineMidpoint(seg.geometry);
      const segSim = simulation?.segments.find((s) => s.segmentId === seg.id);
      const totalUnits = seg.allocations.reduce((sum, a) => sum + a.quantity, 0);

      const badge = document.createElement('div');
      badge.className = `map-segment-badge${seg.id === selectedSegmentId ? ' selected' : ''}`;
      badge.innerHTML = `
        <div class="map-badge-title">
          <span>${seg.name}</span>
        </div>
        <div class="map-badge-meta">
          <span>${Number(seg.dimensions.lengthKm ?? 0).toFixed(1)} km · ${terrainLabel(String(seg.dimensions.terrainType ?? 'flat'))}</span>
        </div>
        <div class="map-badge-meta">
          <span>${totalUnits} eq.</span>
          <strong>${segSim ? formatMxn(segSim.costs.totalMxn, true) : ''}</strong>
        </div>
      `;
      badge.addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectSegment(seg.id);
      });

      markersRef.current.push(
        new maplibregl.Marker({ element: badge, anchor: 'center' })
          .setLngLat([mid.lng, mid.lat])
          .addTo(map),
      );
    }
  }, [
    mapReady,
    activeScenario,
    selectedSegmentId,
    simulation,
    isDrawingRoute,
    drawingPoints,
    selectSegment,
  ]);

  const draftKm = useMemo(() => computePolylineLengthKm(drawingPoints), [drawingPoints]);
  const selectedSegment = activeScenario?.segments.find((s) => s.id === selectedSegmentId);
  const draggingResource = catalog.resources.find((r) => r.id === draggingResourceId);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!isDragOverMap) setIsDragOverMap(true);
  };

  const handleDragLeave = () => {
    setIsDragOverMap(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOverMap(false);
    const resId = e.dataTransfer.getData('text/obrasim-resource') || draggingResourceId;
    if (!resId || !activeScenario) return;
    const targetSegId = selectedSegmentId ?? activeScenario.segments[0]?.id;
    const res = catalog.resources.find((r) => r.id === resId);
    if (!targetSegId || !res) return;

    const phaseCode = res.applicablePhaseCodes.includes(selectedPhaseCode)
      ? selectedPhaseCode
      : (res.applicablePhaseCodes[0] ?? 'earthworks');

    assignResource(targetSegId, phaseCode, res.id, 1);
    setDraggingResource(null);
    const segName =
      activeScenario.segments.find((s) => s.id === targetSegId)?.name ?? 'tramo activo';
    showToast('success', `+1 ${res.shortName} asignado en ${segName}.`);
  };

  return (
    <div
      className="map-stage"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div ref={containerRef} className="map-container" id="obrasim-map-canvas" />

      {/* Floating Map Controls (Basemap + 3D Terrain + Draw Route) */}
      <div className="map-overlay-top">
        <div className="map-control-group" role="group" aria-label="Estilo de mapa">
          <button
            type="button"
            className={`map-pill-btn ${mapStyle === 'satellite' ? 'active' : ''}`}
            onClick={() => setMapStyle('satellite')}
            id="btn-map-satellite"
          >
            <Satellite size={14} /> Satélite
          </button>
          <button
            type="button"
            className={`map-pill-btn ${mapStyle === 'topo' ? 'active' : ''}`}
            onClick={() => setMapStyle('topo')}
            id="btn-map-topo"
          >
            <Mountain size={14} /> Relieve
          </button>
          <button
            type="button"
            className={`map-pill-btn ${mapStyle === 'streets' ? 'active' : ''}`}
            onClick={() => setMapStyle('streets')}
            id="btn-map-streets"
          >
            <Layers size={14} /> Calles
          </button>
          <button
            type="button"
            className={`map-pill-btn ${terrain3D ? 'amber-active' : ''}`}
            onClick={toggleTerrain3D}
            id="btn-map-3d"
            title="Activa relieve topográfico real en 3D"
          >
            3D Terreno
          </button>
        </div>

        <div className="map-control-group">
          {!isDrawingRoute ? (
            <button
              type="button"
              className="map-pill-btn amber-active"
              onClick={startDrawingRoute}
              id="btn-start-draw-route"
            >
              <Pencil size={14} /> Trazar Ruta A → B
            </button>
          ) : (
            <button
              type="button"
              className="map-pill-btn"
              onClick={cancelDrawingRoute}
              id="btn-cancel-draw-route"
            >
              <X size={14} /> Cancelar Trazo
            </button>
          )}
        </div>
      </div>

      {/* Drop Target Feedback when dragging machinery from Catalog */}
      {isDragOverMap && draggingResource && (
        <div className="map-drop-overlay">
          <div className="map-drop-chip">
            <MapPin size={16} />
            Soltar {draggingResource.shortName} en {selectedSegment?.name ?? 'la carretera'}
          </div>
        </div>
      )}

      {/* Drawing Mode Bottom Bar */}
      {isDrawingRoute ? (
        <div className="map-drawing-banner">
          <span style={{ fontSize: 12.5 }}>
            <strong>Modo Trazo:</strong> Haz clic en el mapa para agregar vértices ({drawingPoints.length} pts ·{' '}
            <span className="mono">{draftKm.toFixed(2)} km</span>)
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-xs"
            onClick={undoDrawingPoint}
            disabled={drawingPoints.length === 0}
          >
            <Undo2 size={13} /> Deshacer
          </button>
          <button
            type="button"
            className="btn btn-amber btn-xs"
            onClick={finishDrawingRoute}
            disabled={drawingPoints.length < 2}
            id="btn-finish-draw-route"
          >
            <Check size={13} /> Finalizar Ruta
          </button>
        </div>
      ) : (
        <div className="map-legend">
          <span className="legend-item">
            <span className="legend-swatch" style={{ background: '#1e293b' }} /> Asfalto
          </span>
          <span className="legend-item">
            <span
              className="legend-swatch"
              style={{ background: '#cbd5e1', border: '1px solid #64748b' }}
            />{' '}
            Concreto MR-45
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{ background: '#b45309' }} /> Terracería
          </span>
        </div>
      )}
    </div>
  );
};
