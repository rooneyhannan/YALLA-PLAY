import 'package:flutter/material.dart';

import '../../../core/theme/forest.dart';

/// The four outlines of the supplied azef wordmark, in its 116 × 40 view box.
class AzefMark extends CustomPainter {
  const AzefMark({this.color = Forest.paper});

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.save();
    canvas.scale(size.width / 116, size.height / 40);
    final ink = Paint()..color = color;
    canvas.drawPath(
      Path()
        ..moveTo(19.8, 28.5)
        ..cubicTo(15.2, 28.5, 11.7, 25, 11.7, 20.3)
        ..cubicTo(11.7, 15.6, 15.2, 12.1, 19.8, 12.1)
        ..cubicTo(22.4, 12.1, 24.6, 13.2, 25.9, 15)
        ..lineTo(25.9, 12.6)
        ..lineTo(30.2, 12.6)
        ..lineTo(30.2, 28)
        ..lineTo(25.9, 28)
        ..lineTo(25.9, 25.6)
        ..cubicTo(24.6, 27.4, 22.4, 28.5, 19.8, 28.5)
        ..close()
        ..moveTo(20.4, 24.6)
        ..cubicTo(23, 24.6, 25, 22.7, 25, 20.3)
        ..cubicTo(25, 17.9, 23, 16, 20.4, 16)
        ..cubicTo(17.8, 16, 15.8, 17.9, 15.8, 20.3)
        ..cubicTo(15.8, 22.7, 17.8, 24.6, 20.4, 24.6)
        ..close(),
      ink,
    );
    canvas.drawPath(
      Path()
        ..moveTo(35.5, 28)
        ..lineTo(35.5, 24.7)
        ..lineTo(46, 16.1)
        ..lineTo(35.9, 16.1)
        ..lineTo(35.9, 12.6)
        ..lineTo(51.5, 12.6)
        ..lineTo(51.5, 15.9)
        ..lineTo(41, 24.5)
        ..lineTo(51.9, 24.5)
        ..lineTo(51.9, 28)
        ..lineTo(35.5, 28)
        ..close(),
      ink,
    );
    canvas.drawPath(
      Path()
        ..moveTo(63.1, 28.5)
        ..cubicTo(58.2, 28.5, 54.6, 25.1, 54.6, 20.3)
        ..cubicTo(54.6, 15.5, 58.2, 12.1, 63, 12.1)
        ..cubicTo(67.9, 12.1, 71.1, 15.6, 71.1, 20.2)
        ..lineTo(71.1, 21.5)
        ..lineTo(58.9, 21.5)
        ..cubicTo(59.3, 23.5, 61, 24.8, 63.3, 24.8)
        ..cubicTo(65.2, 24.8, 66.6, 24, 67.4, 22.8)
        ..lineTo(70.5, 24.8)
        ..cubicTo(69, 27.1, 66.5, 28.5, 63.1, 28.5)
        ..close()
        ..moveTo(59, 18.6)
        ..lineTo(66.7, 18.6)
        ..cubicTo(66.4, 16.7, 65, 15.5, 62.9, 15.5)
        ..cubicTo(60.8, 15.5, 59.3, 16.7, 59, 18.6)
        ..close(),
      ink,
    );
    canvas.drawPath(
      Path()
        ..moveTo(83.7, 29.8)
        ..cubicTo(82.6, 33.6, 79.4, 35.6, 76, 34.9)
        ..cubicTo(73.3, 34.2, 71.8, 32, 72.5, 29.6)
        ..cubicTo(73.3, 27, 76.2, 25.3, 79.3, 25.8)
        ..cubicTo(80.1, 25.9, 80.7, 26.2, 81.3, 26.5)
        ..lineTo(81.3, 12.6)
        ..cubicTo(81.3, 7.5, 84.6, 4.2, 89.8, 4.6)
        ..cubicTo(92, 4.8, 94.2, 5.7, 95.9, 7.3)
        ..cubicTo(96.9, 8.2, 96.6, 10, 95.3, 10.5)
        ..cubicTo(94.2, 10.9, 92.9, 10.4, 92.2, 9.6)
        ..cubicTo(91.4, 8.7, 90.3, 8.2, 89.1, 8.1)
        ..cubicTo(86.9, 7.9, 85.4, 9.3, 85.4, 11.9)
        ..lineTo(85.4, 14.9)
        ..lineTo(90.3, 14.9)
        ..lineTo(90.3, 18.3)
        ..lineTo(85.4, 18.3)
        ..lineTo(85.4, 29.8)
        ..close(),
      ink,
    );
    canvas.restore();
  }

  @override
  bool shouldRepaint(AzefMark oldDelegate) => color != oldDelegate.color;
}
