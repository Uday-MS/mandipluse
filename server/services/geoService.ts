import fs from 'fs';
import { resolveGeoJsonPath } from '../config/storage.ts';

type Point = [number, number];

function perpDistance(pt: Point, lineStart: Point, lineEnd: Point): number {
  const dx = lineEnd[0] - lineStart[0];
  const dy = lineEnd[1] - lineStart[1];
  if (dx === 0 && dy === 0) {
    return Math.hypot(pt[0] - lineStart[0], pt[1] - lineStart[1]);
  }
  const t = ((pt[0] - lineStart[0]) * dx + (pt[1] - lineStart[1]) * dy) / (dx * dx + dy * dy);
  const clamped = Math.max(0, Math.min(1, t));
  const projX = lineStart[0] + clamped * dx;
  const projY = lineStart[1] + clamped * dy;
  return Math.hypot(pt[0] - projX, pt[1] - projY);
}

function simplifyRing(ring: Point[], tolerance: number): Point[] {
  if (ring.length <= 4) return ring;
  let maxDist = 0;
  let index = 0;
  const end = ring.length - 1;
  for (let i = 1; i < end; i++) {
    const d = perpDistance(ring[i], ring[0], ring[end]);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > tolerance) {
    const left = simplifyRing(ring.slice(0, index + 1), tolerance);
    const right = simplifyRing(ring.slice(index), tolerance);
    return [...left.slice(0, -1), ...right];
  }
  return [ring[0], ring[end]];
}

function normalizeGeoStateName(raw: string): string {
  const map: Record<string, string> = {
    Orissa: 'Odisha',
    Uttaranchal: 'Uttarakhand',
    'NCT of Delhi': 'Delhi',
    Pondicherry: 'Puducherry',
    'Andaman and Nicobar': 'Andaman and Nicobar',
    'Jammu and Kashmir': 'Jammu and Kashmir',
  };
  return map[raw] ?? raw;
}

let cachedSimplifiedGeo: unknown = null;

export function getSimplifiedIndiaGeoJSON(): unknown {
  if (cachedSimplifiedGeo) return cachedSimplifiedGeo;

  const geoPath = resolveGeoJsonPath();
  if (!fs.existsSync(geoPath)) {
    return { type: 'FeatureCollection', features: [] };
  }

  const raw = JSON.parse(fs.readFileSync(geoPath, 'utf8')) as {
    type: string;
    features: Array<{
      type: string;
      properties: Record<string, unknown>;
      geometry: { type: string; coordinates: unknown };
    }>;
  };

  const tolerance = 0.08; // ~8km tolerance -> crisp state map at ~120KB
  const simplifiedFeatures = raw.features.map((feat) => {
    const rawName = String(
      feat.properties.NAME_1 || feat.properties.st_nm || feat.properties.name || 'Unknown'
    );
    const state = normalizeGeoStateName(rawName);
    const geom = feat.geometry;

    const simplifyPolygon = (rings: Point[][]) =>
      rings
        .map((r) => {
          const simp = simplifyRing(r, tolerance).map(
            ([x, y]) => [Number(x.toFixed(3)), Number(y.toFixed(3))] as Point
          );
          return simp.length >= 4 ? simp : null;
        })
        .filter((r): r is Point[] => r !== null);

    let newCoords = geom.coordinates;
    if (geom.type === 'Polygon') {
      newCoords = simplifyPolygon(geom.coordinates as Point[][]);
    } else if (geom.type === 'MultiPolygon') {
      newCoords = (geom.coordinates as Point[][][])
        .map((poly) => simplifyPolygon(poly))
        .filter((poly) => poly.length > 0);
    }

    return {
      type: 'Feature',
      properties: { state, rawName },
      geometry: { type: geom.type, coordinates: newCoords },
    };
  });

  cachedSimplifiedGeo = {
    type: 'FeatureCollection',
    features: simplifiedFeatures,
  };
  return cachedSimplifiedGeo;
}
