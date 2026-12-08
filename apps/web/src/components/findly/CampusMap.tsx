import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapContainer, Marker, Popup, TileLayer, useMapEvents } from 'react-leaflet';

// Fix default Leaflet marker icon URLs in Vite builds
const defaultIcon = L.divIcon({
  className: 'findly-map-pin',
  html: `<div style="width:16px;height:16px;border-radius:9999px;background:#8B5CF6;border:3px solid #F8FAFC;box-shadow:0 2px 8px rgba(0,0,0,0.45);"></div>`,
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

const foundIcon = L.divIcon({
  className: 'findly-map-pin-found',
  html: `<div style="width:16px;height:16px;border-radius:9999px;background:#38BDF8;border:3px solid #F8FAFC;box-shadow:0 2px 8px rgba(0,0,0,0.45);"></div>`,
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

const handoverIcon = L.divIcon({
  className: 'findly-map-pin-handover',
  html: `<div style="width:18px;height:18px;border-radius:9999px;background:#22C55E;border:3px solid #F8FAFC;box-shadow:0 2px 8px rgba(0,0,0,0.45);"></div>`,
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

export interface MapMarkerItem {
  id: string;
  title: string;
  subtitle?: string;
  kind: 'lost' | 'found' | 'handover';
  lat: number;
  lng: number;
}

function ClickSelector({ onSelect }: { onSelect?: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(e) {
      if (onSelect) onSelect(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

interface CampusMapProps {
  center?: [number, number];
  zoom?: number;
  markers?: MapMarkerItem[];
  heightClass?: string;
  onSelectCoordinates?: (lat: number, lng: number) => void;
  selectedCoordinates?: [number, number] | null;
}

export function CampusMap({
  center = [12.9716, 77.5946],
  zoom = 16,
  markers = [],
  heightClass = 'h-80',
  onSelectCoordinates,
  selectedCoordinates,
}: CampusMapProps) {
  return (
    <div className={`w-full ${heightClass} rounded-xl overflow-hidden border border-border relative z-0`}>
      <MapContainer center={center} zoom={zoom} className="h-full w-full" scrollWheelZoom={false}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {onSelectCoordinates && <ClickSelector onSelect={onSelectCoordinates} />}
        {selectedCoordinates && (
          <Marker position={selectedCoordinates} icon={defaultIcon}>
            <Popup>Selected approximate location</Popup>
          </Marker>
        )}
        {markers.map((m) => (
          <Marker
            key={m.id}
            position={[m.lat, m.lng]}
            icon={m.kind === 'found' ? foundIcon : m.kind === 'handover' ? handoverIcon : defaultIcon}
          >
            <Popup>
              <div className="text-xs">
                <p className="font-semibold">{m.title}</p>
                {m.subtitle && <p className="text-slate-600">{m.subtitle}</p>}
              </div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}
