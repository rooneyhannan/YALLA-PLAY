import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show rootBundle;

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

/// Focus controls the direction of the relaxed fingers. Pressure is
/// independent so the old contact can release before the next one lands.
class HandPose {
  final double position;
  final double string;
  final List<double> focus;
  final List<double> pressure;
  const HandPose._(this.position, this.string, this.focus, this.pressure);

  factory HandPose.at(HandStop stop) {
    final weights = <double>[
      for (int i = 1; i <= 4; i++) i == stop.finger ? 1.0 : 0.0,
    ];
    return HandPose._(
      stop.position.toDouble(),
      stop.string.toDouble(),
      weights,
      weights,
    );
  }

  static List<HandPose> sequence(Iterable<HandStop> stops) =>
      stops.map(HandPose.at).toList(growable: false);

  static HandPose blend(HandPose a, HandPose b, double t) {
    if (t <= 0) return a;
    if (t >= 1) return b;
    double mix(double x, double y) => x + (y - x) * t;
    double contact(int i) {
      final old = a.pressure[i], next = b.pressure[i];
      if (a.string == b.string &&
          a.position == b.position &&
          old == 1 &&
          next == 1)
        return 1;
      return old * math.max(0.0, 1 - 2 * t) + next * math.max(0.0, 2 * t - 1);
    }

    return HandPose._(
      mix(a.position, b.position),
      mix(a.string, b.string),
      [for (var i = 0; i < 4; i++) mix(a.focus[i], b.focus[i])],
      [for (var i = 0; i < 4; i++) contact(i)],
    );
  }
}

class _Reach extends Tween<HandPose> {
  _Reach(HandPose pose) : super(begin: pose, end: pose);

  @override
  HandPose lerp(double t) => HandPose.blend(begin!, end!, t);
}

/// The fretting hand is drawn from pictures of one hand, one per playing
/// finger. Ring and little finger have a second picture that reaches
/// further, for the bass strings.
class HandSprite {
  final String name;

  /// Finger 1 … 4 that presses in this picture.
  final int finger;

  /// Where the playing fingertip touches the string, in picture pixels.
  final Offset contact;

  /// Where the number of the finger is shown, in picture pixels.
  final Offset badge;
  const HandSprite(this.name, this.finger, this.contact, this.badge);

  static const size = Size(560, 680);
  static const badgeRadius = 18.0;

  /// The last two reach the bass strings with ring and little finger.
  static const all = [
    HandSprite('f1', 1, Offset(391, 55), Offset(391.2, 42.8)),
    HandSprite('f2', 2, Offset(289, 86), Offset(288.8, 74)),
    HandSprite('f3', 3, Offset(221, 103), Offset(221.2, 91.2)),
    HandSprite('f4', 4, Offset(147, 168), Offset(147.2, 156)),
    HandSprite('f3_low', 3, Offset(221, 103), Offset(221.2, 91.2)),
    HandSprite('f4_low', 4, Offset(140, 118), Offset(140, 106)),
  ];

  /// Horizontal distance between index and little fingertip in the pictures.
  static const spread = 391.0 - 147.0;
}

/// One picture of the hand as it is drawn: which one, how strongly
/// (pictures cross-fade while the hand moves), where its playing fingertip
/// lands, how large, and how much its finger lights up.
typedef HandLayer = ({
  int sprite,
  double opacity,
  Offset contact,
  double scale,
  double press,
});

/// The pictures for a (possibly blended) pose. The playing fingertip of
/// each picture lands on its fret and string; a hand without a pressing
/// finger hovers just below the string with the index picture, unlit.
List<HandLayer> handLayers(HandPose pose, NeckView view) {
  final span = view.contactX(0) - view.contactX(3);
  final scale = (.8 * span / HandSprite.spread).clamp(.45, .85).toDouble();
  // Ring and little finger reach further on the bass strings.
  final low = ((pose.string - 3.5) * 4 + .5).clamp(0.0, 1.0).toDouble();
  final y = HandPainter.stringY(pose.string);
  final layers = <HandLayer>[];
  var used = 0.0;
  for (var i = 0; i < 4; i++) {
    final w = pose.focus[i];
    if (w <= 0) continue;
    used += w;
    final contact = Offset(view.contactX(i), y);
    void add(int sprite, double share) {
      if (share <= 0) return;
      layers.add((
        sprite: sprite,
        opacity: w * share,
        contact: contact,
        scale: scale,
        press: pose.pressure[i],
      ));
    }

    if (i < 2) {
      add(i, 1);
    } else {
      add(i, 1 - low);
      add(i + 2, low);
    }
  }
  final free = 1 - used;
  if (free > 1e-6) {
    layers.add((
      sprite: 0,
      opacity: free,
      contact: Offset(view.contactX(0), y + 14),
      scale: scale,
      press: 0,
    ));
  }
  return layers;
}

