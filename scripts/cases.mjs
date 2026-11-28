import {readFileSync, writeFileSync} from 'node:fs';
import {caseEvidence, dateShift, directJourneys} from '../docs/journeys.mjs';

const dataDir = new URL('../docs/data/', import.meta.url);
const read = file => JSON.parse(readFileSync(new URL(file + '.json', dataDir), 'utf8'));
const catalog = read('catalog');
const cases = [];
for (const city of catalog.cities) {
  const feeds = read(city.id);
  const candidates = [];
  for (const pair of city.examples) {
    let best;
    for (let offset = 0; offset < 7; offset++) {
      const date = dateShift(catalog.built, offset);
      const evidence = caseEvidence(directJourneys(feeds, pair.from, pair.to, date));
      if (evidence.platforms.length < 2 || evidence.signs < 2) continue;
      if (!best || evidence.platforms.length > best.platforms.length ||
          evidence.platforms.length === best.platforms.length && evidence.signs > best.signs) {
        best = {...pair, city: city.id, date, ...evidence};
      }
    }
    if (best) candidates.push(best);
  }
  candidates.sort((a, b) => b.platforms.length - a.platforms.length || b.signs - a.signs);
  if (candidates[0]) cases.push(candidates[0]);
}
writeFileSync(new URL('cases.json', dataDir), JSON.stringify(cases));
console.table(cases.map(({city, from, to, date, platforms, signs}) => ({city, from, to, date, platforms: platforms.join('・'), signs})));
