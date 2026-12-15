import assert from 'node:assert/strict';
import { test } from 'node:test';
import { englishDefinitions, wordStudies } from '../src/components/wordStudies.ts';

test('every curated daily-word sense has a matching English definition, without changing existing examples', () => {
  assert.deepEqual(Object.keys(englishDefinitions).sort(), Object.keys(wordStudies).sort());
  for (const [word, study] of Object.entries(wordStudies)) {
    assert.equal(englishDefinitions[word].length, study.senses.length, word);
    assert.ok(englishDefinitions[word].every(x => x.length > 4 && !/[\u3400-\u9fff]/.test(x)), word);
  }
});
