import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SONG_PAGE, START_WAYS, startOf, withSong } from '../transcribe.js';

test('a link from the app opens the Studio at the step it names', () => {
  assert.deepEqual(startOf('?start=record'), { name: 'record', ready: true, label: 'Aufnehmen' });
  assert.equal(startOf('?start=audio').input, 'open-audio');
  assert.equal(startOf('?start=gp').input, 'open-gp');
  assert.equal(startOf('?start=json').input, 'open-json');
  assert.equal(startOf('?tab=x&start=GP').name, 'gp');
  assert.equal(startOf('start=json').name, 'json');
});

test('without a known way in the Studio opens as it always did', () => {
  for (const search of ['', '?', '?start=', '?start=foo', '?start=toString', '?start=__proto__', '?tab=songs', null, undefined]) {
    assert.equal(startOf(search), null, String(search));
  }
});

test('ways still to come are known, but not ready', () => {
  assert.equal(startOf('?start=youtube').ready, true);
  assert.equal(startOf('?start=score').ready, false);
  assert.deepEqual(Object.keys(START_WAYS).filter((k) => START_WAYS[k].ready), ['record', 'audio', 'gp', 'json', 'youtube', 'instagram']);
});

test('the app offers the same ways the Studio knows', () => {
  const dart = readFileSync(new URL('../../lib/features/song_library/data/studio_link.dart', import.meta.url), 'utf8');
  const names = dart.replace(/\/\/.*$/gm, '').match(/enum StudioStart \{([^;]*);/s)[1].match(/\b[a-z]+\b/g);
  assert.deepEqual(names, Object.keys(START_WAYS));
  for (const [name, way] of Object.entries(START_WAYS)) {
    if (way.input) assert.match(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), new RegExp(`id="${way.input}"`), name);
  }
});

test('back leads to the song page of the app', () => {
  assert.equal(new URL(SONG_PAGE, 'https://example.org/YALLA-PLAY/studio/?start=gp').href, 'https://example.org/YALLA-PLAY/?tab=songs');
});

test('a song saved goes last, where the app finds the latest', () => {
  const a = { id: 'a', title: 'A' }, b = { id: 'b', title: 'B' };
  assert.deepEqual(withSong([], a), [a]);
  assert.deepEqual(withSong([a, b], { id: 'a', title: 'A2' }), [b, { id: 'a', title: 'A2' }]);
  assert.deepEqual(withSong(null, b), [b]);
  // Whatever else is stored stays as it is.
  assert.deepEqual(withSong([null, a], b), [null, a, b]);
});
