import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../../../core/theme/forest.dart';
import '../data/ball_path.dart';
import '../data/note_judge.dart';
import '../data/song_data.dart';
import 'hand_painter.dart';

/// A note placed on the song's time line, in ticks.
class GameNote {
  final Note note;
  final double absoluteTime;

  /// Finger of the fretting hand: 1 index … 4 pinky, 0 open string.
  final int finger;
  const GameNote(this.note, this.absoluteTime, {this.finger = 0});
}

/// The chart is sorted by start time, but held notes may overlap shorter
/// ones. A nondecreasing end-time index keeps those tails visible on seeks.
class NoteWindow {
  final List<double> _ends;
  NoteWindow(List<GameNote> notes) : _ends = List.filled(notes.length, 0.0) {
    var end = double.negativeInfinity;
    for (var i = 0; i < notes.length; i++) {
      end = math.max(end, notes[i].absoluteTime + notes[i].note.d);
      _ends[i] = end;
    }
  }

  int firstAt(double tick) {
    var lo = 0, hi = _ends.length;
    while (lo < hi) {
      final mid = (lo + hi) >> 1;
      if (_ends[mid] < tick) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo;
  }
}

/// A verdict shown briefly above the note it was given for.
class FeedbackMark {
  final Verdict verdict;
  final int string;

  /// Screen clock ([HighwayPainter.seconds]) when it was given.
  final double shownAt;
  const FeedbackMark(this.verdict, this.string, this.shownAt);
}

/// Colors a note takes once judged: played on time, played early or late,
/// and not played at all.
const perfectColor = Color(0xFF35E26B),
    offTimeColor = Color(0xFFC6E83A),
    missedColor = Color(0xFFFF4D4D);

Color verdictColor(Verdict verdict) => switch (verdict) {
  Verdict.perfect => perfectColor,
  Verdict.early || Verdict.late => offTimeColor,
  Verdict.missed => missedColor,
};

/// Perspective of the board: a plane seen from above and in front, so it
/// runs away from the viewer. Positions on it are `u`, pixels along time
/// measured at the front edge from the screen center, and `v`, depth from
/// 0 at the front edge to 1 at the back edge.
class BoardProjection {
  final double centerX, frontY, backY;

  /// How much smaller the back edge looks than the front edge.
  static const recede = .3;
  const BoardProjection(this.centerX, this.frontY, this.backY);

  double scale(double v) => 1 / (1 + recede * v);

  double y(double v) =>
      frontY - (frontY - backY) * (1 - scale(v)) / (1 - scale(1));

  /// [lift] raises a point above the board, shrinking with depth.
  Offset project(double u, double v, {double lift = 0}) =>
      Offset(centerX + u * scale(v), y(v) - lift * scale(v));

