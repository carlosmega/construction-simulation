import { lineString, point } from '@turf/helpers';
import turfLength from '@turf/length';
import turfAlong from '@turf/along';
import turfLineSlice from '@turf/line-slice';
import type { GeoPoint } from '@obrasim/core';

/**
 * Computes real-world geodesic length in kilometers along a polyline of GPS coordinates.
 */
export function computePolylineLengthKm(points: GeoPoint[]): number {
  if (points.length < 2) return 0;
  const line = lineString(points.map((p) => [p.lng, p.lat]));
  return Number(turfLength(line, { units: 'kilometers' }).toFixed(2));
}

/**
 * Returns the exact geographic midpoint along a road polyline for placing segment badges on the map.
 */
export function computePolylineMidpoint(points: GeoPoint[]): GeoPoint {
  if (points.length === 0) return { lng: -100.5, lat: 20.75 };
  if (points.length === 1) return points[0]!;
  const line = lineString(points.map((p) => [p.lng, p.lat]));
  const totalKm = turfLength(line, { units: 'kilometers' });
  const mid = turfAlong(line, totalKm / 2, { units: 'kilometers' });
  return {
    lng: mid.geometry.coordinates[0]!,
    lat: mid.geometry.coordinates[1]!,
  };
}

/**
 * Splits a road segment polyline cleanly into two contiguous halves along its real geodesic geometry.
 */
export function splitPolylineInHalf(points: GeoPoint[]): [GeoPoint[], GeoPoint[]] {
  if (points.length < 2) {
    return [points, points];
  }
  const line = lineString(points.map((p) => [p.lng, p.lat]));
  const totalKm = turfLength(line, { units: 'kilometers' });
  const startPt = point([points[0]!.lng, points[0]!.lat]);
  const endPt = point([points[points.length - 1]!.lng, points[points.length - 1]!.lat]);
  const midPt = turfAlong(line, totalKm / 2, { units: 'kilometers' });

  const firstHalf = turfLineSlice(startPt, midPt, line);
  const secondHalf = turfLineSlice(midPt, endPt, line);

  const toGeo = (coords: number[][]): GeoPoint[] =>
    coords.map((c) => ({ lng: Number(c[0]!.toFixed(6)), lat: Number(c[1]!.toFixed(6)) }));

  return [toGeo(firstHalf.geometry.coordinates), toGeo(secondHalf.geometry.coordinates)];
}
