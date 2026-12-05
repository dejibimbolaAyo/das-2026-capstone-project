// Build 2: a merge sort we write ourselves.
// Stable: when two items compare as equal, the one that came first stays first.
// Never touches the array it is given: it always returns a NEW array.
// Time: O(n log n). Extra space: O(n).

export function mergeSort(items, compare) {
  if (!Array.isArray(items)) throw new TypeError('mergeSort needs an array');
  if (typeof compare !== 'function') throw new TypeError('mergeSort needs a compare function');
  return sortCopy(items.slice(), compare);
}

function sortCopy(items, compare) {
  if (items.length <= 1) return items;
  const middle = Math.floor(items.length / 2);
  const left = sortCopy(items.slice(0, middle), compare);
  const right = sortCopy(items.slice(middle), compare);
  return merge(left, right, compare);
}

function merge(left, right, compare) {
  const result = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    // "<= 0" (not "< 0") is what makes the sort stable: on a tie, take from the left.
    if (compare(left[i], right[j]) <= 0) {
      result.push(left[i++]);
    } else {
      result.push(right[j++]);
    }
  }
  while (i < left.length) result.push(left[i++]);
  while (j < right.length) result.push(right[j++]);
  return result;
}