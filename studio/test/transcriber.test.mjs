import test from 'node:test';
import assert from 'node:assert/strict';
import { pcm16, transcribedNotes, transcriberUrl, TRANSCRIBER } from '../transcribe.js';

test('the transcriber is the page\'s ?transcriber= or the default', () => {
  assert.equal(transcriberUrl('?transcriber=http://localhost:7860/'), 'http://localhost:7860');
  assert.equal(transcriberUrl('?transcriber=javascript:alert(1)'), TRANSCRIBER);
  assert.equal(transcriberUrl(''), TRANSCRIBER);
});

test('sound goes to the transcriber as 16-bit PCM', () => {
  const bytes = new DataView(pcm16(Float32Array.from([0, 1, -1, 2, 0.5])));
  assert.equal(bytes.byteLength, 10);
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => bytes.getInt16(2 * i, true)), [0, 32767, -32767, 32767, 16384]);
});

test('the transcriber\'s notes without drums and bass, in time order', () => {
  const notes = transcribedNotes([
    { start: 1, duration: 0.5, midi: 64, instrument: 'acoustic_guitar' },
    { start: 0.5, duration: 0.5, midi: 36, instrument: 'drums' },
    { start: 0.5, duration: 0.5, midi: 40, instrument: 'electric_bass' },
    { start: 0.5, duration: 0.2, midi: 67, instrument: 'clean_electric_guitar' },
  ], { from: 2 });
  assert.deepEqual(notes.map((n) => [n.start, n.midi]), [[2.5, 67], [3, 64]]);
  assert.ok(notes.every((n) => n.amplitude > 0));
});
