import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:yalla_play/features/game/data/song_chart.dart';
import 'package:yalla_play/features/song_library/data/my_songs.dart';

Map<String, Object> _song(String id, {String title = 'Jingle Bells'}) => {
  'format': 'yalla-song/1',
  'id': id,
  'title': title,
  'artist': 'Ich',
  'bpm': 110,
  'ticksPerBeat': 4,
  'beatsPerBar': 4,
  'notes': [
    {'t': 0, 's': 1, 'f': 0, 'd': 4},
    {'t': 4, 's': 1, 'f': 3, 'd': 8, 'finger': 3},
  ],
};

void main() {
  test('songs from the Studio become library songs that play their chart', () {
    final mine = MySongs.parse(
      jsonEncode([_song('jingle'), _song('ode', title: 'Ode')]),
    );
    expect(mine.map((s) => s.id), ['mine-jingle', 'mine-ode']);
    final song = mine.first;
    expect(song.title, 'Jingle Bells');
    expect(song.artist, 'Ich');
    // A song file says nothing of genre or level unless it has them.
    expect(song.category, isEmpty);
    expect(song.difficulty, isEmpty);
    expect(song.source, isNotNull);
    final chart = SongChart.parse(song.source!);
    expect(chart.notes.length, 2);
    expect(chart.notes.last.finger, 3);
    expect(chart.bpm, 110);
  });

  test('a song from the Studio may name its genre and level', () {
    final song = MySongs.parse(
      jsonEncode([
        {..._song('jingle'), 'genre': ' بوب ', 'difficulty': 'متوسط'},
      ]),
    ).single;
    expect(song.category, 'بوب');
    expect(song.difficulty, 'متوسط');
  });

  test('nothing stored, broken storage and broken songs are left out', () {
    expect(MySongs.parse(null), isEmpty);
    expect(MySongs.parse(''), isEmpty);
    expect(MySongs.parse('{not json'), isEmpty);
    expect(MySongs.parse('{"a": 1}'), isEmpty);
    final broken = {..._song('broken'), 'notes': <Object>[]};
    expect(
      MySongs.parse(jsonEncode([broken, 'text', _song('ok')])).map((s) => s.id),
      ['mine-ok'],
    );
  });

  test("a song changed in the Studio replaces the app's own chart", () {
    final edited = {
      ..._song('badak', title: 'Ba’dak'),
      'chords': [
        {'t': 0, 'd': 16, 'name': 'Dm'},
      ],
    };
    final source = jsonEncode({
      'badak': edited,
      'broken': {'id': 'x'},
    });
    final chart = SongChart.parse(SongEdits.find(source, 'badak')!);
    expect(chart.chords.single.chord.name, 'Dm');
    expect(SongEdits.find(source, 'other'), isNull);
    expect(SongEdits.find(source, 'broken'), isNull);
    expect(SongEdits.find(null, 'badak'), isNull);
    expect(SongEdits.find('[1]', 'badak'), isNull);
    expect(SongEdits.find('{not json', 'badak'), isNull);
  });
}
