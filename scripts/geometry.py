"""Serialize the GTFS paths and boarding locations used by the map."""
from collections import defaultdict
from math import cos, radians
from unicodedata import normalize


def coordinates(row):
    if not row['stop_lat'] or not row['stop_lon']:
        return None
    lat, lon = float(row['stop_lat']), float(row['stop_lon'])
    if 20 <= lat <= 46 and 122 <= lon <= 154:
        return round(lat, 6), round(lon, 6)
    return None


def measured(value):
    return round(float(value), 6) if value else None


def extract_geometry(archive, rows, trips, selected, places, hub_stops, bus_routes):
    """Group identical stop sequences and load only the referenced shapes."""
    trip_ids = {trip[0] for trip in selected}
    paths = defaultdict(list)
    boarding = set()
    nearby = set(hub_stops)
    # Collect the other stops close to any configured boarding area, across all operators.
    centers = {(lat, lon) for _, _, lat, lon, _ in hub_stops.values()}
    for stop_id, (_, code, lat, lon) in places.items():
        if code and any(
            abs(lat - a) <= .0045 and (lat - a) ** 2 + ((lon - b) * cos(radians(a))) ** 2 <= .0045 ** 2
            for a, b in centers
        ):
            nearby.add(stop_id)

    for row in rows(archive, 'stop_times'):
        stop_id = row['stop_id']
        if stop_id not in places:
            continue
        trip = trips.get(row['trip_id'])
        if (stop_id in nearby and trip and trip['route_id'] in bus_routes
                and row.get('pickup_type', '') in ('', '0') and row['departure_time']):
            boarding.add(stop_id)
        if row['trip_id'] in trip_ids:
            _, _, lat, lon = places[stop_id]
            paths[row['trip_id']].append((
                int(row['stop_sequence']), lat, lon, measured(row.get('shape_dist_traveled'))
            ))

    patterns = []
    lookup = {}
    shape_ids = set()
    for result in selected:
        trip_id = result[0]
        path = tuple(sorted(paths[trip_id]))
        shape_id = trips[trip_id].get('shape_id') or ''
        key = (shape_id, path)
        if key not in lookup:
            lookup[key] = len(patterns)
            patterns.append(key)
            if shape_id:
                shape_ids.add(shape_id)
        result.append(lookup[key])

    shapes = defaultdict(list)
    for row in rows(archive, 'shapes'):
        sid = row['shape_id']
        if sid not in shape_ids:
            continue
        shapes[sid].append((
            int(row['shape_pt_sequence']), round(float(row['shape_pt_lat']), 6),
            round(float(row['shape_pt_lon']), 6), measured(row.get('shape_dist_traveled'))
        ))
    return {
        'patterns': patterns,
        'shapes': {sid: [point[1:] for point in sorted(points)] for sid, points in shapes.items()},
        'platforms': sorted({places[stop_id] for stop_id in boarding})
    }


def read_places(archive, rows):
    places = {}
    for row in rows(archive, 'stops'):
        if row.get('location_type', '') not in ('', '0'):
            continue
        point = coordinates(row)
        if point:
            places[row['stop_id']] = (
                row['stop_name'], normalize('NFKC', row.get('platform_code', '').strip()), *point
            )
    return places
