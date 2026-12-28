"""Refresh the published feeds while keeping working data on individual download failures."""
from argparse import ArgumentParser
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from zoneinfo import ZoneInfo

from build import ROOT, extract, fetch_feed, stop_features, write_json

DATA = ROOT / 'docs/data'


def download(source, directory):
    path = directory / (source['id'] + '.zip')
    try:
        fetch_feed(source, directory)
    except Exception as error:
        print(f"::warning::{source['id']}: {error}; retaining published data")
        return None
    return path


def refresh_city(city, paths, today, sample_date):
    city_id = city['id']
    prior = json.loads((DATA / f'{city_id}.json').read_text())
    prior_geometry = json.loads((DATA / f'geo-{city_id}.json').read_text())
    feeds, geometry = list(prior), dict(prior_geometry)
    current = today.strftime('%Y%m%d')
    for source in city['feeds']:
        path = paths.get(source['id'])
        if path is None:
            continue
        try:
            candidate = extract(path, city, source)
            if not candidate:
                raise ValueError('no usable journeys')
            shape = json.loads(json.dumps(candidate.pop('geometry')))
            if candidate['to'] < current:
                print(f"::warning::{city_id}/{source['id']}: latest file expires {candidate['to']}")
                continue
        except Exception as error:
            print(f"::warning::{city_id}/{source['id']}: {error}; retaining published data")
            continue
        versions = [f for f in feeds if f.get('sourceId', f['id']) == source['id']]
        if versions and candidate['from'] < max(f['from'] for f in versions):
            continue
        same_start = next((f for f in versions if f['from'] == candidate['from']), None)
        if source.get('overlay') and versions:
            same_start = versions[0]
        if same_start:
            if candidate['from'] == same_start['from']:
                candidate['id'] = same_start['id']
            else:
                candidate['id'] = f"{source['id']}-{candidate['from']}"
                geometry.pop(same_start['id'], None)
            if 'sourceId' in same_start:
                candidate['sourceId'] = source['id']
            if candidate == same_start and shape == geometry.get(candidate['id']):
                continue
            feeds[feeds.index(same_start)] = candidate
        else:
            candidate['sourceId'] = source['id']
            candidate['id'] = f"{source['id']}-{candidate['from']}"
            feeds.append(candidate)
        geometry[candidate['id']] = shape
        print(f"{city_id}/{candidate['id']}: {candidate['from']}–{candidate['to']}")

    cutoff = (today - timedelta(days=45)).strftime('%Y%m%d')
    history = sample_date.replace('-', '')
    # Retain the documented sample and recent search dates, while bounding superseded snapshots.
    later = {}
    for feed in sorted(feeds, key=lambda f: f['from'], reverse=True):
        group = feed['series']
        later.setdefault(group, [])
        if not feed.get('overlay'):
            later[group].append(feed['from'])
    retained = []
    for feed in feeds:
        successors = [date for date in later[feed['series']] if date > feed['from']]
        successor = min(successors, default='99999999')
        kept_sample = feed['from'] <= history <= feed['to'] and history < successor
        if kept_sample or (feed['to'] >= cutoff and successor >= cutoff) or (
                not feed.get('overlay') and successor == '99999999'):
            retained.append(feed)
    geometry = {f['id']: geometry[f['id']] for f in retained}
    changed = retained != prior or geometry != prior_geometry
    if changed:
        write_json(DATA / f'{city_id}.json', retained)
        write_json(DATA / f'geo-{city_id}.json', geometry)
    return retained, changed


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--feeds', type=Path, help='Use already downloaded ZIPs instead of fetching')
    args = parser.parse_args()
    today = datetime.now(ZoneInfo('Asia/Tokyo')).date()
    config = json.loads((ROOT / 'regions.json').read_text())
    catalog = json.loads((DATA / 'catalog.json').read_text())
    sample_date = catalog.get('sampleDate', catalog['built'])
    sources = {s['id']: s for city in config for s in city['feeds']}
    with TemporaryDirectory() as folder:
        if args.feeds:
            paths = {id: args.feeds / f'{id}.zip' for id in sources if (args.feeds / f'{id}.zip').is_file()}
        else:
            with ThreadPoolExecutor(max_workers=5) as pool:
                files = pool.map(lambda source: download(source, Path(folder)), sources.values())
                paths = dict(zip(sources, files))
        changed = False
        features = []
        for city in config:
            feeds, updated = refresh_city(city, paths, today, sample_date)
            changed |= updated
            for feed in feeds:
                features.extend(stop_features(city, feed))
        if changed:
            write_json(DATA / 'stops.geojson', {'type': 'FeatureCollection', 'features': features})
            write_json(DATA / 'catalog.json', {**catalog, 'sampleDate': sample_date, 'built': today.isoformat()})


if __name__ == '__main__':
    main()
