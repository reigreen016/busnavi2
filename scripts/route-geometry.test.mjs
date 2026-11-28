import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {directJourneys} from '../docs/journeys.mjs';
import {routeSegment} from '../docs/route-geometry.mjs';

test('距離指定のある形状を乗降位置で切り出す', () => {
  const feed = {
    patterns: [['s', [[1, 34, 132.001, 1], [2, 34, 132.003, 3]]]],
    shapes: {s: [[34, 132, 0], [34, 132.002, 2], [34, 132.004, 4]]}
  };
  const segment = routeSegment(feed, 0, 1, 2);
  assert.equal(segment.kind, 'shape');
  assert.equal(segment.points.length, 3);
  assert.ok(Math.abs(segment.points[0][1] - 132.001) < 0.000001);
  assert.ok(Math.abs(segment.points[2][1] - 132.003) < 0.000001);
});

test('循環便では停車順に沿って同じ位置を2度通る形状を切り出す', () => {
  const shape = [[34, 132], [34, 132.005], [34.005, 132.005], [34, 132], [33.995, 132]];
  const feed = {
    patterns: [['s', shape.map(([lat, lon], index) => [index + 1, lat, lon])]],
    shapes: {s: shape}
  };
  assert.deepEqual(routeSegment(feed, 0, 4, 5), {kind: 'shape', points: shape.slice(3)});
  assert.deepEqual(routeSegment(feed, 0, 1, 4), {kind: 'shape', points: shape.slice(0, 4)});
});

test('形状が停車順と一致しない場合は停留所座標を使う', () => {
  const feed = {
    patterns: [['s', [[1, 34, 132.02], [2, 34, 132.03], [3, 34, 132.04]]]],
    shapes: {s: [[34, 132], [34, 132.001]]}
  };
  assert.deepEqual(routeSegment(feed, 0, 1, 3),
    {kind: 'stops', points: [[34, 132.02], [34, 132.03], [34, 132.04]]});
  assert.equal(routeSegment(feed, 0, 3, 1), null);
});

const read = name => JSON.parse(readFileSync(new URL('../docs/data/' + name + '.json', import.meta.url), 'utf8'));
for (const [city, to, kind] of [['hiroshima', 'kamiya', 'shape'], ['sendai', 'kencho', 'stops']]) {
  test(city + 'の公開ダイヤを選ぶと対応する経路を表示できる', () => {
    const [ride] = directJourneys(read(city), 'station', to, '2026-11-30', 28800);
    const data = read('geo-' + city)[ride.feedId];
    const segment = routeSegment(data, ride.pattern, ride.boardSeq, ride.alightSeq);
    assert.equal(segment.kind, kind);
    assert.ok(segment.points.length >= 2);
    assert.ok(data.platforms.length > 1);
  });
}
