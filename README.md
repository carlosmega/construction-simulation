# ObraSim — Simulador Visual y Estimador de Obra Civil (MVP: Carreteras MXN)

Aplicación web interactiva de planificación, asignación de recursos y estimación de costos en tiempo real para infraestructura pesada (MVP enfocado en construcción de carreteras en pesos mexicanos, MXN).

## Arquitectura (Clean Architecture + Monorepo)

```text
construction-simulation/
├── packages/core/     # Dominio puro agnóstico al sector + Motor de Simulación (0 dependencias de framework/BD)
├── apps/api/          # Backend Fastify 5 + Drizzle ORM + PostgreSQL 16 + Optimistic Locking + Cola Asíncrona
└── apps/web/          # Frontend React + Vite + MapLibre GL JS (Satélite/Relieve 3D) + Turf.js + Zustand
```

### Extensibilidad Multi-Vertical
El motor (`SimulationEngine`) es 100% agnóstico al sector. Para agregar nuevas verticales (ej. `telecom_tower`, `mining_pit`), basta con:
1. Registrar un nuevo `ProjectType`, sus `WorkPhase` y su catálogo de `Resource`.
2. Implementar `SectorRuleProvider` y registrarlo en `SectorRuleRegistry`.

## Inicio Rápido

```bash
# 1. Instalar dependencias
pnpm install

# 2. Levantar PostgreSQL 16
pnpm db:up

# 3. Correr pruebas del motor de dominio y API
pnpm test

# 4. Ejecutar API (puerto 3001) y Web (puerto 5173) en paralelo
pnpm dev
```

## Funcionalidades del MVP
* **Mapa Geográfico Real (MapLibre GL JS):** Vista satelital real, topográfica/relieve, calles y modo terreno 3D sobre México.
* **Trazo Interactivo Punto A → Punto B:** Dibujo directo en mapa con cálculo geodésico real en kilómetros (`Turf.js`), división de tramos y configuración por tramo (carriles, terreno plano/lomerío/montañoso, superficie asfalto/concreto MR-45/terracería).
* **Catálogo Parametrizable en MXN:** Maquinaria (renta/hr, consumo de diésel, rendimiento por fase y terreno), materiales auto-calculados por volumen y cuadrillas de mano de obra con drag & drop al mapa o asignación rápida.
* **Presupuesto, Cronograma y Alertas en Vivo:** Recálculo instantáneo de costos, Gantt por fases y reglas de coherencia con corrección en un clic.
* **Gestión y Comparación de Escenarios:** Guardado en PostgreSQL con bloqueo optimista (`409 Conflict`), duplicación y comparador lado a lado (Costo vs. Plazo).
