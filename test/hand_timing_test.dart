import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yalla_play/core/models/song.dart';
import 'package:yalla_play/features/game/data/song_chart.dart';
import 'package:yalla_play/features/game/data/song_data.dart';
import 'package:yalla_play/features/game/presentation/game_screen.dart';
import 'package:yalla_play/features/game/presentation/hand_painter.dart';

import 'test_fonts.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(loadDesignFonts);

  testWidgets('the hand settles before the beat and keeps fast notes visible',
      (tester) async {
    const chart = SongChart(
      id: 'timing', title: 'Timing', artist: '', bpm: 120,
      notes: [
        ChartNote(0, Note(1, 1, 4), finger: 1),
        ChartNote(4, Note(2, 3, 4), finger: 3),
        ChartNote(8, Note(3, 2, 1), finger: 2),
        ChartNote(9, Note(4, 7, 4), finger: 1),
      ],
    );
    await tester.pumpWidget(MaterialApp(
      home: GameScreen(song: songs.first, chart: chart),
    ));
    await tester.tap(find.byKey(const ValueKey('game-start-preview')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 3100));

    int? fret() {
      final canvas = tester.widget<CustomPaint>(
        find.byKey(const ValueKey('finger-hand')),
      );
      final hand = canvas.painter! as HandPainter;
      return PlayerView(hand.pose, hand.follow).contact?.fret;
    }
    FrettingHand guide() => tester.widget<FrettingHand>(find.byType(FrettingHand));

    // At 8 ticks/s with a 6-tick count-in the second note lands at 1250 ms.
    await tester.pump(const Duration(milliseconds: 1000));
    expect(fret(), 1);
    await tester.pump(const Duration(milliseconds: 60));
    expect(guide().target.string, 2);
    expect(guide().duration.inMilliseconds, inInclusiveRange(134, 136));
    await tester.pump(const Duration(milliseconds: 70));
    expect(fret(), isNull);
    await tester.pump(const Duration(milliseconds: 75));
    expect(fret(), 3); // 1205 ms, still 45 ms before the note.
    await tester.pump(const Duration(milliseconds: 45));
    expect(fret(), 3);

    // Just 125 ms between the third and fourth notes. Keep the third
    // through its beat and allow only a short lead for the position shift.
    await tester.pump(const Duration(milliseconds: 410));
    await tester.pump(const Duration(milliseconds: 90));
    expect(fret(), 2);
    await tester.pump(const Duration(milliseconds: 65));
    expect(guide().duration.inMilliseconds, inInclusiveRange(40, 42));
    await tester.pump(const Duration(milliseconds: 50));
    expect(fret(), 7);
    await tester.pumpWidget(const SizedBox());
  });
}
