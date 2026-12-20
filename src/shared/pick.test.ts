import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickCards, type Candidate } from './pick.ts';

const c = (id: number, category: Candidate['category'], intensity: Candidate['intensity'], lastDoneMs: number | null = null): Candidate =>
  ({ id, category, intensity, lastDoneMs });

const pool: Candidate[] = [
  c(1, 'kettlebell', 'hard'),
  c(2, 'hyrox', 'hard'),
  c(3, 'cardio', 'easy', 1000),
  c(4, 'mobility', 'easy'),
  c(5, 'strength', 'moderate'),
  c(6, 'bodyweight', 'moderate'),
];
const rng = () => 0.5;

test('returns up to 4 cards from different categories where possible', () => {
  const { cards } = pickCards(pool, 'hard', { rng });
  assert.equal(cards.length, 4);
  assert.equal(new Set(cards.map((x) => x.category)).size, 4);
});

test('always includes at least one easy option (cardio easy or mobility)', () => {
  const onlyHard: Candidate[] = [c(1, 'kettlebell', 'hard'), c(2, 'hyrox', 'hard'), c(3, 'strength', 'hard'), c(4, 'bodyweight', 'hard'), c(9, 'mobility', 'easy')];
  const { cards } = pickCards(onlyHard, 'hard', { rng });
  assert.ok(cards.some((x) => x.id === 9));
});

test('prefers the workout not done for the longest time, never-done first', () => {
  const { cards } = pickCards([c(1, 'kettlebell', 'hard', 5000), c(2, 'kettlebell', 'hard', null), c(3, 'kettlebell', 'hard', 9000)], 'hard', { rng, count: 1 });
  assert.equal(cards[0].id, 2);
});

test('does not repeat the workout of the last session', () => {
  const { cards } = pickCards(pool, 'hard', { rng, excludeId: 1 });
  assert.ok(!cards.some((x) => x.id === 1));
});

test('exactly one highlighted card, and it is never too hard', () => {
  const { cards, highlightId } = pickCards(pool, 'moderate', { rng });
  assert.equal(cards.filter((x) => x.highlighted).length, 1);
  const hl = cards.find((x) => x.highlighted)!;
  assert.notEqual(hl.intensity, 'hard');
  assert.equal(hl.id, highlightId);
});

test('cards above the day limit are shown as too hard, not highlighted', () => {
  const { cards } = pickCards(pool, 'easy', { rng });
  for (const card of cards) {
    if (card.intensity !== 'easy') {
      assert.equal(card.tooHard, true);
      assert.equal(card.highlighted, false);
    }
  }
});

test('pause: nothing highlighted', () => {
  const { highlightId } = pickCards(pool, 'pause', { rng });
  assert.equal(highlightId, null);
});

test('focus on high aerobic: a cardio session above easy is highlighted first', () => {
  const cands = [c(1, 'kettlebell', 'hard'), c(2, 'cardio', 'easy'), c(3, 'cardio', 'hard'), c(4, 'mobility', 'easy')];
  const { cards, highlightId } = pickCards(cands, 'hard', { focusHighAerobic: true, rng: () => 0.5, count: 3 });
  assert.equal(highlightId, 3);
  assert.equal(cards[0].id, 3);
});
test('focus without a matching cardio session changes nothing', () => {
  const cands = [c(1, 'kettlebell', 'hard'), c(2, 'mobility', 'easy')];
  const { highlightId } = pickCards(cands, 'hard', { focusHighAerobic: true, rng: () => 0.5 });
  assert.equal(highlightId, 1);
});

test('rowing is its own category and counts as easy option when locker', () => {
  const pool2: Candidate[] = [c(1, 'kettlebell', 'hard'), c(2, 'rowing', 'easy'), c(3, 'strength', 'moderate'), c(4, 'bodyweight', 'hard')];
  const { cards } = pickCards(pool2, 'easy', { rng });
  assert.ok(cards.some((x) => x.id === 2), 'lockeres Rudern gehört in die Auswahl');
});

test('at easy level a hard rowing session is not picked before a fitting one', () => {
  const pool3: Candidate[] = [c(1, 'rowing', 'hard', null), c(2, 'rowing', 'easy', 500), c(3, 'kettlebell', 'easy', 900), c(4, 'mobility', 'easy', 800)];
  const { cards, highlightId } = pickCards(pool3, 'easy', { rng, count: 2 });
  assert.ok(!cards.some((x) => x.id === 1), 'hartes Rudern nicht an einem Easy-Tag');
  assert.equal(highlightId, cards[0].id);
});

test('focus on high aerobic pulls a rowing interval forward', () => {
  const pool4: Candidate[] = [c(1, 'mobility', 'easy'), c(2, 'kettlebell', 'moderate'), c(3, 'strength', 'moderate'), c(4, 'rowing', 'moderate')];
  const { cards } = pickCards(pool4, 'hard', { rng, focusHighAerobic: true });
  assert.equal(cards[0].id, 4);
});