  /// Depth of a string's lane; the thin strings lie at the back.
  static double stringDepth(double string) => (5.5 - string) / 6;
}

const _ink = Color(0xff183c32);
const _page = Color(0xfff5efdf);

void _pen(Canvas c, String text, Offset at, double size, Color color,
    {double angle=0, String family='YallaPen', PlayerLabels? cache}) {
  TextPainter layout() => TextPainter(
    text:TextSpan(text:text,style:TextStyle(
      fontFamily:family,fontWeight:FontWeight.w700,fontSize:size,
      height:1,color:color)),
    textDirection:TextDirection.ltr,
  )..layout();
  final label = cache?.get(text, size, color, layout) ?? layout();
  c.save();
  c.translate(at.dx,at.dy);
  c.rotate(angle);
  label.paint(c, Offset(-label.width/2,-label.height/2));
  c.restore();
  if (cache == null) label.dispose();
}


/// All dimensions belong to the paper. Neither this layout nor its painter
/// changes the chart clock, the ball's landings or the guitar camera.
class _Staff {
  final Size size;
  const _Staff(this.size);
  double get unit => math.min(1.2, math.min(size.width / 475, size.height / 258));
  double get left => 40 * unit;
  double get top => size.height * .38;
  double get spacing => size.height * .09;
  double y(double string) => top + spacing * string;
  double get hit => size.width * .33;
}

/// Static ink, fibres and a seeded torn edge are isolated from the moving
/// score so they do not jitter or need to be recorded on each frame.
class TabPaper extends CustomPainter {
  const TabPaper();

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final staff=_Staff(size), rng=math.Random(7652);
    final u=staff.unit, w=size.width, h=size.height;
    final page=Path()..moveTo(0,0)..lineTo(w,0);
    var edge=0.0, goal=0.0;
    for (var i=0;i<=w.ceil();i++) {
      if(i%9==0) goal=8*rng.nextDouble()-4;
      edge+=(goal-edge)*.28;
      page.lineTo(w-i,h-(8+edge+2*math.sin(i*.05)+2*rng.nextDouble())*u);
    }
    page.close();
    canvas.drawShadow(page,const Color(0x95010e0a),4,false);
    canvas.drawPath(page,Paint()..shader=ui.Gradient.linear(Offset.zero,Offset(0,h),
        const [Color(0xffece4d2),Color(0xfff8f2e5),_page,Color(0xffe6dac1)],
        const [0,.28,.92,1]));
    canvas.save();
    canvas.clipPath(page);
    final grain=Paint()..strokeWidth=.85..strokeCap=StrokeCap.round;
    for(final tint in [const Color(0x10573210),const Color(0x66ffffff)]){
      final flecks=<Offset>[];
      for(var i=0;i<math.min(1600,w*h*.012);i++){
        flecks.add(Offset(rng.nextDouble()*w,rng.nextDouble()*h));
      }
      canvas.drawPoints(ui.PointMode.points,flecks,grain..color=tint);
    }
    final graphite=Paint()..color=const Color(0xaf554f42)..style=PaintingStyle.stroke
      ..strokeWidth=math.max(.65,u);
    for(var i=0;i<6;i++) {
      final y=staff.y(i.toDouble());
      _pen(canvas,'eBGDAE'[i], Offset(24*u,y),19*u,const Color(0xff545346),angle:.035*math.cos(i*2));
      final line=Path()..moveTo(staff.left,y);
      for(double x=staff.left+4;x<w+5;x+=4){
        line.lineTo(x,y+u*(.46*math.sin(x/88+i*3)+.19*rng.nextDouble()));
      }
      canvas.drawPath(line,graphite);
    }
    canvas.drawLine(Offset(staff.left,staff.top),Offset(staff.left,staff.y(5)),graphite..strokeWidth=1.5*u);
    canvas.restore();
  }

  @override
  bool shouldRepaint(TabPaper oldDelegate)=>false;
}

class HighwayPainter extends CustomPainter {
  final List<GameNote> notes;
  final BallPath ball;
  final NoteWindow? window;
  final PlayerLabels? labels;
  final double currentTick, leadTicks, totalTicks;

  /// Seconds since the screen opened, for note feedback.
  final double seconds;


  final Color background;

  /// Verdict per note while the microphone scores, else null.
  final List<Verdict?>? verdicts;
  final List<FeedbackMark> feedback;

  /// The note the practice mode waits at, which pulses.
  final int? waiting;
  HighwayPainter({
    this.window,
    this.labels,
    this.verdicts,
    this.waiting,
    this.feedback = const [],
    required this.notes,
    required this.ball,
    required this.currentTick,
    required this.leadTicks,
    required this.totalTicks,
    required this.seconds,
    this.background = _page,
    this.beatTicks = 4,
    this.barTicks = 16,
  });

  /// Ticks of a beat and of a bar, for the lines across the board.
  final double beatTicks, barTicks;

  late double _zoom, _hitU;


  late _Staff _staff;


