import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

/// One color per finger of the fretting hand, 0 = open string, 1 = index
/// … 4 = pinky. Green, yellow and red are left for the verdicts.
const fingerColors = <Color>[
  Color(0xFF9AA0A6),
  Color(0xFF4F8BFF),
  Color(0xFF3ED8E8),
  Color(0xFFA27BFF),
  Color(0xFFE860C0),
];

const fingerNames = ['وتر مفتوح', 'السبابة', 'الوسطى', 'البنصر', 'الخنصر'];

/// One stop per note. The capo-side edge is on the right, facing the player.
typedef HandStop = ({int position, int string, int finger});

List<HandStop> handStops(Iterable<({int fret, int string, int finger})> tab) {
  var position = 1;
  final result = <HandStop>[];
  for (final n in tab) {
    final finger = n.fret == 0 ? 0 : math.max(1, math.min(n.fret, n.finger));
    if (finger > 0) position = n.fret - finger + 1;
    result.add((position: position, string: n.string, finger: finger));
  }
  return result;
}

/// Offset from the finger's fret in X and absolute neck coordinate in Y.
/// Keeping the projected tip independent of pressure also lets an interrupted
/// release resume from its actual position rather than snapping to rest.
typedef Contact = ({Offset tip, double down});

class HandPose {
  final double position;
  final double string;
  final List<double> pressure; // Only the sounding finger lights up.
  final List<Contact> contacts;
  const HandPose._(this.position, this.string, this.pressure, this.contacts);

  factory HandPose.at(HandStop stop) => sequence([stop]).single;

  // A loose arch follows the string group, not every fret change. The
  // little finger folds inward farthest, especially beside a bent ring.
  static Offset _rest(int i, HandStop stop) {
    final across = (3.5 - stop.string) * 12.0;
    final active = stop.finger - 1;
    final neighbor = active >= 0 && (active - i).abs() == 1;
    final curl = neighbor ? const [2.0, 4.0, 6.0, 12.0][i] : 0.0;
    final inward = const [-10.0, -4.0, 4.0, 14.0][i];
    return Offset(
      inward + (i < 2 ? -.2 : .3) * curl,
      const [113.0, 110.0, 121.0, 150.0][i] + across + curl,
    );
  }

  /// Keep an anchor only if that exact note returns within two steps,
  /// and every intervening grip can still be played. Breaks are indexed
  /// by the note AFTER the gap. Seeking yields the same grip as playback.
  static List<HandPose> sequence(Iterable<HandStop> stops,
      {Set<int> breaks = const <int>{}}) {
    final notes = stops.toList(growable: false);
    final held = List<int>.filled(4, 0);
    final poses = <HandPose>[];

    bool canKeep(int index, int finger, int string) {
      final current = notes[index];
      if (breaks.contains(index) || notes[index - 1].position != current.position) {
        return false;
      }
      for (var j = index; j <= index + 2 && j < notes.length; j++) {
        final n = notes[j];
        if (breaks.contains(j) || n.position != current.position) return false;
        if (n.finger == finger) return n.string == string;
        final gap = (string - n.string).abs();
        if (gap == 0 && finger > n.finger) return false;
        if (gap > 2 || (gap == 2 && n.finger != 0 &&
            (finger - n.finger).abs() == 3)) {
          return false;
        }
      }
      return false;
    }

    for (var index = 0; index < notes.length; index++) {
      final stop = notes[index];
      for (var i = 0; i < 4; i++) {
        if (stop.finger == i + 1) {
          held[i] = stop.string;
        } else if (held[i] != 0 && !canKeep(index, i + 1, held[i])) {
          held[i] = 0;
        }
      }
      poses.add(HandPose._(
        stop.position.toDouble(), stop.string.toDouble(),
        [for (var i = 1; i <= 4; i++) i == stop.finger ? 1.0 : 0.0],
        [
          for (var i = 0; i < 4; i++)
            if (held[i] == 0)
              (tip: _rest(i, stop), down: 0.0)
            else
              (tip: Offset(0, HandPainter.stringY(held[i].toDouble())), down: 1.0),
        ],
      ));
    }
    return poses;
  }