class _Pictures {
  final List<ui.Image> hands;
  final List<ui.Image> glows;
  const _Pictures(this.hands, this.glows);

  static Future<_Pictures>? _loading;
  static Future<_Pictures> load() => _loading ??= () async {
    Future<ui.Image> image(String path) async {
      final data = await rootBundle.load(path);
      final codec = await ui.instantiateImageCodec(data.buffer.asUint8List());
      return (await codec.getNextFrame()).image;
    }

    return _Pictures(
      await Future.wait([
        for (final s in HandSprite.all) image('assets/hand/${s.name}.webp'),
      ]),
      await Future.wait([
        for (final s in HandSprite.all)
          image('assets/hand/${s.name}_glow.webp'),
      ]),
    );
  }();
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
  _Pictures? _pictures;

  @override
  void initState() {
    super.initState();
    _Pictures.load().then((p) {
      if (mounted) setState(() => _pictures = p);
    }, onError: (Object error) => debugPrint('Hand pictures: $error'));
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
          painter: HandPainter(
            pose,
            widget.glow,
            camera,
            hands: _pictures?.hands,
            glows: _pictures?.glows,
          ),
        ),
      ),
    );
  }
}

/// Loads the hand pictures, for previews and tests.
Future<({List<ui.Image> hands, List<ui.Image> glows})>
loadHandPictures() async {
  final p = await _Pictures.load();
  return (hands: p.hands, glows: p.glows);
}

/// At the nut the camera stops. Higher up the neck it trails the wrist by
/// at most a little over one fret, keeping the outer fingertips on screen.
class NeckView {
  final double position;
  final double camera;
  NeckView(this.position, double follow)
    : camera = math.max(
        1.0,
        position - 1.14 - (position - follow).clamp(-1.14, 1.22).toDouble(),
      );

  /// The neck is seen from slightly above, so it appears shortened.
  static const elevation = 32 * math.pi / 180;

  // Wire zero is the nut. Fret spacing decreases towards the body.
  double wire(double fret) =>
      510.0 -
      80.0 *
          (1.0 - math.pow(2.0, -(fret - camera + 1) / 12)) /
          (1.0 - math.pow(2.0, -1 / 12));

  double contactX(int i) => wire(position + i) + 22;
  double get center => (contactX(0) + contactX(3)) / 2;
}

class HandPainter extends CustomPainter {
  final HandPose pose;
  final double glow;
  final double follow;
  final List<ui.Image>? hands;
  final List<ui.Image>? glows;
  const HandPainter(
    this.pose,
    this.glow,
    this.follow, {
    this.hands,
    this.glows,
  });

  static const _silver = Color(0xffbacbd9);
  static const _frame = Rect.fromLTWH(0, 0, 520, 360);
  static double stringY(double s) => 173 - (s - 1) * 21;
  static final _shortening = math.cos(NeckView.elevation);
  static final _axis = stringY(3.5);

  /// Board coordinates to the shortened view.
  static Offset onScreen(Offset p) =>
      Offset(p.dx, _axis + (p.dy - _axis) * _shortening);

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final scale = math.min(
      size.width / _frame.width,
      size.height / _frame.height,
    );
    canvas.save();
    canvas.translate(
      (size.width - _frame.width * scale) / 2,
      (size.height - _frame.height * scale) / 2,
    );
    canvas.scale(scale);
    canvas.clipRRect(
      RRect.fromRectAndRadius(_frame, const Radius.circular(16)),
    );
    canvas.drawRect(
      _frame,
      Paint()
        ..shader = const RadialGradient(
          colors: [Color(0xff20313e), Color(0xff0b1118)],
          radius: .83,
        ).createShader(_frame),
    );
    canvas.translate(260, 145);
    canvas.rotate(-.033);
    canvas.translate(-260, -145);