  double _u(double t) => _hitU + (t - currentTick) * _zoom;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    _staff = _Staff(size);
    final u = _staff.unit;
    _zoom = size.width < 450 ? 26 : size.width < 600 ? 34 : 52;
    _hitU = _staff.hit;
    canvas.save();
    canvas.clipRect(Rect.fromLTRB(_staff.left + 1, size.height * .18,
        size.width, size.height * .93));
    final bar = Paint()..strokeWidth = 1.05*u..color = const Color(0x86595043);
    final first = ((currentTick - leadTicks - _hitU / _zoom) / barTicks).floor();
    for (var i = math.max(0, first); ; i++) {
      final time = leadTicks + i * barTicks;
      final x = _u(time) - math.min(15*u, _zoom*.5);
      if (x > size.width || time > totalTicks) break;
      canvas.drawLine(Offset(x, _staff.top), Offset(x, _staff.y(5)), bar);
      if (i == 0) {
        canvas.drawLine(Offset(x-3*u, _staff.top), Offset(x-3*u, _staff.y(5)), bar);
      }
    }
    _notes(canvas, size);
    _ball(canvas);
    _feedback(canvas);
    canvas.restore();
  }

  void _notes(Canvas canvas, Size size) {
    final left = currentTick - leadTicks + (_staff.left - 20 - _hitU) / _zoom;
    final right = currentTick - leadTicks + (size.width + 20 - _hitU) / _zoom;
    final first = window?.firstAt(left) ?? 0;
    for (var i = first; i < notes.length; i++) {
      final note = notes[i];
      if (note.absoluteTime > right) break;
      _note(canvas, size, note, note.note.s - 1, verdicts?[i], i == waiting);
    }
  }

  void _note(
    Canvas canvas,
    Size size,
    GameNote gameNote,
    int string,
    Verdict? verdict,
    bool waiting,
  ) {
    final start = gameNote.absoluteTime + leadTicks;
    final u0 = _u(start);
    final u1 = _u(start + gameNote.note.d) - 6;

    final scale = _staff.unit;
    final y = _staff.y(string.toDouble());
    final radius = (gameNote.note.f < 10 ? 10 : 13) * scale;
    if (u1 < _staff.left - 20 || u0 > size.width + radius) return;
    final hit = verdict != null && verdict != Verdict.missed;
    final past = u1 < _hitU;
    final playing = hit || waiting ||
        (u0 <= _hitU && _hitU <= u1 + 6 && verdicts == null);
    final color = verdict == null ? const Color(0xff37b69a) : verdictColor(verdict);
    if (u1 > u0 + radius + 9 * scale) {
      canvas.drawLine(Offset(u0 + radius, y), Offset(u1, y),
        Paint()..color = color.withValues(alpha: past ? .22 : playing ? .85 : .36)
          ..strokeWidth = (playing ? 2.6 : 1.6) * scale..strokeCap = StrokeCap.round);
    }
    if (u0 < _staff.left - radius) return;
    canvas.drawLine(Offset(u0-radius,y), Offset(u0+radius,y),
        Paint()..color = background..strokeWidth = 5 * scale);
    if (playing || verdict != null) {
      final marker = Paint()..strokeWidth = 7 * scale..strokeCap = StrokeCap.round
        ..color = color.withValues(alpha: waiting ? .42+.13*math.sin(seconds*7)
            : playing ? .44 : .28);
      for (var j=-1; j<=1; j++) {
        canvas.drawLine(Offset(u0-radius-j*scale,y+5*j*scale),
            Offset(u0+radius+2*scale,y+(5*j-1)*scale),marker);
      }
    }
    _pen(canvas, '${gameNote.note.f}', Offset(u0, y - .5 * scale),
        (gameNote.note.f < 10 ? 25 : 22)*scale,
        past && verdict == null ? const Color(0xFF918D7E) : const Color(0xFF202E25), cache: labels);
    if (gameNote.note.b > 0) {
      _bend(canvas, gameNote.note, Offset(u0 + radius, y), scale,
          past && verdict == null ? const Color(0xFF918D7E) : const Color(0xFF9A3B1E));
    }
    if (verdict == Verdict.perfect) {
      _check(canvas, Offset(u0+radius, y-6*scale), 4*scale);
    }
  }

  /// A bend as tabs show it: an arrow from the fret up to how far the
  /// string is pulled, in whole tones; back down, or only down.
  void _bend(Canvas canvas, Note note, Offset from, double scale, Color color) {
    final line = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.8 * scale
      ..strokeCap = StrokeCap.round
      ..color = color;
    final head = Paint()..color = color;
    void arrow(Offset a, Offset b) {
      final way = (b.dy - a.dy).sign * scale;
      canvas.drawPath(
        Path()
          ..moveTo(a.dx, a.dy)
          ..quadraticBezierTo(b.dx, a.dy, b.dx, b.dy - 3 * way),
        line,
      );
      canvas.drawPath(
        Path()
          ..moveTo(b.dx, b.dy + 2 * way)
          ..lineTo(b.dx - 3.5 * scale, b.dy - 4 * way)
          ..lineTo(b.dx + 3.5 * scale, b.dy - 4 * way)
          ..close(),
        head,
      );
    }

    final top = from + Offset(9, -19) * scale;
    if (note.bend != Bend.down) arrow(from + Offset(0, -3) * scale, top);
    if (note.bend != Bend.up) {
      arrow(top, from + Offset(19, -3) * scale);
    }
    _pen(canvas, note.bendText, top + Offset(0, -8) * scale, 12 * scale, color,
        family: 'IBM Plex Sans Arabic', cache: labels);
  }

  /// A check mark centered on [center], for a note played right.
  void _check(Canvas canvas, Offset center, double size) {
    final path = Path()
      ..moveTo(center.dx - size, center.dy)
      ..lineTo(center.dx - size * .3, center.dy + size * .7)
      ..lineTo(center.dx + size, center.dy - size * .7);
    canvas.drawPath(
      path,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = size * .45
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round
        ..color = _ink,
    );
  }


  /// Project the existing parabola into the space above both strings.
  /// A fixed scale per hop preserves its shape and exact landing tick.
  static double ballLift(Size size, BallPath path, BallState state) {
    if (state.height <= 0) return 0;
    final staff = _Staff(size);
    final i = state.landed;
    final next = i == null ? 0 : i + 1;
    final duration = i == null
        ? 2 * (path.landings.first - path.start)
        : path.landings[next] - path.landings[i];
    final peak = path.hopHeight(duration);
    // Keep the whole ball below the header, including the uppermost string.
    final top = size.height * .19 + 20 * staff.unit;
    double room(int index) => staff.y(path.strings[index].toDouble()) - top;
    final clearance = (math.sqrt(room(i ?? next)) + math.sqrt(room(next))) / 2;
    // Give quick notes a visible arc too. Long hops use up to 19% of the paper.
    final target = math.min(150.0, size.height * .19) * math.sqrt(peak / path.maxHeight);
    return state.height / peak * math.min(target, clearance * clearance);
  }

  void _ball(Canvas canvas) {
    final state = ball.at(currentTick);
    final scale = _staff.unit;
    final ground = Offset(_hitU, _staff.y(state.string));
    // Shadow shrinks and fades as the ball rises.
    final rise = (state.height / ball.maxHeight).clamp(0.0, 1.0);
    canvas.drawOval(
      Rect.fromCenter(
        center: ground,
        width: 16 * scale * (1 - .5 * rise),
        height: 5 * scale * (1 - .5 * rise),
      ),
      Paint()
        ..color = Colors.black.withValues(alpha: .5 * (1 - .6 * rise))
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 3),
    );
    // Ring spreading from the note the ball just landed on.
    final since = state.sinceLanding;
    if (since != null && since < .9 && state.landed != null) {
      final finger = notes[state.landed!].finger;
      canvas.drawCircle(
        ground,
        (8 + since * 16) * scale,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.5 * scale
          ..color = fingerColors[finger].withValues(
            alpha: .7 * (1 - since / .9),
          ),
      );
    }

    final radius = 8.5 * scale;
    final center = ground - Offset(0, ballLift(_staff.size, ball, state) + radius + 3*scale);
    // Squashed for a moment when it lands.
    final squash = since != null && since < .25 ? 1 - since / .25 : 0.0;
    final ballRect = Rect.fromCenter(
      center: center + Offset(0, radius * .18 * squash),
      width: radius * 2 * (1 + .22 * squash),
      height: radius * 2 * (1 - .18 * squash),
    );
    canvas.drawOval(
      ballRect,
      Paint()..shader = ui.Gradient.radial(
        ballRect.center - Offset(radius * .35, radius * .4),
        radius * 1.35,
        const [Color(0xffa5ddc1), Color(0xff21654c), playerGreen],
        const [0, .34, 1],
      ),
    );
  }

  static const _verdictText = {
    Verdict.perfect: 'ممتاز',
    Verdict.early: 'مبكر',
    Verdict.late: 'متأخر',
    Verdict.missed: 'فائت',
  };

  /// Verdict words rising and fading above the hit line.
  void _feedback(Canvas canvas) {
    for (final mark in feedback) {
      final age = seconds - mark.shownAt;
      if (age < 0 || age > .9) continue;

      final at = Offset(_hitU, math.max(_staff.size.height * .25, _staff.y(mark.string.toDouble()) -
          (26 + age * 32) * _staff.unit));
      final color = verdictColor(mark.verdict);
      final text = TextPainter(
        text: TextSpan(
          text: _verdictText[mark.verdict],
          style: TextStyle(
            fontFamily: 'IBM Plex Sans Arabic',
            fontSize: 22,
            fontWeight: FontWeight.w700,
            color: color.withValues(alpha: 1 - age / .9),
            shadows: const [Shadow(blurRadius: 6, color: Colors.black)],
          ),
        ),
        textDirection: TextDirection.rtl,
      )..layout();
      text.paint(canvas, at - Offset(text.width / 2, text.height / 2));
      text.dispose();
    }
  }

  @override
  bool shouldRepaint(HighwayPainter old) =>
      old.currentTick != currentTick ||
      old.seconds != seconds ||
      old.feedback.length != feedback.length ||
      old.waiting != waiting;
}