  /// Only a free finger may approach the next note. Keep the current
  /// string, light and physical contacts intact until the note changes.
  HandPose prepare(HandPose next) {
    final i = next.pressure.indexOf(1.0);
    if (i < 0 || next.position != position || contacts[i].down > 0 ||
        (next.string - string).abs() > 2) {
      return this;
    }
    final ready = List<Contact>.of(contacts);
    ready[i] = (
      tip: Offset.lerp(contacts[i].tip, next.contacts[i].tip, .55)!,
      down: 0.0,
    );
    return HandPose._(position, string, pressure, ready);
  }

  static HandPose blend(HandPose a, HandPose b, double t) {
    if (t <= 0) return a;
    if (t >= 1) return b;
    double mix(double x, double y) => x + (y - x) * t;
    Contact move(int i) {
      final from = a.contacts[i], to = b.contacts[i];
      final shifting = a.position != b.position;
      if (from == to && !shifting) return from;
      final crossing = from.down > 0 && to.down > 0 &&
          (shifting || from.tip != to.tip);
      final arc = 4 * t * (1 - t);
      final change = (from.down - to.down).abs();
      // Lift early. The visible fingertip continues curling after it
      // leaves the string, while a landing settles at the end of the arc.
      final double down;
      if (crossing) {
        down = from.down * math.max(0.0, 1 - 3 * t) +
            to.down * math.max(0.0, 3 * t - 2);
      } else if (to.down == 0) {
        down = from.down * math.max(0.0, 1 - 2 * t);
      } else {
        down = mix(from.down, to.down);
      }
      final lift = arc * (crossing ? 1.0 : change);
      final tip = Offset.lerp(from.tip, to.tip, t)! +
          Offset(i < 2 ? -2.0 : 3.0, i == 3 ? 10.0 : 6.0) * lift;
      return (tip: tip, down: down);
    }
    return HandPose._(
      mix(a.position, b.position), mix(a.string, b.string),
      [for (var i = 0; i < 4; i++) mix(a.pressure[i], b.pressure[i])],
      [for (var i = 0; i < 4; i++) move(i)],
    );
  }

  Offset fingertip(int i, NeckView view) =>
      Offset(view.contactX(i), 0) + contacts[i].tip;
}

class _Reach extends Tween<HandPose> {
  _Reach(HandPose pose) : super(begin: pose, end: pose);

  @override
  HandPose lerp(double t) => HandPose.blend(begin!, end!, t);
}

/// Hand and camera take separate paths. A fast change of target interrupts
/// each tween at its displayed value, even during a previous shift.
class FrettingHand extends StatefulWidget {
  final HandPose target;
  final double glow;
  final Duration duration;
  const FrettingHand({
    super.key,
    required this.target,
    required this.glow,
    required this.duration,
  });

  @override
  State<FrettingHand> createState() => _FrettingHandState();
}

class _FrettingHandState extends State<FrettingHand> {
  ui.FragmentShader? _skin;

  @override
  void initState() {
    super.initState();
    _loadSkin();
  }

  Future<void> _loadSkin() async {
    try {
      final program = await ui.FragmentProgram.fromAsset('shaders/fretting_hand.frag');
      if (mounted) setState(() => _skin = program.fragmentShader());
    } catch (error) {
      // Retain the same pose and timing on devices without runtime effects.
      debugPrint('Using vector hand: $error');
    }
  }

  @override
  void dispose() {
    _skin?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final instant = MediaQuery.disableAnimationsOf(context);
    return TweenAnimationBuilder<double>(
      tween: Tween<double>(end: widget.target.position),
      duration: instant ? Duration.zero : const Duration(milliseconds: 365),
      curve: const Interval(.16, 1, curve: Curves.easeInOutCubic),
      builder: (context, camera, _) => TweenAnimationBuilder<HandPose>(
        tween: _Reach(widget.target),
        duration: instant ? Duration.zero : widget.duration,
        curve: Curves.easeInOut,
        builder: (context, pose, _) => CustomPaint(
          key: const ValueKey('finger-hand'),
          size: Size.infinite,
          painter: HandPainter(pose, widget.glow, camera, _skin),
        ),
      ),
    );
  }
}

/// Three-dimensional joint coordinates, in the neck's local frame.
/// Z points towards the viewer. The string plane is z = 0.
typedef Joint = ({double x, double y, double z});

