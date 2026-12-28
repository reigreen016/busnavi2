import {clockSeconds, dateShift, directJourneys, feedsOnDay, japanNow, showTime} from './journeys.mjs?v=2';
import {createJourneyMap, platformLabel} from './journey-map.mjs';

const el = id => document.getElementById(id);
const state = {catalog: [], data: new Map(), revision: 0, current: true, result: [], choice: 0, limit: 4};
const form = el('search');
const query = new URLSearchParams(location.search);

function node(tag, content, className) {
  const element = document.createElement(tag);
  if (content !== undefined) element.textContent = content;
  if (className) element.className = className;
  return element;
}

function button(label, className, action) {
  const element = node('button', label, className);
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
}

function link(label, url) {
  const element = node('a', label);
  element.href = url;
  element.target = '_blank';
  element.rel = 'noopener noreferrer';
  return element;
}

async function loadFile(file) {
  const version = file === 'hiroshima' || file === 'cases' ? '?v=2' : '';
  const response = await fetch('data/' + file + '.json' + version);
  if (!response.ok) throw new Error(file + ': ' + response.status);
  return response.json();
}

function loadCity(id) {
  if (!state.data.has(id)) {
    state.data.set(id, loadFile(id).catch(error => {
      state.data.delete(id);
      throw error;
    }));
  }
  return state.data.get(id);
}

const currentCity = () => state.catalog.find(item => item.id === el('city').value);
const hubName = (city, id) => city.hubs.find(hub => hub.id === id)?.name || '';
const prettyDate = date => date.replaceAll('-', '/');
const gd = compact => compact.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1/$2/$3');
const geometryCache = new Map();
const journeyMap = createJourneyMap(window.L, id => {
  if (!geometryCache.has(id)) {
    geometryCache.set(id, loadFile('geo-' + id).catch(error => {
      geometryCache.delete(id);
      throw error;
    }));
  }
  return geometryCache.get(id);
});

function fillHubs(city, from = city.default[0], to = city.default[1]) {
  for (const [id, selected] of [['from', from], ['to', to]]) {
    el(id).replaceChildren(...city.hubs.map(hub => new Option(hub.name, hub.id)));
    el(id).value = hubName(city, selected) ? selected : city.default[id === 'from' ? 0 : 1];
  }
  quickChoices(city);
}

function quickChoices(city) {
  const from = el('from').value;
  const to = el('to').value;
  const suggested = [...new Set([...city.examples.map(item => item.to), ...city.hubs.map(hub => hub.id)])];
  el('quick').replaceChildren(...suggested.filter(id => id !== from).slice(0, 4).map(id => {
    const option = button(hubName(city, id), id === to ? 'active' : '', () => {
      el('to').value = id;
      search();
    });
    option.setAttribute('aria-pressed', String(id === to));
    return option;
  }));
}

function credits(feeds) {
  el('credits').replaceChildren(...feeds.map(feed => {
    const row = node('li');
    const licenseUrl = {
      'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
      'CC BY 2.1 JP': 'https://creativecommons.org/licenses/by/2.1/jp/',
      'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/'
    }[feed.license];
    row.append(link(feed.name, feed.url), '（', licenseUrl ? link(feed.license, licenseUrl) : feed.license,
      '） ', gd(feed.from), '〜', gd(feed.to));
    return row;
  }));
}

function setWhen(open) {
  el('when').hidden = !open;
  el('when-toggle').setAttribute('aria-expanded', String(open));
}

function saveQuery() {
  const params = new URLSearchParams();
  for (const id of ['city', 'from', 'to']) params.set(id, el(id).value);
  if (!state.current) {
    params.set('date', el('date').value);
    params.set('time', el('time').value);
  }
  history.replaceState(null, '', '?' + params);
}

function empty(title, message, next) {
  const row = node('div', undefined, 'empty');
  row.append(node('strong', title), node('div', message));
  if (next) row.append(button(prettyDate(next) + ' の便を見る →', 'text-button', () => {
    state.current = false;
    el('date').value = next;
    el('time').value = '00:00';
    setWhen(true);
    search();
  }));
  el('rides').replaceChildren(row);
  el('count').textContent = '';
  el('next-platforms').hidden = true;
  el('column-labels').hidden = true;
  el('announcement').textContent = title;
}

