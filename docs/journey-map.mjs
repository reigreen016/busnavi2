import {routeSegment} from './route-geometry.mjs';

const tileSource = 'https://tiles.openfreemap.org/planet';
const attribution = '<a href="https://openfreemap.org/">OpenFreeMap</a> ' +
  '© <a href="https://openmaptiles.org/">OpenMapTiles</a> · Data from ' +
  '<a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

const baseStyles = {
  water: {fill: true, stroke: false, fillColor: '#dce8ef', fillOpacity: 1},
  waterway: {color: '#d5e4ed', weight: 1.4, opacity: 1},
  park: {fill: true, stroke: false, fillColor: '#eaf0e7', fillOpacity: .8},
  building: (_, zoom) => zoom >= 14 ?
    {fill: true, stroke: false, fillColor: '#e6e7e7', fillOpacity: .9} : [],
  transportation: ({class: type}, zoom) => {
    if (type === 'rail' || type === 'transit') return {color: '#c2c9ce', weight: 1.1, dashArray: '3 3'};
    if (['motorway', 'trunk', 'primary', 'secondary', 'tertiary'].includes(type)) {
      return {color: '#bfc9d1', weight: zoom >= 13 ? 1.8 : 1.1, opacity: .9};
    }
    if ((type === 'minor' && zoom >= 12) || (type === 'service' && zoom >= 14)) {
      return {color: '#ccd5db', weight: .9, opacity: .85};
    }
    return [];
  }
};

export function platformLabel(code) {
  return code + (/^\d+$/.test(code) ? '番のりば' : 'のりば');
}

const pointOf = stop => [stop[2], stop[3]];
const stopLabel = stop => stop[0] + (stop[1] ? ' ' + platformLabel(stop[1]) : '');

function markerIcon(L, label, classes, title) {
  const content = document.createElement('span');
  content.className = 'map-pin ' + classes;
  content.textContent = label;
  content.title = title;
  return L.divIcon({html: content, iconSize: [0, 0], iconAnchor: [0, 0]});
}

async function addBasemap(L, map, mapElement) {
  try {
    const response = await fetch(tileSource);
    if (!response.ok) throw new Error('tile catalog');
    const {tiles, minzoom, maxzoom} = await response.json();
    if (!tiles?.[0]) throw new Error('tile template');
    const layer = L.vectorGrid.protobuf(tiles[0], {
      rendererFactory: L.svg.tile,
      className: 'map-base',
      minZoom: minzoom,
      maxNativeZoom: maxzoom,
      maxZoom: 19,
      vectorTileLayerStyles: new Proxy(baseStyles, {
        get: (styles, name) => styles[name] || []
      }),
      attribution
    });
    layer.on('tileerror', () => mapElement.classList.add('tile-unavailable'));
    layer.on('tileload', () => mapElement.classList.remove('tile-unavailable'));
    const scaleRoads = () => {
      const scale = 2 ** (Math.min(0, maxzoom - map.getZoom()) / 1.35);
      mapElement.style.setProperty('--base-stroke-scale', String(scale));
    };
    map.on('zoomend', scaleRoads);
    scaleRoads();
    layer.addTo(map);
  } catch {
    mapElement.classList.add('tile-unavailable');
  }
}

