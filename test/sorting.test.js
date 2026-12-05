import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeSort } from '../src/domain/sorting.js';

const byNumber = (a, b) => a - b;

test('mergeSort sorts numbers and returns a NEW array', () => {
  const input = [5, 2, 9, 1, 5, 6];
  const result = mergeSort(input, byNumber);
  assert.deepEqual(result, [1, 2, 5, 5, 6, 9]);
  assert.notEqual(result, input);
});

test('mergeSort never changes the array it is given', () => {
  const input = Object.freeze([3, 1, 2]);
  assert.doesNotThrow(() => mergeSort(input, byNumber));
  assert.deepEqual([...input], [3, 1, 2]);
});

test('mergeSort is stable: equal items keep their original order', () => {
  const items = [
    { name: 'a', rank: 2 },
    { name: 'b', rank: 1 },
    { name: 'c', rank: 2 },
    { name: 'd', rank: 1 },
    { name: 'e', rank: 2 },
  ];
  const result = mergeSort(items, (x, y) => x.rank - y.rank);
  assert.deepEqual(result.map((i) => i.name), ['b', 'd', 'a', 'c', 'e']);
});

test('mergeSort handles an empty list and a list of one', () => {
  assert.deepEqual(mergeSort([], byNumber), []);
  assert.deepEqual(mergeSort([7], byNumber), [7]);
});

test('mergeSort does not call Array.prototype.sort', () => {
  const original = Array.prototype.sort;
  Array.prototype.sort = () => {
    throw new Error('Array.prototype.sort must not be used');
  };
  try {
    assert.deepEqual(mergeSort([3, 1, 2], byNumber), [1, 2, 3]);
  } finally {
    Array.prototype.sort = original;
  }
});

test('mergeSort rejects bad arguments', () => {
  assert.throws(() => mergeSort('nope', byNumber), TypeError);
  assert.throws(() => mergeSort([1, 2], undefined), TypeError);
});