/// Two-link inverse kinematics. Bend out towards the player, with a
/// slight lateral fan. Both segments have length [length].
Joint knuckle(Joint root, Joint tip, double length, double fan) {
  final dx = tip.x - root.x, dy = tip.y - root.y, dz = tip.z - root.z;
  final d2 = dx * dx + dy * dy + dz * dz;
  final dot = (fan * dx + dz) / math.max(.001, d2);
  final x = fan - dot * dx, y = -dot * dy, z = 1 - dot * dz;
  final scale = math.sqrt(math.max(0.0, length * length - d2 / 4) /
      math.max(.001, x * x + y * y + z * z));
  return (
    x: (root.x + tip.x) / 2 + x * scale,
    y: (root.y + tip.y) / 2 + y * scale,
    z: (root.z + tip.z) / 2 + z * scale,
  );
}

/// At the nut the camera stops. Higher up the neck it trails the wrist by
/// at most a little over one fret, keeping the outer fingertips on screen.
class NeckView {
  final double position;
  final double camera;
  NeckView(this.position, double follow)
      : camera = math.max(1.0, position - 1.14 -
            (position - follow).clamp(-1.14, 1.22).toDouble());

  // Wire zero is the nut. Fret spacing decreases towards the body.
  double wire(double fret) => 510.0 - 80.0 *
      (1.0 - math.pow(2.0, -(fret - camera + 1) / 12)) /
      (1.0 - math.pow(2.0, -1 / 12));

  double contactX(int i) => wire(position + i) + 22;
  double get center => (contactX(0) + contactX(3)) / 2;
}

typedef _Digit = ({
  Offset tip, double press, double radius, Offset pip, Offset dip,
});

class HandPainter extends CustomPainter {
  final HandPose pose;
  final double glow;
  final double follow;
  final ui.FragmentShader? shader;
  const HandPainter(this.pose, this.glow, this.follow, this.shader);

  static const _silver = Color(0xffbacbd9);
  static const _frame = Rect.fromLTWH(0, 0, 520, 360);
  static double stringY(double s) => 173 - (s - 1) * 21;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final scale = math.min(size.width / _frame.width, size.height / _frame.height);
    canvas.save();
    canvas.translate((size.width - _frame.width * scale) / 2,
        (size.height - _frame.height * scale) / 2);
    canvas.scale(scale);
    canvas.clipRRect(RRect.fromRectAndRadius(_frame, const Radius.circular(16)));
    canvas.drawRect(_frame, Paint()..shader = const RadialGradient(
      colors: [Color(0xff20313e), Color(0xff0b1118)],
      radius: .83,
    ).createShader(_frame));
    canvas.translate(260, 145);
    canvas.rotate(-.033);
    canvas.translate(-260, -145);