export function createJourneyMap(L, loadGeometry) {
  const surface = document.getElementById('map');
  const caption = document.getElementById('map-caption');
  const routeNote = document.getElementById('route-note');
  const locationNote = document.getElementById('location-note');
  const locate = document.getElementById('locate');
  const controls = [...document.querySelectorAll('[data-map-view]')];
  if (!L) {
    surface.classList.add('tile-unavailable');
    locate.disabled = true;
    return {show() {}};
  }

  const map = L.map(surface, {scrollWheelZoom: false, minZoom: 4, maxZoom: 19, zoomControl: false})
    .setView([34.397, 132.463], 14);
  // Lucide plus and minus, see vendor/Lucide-LICENSE.
  L.control.zoom({
    position: 'topright',
    zoomInText: '<svg class="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>',
    zoomOutText: '<svg class="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/></svg>',
    zoomInTitle: '拡大',
    zoomOutTitle: '縮小'
  }).addTo(map);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com/">Leaflet</a>');
  const routeLayer = L.layerGroup().addTo(map);
  const nearbyLayer = L.layerGroup().addTo(map);
  const selectedLayer = L.layerGroup().addTo(map);
  const locationLayer = L.layerGroup().addTo(map);
  addBasemap(L, map, surface);

  let selected, route, neighbors = [], view, revision = 0, userPosition;

  function refreshNearby() {
    nearbyLayer.clearLayers();
    if (!selected || map.getZoom() < 17) return;
    const active = [selected.board, selected.alight];
    const shown = [];
    const bounds = map.getBounds().pad(.04);
    for (const stop of neighbors) {
      const point = pointOf(stop);
      if (!bounds.contains(point) || !active.some(p => map.distance(pointOf(p), point) <= 500)) continue;
      const overlaps = other => {
        const distance = map.distance(pointOf(other), point);
        return stop[1] && stop[1] === other[1] && other[0] === stop[0] ? distance < 28 :
          distance < 12 && (!other[1] || !stop[1]);
      };
      if (active.some(overlaps) || shown.some(overlaps)) continue;
      shown.push(stop);
      L.marker(point, {
        icon: markerIcon(L, stop[1] || '', 'nearby' + (stop[1] ? '' : ' unnumbered'), stopLabel(stop)),
        keyboard: false, zIndexOffset: -100
      }).bindTooltip(stopLabel(stop)).addTo(nearbyLayer);
    }
  }
  map.on('moveend', refreshNearby);
  map.on('dragstart', () => { view = 'manual'; });

  function changeView(next) {
    if (!selected) return;
    view = next;
    for (const control of controls) control.setAttribute('aria-pressed', String(control.dataset.mapView === next));
    if (next === 'overview') {
      const points = [pointOf(selected.board), pointOf(selected.alight), ...(route?.points || [])];
      map.fitBounds(points, {padding: [39, 35], maxZoom: 16, animate: false});
    } else {
      map.setView(pointOf(selected[next]), 18, {animate: false});
    }
    refreshNearby();
  }

  for (const control of controls) control.addEventListener('click', () => changeView(control.dataset.mapView));

  function addStop(stop, type, label) {
    const location = pointOf(stop);
    const text = label + ' ' + stopLabel(stop);
    const marker = L.marker(location, {
      icon: markerIcon(L, type === 'board' ? stop[1] || '乗' : '降', type, text),
      title: text, zIndexOffset: 100
    });
    const popup = document.createElement('span');
    popup.textContent = text;
    marker.bindPopup(popup).addTo(selectedLayer);

    const captionButton = document.createElement('button');
    captionButton.className = 'stop-link';
    captionButton.type = 'button';
    captionButton.textContent = text;
    captionButton.addEventListener('click', () => changeView(type));
    return captionButton;
  }

  function showRoute(geometry) {
    route = routeSegment(geometry[selected.feedId], selected.pattern, selected.boardSeq, selected.alightSeq);
    if (!route) {
      routeNote.textContent = '経路データなし';
      return;
    }
    const solid = route.kind === 'shape';
    L.polyline(route.points, {weight: solid ? 7 : 5, color: '#fff', opacity: .94, interactive: false}).addTo(routeLayer);
    L.polyline(route.points, {
      weight: solid ? 3.5 : 2.5, color: solid ? '#2e609f' : '#718297',
      dashArray: solid ? null : '5 6', interactive: false
    }).addTo(routeLayer);
    routeNote.textContent = solid ? 'GTFSの走行経路' : '停車順（道路経路なし）';
    routeNote.dataset.kind = route.kind;
  }

  async function show(journey, context = {}) {
    const serial = ++revision;
    selected = journey;
    route = null;
    neighbors = [];
    routeLayer.clearLayers();
    nearbyLayer.clearLayers();
    selectedLayer.clearLayers();
    caption.replaceChildren();
    routeNote.textContent = '';
    routeNote.removeAttribute('data-kind');
    for (const control of controls) control.disabled = !journey;
    if (!journey) {
      if (context.origin) map.setView(pointOf(context.origin), 15, {animate: false});
      return;
    }
    const {city, feedIds} = context;
    caption.append(addStop(journey.board, 'board', '乗車'), addStop(journey.alight, 'alight', '降車'));
    changeView('overview');
    try {
      const geometry = await loadGeometry(city);
      if (serial !== revision) return;
      const ids = new Set([...feedIds, journey.feedId]);
      neighbors = [...ids].flatMap(id => geometry[id]?.platforms || [])
        .sort((a, b) => Number(Boolean(b[1])) - Number(Boolean(a[1])));
      showRoute(geometry);
      if (view === 'overview') changeView('overview');
      else refreshNearby();
    } catch {
      if (serial === revision) routeNote.textContent = '経路を読み込めませんでした';
    }
  }

  function showUserPosition() {
    view = 'location';
    controls.forEach(control => control.setAttribute('aria-pressed', 'false'));
    map.setView(userPosition, 17, {animate: false});
  }

  locate.addEventListener('click', () => {
    locationNote.replaceChildren();
    if (!navigator.geolocation) {
      locationNote.textContent = 'このブラウザでは現在地を取得できません。';
      return;
    }
    locate.disabled = true;
    locationNote.textContent = '現在地を取得中…';
    navigator.geolocation.getCurrentPosition(({coords}) => {
      locate.disabled = false;
      locationNote.textContent = '';
      userPosition = [coords.latitude, coords.longitude];
      locationLayer.clearLayers();
      L.circle(userPosition, {
        radius: coords.accuracy, color: '#2874b9', weight: 1, fillOpacity: .09, interactive: false
      }).addTo(locationLayer);
      L.marker(userPosition, {
        icon: markerIcon(L, '', 'position', '現在地'), title: '現在地', zIndexOffset: 200
      }).bindPopup('現在地').addTo(locationLayer);
      showUserPosition();
    }, error => {
      locate.disabled = false;
      locationLayer.clearLayers();
      locationNote.textContent = error.code === 1 ? '位置情報を許可すると現在地を表示できます。' : '現在地を取得できませんでした。';
      if (error.code === 1 && window.top !== window.self) {
        const external = document.createElement('a');
        external.href = location.href;
        external.target = '_blank';
        external.rel = 'noopener noreferrer';
        external.textContent = '別タブで開く';
        locationNote.append(' ', external);
      }
    }, {enableHighAccuracy: true, timeout: 10000, maximumAge: 15000});
  });

  return {show};
}
