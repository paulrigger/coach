import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carryKey, isPortable, usableEquipment, workoutFits } from './place.ts';
import type { Equipment } from './types.ts';

const eq = (id: number, name: string, category: string, location: Equipment['location'], active = true): Equipment =>
  ({ id, name, category, location, weights_kg: [], active, portable: null });
const EQ = [
  eq(1, 'Kettlebells', 'kettlebell', 'home'),
  eq(2, 'WaterRower', 'rower', 'home'),
  eq(3, 'Gravelbike', 'gravel', 'away'),
  eq(4, 'Fitnessstudio', 'gym', 'gym'),
  eq(5, 'Laufschuhe', 'shoes', 'away'),
  eq(6, 'Turnringe', 'rings', 'home', false),
];
const w = (location: 'home' | 'away' | 'gym' | 'any', equipment_ids: number[]) => ({ location, equipment_ids, items: [{} as any] });

test('portable: kettlebell, bikes, shoes yes; rower and gym no', () => {
  assert.deepEqual(EQ.filter(isPortable).map((e) => e.id), [1, 3, 5, 6]);
});

test('home: everything active except the gym', () => {
  assert.deepEqual([...usableEquipment(EQ, 'home', [])].sort(), [1, 2, 3, 5]);
});

test('away: only what I carry, only portable and active', () => {
  assert.deepEqual([...usableEquipment(EQ, 'away', [1, 2, 5, 6])].sort(), [1, 5]);
  assert.deepEqual([...usableEquipment(EQ, 'away', [])], []);
});

test('studio: gym plus what I carry', () => {
  assert.deepEqual([...usableEquipment(EQ, 'studio', [1])].sort(), [1, 4]);
});

test('workouts: bodyweight fits everywhere, gym only in the studio, equipment must be usable', () => {
  const away = usableEquipment(EQ, 'away', [1]);
  assert.equal(workoutFits(w('any', []), 'away', away), true);
  assert.equal(workoutFits(w('home', [1]), 'away', away), true); // Kettlebell dabei: KB-Workout geht auch auswärts
  assert.equal(workoutFits(w('home', [2]), 'away', away), false); // Rudergerät nie unterwegs
  assert.equal(workoutFits(w('gym', []), 'home', usableEquipment(EQ, 'home', [])), false);
  assert.equal(workoutFits(w('away', [3]), 'home', usableEquipment(EQ, 'home', [])), true); // Gravel ab Haustür
  assert.equal(workoutFits({ ...w('any', []), items: [] }, 'home', away), false);
});

test('carry key is order-free and empty at home', () => {
  assert.equal(carryKey('away', [5, 1, 5]), '1,5');
  assert.equal(carryKey('home', [5, 1]), '');
});

test('portable: own setting wins over automatic, gym never', () => {
  assert.equal(isPortable({ ...EQ[1], portable: true }), true); // Rudergerät „mitnehmen“ = erlaubt, wenn gewollt
  assert.equal(isPortable({ ...EQ[0], portable: false }), false); // Kettlebells bleiben daheim
  assert.equal(isPortable({ ...EQ[3], portable: true }), false); // Studio nie
});
