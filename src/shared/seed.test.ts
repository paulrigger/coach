import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEED_EXERCISES, SEED_SUMMARY } from './seed.ts';
import { searchTerm } from './format.ts';

test('every seed exercise has a 3-second summary of at most 160 characters', () => {
  for (const x of SEED_EXERCISES) {
    const text = SEED_SUMMARY[x.name];
    assert.ok(text, `missing summary: ${x.name}`);
    assert.ok(text.length <= 160, `too long: ${x.name}`);
    assert.equal(x.summary, text);
  }
});

test('YouTube search includes the equipment, so Rows with kettlebells is a kettlebell row', () => {
  assert.equal(searchTerm('Rows', ['Kettlebells']), 'Rows Kettlebells technique');
  assert.equal(searchTerm('Liegestütze', []), 'Liegestütze technique');
  assert.equal(searchTerm('Dead Hang', ['Klimmzugstange', 'Fitnessstudio']), 'Dead Hang Klimmzugstange technique');
});
