const jst = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

export function japanNow(date = new Date()) {
  const parts = Object.fromEntries(jst.formatToParts(date).map(({type, value}) => [type, value]));
  return {date: parts.year + '-' + parts.month + '-' + parts.day, time: parts.hour + ':' + parts.minute,
    seconds: Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second)};
}

export function dateShift(day, delta) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

export function showTime(seconds) {
  const dayTime = seconds % 86400;
  const hours = String(Math.floor(dayTime / 3600)).padStart(2, '0');
  const minutes = String(Math.floor(dayTime % 3600 / 60)).padStart(2, '0');
  return hours + ':' + minutes + (seconds >= 86400 ? ' 翌日' : '');
}

export function clockSeconds(time) {
  const [h, m] = time.split(':').map(Number);
  return h * 3600 + m * 60;
}

export function isActive(feed, service, day) {
  const key = day.replaceAll('-', '');
  if (key < feed.from || key > feed.to) return false;
  const [rule, exceptions] = feed.services[service];
  if (exceptions[key]) return exceptions[key] === 1;
  if (!rule || key < rule[0] || key > rule[1]) return false;
  const weekday = (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7;
  return rule[2][weekday] === '1';
}

export function feedsOnDay(feeds, day) {
  const date = day.replaceAll('-', '');
  const groups = new Map();
  for (const feed of feeds) {
    if (date < feed.from || (feed.overlay && date > feed.to)) continue;
    const series = feed.series || feed.id;
    const prior = groups.get(series);
    if (!prior || prior.from < feed.from || (
        prior.from === feed.from && feed.sourceId === series && prior.sourceId !== series
    )) groups.set(series, feed);
  }
  return [...groups.values()].filter(feed => date <= feed.to);
}

export function directJourneys(feeds, from, to, day, after = 0) {
  if (!from || !to || from === to) return [];
  const found = new Map();
  const serviceDays = [[dateShift(day, -1), -86400], [day, 0]];
  for (const [serviceDay, offset] of serviceDays) {
    for (const feed of feedsOnDay(feeds, serviceDay)) {
      const active = new Set(Object.keys(feed.services).filter(id => isActive(feed, id, serviceDay)));
      if (!active.size) continue;
      const maxStops = feed.stopLimits?.[from]?.[to] ?? Infinity;
      for (const [trip, service, route, headsign, end, terminalHubs, events, pattern] of feed.trips) {
        if (!active.has(service)) continue;
        const [short, long] = feed.routes[route];
        let board = null;
        let boardIndex;
        for (const [seq, stop, arrival, departure, flags, stopHeadsign, stopIndex] of events) {
          if (board && stopIndex - boardIndex > maxStops) board = null;
          const point = feed.stops[stop];
          if (board && (flags & 2) && point[4].includes(to) && arrival + offset >= board.dep) {
            const item = { ...board, id: feed.id + '/' + trip + '/' + serviceDay, arr: arrival + offset,
              alight: point, alightSeq: seq, feedId: feed.id, pattern, boardLabel: board.headsign || headsign,
              route: short || long, agency: feed.name, onward: seq < end && !terminalHubs.includes(to) };
            // Publishers can carry the same departure under multiple service identifiers.
            const key = JSON.stringify([feed.id, item.board, point, item.dep, item.arr, item.route, item.boardLabel]);
            if (!found.has(key)) found.set(key, item);
            board = null;
          }
          const dep = departure + offset;
          if (!board && (flags & 1) && point[4].includes(from) && dep >= after && dep < 86400) {
            board = {board: point, boardSeq: seq, dep, headsign: stopHeadsign};
            boardIndex = stopIndex;
          }
        }
      }
    }
  }
  const sorted = [...found.values()].sort((a, b) => a.dep - b.dep || a.arr - b.arr || a.board[1].localeCompare(b.board[1], 'ja'));
  // A loop may call at the origin again. Keep the first eligible boarding for each trip instance.
  return [...new Map(sorted.map(j => [j.id, j]).reverse()).values()].reverse();
}

export function caseEvidence(journeys) {
  const byPlatform = new Map();
  const signs = new Set();
  for (const bus of journeys) {
    const platform = bus.board[1];
    const sign = bus.boardLabel.normalize('NFKC');
    if (!platform || !bus.onward || !sign || sign === bus.alight[0].normalize('NFKC')) continue;
    byPlatform.set(platform, true);
    signs.add(sign);
  }
  const platforms = [...byPlatform.keys()].sort((a, b) => a.localeCompare(b, 'ja', {numeric:true}));
  return {platforms, signs: signs.size};
}
