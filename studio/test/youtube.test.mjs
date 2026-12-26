import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUDIO_SERVER, audioUrl, awake, soundFrom, videoOf, songOfVideo, youtubeId } from '../transcribe.js';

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

test('Instagram reels: the shortcode from every kind of link', async () => {
  const { instagramId, videoOf, audioUrl: url } = await import('../transcribe.js');
  const CODE = 'C9xYz_Ab-12';
  for (const link of [
    `https://www.instagram.com/reel/${CODE}/`,
    `https://www.instagram.com/reel/${CODE}/?igsh=MWQ1ZGUxMzBkMA==`,
    `https://instagram.com/reels/${CODE}`,
    `instagram.com/p/${CODE}/?utm_source=ig_web_copy_link`,
    `https://m.instagram.com/tv/${CODE}`,
    `https://www.instagram.com/someone/reel/${CODE}/`,
    `https://instagr.am/p/${CODE}/`,
  ]) assert.equal(instagramId(link), CODE, link);
  for (const link of ['', 'https://www.instagram.com/', 'https://www.instagram.com/someone/', `https://evil.example/reel/${CODE}`,
    `https://instagram.com.evil.example/reel/${CODE}`, 'https://www.instagram.com/reel/a/', `javascript:instagram.com/reel/${CODE}`]) {
    assert.equal(instagramId(link), null, link);
  }
  assert.deepEqual(videoOf(`https://www.instagram.com/reel/${CODE}/`), { site: 'instagram', id: CODE });
  assert.deepEqual(videoOf('https://youtu.be/dQw4w9WgXcQ'), { site: 'youtube', id: 'dQw4w9WgXcQ' });
  assert.equal(videoOf('hello'), null);
  assert.equal(url(CODE, { site: 'instagram', server: 'http://x' }), `http://x/audio?ig=${CODE}`);
});

const json = (status, body) => new Response(JSON.stringify(body), { status });
/** A fetch that answers with [answers] in turn; 'hang' never does. */
const helper = (...answers) => {
  const asked = [];
  const get = (url, { signal }) => {
    asked.push(new URL(url).pathname);
    const next = answers.shift();
    if (next === 'hang') return new Promise((_, stop) => signal.addEventListener('abort', () => stop(signal.reason)));
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  };
  return { get, asked };
};
const URL_ = `${AUDIO_SERVER}/audio?ig=abcdef`, quick = { each: 20, pause: 1 };

test('a sleeping helper is asked again and again until it answers', async () => {
  const { get, asked } = helper('hang', new TypeError('failed'), new Response('<html>waking up', { status: 200 }), json(200, { ok: true }));
  await awake(AUDIO_SERVER, { get, ...quick });
  assert.deepEqual(asked, ['/health', '/health', '/health', '/health']);
  await assert.rejects(awake(AUDIO_SERVER, { get: () => Promise.reject(new TypeError('failed')), ...quick, patience: 10 }), /antwortet gerade nicht/);
});

test('the sound comes though a connection is lost, but not after the helper said why not', async () => {
  const ok = () => json(200, { ok: true });
  const lost = helper(ok(), new TypeError('failed'), ok(), new Response('sound'));
  const steps = [];
  assert.equal(await (await soundFrom(URL_, { get: lost.get, pause: 1, say: (s) => steps.push(s) })).text(), 'sound');
  assert.deepEqual(steps, ['wake', 'fetch', 'wake', 'fetch']);
  const refused = helper(ok(), json(404, { error: 'privat' }));
  await assert.rejects(soundFrom(URL_, { get: refused.get }), /privat/);
  assert.equal(refused.asked.length, 2);
  const stop = new AbortController();
  const hanging = soundFrom(URL_, { get: helper('hang').get, signal: stop.signal });
  stop.abort();
  await assert.rejects(hanging, { name: 'AbortError' });
});

test('links as apps share them: words around, and Instagram\'s share link', () => {
  const reel = { site: 'instagram', id: 'DhYEQEjCvNF' };
  assert.deepEqual(videoOf('Schau dir das an! https://www.instagram.com/reel/DhYEQEjCvNF/?igsh=abc='), reel);
  assert.deepEqual(videoOf('https://www.instagram.com/someone/reel/DhYEQEjCvNF/'), reel);
  for (const link of ['https://www.instagram.com/share/reel/BAbc_123x/', 'https://www.instagram.com/share/BAbc_123x?igsh=1']) {
    assert.deepEqual(videoOf(link), { site: 'instagram', id: 'share/BAbc_123x' });
  }
  assert.equal(audioUrl('share/BAbc_123x', { site: 'instagram' }), `${AUDIO_SERVER}/audio?share=BAbc_123x`);
  assert.equal(videoOf('https://www.instagram.com/reels/audio/123456/'), null);
});

test('a browser that forbids asking the helper is told apart from one that sleeps', async () => {
  let clock = 0;
  const now = () => (clock += 5000);
  const say = (error) => () => Promise.reject(error);
  await assert.rejects(awake(AUDIO_SERVER, { get: say(new TypeError('Load failed')), now, pause: 0 }), /Browser lässt das Studio nicht/);
  clock = 0;
  await assert.rejects(awake(AUDIO_SERVER, { get: say(new DOMException('zu langsam', 'TimeoutError')), now, pause: 0 }), /antwortet gerade nicht/);
});
