import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {caseEvidence, directJourneys, feedsOnDay, isActive, japanNow} from '../docs/journeys.mjs';

const origin = ['駅', '2', 34, 132, ['origin']];
const destination = ['市役所', '', 34.1, 132.1, ['destination']];
const feed = {
  id: 'example', name: 'テスト', from: '20261101', to: '20261231',
  services: {daily: [['20261101', '20261231', '1111100'], {20261127: 2, 20261128: 1}]},
  stops: {a: origin, b: destination}, routes: {r: ['12', '路線名']},
  trips: [
    ['ok', 'daily', 'r', '終点行き', 4, [], [[1, 'a', 87599, 87600, 1, '停留所の表示'], [3, 'b', 88200, 88200, 2, '']]]
  ]
};

test('日本時間・例外運行日・24時超の便', () => {
  assert.equal(japanNow(new Date('2026-11-28T15:30:00Z')).date, '2026-11-29');
  assert.equal(isActive(feed, 'daily', '2026-11-27'), false);
  assert.equal(isActive(feed, 'daily', '2026-11-28'), true);
  assert.equal(isActive(feed, 'daily', '2027-01-01'), false);
  const [bus, extra] = directJourneys([feed], 'origin', 'destination', '2026-11-29');
  assert.equal(extra, undefined);
  assert.equal(bus.dep, 1200);
  assert.equal(bus.arr, 1800);
  assert.equal(bus.boardLabel, '停留所の表示');
  assert.equal(bus.onward, true);
  assert.deepEqual(directJourneys([feed], 'destination', 'origin', '2026-11-29'), []);
  assert.deepEqual(directJourneys([feed], 'origin', 'destination', '2026-11-29', 1201), []);
});

test('乗降不可を除き、同じ目的地を終点とする便を事例集計から外す', () => {
  const blocked = structuredClone(feed);
  blocked.trips[0][6][0][4] = 2;
  assert.deepEqual(directJourneys([blocked], 'origin', 'destination', '2026-11-29'), []);
  blocked.trips[0][6][0][4] = 1;
  blocked.trips[0][6][1][4] = 1;
  assert.deepEqual(directJourneys([blocked], 'origin', 'destination', '2026-11-29'), []);
  blocked.trips[0][6][1][4] = 2;
  blocked.trips[0][5] = ['destination'];
  const buses = directJourneys([blocked], 'origin', 'destination', '2026-11-29');
  assert.equal(buses.length, 1);
  assert.deepEqual(caseEvidence(buses), {platforms: [], signs: 0});
});

test('対象区間では停車順の番号に欠番があっても4つ目までを案内する', () => {
  const limited = {
    ...feed,
    stopLimits: {origin: {destination: 4}},
    trips: [
      ['short', 'daily', 'r', '', 65, [], [[10, 'a', 36000, 36000, 1, '', 0], [60, 'b', 36300, 36300, 2, '', 4]]],
      ['long', 'daily', 'r', '', 75, [], [[10, 'a', 36600, 36600, 1, '', 0], [70, 'b', 37200, 37200, 2, '', 5]]]
    ]
  };
  const search = data => directJourneys([data], 'origin', 'destination', '2026-11-30');
  assert.deepEqual(search(limited).map(bus => bus.dep), [36000]);
  assert.deepEqual(search({...limited, stopLimits: {}}).map(bus => bus.dep), [36000, 36600]);
});

test('同じ配信系列で改正日以降は新しいダイヤを優先する', () => {
  const previous = {...feed, id: 'before', series: 'region'};
  const revision = {...feed, id: 'after', series: 'region', from: '20261128'};
  const other = {...feed, id: 'other'};
  assert.deepEqual(feedsOnDay([previous, revision, other], '2026-11-27'), [previous, other]);
  assert.deepEqual(feedsOnDay([previous, revision, other], '2026-11-28'), [revision, other]);
});

test('期限切れの新ダイヤを旧版で補わず、期間限定ダイヤの終了後は通常ダイヤに戻る', () => {
  const regular = {...feed, id: 'regular', series: 'region', from: '20261101', to: '20261231'};
  const temporary = {...regular, id: 'temporary', from: '20261201', to: '20261203'};
  assert.deepEqual(feedsOnDay([regular, temporary], '2026-12-04'), []);
  assert.deepEqual(feedsOnDay([regular, {...temporary, overlay: true}], '2026-12-04'), [regular]);
});

const read = name => JSON.parse(readFileSync(new URL('../docs/data/' + name + '.json', import.meta.url), 'utf8'));
const catalog = read('catalog');
for (const region of catalog.cities) {
  test(region.name + 'の初期検索', () => {
    const feeds = read(region.id);
    const rows = directJourneys(feeds, ...region.default, catalog.sampleDate || catalog.built);
    assert.ok(rows.length > 0);
    for (const bus of rows) {
      assert.ok(bus.board[4].includes(region.default[0]));
      assert.ok(bus.alight[4].includes(region.default[1]));
      assert.ok(bus.dep <= bus.arr);
    }
  });
}
for (const entry of read('cases')) {
  test(entry.city + 'の事例と公開ダイヤが一致', () => {
    const evidence = caseEvidence(directJourneys(read(entry.city), entry.from, entry.to, entry.date));
    assert.deepEqual(evidence, {platforms: entry.platforms, signs: entry.signs});
  });
}
