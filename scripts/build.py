"""Extract direct bus journeys between named hubs from approved GTFS feeds."""
import argparse
import csv
from collections import defaultdict
from datetime import datetime
from io import TextIOWrapper
import json
from pathlib import Path
from urllib.request import Request, urlopen
from zipfile import ZipFile
from zoneinfo import ZoneInfo

from geometry import extract_geometry, read_places

ROOT = Path(__file__).resolve().parents[1]
WEEK = ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')


def rows(archive, table):
    name = table + '.txt'
    if name in archive.namelist():
        with TextIOWrapper(archive.open(name), encoding='utf-8-sig', newline='') as stream:
            yield from csv.DictReader(stream)


def indexed(archive, table, key):
    return {row[key]: row for row in rows(archive, table)}


def seconds(time):
    if not time:
        return None
    h, m, s = map(int, time.split(':'))
    return h * 3600 + m * 60 + s


def fetch_feed(source, directory):
    path = directory / (source['id'] + '.zip')
    partial = path.with_suffix('.part')
    request = Request(source['download'], headers={'User-Agent': 'MayowanaiBusnavi/1.0 (GTFS schedule import)'})
    try:
        with urlopen(request, timeout=90) as response, partial.open('wb') as target:
            while chunk := response.read(1024 * 1024):
                target.write(chunk)
        with ZipFile(partial) as archive:
            if not {'stops.txt', 'trips.txt', 'stop_times.txt', 'routes.txt'} <= set(archive.namelist()):
                raise ValueError(f"{source['id']}: required GTFS files missing")
        partial.replace(path)
    finally:
        partial.unlink(missing_ok=True)


def extract(path, city, source):
    with ZipFile(path) as archive:
        calendar = indexed(archive, 'calendar', 'service_id')
        exceptions = defaultdict(dict)
        for row in rows(archive, 'calendar_dates'):
            exceptions[row['service_id']][row['date']] = int(row['exception_type'])
        info = next(rows(archive, 'feed_info'), {})
        start_days = [row['start_date'] for row in calendar.values()]
        end_days = [row['end_date'] for row in calendar.values()]
        start_days += [min(days) for days in exceptions.values()]
        end_days += [max(days) for days in exceptions.values()]
        first = info.get('feed_start_date') or min(start_days, default='')
        last = info.get('feed_end_date') or max(end_days, default='')
        if source.get('validFrom'):
            first = max(first, source['validFrom'])
        if source.get('validTo'):
            last = min(last, source['validTo'])
        if not first or not last or first > last:
            raise ValueError(f"{source['id']}: no validity interval")

        hubs_by_name = defaultdict(list)
        for hub in city['hubs']:
            for name in hub['names']:
                hubs_by_name[name].append(hub['id'])

        places = read_places(archive, rows)
        stops = {
            stop_id: [*place, hubs_by_name[place[0]]]
            for stop_id, place in places.items() if place[0] in hubs_by_name
        }

        routes = {row['route_id']: row for row in rows(archive, 'routes') if row['route_type'] == '3'}
        trips = indexed(archive, 'trips', 'trip_id')
        frequency = {row['trip_id'] for row in rows(archive, 'frequencies')}
        selected = defaultdict(list)
        ends = {}
        stop_limits = city.get('stopLimits')
        sequences = defaultdict(list)
        for row in rows(archive, 'stop_times'):
            trip_id = row['trip_id']
            seq = int(row['stop_sequence'])
            if stop_limits:
                sequences[trip_id].append(seq)
            stop_id = row['stop_id']
            if trip_id not in ends or seq > ends[trip_id][0]:
                ends[trip_id] = (seq, stop_id)
            if stop_id not in stops or trip_id in frequency:
                continue
            arrival, departure = seconds(row['arrival_time']), seconds(row['departure_time'])
            pickup = departure is not None and row.get('pickup_type', '') in ('0', '')
            dropoff = arrival is not None and row.get('drop_off_type', '') in ('0', '')
            if pickup or dropoff:
                selected[trip_id].append([
                    seq, stop_id, arrival, departure, int(pickup) + 2 * int(dropoff),
                    row.get('stop_headsign', '').strip()
                ])

        result = []
        used_services = {}
        used_stops = {}
        route_labels = {}
        for trip_id, events in selected.items():
            trip = trips[trip_id]
            route_id = trip['route_id']
            service = trip['service_id']
            if route_id not in routes or service not in calendar and service not in exceptions:
                continue
            events.sort()
            pickup_hubs = set()
            useful = False
            for _, stop_id, _, _, flags, _ in events:
                stop_hubs = set(stops[stop_id][4])
                if flags & 2 and pickup_hubs - stop_hubs:
                    useful = True
                    break
                if flags & 1:
                    pickup_hubs |= stop_hubs
            if not useful:
                continue
            if stop_limits:
                stop_order = {seq: index for index, seq in enumerate(sorted(sequences[trip_id]))}
                for event in events:
                    event.append(stop_order[event[0]])
            if service not in used_services:
                rule = calendar.get(service)
                used_services[service] = [
                    [rule['start_date'], rule['end_date'], ''.join(rule[d] for d in WEEK)] if rule else None,
                    exceptions.get(service, {})
                ]
            route = routes[route_id]
            if route_id not in route_labels:
                route_labels[route_id] = [route.get('route_short_name', ''), route.get('route_long_name', '')]
            for event in events:
                used_stops[event[1]] = stops[event[1]]
            end_seq, end_stop = ends[trip_id]
            terminal_hubs = stops[end_stop][4] if end_stop in stops else []
            result.append([trip_id, service, route_id, trip.get('trip_headsign', '').strip(),
                           end_seq, terminal_hubs, events])

        if not result:
            return None
        return {
            **{key: source[key] for key in ('id', 'name', 'url', 'license')},
            'series': source.get('series', source['id']),
            **({'overlay': True} if source.get('overlay') else {}),
            'from': first, 'to': last, 'stops': used_stops,
            'services': used_services, 'routes': route_labels, 'trips': result,
            **({'stopLimits': stop_limits} if stop_limits else {}),
            'geometry': extract_geometry(archive, rows, trips, result, places, stops, routes),
        }


