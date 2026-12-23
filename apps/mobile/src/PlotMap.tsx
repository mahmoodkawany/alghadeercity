import { Camera, GeoJSONSource, Layer, Map, type CameraRef } from '@maplibre/maplibre-react-native';
import { useEffect, useMemo, useRef } from 'react';
import { StyleSheet } from 'react-native';
import { boundsOf, facilityFill, fillByStatus, layersFC, mapColors, propertiesFC, type Bounds } from '@alghadeer/shared';
import type { PlotMapProps } from './map-types';
import { SITE } from './supabase';
// literal: المكتبة على Android تقرأ مصفوفة النصوص المجردة تعبيراً، فيضيع اسم الخط
const FONT = ['literal', ['IBM Plex Sans Arabic SemiBold']] as never, style = { version: 8 as const, glyphs: `${SITE}/map-fonts/{fontstack}/{range}.pbf`, sources: {}, layers: [{ id: 'bg', type: 'background' as const, paint: { 'background-color': mapColors.ground } }] };
const flat = ([[w, s], [e, n]]: Bounds): [number, number, number, number] => [w, s, e, n], light = ['match', ['get', 'status'], 'reserved', '#102D49', '#FFFFFF'] as never;
export default function PlotMap({ properties, layers, selected, onSelect }: PlotMapProps) {
  const cam = useRef<CameraRef>(null), plots = useMemo(() => propertiesFC(properties) as unknown as GeoJSON.FeatureCollection, [properties]), base = useMemo(() => layersFC(layers) as unknown as GeoJSON.FeatureCollection, [layers]);
  const first = useRef<Bounds | null>(null); if (!first.current && properties.length) first.current = boundsOf(properties.map((p) => p.geometry));
  const all = useRef(properties); all.current = properties;
  const focus = () => { const p = all.current.find((x) => x.id === selected), b = p && boundsOf([p.geometry]); if (b) void cam.current?.setStop({ center: [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2], zoom: 18.2, duration: 500 }); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(focus, [selected]);
  if (!first.current) return null;
  return <Map style={StyleSheet.absoluteFill} mapStyle={style} touchRotate={false} touchPitch={false} logo={false} attribution={false} compass={false} onDidFinishLoadingMap={focus} accessibilityLabel="خريطة القطع. استعمل عرض القائمة مع قارئ الشاشة.">
    <Camera ref={cam} initialViewState={{ bounds: flat(first.current), padding: { top: 20, right: 20, bottom: 20, left: 20 } }} maxZoom={21} />
    <GeoJSONSource id="base" data={base}><Layer id="block" type="fill" filter={['==', ['get', 'layer'], 'block']} paint={{ 'fill-color': mapColors.block }} /><Layer id="street" type="line" filter={['==', ['get', 'layer'], 'street']} paint={{ 'line-color': mapColors.street, 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 14, 1.3, 20, 80] }} /><Layer id="fac" type="fill" filter={['==', ['get', 'layer'], 'facility']} paint={{ 'fill-color': facilityFill as never }} /></GeoJSONSource>
    <GeoJSONSource id="plots" data={plots} onPress={(e) => { const id = e.nativeEvent.features[0]?.properties?.id; if (id) onSelect(String(id)); }}><Layer id="plots-f" type="fill" paint={{ 'fill-color': fillByStatus as never }} /><Layer id="plots-l" type="line" paint={{ 'line-color': mapColors.plotLine, 'line-width': 1 }} /><Layer id="plots-s" type="line" filter={['==', ['get', 'id'], selected ?? '']} paint={{ 'line-color': mapColors.selected, 'line-width': 4 }} /></GeoJSONSource>
    {/* مصدر مستقل: على الجهاز لا تُرسم بلاطة المصدر حتى تصل خطوطها، فلا يجوز أن تنتظر ألوان القطع الأرقام. */}
    <GeoJSONSource id="labels" data={plots}><Layer id="plots-m" type="symbol" minzoom={15.6} maxzoom={17} layout={{ 'text-field': ['get', 'mark'], 'text-size': 12, 'text-allow-overlap': true, 'text-font': FONT }} paint={{ 'text-color': light }} /><Layer id="plots-t" type="symbol" minzoom={17} layout={{ 'text-field': ['get', 'label'], 'text-size': ['interpolate', ['linear'], ['zoom'], 17, 9, 19, 17], 'text-allow-overlap': true, 'text-font': FONT }} paint={{ 'text-color': light }} /></GeoJSONSource></Map>;
}