    final view = NeckView(pose.position, follow);
    // The wrist follows the position and camera only, never the active finger.
    final base = Offset(view.center + 5, 282);
    final digits = [for (var i = 0; i < 4; i++) _digit(i, base, view)];
    var tint = const Color(0xffbe86ff);
    var amount = 0.0;
    for (var i = 0; i < 4; i++) {
      final p = pose.pressure[i];
      if (p <= 0) continue;
      amount += p;
      tint = Color.lerp(tint, fingerColors[i+1], p / amount)!;
    }
    _thumb(canvas, base);
    _neck(canvas, view);
    _strings(canvas, tint, false);
    _hand(canvas, base, digits, tint);
    _strings(canvas, tint, true);
    for (var i = 0; i < 4; i++) {
      final digit = digits[i];
      if (digit.press > 0) {
        _halo(canvas, digit.tip, fingerColors[i+1], 31, .46 * digit.press * glow);
      }
    }
    canvas.restore();
  }

  // Slightly oblique view across the knuckles. The string contacts stay
  // fixed in neck space as the palm recedes toward the wrist.
  static const _roots = [
    Offset(78, -9), Offset(25, 0), Offset(-30, 6), Offset(-80, 5),
  ];

  _Digit _digit(int i, Offset base, NeckView view) {
    final tip = pose.fingertip(i, view);
    final root = base + _roots[i];
    final radius = const [25.0, 26.0, 24.5, 20.5][i];
    final down = pose.contacts[i].down;
    final joint = knuckle(
      (x: root.dx, y: root.dy, z: 8.0),
      (x: tip.dx, y: tip.dy, z: (1 - down) * 34),
      const [104.0, 113.0, 108.0, 98.0][i],
      const [.17, .18, .16, .14][i],
    );
    // Limit lateral bow for a tightly curled finger on the treble strings.
    final bend = (joint.x - (root.dx + tip.dx) * .5 + 5)
        .clamp(6.0, math.min(20.0, (root.dy - tip.dy) * .155))
        .toDouble() * const [.83, 1.0, 1.0, .76][i];
    final pip = Offset.lerp(root, tip, .46)! + Offset(bend, 0);
    // Project the last joint just behind the pad as it rolls into the
    // neck. A held anchor stays curled when its highlight moves away.
    final dip = tip + Offset(
      .34 * bend + .09 * (root.dx - tip.dx),
      radius * (1.22 - .18 * down),
    );
    return (tip: tip, press: pose.pressure[i], radius: radius, pip: pip, dip: dip);
  }

  void _hand(Canvas canvas, Offset base, List<_Digit> fingers, Color tint) {
    final skin = shader;
    if (skin == null) {
      _vectorHand(canvas, base, fingers, tint);
      return;
    }
    skin
      ..setFloat(0, base.dx)
      ..setFloat(1, base.dy)
      ..setFloat(2, tint.r)
      ..setFloat(3, tint.g)
      ..setFloat(4, tint.b);
    for (var i = 0; i < 4; i++) {
      final f = fingers[i];
      final k = 5 + 4*i;
      skin
        ..setFloat(k, f.tip.dx - base.dx)
        ..setFloat(k+1, f.tip.dy - base.dy)
        ..setFloat(k+2, f.press)
        ..setFloat(k+3, f.radius)
        ..setFloat(k+16, f.pip.dx - base.dx)
        ..setFloat(k+17, f.pip.dy - base.dy)
        ..setFloat(k+18, f.dip.dx - base.dx)
        ..setFloat(k+19, f.dip.dy - base.dy);
    }
    canvas.drawRect(Rect.fromLTRB(base.dx - 195, 24, base.dx + 157, 380),
        Paint()..shader = skin);
  }

  void _thumb(Canvas canvas, Offset base) {
    canvas.save();
    canvas.translate(base.dx, 0);
    final thumb = Path()
      ..moveTo(42, 196)
      ..cubicTo(96, 182, 98, 114, 55, 65)
      ..cubicTo(34, 30, 66, 16, 85, 37)
      ..cubicTo(102, 55, 136, 51, 133, 128)
      ..lineTo(133, 196)
      ..close();
    canvas.clipRect(const Rect.fromLTRB(0, 0, 150, 128));
    canvas.drawPath(thumb, Paint()..shader = ui.Gradient.linear(
      const Offset(45, 54), const Offset(127, 24),
      const [Color(0xff718392), Color(0xff3d4956), Color(0xff1e2b37), Color(0xff74828e)],
      const [0, .34, .77, 1],
    ));
    canvas.drawPath(thumb, Paint()..style = PaintingStyle.stroke
      ..color = const Color(0x447f98ae)..strokeWidth = 1.4);
    canvas.restore();

    // Fade the thumb into the shadow under the neck. A solid path here
    // would show a sharp seam through the translucent back of the hand.
    final edge = Offset(base.dx + 96, 185);
    canvas.drawOval(Rect.fromCenter(center: edge, width: 75, height: 94),
        Paint()..shader = ui.Gradient.radial(edge, 39,
          const [Color(0x99536678), Color(0x00536678)]));
  }

  void _neck(Canvas canvas, NeckView view) {
    final neck = Rect.fromLTRB(-25, 55, math.min(545.0, view.wire(0)+3), 186);
    canvas.drawRect(neck, Paint()..shader = ui.Gradient.linear(
      neck.topCenter, neck.bottomCenter,
      const [Color(0xff242e36), Color(0xff0a0f16), Color(0xff202731)],
      const [0, .45, 1],
    ));
    for (var n = view.camera.floor() - 1; n <= view.camera.ceil() + 8; n++) {
      final x = view.wire(n.toDouble());
      if (x >= -20 && x <= 535) {
        canvas.drawRect(Rect.fromLTRB(x-1.6,55,x+1.6,186), Paint()
          ..color = const Color(0xff85929d));
        canvas.drawLine(Offset(x-1,55),Offset(x-1,186),Paint()
          ..color = const Color(0xffc7d1d9)..strokeWidth = 1.2);
        if (n == 0) {
          canvas.drawRect(Rect.fromLTRB(x-3,55,x+4,186), Paint()
            ..color = const Color(0xffe6dbc4));
        }
      }
      if (n < 1) continue;
      final mid = (x + view.wire(n - 1.0)) / 2;
      if (mid < 13 || mid > 507) continue;
      _label(canvas, '$n', Offset(mid, 24), 16, _silver);
      if (const [3,5,7,9].contains(n % 12)) {
        canvas.drawCircle(Offset(mid,120.5), 6, Paint()..color = const Color(0x779caab4));
      } else if (n % 12 == 0) {
        for (final y in [99.5,141.5]) {
          canvas.drawCircle(Offset(mid,y), 5, Paint()..color = const Color(0x779caab4));
        }
      }
    }
  }

  void _strings(Canvas canvas, Color tint, bool overlay) {
    for (var s = 1; s <= 6; s++) {
      final y = stringY(s.toDouble());
      canvas.drawLine(Offset(-20, y), Offset(540, y), Paint()
        ..strokeWidth = .65 + s * .26
        ..color = overlay ? const Color(0x50cbd6db) : const Color(0xff98a6ac));
    }
    final y = stringY(pose.string);
    for (final width in [13.0, 7.0, 2.8]) {
      canvas.drawLine(Offset(-20, y), Offset(540, y), Paint()
        ..color = tint.withValues(alpha: (width < 3 ? .95 : .13) *
            (.5 + glow * .5) * (overlay ? .57 : 1))
        ..strokeWidth = width);
    }
  }

  void _vectorHand(Canvas c, Offset base, List<_Digit> fingers, Color tint) {
    const mid = Color(0xff495866);
    c.save();
    c.translate(base.dx, base.dy);
    c.drawPath(Path()..moveTo(-185,165)
      ..quadraticBezierTo(-85,69,-99,17)
      ..cubicTo(-112,-20,72,-50,102,-18)
      ..quadraticBezierTo(112,25,48,53)
      ..quadraticBezierTo(12,82,-23,174)..close(),
      Paint()..shader = ui.Gradient.linear(
        const Offset(-110, 22), const Offset(77, 89),
        const [Color(0xff768899), mid, Color(0xff263646), mid],
        const [0,.28,.8,1],
      ));
    c.restore();
    for (var i = 0; i < 4; i++) {
      final f = fingers[i];
      final root = base + _roots[i];
      final r = f.radius;
      final pad = f.tip + Offset(0, .61 * r);
      final edge = Offset(r, 0);
      final upper = edge * .89;
      final cap = edge * .84;
      final p = Path()
        ..moveTo(root.dx - r, root.dy)
        ..lineTo(f.pip.dx - r, f.pip.dy + 6)
        ..quadraticBezierTo(f.pip.dx - r, f.pip.dy, (f.dip - upper).dx, f.dip.dy)
        ..lineTo(pad.dx - cap.dx, pad.dy)
        ..cubicTo(pad.dx - cap.dx, pad.dy - .81*r,
            pad.dx + cap.dx, pad.dy - .81*r, pad.dx + cap.dx, pad.dy)
        ..lineTo((f.dip + upper).dx, f.dip.dy)
        ..quadraticBezierTo(f.pip.dx + r, f.pip.dy, f.pip.dx + r, f.pip.dy + 6)
        ..lineTo(root.dx + r, root.dy)
        ..quadraticBezierTo(root.dx, root.dy + 1.7*r, root.dx - r, root.dy);
      c.drawPath(p, Paint()..shader = ui.Gradient.linear(pad, root,
        [Color.lerp(_silver, tint, f.press)!,
          Color.lerp(mid, tint, f.press * .8)!, mid], const [0, .35, 1]));
    }
  }

  void _halo(Canvas canvas, Offset p, Color color, double r, double alpha) {
    canvas.drawCircle(p, r, Paint()..shader = ui.Gradient.radial(
      p, r, [color.withValues(alpha: alpha), color.withValues(alpha: 0)],
    ));
  }

  void _label(Canvas canvas, String text, Offset center, double size, Color color) {
    final label = TextPainter(
      text: TextSpan(text: text, style: TextStyle(
        fontFamily: 'IBM Plex Sans Arabic', color: color, fontSize: size, fontWeight: FontWeight.w800, height: 1,
      )),
      textDirection: TextDirection.ltr,
    )..layout();
    label.paint(canvas, center - Offset(label.width, label.height) / 2);
    label.dispose();
  }

  @override
  bool shouldRepaint(HandPainter old) => pose != old.pose || glow != old.glow ||
      follow != old.follow || shader != old.shader;
}
