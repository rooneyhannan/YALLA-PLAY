import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../../../core/theme/app_theme.dart';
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
    {double angle=0, String family='YallaPen'}) {
  final label=TextPainter(
    text:TextSpan(text:text,style:TextStyle(
      fontFamily:family,fontWeight:FontWeight.w700,fontSize:size,
      height:1,color:color)),
    textDirection:TextDirection.ltr,
  )..layout();
  c.save();
  c.translate(at.dx,at.dy);
  c.rotate(angle);
  label.paint(c, Offset(-label.width/2,-label.height/2));
  c.restore();
  label.dispose();
}

class _Staff {
  final Size size;
  _Staff(this.size);
  double get unit => math.min(1.25,math.min(size.width/420,size.height/245));
  double get left => 37*unit;
  double get top => size.height*.37;
  double get spacing => size.height*.10;
  double y(double string) => top + spacing*string;
  double get hit => size.width*.32;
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
      page.lineTo(w-i,h-(10+edge+2*math.sin(i*.05)+2*rng.nextDouble())*u);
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
      for(var i=0;i<math.min(8500,w*h*.034);i++){
        flecks.add(Offset(rng.nextDouble()*w,rng.nextDouble()*h));
      }
      canvas.drawPoints(ui.PointMode.points,flecks,grain..color=tint);
    }
    canvas.save();
    canvas.scale(u);
    canvas.translate(28,30);
    canvas.rotate(-.27);
    final pick=Path()..moveTo(-2,14)
      ..cubicTo(-8,10,-16,-7,-11,-11)
      ..cubicTo(-6,-15,7,-15,11,-11)
      ..cubicTo(16,-6,6,12,2,14)..close();
    canvas.drawPath(pick,Paint()..color=_ink);
    for(var i=-1;i<=1;i++){
      canvas.drawLine(Offset(4.0*i,i==0?-8:-4),Offset(4.0*i,i==0?7:2),
        Paint()..color=_page..strokeWidth=1.7..strokeCap=StrokeCap.round);
    }
    canvas.restore();
    _pen(canvas,'Yalla Guitar',Offset(108*u,28*u),30*u,_ink,angle:-.03);
    canvas.drawPath(Path()..moveTo(59*u,46*u)..quadraticBezierTo(110*u,38*u,169*u,42*u),
      Paint()..style=PaintingStyle.stroke..strokeWidth=1.4*u..color=_ink);
    final graphite=Paint()..color=const Color(0xaf554f42)..style=PaintingStyle.stroke
      ..strokeWidth=math.max(.65,u);
    for(var i=0;i<6;i++) {
      final y=staff.y(i.toDouble());
      _pen(canvas,'eBGDAE'[i], Offset(21*u,y),19*u,const Color(0xff545346),angle:.035*math.cos(i*2));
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
  final double currentTick, leadTicks, totalTicks;

  final double seconds, bpm;

  /// Verdict per note while the microphone scores, else null.
  final List<Verdict?>? verdicts;
  final List<FeedbackMark> feedback;

  /// The note the practice mode waits at, which pulses.
  final int? waiting;
  HighwayPainter({
    this.verdicts,
    this.waiting,
    this.feedback = const [],
    required this.notes,
    required this.ball,
    required this.currentTick,
    required this.leadTicks,
    required this.totalTicks,
    required this.seconds,
    this.bpm = 80,
    this.beatTicks = 4,
    this.barTicks = 16,
  });

  /// Ticks of a beat and of a bar, for the lines across the board.
  final double beatTicks, barTicks;

  @override
  void paint(Canvas canvas, Size size) {
    if(size.isEmpty) return;
    final st=_Staff(size), u=st.unit, hit=st.hit;
    // Keep even short notes legible at the chart's own tick resolution.
    final step=math.max(23*u,math.min(145.0,size.width*.27)/beatTicks);
    double x(double t) => hit+(t-currentTick)*step;
    final right=size.width;
    _pen(canvas,'${bpm.round()} BPM',Offset(right-112*u,30*u),14*u,_ink,family:'IBM Plex Sans Arabic');
    _pen(canvas,'${(barTicks/beatTicks).round()}/4',Offset(right-40*u,30*u),22*u,_ink);
    canvas.drawLine(Offset(right-75*u,22*u),Offset(right-75*u,38*u),
      Paint()..strokeWidth=.9..color=const Color(0x80554f42));
    canvas.save();
    canvas.clipRect(Rect.fromLTRB(st.left+1,48*u,right,size.height-17*u));
    final firstBar=((currentTick-leadTicks-hit/step)/barTicks).floor();
    final line=Paint()..color=const Color(0x86595043)..strokeWidth=1.1*u;
    for(var i=math.max(0,firstBar);;i++){
      final t=leadTicks+i*barTicks;
      final pen=x(t)-math.min(step*.5,16*u);
      if(pen>right||t>totalTicks) break;
      canvas.drawLine(Offset(pen,st.top),Offset(pen+.6,st.y(5)),line);
      if(i==0) canvas.drawLine(Offset(pen-3*u,st.top),Offset(pen-3*u,st.y(5)),line);
    }
    canvas.drawLine(Offset(hit,st.top-18*u),Offset(hit,st.y(5)+13*u),
      Paint()..strokeWidth=1.9*u..strokeCap=StrokeCap.round..color=const Color(0xdac3503d));
    for(var i=0;i<notes.length;i++) {
      final n=notes[i].note, t=notes[i].absoluteTime+leadTicks;
      final a=x(t), b=x(t+n.d);
      if(a>right+18*u)break;
      if(b<st.left-18*u)continue;
      final y=st.y(n.s-1.0);
      final verdict=verdicts?[i];
      final held=waiting==i, past=t+n.d<=currentTick;
      final active=held || (t<=currentTick && !past);
      final tint=verdict==null?const Color(0xff46b399):verdictColor(verdict);
      final radius=(n.f<10?10:14)*u;
      // The line retains the duration even when the fret has scrolled off.
      if(b-a>radius+14*u) {
        canvas.drawLine(Offset(a+radius,y),Offset(b-9*u,y),
            Paint()..color=tint.withValues(alpha:past ? .23 : active ? .88 : .38)
              ..strokeWidth=(active?3:1.9)*u..strokeCap=StrokeCap.round);
      }
      if(a<st.left-18*u)continue;
      canvas.drawLine(Offset(a-radius*.8,y),Offset(a+radius*.8,y),
        Paint()..color=_page..strokeWidth=5*u);
      if(active || verdict!=null) {
        final alpha=held ? .43+.14*math.sin(seconds*7) : active ? .46 : .28;
        final mark=Paint()..color=tint.withValues(alpha:alpha)
          ..strokeCap=StrokeCap.round..strokeWidth=7*u;
        for(var j=-1;j<=1;j++){
          canvas.drawLine(Offset(a-radius-j*u,y+5*u*j),
              Offset(a+radius+2*u,y+(5*j-1)*u),mark);
        }
      }
      _pen(canvas,'${n.f}',Offset(a,y-.5*u),u*(n.f<10?27:23),
        past&&verdict==null?const Color(0xff918d7e):const Color(0xff202e25),
        angle:.06*math.sin(i*42));
      if(verdict==Verdict.perfect){
        _check(canvas,Offset(a+radius,y-7*u),4*u);
      }
    }
    _ball(canvas,st);
    canvas.restore();
    _feedback(canvas,st);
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
        ..color = Colors.white,
    );
  }

  void _ball(Canvas canvas,_Staff st){
    final state=ball.at(currentTick);
    final u=st.unit;
    final rise=(state.height/ball.maxHeight).clamp(0.0,1.0).toDouble();
    final y=st.y(state.string), x=st.hit;
    final center=Offset(x,y-(17+22*rise)*u);
    canvas.drawOval(Rect.fromCenter(center:Offset(x,y-7*u),width:(13-6*rise)*u,height:4*u),
      Paint()..color=const Color(0x402b2110)..maskFilter=const MaskFilter.blur(BlurStyle.normal,1.2));
    final since=state.sinceLanding;
    final squash=since==null ? 0.0 : math.max(0.0,1-since/.24);
    final rect=Rect.fromCenter(center:center,width:u*(16+2*squash),height:u*(16-2*squash));
    canvas.drawOval(rect.shift(Offset(0,2*u)),Paint()..color=const Color(0x554f351b)
      ..maskFilter=const MaskFilter.blur(BlurStyle.normal,2));
    canvas.drawOval(rect,Paint()..shader=ui.Gradient.radial(
        center+Offset(-2.6*u,-3*u),11*u,
        const [Color(0xfffffbe2),Color(0xffffde81),Color(0xffe7a633),Color(0xff925114)],
        const [0,.36,.68,1]));
    canvas.drawCircle(center+Offset(-2.3*u,-3*u),1.6*u,Paint()..color=const Color(0xffffffe9));
  }

  static const _verdictText = {
    Verdict.perfect: 'ممتاز',
    Verdict.early: 'مبكر',
    Verdict.late: 'متأخر',
    Verdict.missed: 'فائت',
  };

  /// Verdict words rising and fading above the hit line.
  void _feedback(Canvas canvas,_Staff st) {
    for (final mark in feedback) {
      final age = seconds - mark.shownAt;
      if (age < 0 || age > .9) continue;
      final y=st.y(mark.string.toDouble());
      final at=Offset(st.hit+34*st.unit,math.max(st.unit*42,y-st.unit*(24+age*38)));
      final color = verdictColor(mark.verdict);
      final text = TextPainter(
        text: TextSpan(
          text: _verdictText[mark.verdict],
          style: TextStyle(
            fontFamily: 'IBM Plex Sans Arabic',
            fontSize: 19*st.unit,
            fontWeight: FontWeight.w700,
            color: color.withValues(alpha: 1 - age / .9),
            shadows: const [Shadow(blurRadius: 6, color: Colors.black)],
          ),
        ),
        textDirection: TextDirection.rtl,
      )..layout();
      text.paint(canvas, at - Offset(text.width / 2, text.height / 2));
    }
  }

  @override
  bool shouldRepaint(HighwayPainter old) =>
      old.bpm != bpm || old.notes != notes || old.currentTick != currentTick ||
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
        Paint()..color = AppTheme.gold.withValues(alpha: .12),
      )
      ..drawLine(
        Offset(at, 0),
        Offset(at, size.height),
        Paint()
          ..color = AppTheme.gold
          ..strokeWidth = 2,
      )
      ..restore();
  }

  @override
  bool shouldRepaint(SongOverviewPainter old) => old.progress != progress;
}