function makeRide(journey, index) {
  const [time, next] = showTime(journey.dep).split(' ');
  const item = button(undefined, 'ride', () => selectRide(index));
  item.setAttribute('aria-pressed', String(state.choice === index));
  const depart = node('span', time, 'ride-time');
  if (next) depart.append(node('small', next));
  const platform = node('span', journey.board[1] || '番号なし', 'platform' + (journey.board[1] ? '' : ' unknown'));
  const service = node('span');
  service.append(node('span', journey.boardLabel || '行き先表示の収録なし', 'headsign'));
  const serviceLabel = [journey.route, journey.agency].filter(Boolean).join(' · ');
  const route = node('span', serviceLabel, 'route');
  route.title = serviceLabel;
  service.append(route);
  const arrival = node('span', showTime(journey.arr), 'ride-duration');
  arrival.append(node('small', Math.ceil((journey.arr - journey.dep) / 60) + '分'));
  item.append(depart, platform, service, arrival);
  return item;
}

function selectRide(index) {
  state.choice = index;
  for (const [i, ride] of [...el('rides').querySelectorAll('.ride')].entries()) {
    ride.setAttribute('aria-pressed', String(i === index));
  }
  for (const platform of el('platform-numbers').children) {
    platform.setAttribute('aria-pressed', String(Number(platform.dataset.ride) === index));
  }
  journeyMap.show(state.result[index], state.mapContext);
}

function renderNextPlatforms() {
  const first = state.result[0].dep;
  const byPlatform = new Map();
  for (const [i, ride] of state.result.entries()) {
    if (ride.dep > first + 180) break;
    const key = ride.board[1] || '不明';
    if (!byPlatform.has(key)) byPlatform.set(key, i);
  }
  const options = [...byPlatform].map(([number, i]) => {
    const platform = button(number, number === '不明' ? 'platform-big unknown' : 'platform-big', () => {
      if (i >= state.limit) {
        state.limit = i + 1;
        renderJourneys();
      }
      selectRide(i);
    });
    platform.dataset.ride = i;
    platform.setAttribute('aria-pressed', String(i === state.choice));
    platform.setAttribute('aria-label', number === '不明' ? 'のりば番号の収録なし' : platformLabel(number));
    return platform;
  });
  el('platform-numbers').replaceChildren(...options);
  el('next-platforms').hidden = false;
}

function renderJourneys() {
  const rides = state.result.slice(0, state.limit).map(makeRide);
  el('column-labels').hidden = false;
  if (state.limit < state.result.length) {
    rides.push(button('さらに表示 ＋', 'more', () => {
      const previous = state.limit;
      state.limit += 8;
      renderJourneys();
      el('rides').querySelectorAll('.ride')[previous]?.focus();
    }));
  }
  el('rides').replaceChildren(...rides);
}

async function search() {
  const city = currentCity();
  if (!city) return;
  const from = el('from').value;
  const to = el('to').value;
  if (state.current) {
    const now = japanNow();
    el('date').value = now.date;
    el('time').value = now.time;
  }
  const day = el('date').value;
  const time = el('time').value;
  const revision = ++state.revision;
  el('result-title').replaceChildren(hubName(city, from), node('span', '→'), hubName(city, to));
  el('search-time').textContent = day && time ? prettyDate(day) + ' ' + time + ' 以降・予定時刻' : '';
  quickChoices(city);
  if (!day || !time) {
    setWhen(true);
    empty('日時を入力してください', '乗車日と出発時刻を指定して検索できます。');
    journeyMap.show(null);
    return;
  }
  saveQuery();
  empty('ダイヤを読み込んでいます', '');
  journeyMap.show(null);
  let feeds;
  try {
    feeds = await loadCity(city.id);
  } catch {
    if (revision !== state.revision) return;
    empty('ダイヤを読み込めませんでした', '通信状況を確認し、もう一度「バスを探す」を押してください。');
    return;
  }
  if (revision !== state.revision) return;
  credits(feeds);
  const coverage = feedsOnDay(feeds, day).length;
  const available = coverage > 0;
  const result = directJourneys(feeds, from, to, day, clockSeconds(time));
  state.result = result;
  state.choice = 0;
  state.limit = 4;
  if (from === to) {
    empty('出発地と目的地を選んでください', '異なる場所を選ぶと直通便を検索できます。');
  } else if (!result.length && !available) {
    empty('指定日のダイヤは収録範囲外です', '対象データに記載のある日付を選んでください。');
  } else if (!result.length) {
    let next;
    for (let offset = 1; offset <= 7; offset++) {
      const tested = dateShift(day, offset);
      if (directJourneys(feeds, from, to, tested).length) {
        next = tested;
        break;
      }
    }
    empty('この時刻以降の直通便は見つかりませんでした',
      '収録している事業者の予定時刻を検索しています。', next);
  } else {
    const seriesCount = new Set(feeds.map(feed => feed.series || feed.id)).size;
    el('count').textContent = result.length + '便' + (coverage < seriesCount ? ' · 一部ダイヤ' : '');
    if (!available) el('count').textContent += ' · 前日ダイヤ';
    el('announcement').textContent = result.length + '件の直通便が見つかりました。';
    renderJourneys();
    renderNextPlatforms();
  }
  state.mapContext = {
    city: city.id, feedIds: feedsOnDay(feeds, day).map(feed => feed.id),
    origin: feeds.flatMap(feed => Object.values(feed.stops)).find(point => point[4].includes(from))
  };
  journeyMap.show(result[0], state.mapContext);
}

