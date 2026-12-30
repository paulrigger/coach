import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isVoice, spokenText, speechKey } from './speech.ts';

test('Rows wird für die Stimme als Rohs gesprochen, Schreibweise bleibt im Schlüssel getrennt', () => {
  assert.equal(spokenText('Rows links, 5 Wiederholungen'), 'Rohs links, 5 Wiederholungen');
  assert.equal(spokenText('Kettlebell Swings'), 'Kettlebell Swings');
  assert.equal(spokenText('  Noch 10 Sekunden  '), 'Noch 10 Sekunden');
});

test('gleicher gesprochener Text ergibt dieselbe Datei', () => {
  assert.equal(speechKey('Rows links'), speechKey('Rohs links'));
  assert.notEqual(speechKey('Halbzeit'), speechKey('Zeit'));
  assert.match(speechKey('Halbzeit'), /^[0-9a-f]{32}$/);
});

test('Stimmen: Englisch bekommt keine deutsche Aussprache, eigener Cache-Schlüssel; unbekannte Stimme wird abgelehnt', () => {
  assert.equal(spokenText('Rows links', 'en-amy'), 'Rows links');
  assert.notEqual(speechKey('Halbzeit', 'en-amy'), speechKey('Halbzeit', 'de'));
  assert.equal(isVoice('en-alan'), true);
  assert.equal(isVoice('de'), true);
  assert.equal(isVoice('toString'), false);
  assert.equal(isVoice('fr-x'), false);
});
