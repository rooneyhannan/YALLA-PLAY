import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

Future<void> tapStep(WidgetTester tester, String key) async {
  final button = find.byKey(ValueKey(key));
  await tester.ensureVisible(button);
  await tester.pump();
  await tester.tap(button);
  await tester.pump();
}

Future<void> startSong(WidgetTester tester, [String mode = 'game-start-preview']) async {
  await tapStep(tester, mode);
  await tapStep(tester, 'intro-next');
  await tapStep(tester, 'intro-start');
}