function populateCases(cases) {
  el('cases').replaceChildren(...cases.map(item => {
    const city = state.catalog.find(record => record.id === item.city);
    const card = node('article', undefined, 'case-card');
    card.append(node('div', city.region + ' / ' + city.name, 'case-area'));
    card.append(button(hubName(city, item.from) + ' → ' + hubName(city, item.to), '', () => {
      el('city').value = city.id;
      fillHubs(city, item.from, item.to);
      state.current = false;
      el('date').value = item.date;
      el('time').value = '00:00';
      setWhen(true);
      search();
      el('results').scrollIntoView({block: 'start'});
      el('result-title').focus({preventScroll: true});
    }));
    const numbers = node('div', undefined, 'case-platforms');
    numbers.append(...item.platforms.map(number => node('span', number)));
    card.append(numbers, node('div', item.platforms.length + 'のりば・行き先表示 ' + item.signs + '種類', 'case-stat'),
      node('div', prettyDate(item.date) + ' の予定ダイヤで集計', 'case-date'), link('のりば・配信元の資料 ↗', item.url));
    return card;
  }));
}

form.addEventListener('submit', event => {
  event.preventDefault();
  search();
});
el('city').addEventListener('change', () => {
  fillHubs(currentCity());
  search();
});
for (const id of ['from', 'to']) el(id).addEventListener('change', () => quickChoices(currentCity()));
el('swap').addEventListener('click', () => {
  [el('from').value, el('to').value] = [el('to').value, el('from').value];
  search();
});
el('when-toggle').addEventListener('click', () => setWhen(el('when').hidden));
for (const id of ['date', 'time']) el(id).addEventListener('change', () => { state.current = false; });
el('now').addEventListener('click', () => {
  state.current = true;
  setWhen(false);
  search();
});
document.querySelector('.head-link').addEventListener('click', () => { el('sources').open = true; });

try {
  const catalog = await loadFile('catalog');
  state.catalog = catalog.cities;
  const grouped = new Map();
  for (const city of catalog.cities) {
    if (!grouped.has(city.region)) {
      const group = node('optgroup');
      group.label = city.region;
      grouped.set(city.region, group);
    }
    grouped.get(city.region).append(new Option(city.name, city.id));
  }
  el('city').replaceChildren(...grouped.values());
  el('city').value = catalog.cities[0].id;
  if (catalog.cities.some(city => city.id === query.get('city'))) el('city').value = query.get('city');
  fillHubs(currentCity(), query.get('from') || undefined, query.get('to') || undefined);
  if (query.has('date') && query.has('time')) {
    el('date').value = query.get('date');
    el('time').value = query.get('time');
    state.current = !(el('date').value && el('time').value);
    setWhen(!state.current);
  }
  el('source-intro').textContent = '収録データの作成日 ' + prettyDate(catalog.built) +
    '。選択したエリアの静的GTFSを直通案内用に加工しています。遅延や運休は配信元で確認できます。';
  await search();
  const cases = await loadFile('cases');
  populateCases(cases);
} catch {
  if (!state.catalog.length) empty('エリア一覧を読み込めませんでした', 'ページを再読み込みしてください。');
  el('cases').closest('details').hidden = true;
}
