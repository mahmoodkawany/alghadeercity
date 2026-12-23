import type { MapLayer, MapProperty } from '@alghadeer/shared';
export interface PlotMapProps { properties: MapProperty[]; layers: MapLayer[]; selected: string | null; onSelect: (id: string) => void }
