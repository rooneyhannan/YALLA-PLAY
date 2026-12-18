import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUDIO_SERVER, audioUrl, songOfVideo, youtubeId } from '../transcribe.js';

const ID = 'dQw4w9WgXcQ';

test('the video id comes from every kind of YouTube link', () => {
  for (const link of [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=42s&list=PL1`,
    `http://m.youtube.com/watch?feature=share&v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}&si=abc`,
    `www.youtube.com/watch?v=${ID}`,
    `youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=xyz`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/embed/${ID}?start=10`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    `https://www.youtube.com/live/${ID}`,
    `  ${ID}  `,
  ]) {
    assert.equal(youtubeId(link), ID, link);
  }
});

test('what is not a link to a video gives no id', () => {
  for (const link of [
    '', null, undefined, 'hello', 'https://www.youtube.com/', 'https://www.youtube.com/@channel',
    `https://evil.example/watch?v=${ID}`, `https://youtube.com.evil.example/watch?v=${ID}`,
    'https://www.youtube.com/watch?v=short', `https://youtu.be/${ID}x`, 'javascript:alert(1)',
  ]) {
    assert.equal(youtubeId(link), null, String(link));
  }
});

test('title and artist come out of how videos are named', () => {
  assert.deepEqual(songOfVideo('Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)', 'Rick Astley'),
    { title: 'Never Gonna Give You Up', artist: 'Rick Astley' });
  assert.deepEqual(songOfVideo('فيروز - بعدك على بالي | Fairuz - Baadak Ala Bali', 'Fairuz'),
    { title: 'بعدك على بالي', artist: 'فيروز' });
  assert.deepEqual(songOfVideo('عمرو دياب – تملي معاك (فيديو كليب) #عمرو_دياب', 'Amr Diab'),
    { title: 'تملي معاك', artist: 'عمرو دياب' });
  assert.deepEqual(songOfVideo('Muse — Hysteria [Official Music Video]'), { title: 'Hysteria', artist: 'Muse' });
});

test('without a dash the channel is the artist', () => {
  assert.deepEqual(songOfVideo('لما بدا يتثنى (Lyrics)', 'Fairuz - Topic'), { title: 'لما بدا يتثنى', artist: 'Fairuz' });
  assert.deepEqual(songOfVideo('Despacito ft. Daddy Yankee', 'LuisFonsiVEVO'), { title: 'Despacito ft. Daddy Yankee', artist: 'LuisFonsi' });
  // A bracket that is part of the name stays.
  assert.deepEqual(songOfVideo('Hallelujah (Leonard Cohen cover)', 'Someone'), { title: 'Hallelujah (Leonard Cohen cover)', artist: 'Someone' });
  assert.deepEqual(songOfVideo('', ''), { title: '', artist: '' });
});

test('the sound is fetched from the helper, another one only when asked', () => {
  assert.equal(audioUrl(ID), `${AUDIO_SERVER}/audio?v=${ID}`);
  assert.equal(audioUrl(ID, { search: '?start=youtube&server=http://localhost:8099/' }), `http://localhost:8099/audio?v=${ID}`);
  assert.equal(audioUrl(ID, { search: '?server=javascript:alert(1)' }), `${AUDIO_SERVER}/audio?v=${ID}`);
  assert.equal(audioUrl(ID, { server: 'https://example.org' }), `https://example.org/audio?v=${ID}`);
  assert.match(AUDIO_SERVER, /^https:\/\//);
});