    final view = NeckView(pose.position, follow);
    var tint = const Color(0xffbe86ff);
    var amount = 0.0;
    for (var i = 0; i < 4; i++) {
      final p = pose.pressure[i];
      if (p <= 0) continue;
      amount += p;
      tint = Color.lerp(tint, fingerColors[i + 1], p / amount)!;
    }
    canvas.save();
    canvas.translate(0, _axis);
    canvas.scale(1, _shortening);
    canvas.translate(0, -_axis);
    _neck(canvas, view);
    _strings(canvas, tint);
    canvas.restore();

    final layers = handLayers(pose, view);
    final pictures = hands;
    if (pictures != null) {
      for (final layer in layers) {
        _picture(canvas, layer, pictures);
      }
    }
    for (final layer in layers) {
      if (layer.press > 0) _badge(canvas, layer);
    }
    canvas.restore();
  }

  /// Top-left corner and size of a picture on screen.
  static Rect pictureRect(HandLayer layer) {
    final sprite = HandSprite.all[layer.sprite];
    final at = onScreen(layer.contact);
    final topLeft = at - sprite.contact * layer.scale;
    return topLeft & HandSprite.size * layer.scale;
  }

  void _picture(Canvas canvas, HandLayer layer, List<ui.Image> pictures) {
    final image = pictures[layer.sprite];
    final rect = pictureRect(layer);
    final source =
        Offset.zero & Size(image.width.toDouble(), image.height.toDouble());
    canvas.drawImageRect(
      image,
      source,
      rect,
      Paint()
        ..filterQuality = FilterQuality.medium
        ..color = Color.fromRGBO(0, 0, 0, layer.opacity),
    );
    final light = glows?[layer.sprite];
    final strength = layer.opacity * layer.press * (.45 + .55 * glow);
    if (light == null || strength <= 0) return;
    final color = fingerColors[HandSprite.all[layer.sprite].finger];
    final glowSource =
        Offset.zero & Size(light.width.toDouble(), light.height.toDouble());
    // A soft aura around the finger, then the finger itself in its color.
    canvas.drawImageRect(
      light,
      glowSource,
      rect.inflate(2),
      Paint()
        ..filterQuality = FilterQuality.medium
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 9)
        ..colorFilter = ColorFilter.mode(
          color.withValues(alpha: .55 * strength),
          BlendMode.srcIn,
        ),
    );
    canvas.drawImageRect(
      light,
      glowSource,
      rect,
      Paint()
        ..filterQuality = FilterQuality.medium
        ..colorFilter = ColorFilter.mode(
          color.withValues(alpha: .5 * strength),
          BlendMode.srcIn,
        )
        ..blendMode = BlendMode.screen,
    );
  }

  void _badge(Canvas canvas, HandLayer layer) {
    final sprite = HandSprite.all[layer.sprite];
    final rect = pictureRect(layer);
    final center = rect.topLeft + sprite.badge * layer.scale;
    final r = HandSprite.badgeRadius * layer.scale;
    final a = layer.opacity * layer.press;
    final color = fingerColors[sprite.finger];
    _halo(canvas, center, color, 2.1 * r, .45 * a * (.4 + .6 * glow));
    canvas.drawCircle(
      center,
      r,
      Paint()..color = const Color(0xffe7edf2).withValues(alpha: .92 * a),
    );
    canvas.drawCircle(
      center,
      r,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = math.max(1.2, .14 * r)
        ..color = const Color(0xff1c2731).withValues(alpha: a),
    );
    _label(
      canvas,
      '${sprite.finger}',
      center,
      1.15 * r,
      const Color(0xff1c2731).withValues(alpha: a),
    );
  }

  void _neck(Canvas canvas, NeckView view) {
    final neck = Rect.fromLTRB(-25, 55, math.min(545.0, view.wire(0) + 3), 186);
    // The top edge of the neck is visible from the higher viewpoint.
    final edge = Rect.fromLTRB(
      neck.left,
      neck.top - 11 * math.tan(NeckView.elevation),
      neck.right,
      neck.top,
    );
    canvas.drawRect(
      edge,
      Paint()
        ..shader = ui.Gradient.linear(
          edge.topCenter,
          edge.bottomCenter,
          const [Color(0xff26343e), Color(0xff475562), Color(0xff62707b)],
          const [0, .8, 1],
        ),
    );
    canvas.drawRect(
      neck,
      Paint()
        ..shader = ui.Gradient.linear(
          neck.topCenter,
          neck.bottomCenter,
          const [Color(0xff3a2a22), Color(0xff1c120d), Color(0xff33241c)],
          const [0, .45, 1],
        ),
    );
    for (var n = view.camera.floor() - 1; n <= view.camera.ceil() + 8; n++) {
      final x = view.wire(n.toDouble());
      if (x >= -20 && x <= 535) {
        canvas.drawRect(
          Rect.fromLTRB(x - 1.6, 55, x + 1.6, 186),
          Paint()..color = const Color(0xff85929d),
        );
        canvas.drawLine(
          Offset(x - 1, 55),
          Offset(x - 1, 186),
          Paint()
            ..color = const Color(0xffc7d1d9)
            ..strokeWidth = 1.2,
        );
        if (n == 0) {
          canvas.drawRect(
            Rect.fromLTRB(x - 3, 55, x + 4, 186),
            Paint()..color = const Color(0xffe6dbc4),
          );
        }
      }
      if (n < 1) continue;
      final mid = (x + view.wire(n - 1.0)) / 2;
      if (mid < 13 || mid > 507) continue;
      _label(canvas, '$n', Offset(mid, 24), 16, _silver);
      if (const [3, 5, 7, 9].contains(n % 12)) {
        canvas.drawCircle(
          Offset(mid, 120.5),
          6,
          Paint()..color = const Color(0x99d6dbe0),
        );
      } else if (n % 12 == 0) {
        for (final y in [99.5, 141.5]) {
          canvas.drawCircle(
            Offset(mid, y),
            5,
            Paint()..color = const Color(0x99d6dbe0),
          );
        }
      }
    }
  }

  void _strings(Canvas canvas, Color tint) {
    for (var s = 1; s <= 6; s++) {
      final y = stringY(s.toDouble());
      canvas.drawLine(
        Offset(-20, y),
        Offset(540, y),
        Paint()
          ..strokeWidth = .65 + s * .26
          ..color = const Color(0xffa9b4ba),
      );
    }
    final y = stringY(pose.string);
    for (final width in [13.0, 7.0, 2.8]) {
      canvas.drawLine(
        Offset(-20, y),
        Offset(540, y),
        Paint()
          ..color = tint.withValues(
            alpha: (width < 3 ? .95 : .13) * (.5 + glow * .5),
          )
          ..strokeWidth = width,
      );
    }
  }

  void _halo(Canvas canvas, Offset p, Color color, double r, double alpha) {
    canvas.drawCircle(
      p,
      r,
      Paint()
        ..shader = ui.Gradient.radial(p, r, [
          color.withValues(alpha: alpha),
          color.withValues(alpha: 0),
        ]),
    );
  }

  void _label(
    Canvas canvas,
    String text,
    Offset center,
    double size,
    Color color,
  ) {
    final label = TextPainter(
      text: TextSpan(
        text: text,
        style: TextStyle(
          fontFamily: 'IBM Plex Sans Arabic',
          color: color,
          fontSize: size,
          fontWeight: FontWeight.w800,
          height: 1,
        ),
      ),
      textDirection: TextDirection.ltr,
    )..layout();
    label.paint(canvas, center - Offset(label.width, label.height) / 2);
    label.dispose();
  }

  @override
  bool shouldRepaint(HandPainter old) =>
      pose != old.pose ||
      glow != old.glow ||
      follow != old.follow ||
      hands != old.hands ||
      glows != old.glows;
}