/// The whole song in one strip: colored dashes per string and the part
/// already played lit up.
class SongOverviewPainter extends CustomPainter {
  final List<GameNote> notes;
  final double progress, totalTicks;

  /// Verdict per note while the microphone scores, else null.
  final List<Verdict?>? verdicts;
  const SongOverviewPainter({
    this.verdicts,
    required this.notes,
    required this.progress,
    required this.totalTicks,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final rect = RRect.fromRectAndRadius(
      Offset.zero & size,
      Radius.circular(size.height / 2),
    );
    canvas
      ..drawRRect(rect, Paint()..color = const Color(0xFF0C0E0E))
      ..save()
      ..clipRRect(rect);
    final lane = (size.height - 8) / 6;
    for (var i = 0; i < notes.length; i++) {
      final n = notes[i];
      final string = n.note.s - 1;
      final verdict = verdicts?[i];
      final x0 = n.absoluteTime / totalTicks * size.width;
      final x1 = (n.absoluteTime + n.note.d) / totalTicks * size.width;
      final played = x0 <= progress * size.width;
      canvas.drawLine(
        Offset(x0, 4 + lane * (string + .5)),
        Offset(math.max(x1 - 1, x0 + 1.5), 4 + lane * (string + .5)),
        Paint()
          ..color = verdict != null
              ? verdictColor(verdict)
              : fingerColors[n.finger].withValues(alpha: played ? .35 : .9)
          ..strokeWidth = math.max(1.5, lane * .7)
          ..strokeCap = StrokeCap.round,
      );
    }
    final at = progress * size.width;
    canvas
      ..drawRect(
        Rect.fromLTRB(0, 0, at, size.height),
        Paint()..color = Forest.paper.withValues(alpha: .12),
      )
      ..drawLine(
        Offset(at, 0),
        Offset(at, size.height),
        Paint()
          ..color = Forest.paper
          ..strokeWidth = 2,
      )
      ..restore();
  }

  @override
  bool shouldRepaint(SongOverviewPainter old) => old.progress != progress;
}
