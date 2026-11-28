const matches = new WeakMap();
const maxOffsetSquared = 120 ** 2;

function interpolate(a, b, ratio) {
  return [a[0] + ratio * (b[0] - a[0]), a[1] + ratio * (b[1] - a[1])];
}

function distanceMatch(stops, shape) {
  const distances = shape.map(point => point[2]);
  if (distances.some((d, i) => !Number.isFinite(d) || (i > 0 && d <= distances[i - 1]))) return null;
  let index = 0;
  const positions = [];
  for (const [, , , measure] of stops) {
    if (!Number.isFinite(measure) || measure < distances[index] || measure > distances.at(-1)) return null;
    while (index + 1 < distances.length - 1 && distances[index + 1] < measure) index++;
    const position = index + (measure - distances[index]) / (distances[index + 1] - distances[index]);
    if (position < (positions.at(-1) ?? 0)) return null;
    positions.push(position);
  }
  return positions;
}

function projectStop(stop, shape, lonScale) {
  const yScale = 111200;
  const candidates = [];
  for (let i = 0; i < shape.length - 1; i++) {
    const a = shape[i];
    const b = shape[i + 1];
    const dx = (b[1] - a[1]) * lonScale, dy = (b[0] - a[0]) * yScale;
    const x = (stop[2] - a[1]) * lonScale, y = (stop[1] - a[0]) * yScale;
    const lengthSquared = dx * dx + dy * dy;
    const ratio = lengthSquared ? Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared)) : 0;
    const error = (x - dx * ratio) ** 2 + (y - dy * ratio) ** 2;
    if (error <= maxOffsetSquared) candidates.push({position: i + ratio, cost: error, prior: null});
  }
  return candidates;
}

function orderedMatch(stops, shape) {
  const lonScale = 111200 * Math.cos(stops[0][1] * Math.PI / 180);
  let previous = projectStop(stops[0], shape, lonScale);
  // Align the full stop sequence in increasing shape order, including trips that double back.
  for (const stop of stops.slice(1)) {
    const current = [];
    let index = 0;
    let cheapest = null;
    for (const point of projectStop(stop, shape, lonScale)) {
      while (index < previous.length && previous[index].position <= point.position) {
        const prior = previous[index++];
        if (!cheapest || prior.cost < cheapest.cost) cheapest = prior;
      }
      if (cheapest) current.push({...point, cost: point.cost + cheapest.cost, prior: cheapest});
    }
    if (!current.length) return null;
    previous = current;
  }
  let best = null;
  for (const point of previous) {
    if (!best || point.cost < best.cost) best = point;
  }
  const positions = [];
  while (best) {
    positions.push(best.position);
    best = best.prior;
  }
  return positions.reverse();
}

function at(shape, position) {
  const index = Math.min(Math.floor(position), shape.length - 2);
  return interpolate(shape[index], shape[index + 1], position - index);
}

export function routeSegment(feed, patternIndex, boardSeq, alightSeq) {
  const pattern = feed?.patterns[patternIndex];
  if (!pattern) return null;
  const [shapeId, stops] = pattern;
  const first = stops.findIndex(s => s[0] === boardSeq);
  const last = stops.findIndex(s => s[0] === alightSeq);
  if (first < 0 || last <= first) return null;

  const shape = feed.shapes[shapeId];
  if (shape?.length > 1) {
    if (!matches.has(pattern)) matches.set(pattern, distanceMatch(stops, shape) || orderedMatch(stops, shape));
    const positions = matches.get(pattern);
    if (positions?.length && positions[last] > positions[first]) {
      const start = positions[first], end = positions[last];
      return {kind: 'shape', points: [
        at(shape, start),
        ...shape.slice(Math.floor(start) + 1, Math.ceil(end)).map(([lat, lon]) => [lat, lon]),
        at(shape, end)
      ]};
    }
  }
  return {kind: 'stops', points: stops.slice(first, last + 1).map(([, lat, lon]) => [lat, lon])};
}
