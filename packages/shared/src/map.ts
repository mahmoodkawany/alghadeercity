import { colors } from './tokens.ts';
import type { MapLayer, MapProperty } from './types.ts';
// بيانات الخريطة وطبقاتها مشتركة بين MapLibre GL (ويب) وMapLibre React Native
export type FC = { type: 'FeatureCollection'; features: { type: 'Feature'; id?: string; properties: Record<string, unknown>; geometry: never }[] };
/** رمز إلى جانب اللون كي لا تعتمد الحالة على اللون وحده */
export const statusSymbol: Record<string, string> = { available: '', reserved: '•', sold: '×', blocked: '–' };
export function propertiesFC(list: MapProperty[], heat?: Map<string, number>): FC {
  return { type: 'FeatureCollection', features: list.filter((p) => p.geometry).map((p) => ({ type: 'Feature', properties: { id: p.id, number: p.number, status: p.status, mark: statusSymbol[p.status], label: `${p.number}${statusSymbol[p.status] ? `\n${statusSymbol[p.status]}` : ''}`, heat: heat?.get(p.id) ?? heat?.get(p.street_id ?? '') ?? 0 }, geometry: p.geometry as never })) };
}
export const layersFC = (l: MapLayer[]): FC => ({ type: 'FeatureCollection', features: l.map((x) => ({ type: 'Feature', properties: { layer: x.layer, name: x.name, kind: x.kind ?? '' }, geometry: x.geometry as never })) });
export const fillByStatus = ['match', ['get', 'status'], 'available', colors.available, 'reserved', colors.reserved, 'sold', colors.sold, colors.blocked];
export const heatScale: [number, string][] = [[0, '#EEF2F5'], [0.25, '#F3DFB8'], [0.5, '#E0A95A'], [0.75, '#C8683F'], [1, '#8F2F22']];
export const fillByHeat = ['interpolate', ['linear'], ['get', 'heat'], ...heatScale.flat()];
export const facilityFill = ['match', ['get', 'kind'], 'park', '#B9D3BC', 'school', '#C9D4E3', 'mosque', '#DCD3BE', '#D5DCE1'];
export const mapColors = { ground: '#E9EEEB', block: '#DCE4DF', street: '#FFFFFF', plotLine: '#FFFFFF', selected: colors.navy };