def write_json(path, data):
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    temp.replace(path)


def stop_features(city, feed):
    for stop_id, (name, platform, lat, lon, places) in feed['stops'].items():
        yield {
            'type': 'Feature', 'id': f"{city['id']}:{feed['id']}:{stop_id}",
            'geometry': {'type': 'Point', 'coordinates': [lon, lat]},
            'properties': {
                'city': city['name'], 'stop': name, 'platform': platform,
                'hubs': ', '.join(places), 'provider': feed['name'],
                'source': feed['url'], 'license': feed['license']
            }
        }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--feeds', type=Path, default=ROOT / '.cache' / 'feeds')
    parser.add_argument('--download', action='store_true')
    args = parser.parse_args()
    config = json.loads((ROOT / 'regions.json').read_text(encoding='utf-8'))
    args.feeds.mkdir(parents=True, exist_ok=True)
    catalog = []
    cities = {}
    features = []
    for city in config:
        feeds = []
        for source in city['feeds']:
            if args.download:
                fetch_feed(source, args.feeds)
            data = extract(args.feeds / (source['id'] + '.zip'), city, source)
            if data:
                feeds.append(data)
        if not feeds:
            raise ValueError(f"{city['id']}: no direct journeys found")
        hubs = [{k: h[k] for k in ('id', 'name')} for h in city['hubs']]
        meta = {key: city[key] for key in ('id', 'name', 'region', 'default', 'examples')}
        catalog.append({**meta, 'hubs': hubs})
        cities[city['id']] = feeds
        for feed in feeds:
            features.extend(stop_features(city, feed))
    output = ROOT / 'docs' / 'data'
    output.mkdir(parents=True, exist_ok=True)
    for city_id, feeds in cities.items():
        write_json(output / f'geo-{city_id}.json', {feed['id']: feed.pop('geometry') for feed in feeds})
        write_json(output / f'{city_id}.json', feeds)
        print(city_id, sum(len(feed['trips']) for feed in feeds), 'trips', len(feeds), 'feeds')
    write_json(output / 'stops.geojson', {'type': 'FeatureCollection', 'features': features})
    write_json(output / 'catalog.json', {
        'built': datetime.now(ZoneInfo('Asia/Tokyo')).date().isoformat(), 'cities': catalog
    })


if __name__ == '__main__':
    main()
