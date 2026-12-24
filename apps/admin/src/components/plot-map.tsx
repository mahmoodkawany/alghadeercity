'use client';
import 'maplibre-gl/dist/maplibre-gl.css';
import * as maplibregl from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import { boundsOf, facilityFill, fillByHeat, fillByStatus, layersFC, mapColors, propertiesFC, type Bounds, type MapLayer, type MapProperty } from '@alghadeer/shared';
maplibregl.setWorkerUrl('/maplibre/maplibre-gl-worker.mjs');
export function PlotMap({ properties, layers, selected, onSelect, heat, draw, onDraw, pins, className = 'h-[560px]' }: { properties: MapProperty[]; layers: MapLayer[]; selected?: string | null; onSelect?: (id: string) => void; heat?: Map<string, number>; draw?: [number, number][] | null; onDraw?: (p: [number, number][]) => void; pins?: { lng: number; lat: number; label: string; off?: boolean }[]; className?: string }) {
  const el = useRef<HTMLDivElement>(null), map = useRef<maplibregl.Map | null>(null), ready = useRef(false), fitted = useRef(false), last = useRef({ properties, layers, selected, heat, draw, onSelect, onDraw });
  last.current = { properties, layers, selected, heat, draw, onSelect, onDraw };
  const sync = () => { const m = map.current; if (!m || !ready.current) return; const s = last.current, src = (id: string) => m.getSource(id) as maplibregl.GeoJSONSource;
    src('plots').setData(propertiesFC(s.properties, s.heat)); src('base').setData(layersFC(s.layers)); m.setFilter('selected', ['==', ['get', 'id'], s.selected ?? '']); m.setPaintProperty('plots', 'fill-color', (s.heat ? fillByHeat : fillByStatus) as never);
    const d = s.draw ?? []; src('draw').setData({ type: 'FeatureCollection', features: d.length ? [{ type: 'Feature', properties: {}, geometry: d.length > 2 ? { type: 'Polygon', coordinates: [[...d, d[0]!]] } : { type: 'LineString', coordinates: d } }, ...d.map((c) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Point' as const, coordinates: c } }))] : [] });
    m.getCanvas().style.cursor = s.draw ? 'crosshair' : '';
    if (!fitted.current && s.properties.length) { const b = boundsOf(s.properties.map((p) => p.geometry)); if (b) { m.fitBounds(b, { padding: 30, animate: false }); m.setMaxBounds(pad(b)); fitted.current = true; } } };
  const focus = (duration: number) => { const s = last.current, p = s.properties.find((x) => x.id === s.selected), b = p && boundsOf([p.geometry]); if (b && ready.current) map.current?.fitBounds(b, { maxZoom: 18.4, padding: 80, duration }); };
  useEffect(() => {
    const m = new maplibregl.Map({ container: el.current!, attributionControl: false, center: [0, 0], zoom: 15, maxZoom: 22, dragRotate: false, style: { version: 8, sources: { base: { type: 'geojson', data: layersFC([]) }, plots: { type: 'geojson', data: propertiesFC([]) }, draw: { type: 'geojson', data: layersFC([]) } }, layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': mapColors.ground } }, { id: 'block', type: 'fill', source: 'base', filter: ['==', ['get', 'layer'], 'block'], paint: { 'fill-color': mapColors.block } },
      { id: 'street', type: 'line', source: 'base', filter: ['==', ['get', 'layer'], 'street'], paint: { 'line-color': mapColors.street, 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 14, 1.3, 20, 80] } }, { id: 'facility', type: 'fill', source: 'base', filter: ['==', ['get', 'layer'], 'facility'], paint: { 'fill-color': facilityFill as never } },
      { id: 'plots', type: 'fill', source: 'plots', paint: { 'fill-color': fillByStatus as never } }, { id: 'plot-line', type: 'line', source: 'plots', paint: { 'line-color': mapColors.plotLine, 'line-width': 1.2 } }, { id: 'selected', type: 'line', source: 'plots', filter: ['==', ['get', 'id'], ''], paint: { 'line-color': mapColors.selected, 'line-width': 4 } },
      { id: 'marks', type: 'symbol', source: 'plots', maxzoom: 17, layout: { 'text-field': ['get', 'mark'], 'text-size': 13, 'text-font': ['sans-serif'], 'text-allow-overlap': true }, paint: { 'text-color': ['match', ['get', 'status'], 'reserved', '#102D49', '#FFFFFF'] } },
      { id: 'labels', type: 'symbol', source: 'plots', minzoom: 17, layout: { 'text-field': ['get', 'label'], 'text-size': ['interpolate', ['linear'], ['zoom'], 17, 9, 19, 17], 'text-font': ['sans-serif'], 'text-allow-overlap': true }, paint: { 'text-color': heat ? '#102D49' : ['match', ['get', 'status'], 'reserved', '#102D49', '#FFFFFF'] } },
      { id: 'draw-f', type: 'fill', source: 'draw', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#102D49', 'fill-opacity': 0.25 } }, { id: 'draw-l', type: 'line', source: 'draw', paint: { 'line-color': '#102D49', 'line-width': 2 } }, { id: 'draw-p', type: 'circle', source: 'draw', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#C49A55', 'circle-stroke-width': 2, 'circle-stroke-color': '#102D49' } }] } });
    map.current = m; m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-left'); m.touchZoomRotate.disableRotation();
    m.on('load', () => { ready.current = true; sync(); focus(0); }); m.on('click', (e) => { const s = last.current; if (s.draw) s.onDraw?.([...s.draw, [+e.lngLat.lng.toFixed(7), +e.lngLat.lat.toFixed(7)]]); else { const f = m.queryRenderedFeatures(e.point, { layers: ['plots'] })[0]; if (f) s.onSelect?.(String(f.properties.id)); } });
    m.on('mousemove', 'plots', () => { if (!last.current.draw) m.getCanvas().style.cursor = 'pointer'; }); m.on('mouseleave', 'plots', () => { if (!last.current.draw) m.getCanvas().style.cursor = ''; });
    return () => { ready.current = false; fitted.current = false; m.remove(); map.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(sync, [properties, layers, selected, heat, draw]);
  useEffect(() => { const m = map.current; if (!m || !pins) return; const list = pins.map((p) => { const d = document.createElement('div'); d.textContent = p.label; d.className = `rounded-full border-2 border-gold px-2.5 py-1 text-sm font-bold shadow ${p.off ? 'bg-bad text-white' : 'bg-navy text-white'}`; return new maplibregl.Marker({ element: d }).setLngLat([p.lng, p.lat]).addTo(m); }); return () => list.forEach((x) => x.remove()); }, [pins]);
  useEffect(() => focus(500), [selected]);
  return <div className={`relative overflow-hidden rounded-xl border border-line ${className}`}><div ref={el} className="h-full w-full" role="application" aria-label="خريطة القطع. استعمل الجدول للوصول بلوحة المفاتيح." /></div>;
}
const pad = ([[a, b], [c, d]]: Bounds): Bounds => { const x = (c - a) * 0.8, y = (d - b) * 0.8; return [[a - x, b - y], [c + x, d + y]]; };
