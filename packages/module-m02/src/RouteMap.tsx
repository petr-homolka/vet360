import React, { useEffect, useRef, useState } from 'react';
import type Leaflet from 'leaflet';
import type { Client, Patient } from '@vet360/shared-domain';
import type { RouteOptimizationResult } from './types.js';

export const RouteMap: React.FC<{
  homeBase: { lat: number; lng: number };
  route: RouteOptimizationResult | null;
  selectedAltId: string;
  onSelectAlternative: (id: string) => void;
  clients: Client[];
  patients: Patient[];
  waypoints: Array<{ lat: number; lng: number }>;
  onAddWaypoint: (pt: { lat: number; lng: number }) => void;
  onMoveWaypoint: (index: number, pt: { lat: number; lng: number }) => void;
  onRemoveWaypoint: (index: number) => void;
  onAddClientStop: (clientId: string) => void;
  onRemoveClientStop: (clientId: string) => void;
  onAddMapStop?: (pt: { lat: number; lng: number }) => void;
  focusedStop?: { id: string; lat: number; lng: number; nonce: number } | null;
  fullHeight?: boolean;
}> = ({
  homeBase,
  route,
  selectedAltId,
  onSelectAlternative,
  clients,
  patients,
  waypoints,
  onAddWaypoint,
  onMoveWaypoint,
  onRemoveWaypoint,
  onAddClientStop,
  onRemoveClientStop,
  onAddMapStop,
  focusedStop,
  fullHeight = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [L, setL] = useState<typeof Leaflet | null>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const layerRef = useRef<Leaflet.LayerGroup | null>(null);
  const markersByStopIdRef = useRef<Map<string, Leaflet.Marker>>(new Map());
  const fittedRef = useRef(false);

  // Lazy-load Leaflet strictly in browser runtime (keeps Node/Vitest SSR-safe)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    void import('leaflet').then((mod) => {
      if (!cancelled) setL(mod.default);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!L || !containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [homeBase.lat, homeBase.lng],
      zoom: 10,
      zoomControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 18,
    }).addTo(map);
    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = group;

    // Google Maps style: right-click anywhere on the map to add a stop at that exact spot
    if (onAddMapStop) {
      map.on('contextmenu', (e: Leaflet.LeafletMouseEvent) => {
        const { lat, lng } = e.latlng;
        const wrap = document.createElement('div');
        wrap.style.fontFamily = 'Inter, sans-serif';
        wrap.style.minWidth = '175px';
        wrap.innerHTML = `<div style="font-size:12px;color:#696969;margin-bottom:6px;">${lat.toFixed(5)}, ${lng.toFixed(5)}</div>`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = '+ Přidat zastávku sem';
        btn.style.cssText =
          'width:100%;padding:7px 10px;border-radius:8px;border:none;background:#6358de;color:#fff;font-weight:600;font-size:13px;cursor:pointer;';
        btn.onclick = () => {
          map.closePopup();
          onAddMapStop({ lat, lng });
        };
        wrap.appendChild(btn);
        L.popup().setLatLng(e.latlng).setContent(wrap).openOn(map);
      });
    }

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      ro = new ResizeObserver(() => {
        map.invalidateSize({ animate: false });
      });
      ro.observe(containerRef.current);
    }

    return () => {
      ro?.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, [L, homeBase.lat, homeBase.lng]);

  // Redraw route layers cleanly
  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!L || !map || !group) return;
    group.clearLayers();
    markersByStopIdRef.current.clear();

    const boundsPoints: Leaflet.LatLngExpression[] = [[homeBase.lat, homeBase.lng]];
    const alts = route?.alternatives ?? [];

    // 1. Draw inactive alternatives first
    for (const alt of alts) {
      if (alt.id === selectedAltId || alt.geometry.length < 2) continue;
      const line = L.polyline(alt.geometry, {
        color: '#94a3b8',
        weight: 4,
        opacity: 0.72,
        dashArray: '8 6',
      }).addTo(group);
      line.bindTooltip(`${alt.label} · ${alt.totalKm} km (${alt.totalMinutes} min)`, {
        sticky: true,
      });
      line.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onSelectAlternative(alt.id);
      });
    }

    // 2. Draw active route polyline (click anywhere to insert draggable via-waypoint)
    const activeAlt = alts.find((a) => a.id === selectedAltId) ?? alts[0];
    const activeGeom =
      activeAlt?.geometry && activeAlt.geometry.length > 1
        ? activeAlt.geometry
        : route?.geometry ?? [];

    if (activeGeom.length > 1) {
      const activeLine = L.polyline(activeGeom, {
        color: 'var(--vet-iris)',
        weight: 5,
        opacity: 0.92,
      }).addTo(group);
      activeLine.bindTooltip('Klikněte na čáru pro úpravu trasy přetažením průjezdního bodu', {
        sticky: true,
      });
      activeLine.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onAddWaypoint({ lat: e.latlng.lat, lng: e.latlng.lng });
      });
      for (const pt of activeGeom) boundsPoints.push(pt);
    }

    // 3. Draggable via-waypoints
    waypoints.forEach((wp, idx) => {
      const wpIcon = L.divIcon({
        className: 'vet-map-wp-icon',
        html: '<div style="width:16px;height:16px;border-radius:999px;background:#ffffff;border:3px solid #6358de;box-shadow:0 2px 6px rgba(0,0,0,0.25);cursor:grab;"></div>',
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      });
      const marker = L.marker([wp.lat, wp.lng], { icon: wpIcon, draggable: true }).addTo(group);
      marker.bindTooltip(`Průjezdní bod #${idx + 1} (přetáhněte nebo kliknutím odeberte)`);
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onMoveWaypoint(idx, { lat: pos.lat, lng: pos.lng });
      });
      marker.on('click', () => onRemoveWaypoint(idx));
    });

    // 4. Home Base Marker
    const baseIcon = L.divIcon({
      className: 'vet-map-pin-icon',
      html: '<div style="width:28px;height:28px;border-radius:999px;background:#6358de;color:#ffffff;font-weight:700;font-size:13px;display:flex;align-items:center;justify-content:center;border:2px solid #ffffff;box-shadow:0 2px 8px rgba(99,88,222,0.38);">Z</div>',
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });
    L.marker([homeBase.lat, homeBase.lng], { icon: baseIcon })
      .addTo(group)
      .bindPopup('<strong>Výchozí základna praxe</strong><br/>Benešov');

    // 5. Active stops (clients & private)
    const activeClientIds = new Set<string>();
    for (const stop of route?.stops ?? []) {
      if (stop.clientId) activeClientIds.add(stop.clientId);
      boundsPoints.push([stop.lat, stop.lng]);
      const isPriv = stop.stopType === 'private';
      const bg = isPriv ? '#d97706' : 'var(--vet-iris)';
      const pin = L.divIcon({
        className: 'vet-map-pin-icon',
        html: `<div style="width:28px;height:28px;border-radius:999px;background:${bg};color:#ffffff;font-weight:700;font-size:13px;display:flex;align-items:center;justify-content:center;border:2px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.28);">${stop.order}</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      const marker = L.marker([stop.lat, stop.lng], { icon: pin }).addTo(group);
      markersByStopIdRef.current.set(stop.id, marker);

      const clientPatients = stop.clientId
        ? Array.isArray(stop.scheduledPatientIds)
          ? patients.filter(
              (p) => p.clientId === stop.clientId && stop.scheduledPatientIds!.includes(p.id)
            )
          : patients.filter((p) => p.clientId === stop.clientId)
        : [];
      const wrap = document.createElement('div');
      wrap.style.fontFamily = 'Inter, sans-serif';
      wrap.style.fontSize = '13px';
      wrap.innerHTML = `
        <div style="font-weight:700;margin-bottom:4px;">${stop.order}. ${stop.label}</div>
        ${stop.address ? `<div style="color:#696969;margin-bottom:4px;">${stop.address}</div>` : ''}
        <div style="color:#696969;margin-bottom:6px;">${stop.distanceKmFromPrev} km · ${stop.travelMinutesFromPrev} min jízdy${stop.visitDurationMinutes ? ` · ${stop.visitDurationMinutes} min návštěva` : ''}</div>
        ${
          clientPatients.length > 0
            ? `<div style="margin-bottom:8px;"><strong>Naplánovaní pacienti:</strong> ${clientPatients
                .map((p) => `${p.name} (${p.speciesName})`)
                .join(', ')}</div>`
            : ''
        }
      `;
      if (stop.clientId) {
        const cid = stop.clientId;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'Odebrat z trasy';
        btn.style.cssText =
          'padding:5px 10px;border-radius:8px;border:1px solid #e3e3e3;background:#ffffff;color:#cf1a3b;font-weight:600;cursor:pointer;';
        btn.onclick = () => onRemoveClientStop(cid);
        wrap.appendChild(btn);
      }
      marker.bindPopup(wrap);
    }

    // 6. Unscheduled clients / animals (grey pins ready to click & add)
    for (const c of clients) {
      if (c.gpsLat === undefined || c.gpsLng === undefined) continue;
      if (activeClientIds.has(c.id)) continue;
      boundsPoints.push([c.gpsLat, c.gpsLng]);
      const clientPatients = patients.filter((p) => p.clientId === c.id);
      const greyIcon = L.divIcon({
        className: 'vet-map-pin-icon',
        html: '<div style="width:22px;height:22px;border-radius:999px;background:#9ca3af;color:#ffffff;font-weight:700;font-size:12px;display:flex;align-items:center;justify-content:center;border:2px solid #ffffff;box-shadow:0 1px 4px rgba(0,0,0,0.22);">+</div>',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });
      const marker = L.marker([c.gpsLat, c.gpsLng], { icon: greyIcon }).addTo(group);
      const wrap = document.createElement('div');
      wrap.style.fontFamily = 'Inter, sans-serif';
      wrap.style.fontSize = '13px';
      wrap.innerHTML = `
        <div style="font-weight:700;margin-bottom:2px;">${c.displayName}</div>
        <div style="color:#696969;margin-bottom:6px;">${c.billingAddress.city} · mimo aktuální trasu</div>
        ${
          clientPatients.length > 0
            ? `<div style="margin-bottom:8px;"><strong>Pacienti:</strong> ${clientPatients
                .map((p) => `${p.name} (${p.speciesName})`)
                .join(', ')}</div>`
            : ''
        }
      `;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '+ Přidat do trasy';
      btn.style.cssText =
        'padding:6px 12px;border-radius:10px;border:none;background:#1b1b1b;color:#ffffff;font-weight:600;cursor:pointer;';
      btn.onclick = () => onAddClientStop(c.id);
      wrap.appendChild(btn);
      marker.bindPopup(wrap);
    }

    if (!fittedRef.current && boundsPoints.length > 1) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [36, 36] });
      fittedRef.current = true;
    }
  }, [
    L,
    clients,
    homeBase.lat,
    homeBase.lng,
    onAddClientStop,
    onAddWaypoint,
    onMoveWaypoint,
    onRemoveClientStop,
    onRemoveWaypoint,
    onSelectAlternative,
    patients,
    route,
    selectedAltId,
    waypoints,
  ]);

  useEffect(() => {
    if (!focusedStop || !mapRef.current) return;
    const map = mapRef.current;
    containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    map.flyTo([focusedStop.lat, focusedStop.lng], Math.max(map.getZoom(), 13), {
      duration: 0.6,
    });
    const marker = markersByStopIdRef.current.get(focusedStop.id);
    if (marker) {
      window.setTimeout(() => {
        marker.openPopup();
      }, 250);
    }
  }, [focusedStop]);

  return (
    <div
      ref={containerRef}
      className={fullHeight ? 'vet-route-map-canvas vet-route-map-canvas-full' : 'vet-route-map-canvas'}
      aria-label="Interaktivní mapa trasy výjezdů"
    />
  );
};
