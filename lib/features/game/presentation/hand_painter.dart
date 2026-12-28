import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show rootBundle;

const playerGreen = Color(0xff092920);

/// Owned by one mounted view. Reuse shaped glyphs while their positions
/// change and bound memory even during continuous pinch/slider zoom.
class PlayerLabels {
  final _items = <(String, double, Color), TextPainter>{};

  TextPainter get(String text, double size, Color ink, TextPainter Function() layout) {
    final key = (text, size, ink);
    final existing = _items[key];
    if (existing != null) return existing;
    if (_items.length >= 96) {
      _items.remove(_items.keys.first)!.dispose();
    }
    return _items[key] = layout();
  }

  void dispose() {
    for (final item in _items.values) {
      item.dispose();
    }
    _items.clear();
  }
}

/// Keep the guitar on the canvas throughout playback, independently of
/// the animated shader. A 2048px decode keeps the image at 7 MiB.
Future<ui.Image> loadGuitarView() async {
  final data = await rootBundle.load('assets/guitar/player.webp');
  final codec = await ui.instantiateImageCodec(
      data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes),
      targetWidth: 2048);
  try {
    return (await codec.getNextFrame()).image;
  } finally {
    codec.dispose();
  }
}

/// Fretted strings use the same hue as the finger holding them.
/// Open notes have a neutral label and their own bright pulse.
const fingerColors = <Color>[
  Color(0xFF9AA0A6), // Open
  Color(0xFF4F8BFF), // Index
  Color(0xFF65F537), // Middle
  Color(0xFFFF8A16), // Ring
  Color(0xFFFF45AC), // Pinky
];

const fingerNames = ['وتر مفتوح', 'السبابة', 'الوسطى', 'البنصر', 'الخنصر'];

/// One stop per note. The player sees the nut on the left.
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

/// Each pad has its own string and physical contact. The four weights
/// select the fret the relaxed hand fans out from, even during a camera pan.
typedef _Pad = ({double string, double down, double hover, List<double> anchors});

/// The string being struck is independent of the grip already preparing
/// the next note. Phase runs from 0 to 1, with 1 fully extinguished.
typedef StringLight = ({int string, int finger, double phase});

// The wave travels at the original speed. Only its afterglow lasts longer.
const stringPulseSeconds = .76;
const _waveSeconds = .26;

const openStringColor = Color(0xFF28F6F2);


class HandPose {
  final double position;
  final double string;
  // A melody can play any open string without shifting the wrist.
  final double wristString;
  final List<double> focus;
  // Only the sounding finger drives the colour, glow and contact marker.
  final List<double> pressure;
  final List<_Pad> _pads;
  const HandPose._(this.position, this.string, this.wristString, this.focus, this.pressure,
      this._pads);

  double contactDepth(int finger) => _pads[finger - 1].down;

  static List<double> _weights(int finger) =>
      [for (var k = 1; k <= 4; k++) k == finger ? 1.0 : 0.0];

  factory HandPose.at(HandStop stop) => _grip(stop, null);

  static HandPose _grip(HandStop stop, HandStop? held) {
    final active = stop.finger;
    final weights = _weights(active);
    final first = active == 0 ? held?.finger ?? 0 : active;
    final other = held?.finger ?? first;
    _Pad pad(int k) {
      // Fingers between two planted pads spread across the intervening
      // frets. Outside the pair, retain the usual relaxed spacing.
      final pivot = k.clamp(math.min(first, other), math.max(first, other)).toInt();
      final row = (held != null && k == held.finger ? held.string : stop.string).toDouble();
      return (
        string: row,
        hover: const [5.0, 0.0, 12.0, 46.0][k - 1] + 3 + 3.1 * (row - 1),
        down: k == active || k == held?.finger ? 1.0 : 0.0,
        anchors: pivot == active ? weights : _weights(pivot),
      );
    }
    return HandPose._(stop.position.toDouble(), stop.string.toDouble(), stop.string.toDouble(),
        weights, weights, [for (var k = 1; k <= 4; k++) pad(k)]);
  }

  static bool _canHold(HandStop a, HandStop b) {
    if (a.finger == 0 || a.finger == b.finger || a.position != b.position) {
      return false;
    }
    // A higher fret would mute a lower fret or an open note on this string.
    if (a.string == b.string) return a.finger < b.finger;

    final across = (a.string - b.string).abs();
    final span = (a.finger - b.finger).abs();
    // Conservative reach limit for this rig, not a rule for scoring.
    return across < 5 && !(across == 4 && span == 3);
  }

  // Keep the entire preceding grip in place. Lift the planted tips and
  // open the hovering ones slightly. Repeated open notes must not drift.
  HandPose _open(int sounding, {required bool simultaneous}) {
    final wasOpen = pressure.every((v) => v == 0);
    _Pad lift(_Pad pad) {
      if (simultaneous && pad.string != sounding) return pad;
      if (pad.down == 0 && wasOpen) return pad;
      return (
        string: pad.string, anchors: pad.anchors, down: 0.0,
        hover: pad.down > 0 ? 21.0 : pad.hover + 6,
      );
    }
    return HandPose._(position, sounding.toDouble(), wristString, focus,
        _weights(0), [for (final pad in _pads) lift(pad)]);
  }

  static List<HandPose> sequence(Iterable<HandStop> stops,
      {Set<int> simultaneous = const {}}) {
    final poses = <HandPose>[];
    HandStop? previous;
    for (final stop in stops) {
      if (stop.finger == 0 && poses.isNotEmpty) {
        poses.add(poses.last._open(stop.string,
            simultaneous: simultaneous.contains(poses.length)));
      } else {
        final keep = previous != null && _canHold(previous, stop) ? previous : null;
        poses.add(_grip(stop, keep));
      }
      previous = stop;
    }
    return poses;
  }

  // The previous pad stays planted until the next grip actually starts.
  // Only an outgoing, inactive pad may return faster than the attack.
  static HandPose blend(HandPose a, HandPose b, double t, {double? release}) {
    if (t <= 0) return a;
    if (t >= 1) return b;
    final u = Curves.easeInOut.transform(t);
    double mix(double x, double y) => x + (y - x) * u;
    double contact(int i) {
      final old = a.pressure[i], next = b.pressure[i];
      if (a.string == b.string && a.position == b.position &&
          old == 1 && next == 1) return 1;
      return old * math.max(0.0, 1 - 2*u) + next * math.max(0.0, 2*u - 1);
    }
    _Pad pad(int i) {
      final from = a._pads[i], to = b._pads[i];
      final retiring = from.down > 0 && a.pressure[i] == 0 && to.down == 0;
      final v = retiring && release != null
          ? Curves.easeInOut.transform(release)
          : u;
      double lerp(double x, double y) => x + (y - x) * v;
      final same = a.position == b.position && from.string == to.string;
      final depth = (from.down < 1 && to.down == 0) ||
          (same && from.down == 1 && to.down == 1)
          ? lerp(from.down, to.down)
          : from.down * math.max(0.0, 1 - 2*v) + to.down * math.max(0.0, 2*v - 1);
      return (
        string: lerp(from.string, to.string),
        down: depth,
        // A planted tip has no visible hover. Use the relaxed end's
        // clearance throughout the lift so the pinky cannot overshoot.
        hover: from.down == 1 ? to.hover
            : to.down == 1 ? from.hover : lerp(from.hover, to.hover),
        anchors: [for (var k=0; k<4; k++) lerp(from.anchors[k], to.anchors[k])],
      );
    }
    return HandPose._(
      mix(a.position, b.position), mix(a.string, b.string),
      mix(a.wristString, b.wristString),
      [for (var i = 0; i < 4; i++) mix(a.focus[i], b.focus[i])],
      [for (var i = 0; i < 4; i++) contact(i)],
      [for (var i = 0; i < 4; i++) pad(i)],
    );
  }
}

/// Hand and camera take separate paths. A fast change of target interrupts
/// each tween at its displayed value, even during a previous shift.
class FrettingHand extends StatefulWidget {
  final HandPose target;
  final bool showHand;
  final double glow;
  final StringLight? light;
  final Duration duration;
  final double zoom;
  const FrettingHand({
    super.key,
    required this.target,
    this.showHand = true,
    required this.glow,
    this.light,
    required this.duration,
    this.zoom = 1,
  });

  @override
  State<FrettingHand> createState() => _FrettingHandState();
}

class _FrettingHandState extends State<FrettingHand> with SingleTickerProviderStateMixin {
  final _labels = PlayerLabels();
  late final AnimationController _attack;
  late HandPose _from;

  static const _returnTime = Duration(milliseconds: 85);

  HandPose _display(FrettingHand frame) {
    if (_attack.isCompleted) return frame.target;
    // Use the duration fixed at the start of this transition. The remaining
    // time passed by the player shrinks every frame and can change on zoom.
    final span = _attack.duration!.inMicroseconds;
    final t = _attack.value;
    final release = math.min(1.0, t * math.max(1.0, span / _returnTime.inMicroseconds));
    return HandPose.blend(_from, frame.target, t, release: release);
  }

  @override
  void didUpdateWidget(FrettingHand oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.target == widget.target) return;
    // Interrupt a shift at the displayed joints, never at the old endpoint.
    _from = _display(oldWidget);
    _attack.duration = widget.duration;
    if (widget.duration == Duration.zero || MediaQuery.disableAnimationsOf(context)) {
      _attack.value = 1;
    } else {
      _attack.forward(from: 0);
    }
  }

  ui.FragmentShader? _skin, _rear;
  ui.Image? _instrument;
  bool _imageFailed = false;

  @override
  void initState() {
    super.initState();
    _from = widget.target;
    _attack = AnimationController(vsync: this, value: 1);
    _loadSkin();
  }

  Future<void> _loadSkin() async {
    try {
      final image = await loadGuitarView();
      if (!mounted) {
        image.dispose();
        return;
      }
      setState(() => _instrument = image);
      final program = await ui.FragmentProgram.fromAsset('shaders/guitar_layers.frag');
      if (!mounted) return;
      _rear = program.fragmentShader();
      setState(() => _skin = program.fragmentShader());
    } catch (error) {
      if (!mounted) return;
      if (_instrument == null) {
        setState(() => _imageFailed = true);
        debugPrint('Guitar image unavailable: $error');
        return;
      }
      // Retain the same pose and timing on devices without runtime effects.
      debugPrint('Using vector hand: $error');
    }
  }

  @override
  void dispose() {
    _attack.dispose();
    _labels.dispose();
    _skin?.dispose();
    _rear?.dispose();
    _instrument?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_imageFailed) {
      return Center(child: IconButton(
        tooltip: 'إعادة تحميل الغيتار',
        icon: const Icon(Icons.refresh),
        onPressed: () {
          setState(() => _imageFailed = false);
          _loadSkin();
        },
      ));
    }
    final instant = MediaQuery.disableAnimationsOf(context);
    return TweenAnimationBuilder<double>(
      tween: Tween<double>(end: widget.target.position),
      duration: instant ? Duration.zero : const Duration(milliseconds: 365),
      curve: const Interval(.16, 1, curve: Curves.easeInOutCubic),
      builder: (context, camera, _) => AnimatedBuilder(
        animation: _attack,
        builder: (context, _) => CustomPaint(
          key: const ValueKey('finger-hand'),
          size: Size.infinite,
          painter: HandPainter(instant ? widget.target : _display(widget), widget.glow, camera, _skin,
              instrument: _instrument, rear: _rear, labels: _labels, light: widget.light,
              showHand: widget.showHand, zoom: widget.zoom),
        ),
      ),
    );
  }
}

/// Coordinates relative to the wrist. The fretboard lies at z = 0.
typedef Joint = ({double x, double y, double z});
typedef FingerChain = ({
  Joint root, Joint pip, Joint dip, Joint pad, double radius, double pitch,
});
typedef _Posture = ({double base, double tip});

/// Fingertips are generated by rotating three fixed bones per finger.
/// Moving the wrist places the playing pad on the string. The other
/// pads stay above the strings and follow its lateral direction.
class HandRig {
  static const roots = [
    Offset(77, -5), Offset(25, -11), Offset(-28, -3), Offset(-76, 14),
  ];
  // The proximal bone starts inside the palm. Approximately 20 projected
  // units are covered by the web. The terminal pad extends past its center.
  static const lengths = [
    (75.0, 54.0, 25.0), (78.0, 57.0, 26.0),
    (76.0, 55.0, 25.0), (62.0, 41.0, 18.0),
  ];
  static const _spread = [86.0, 28.0, -30.0, -83.0];
  static const _shift = [8.0, 3.0, -4.0, -12.0];

  // Inclinations on either side of the middle phalanx, in degrees.
  static const _rows = <_Posture>[
    (base: 40.0, tip: 61.0), (base: 36.0, tip: 55.0),
    (base: 32.0, tip: 47.0), (base: 26.0, tip: 36.0),
    (base: 19.0, tip: 23.0), (base: 10.0, tip: 10.0),
  ];
  static _Posture _posture(double string) {
    final i = string.floor() - 1;
    final a = _rows[i];
    if (i == 5 || string == i+1) return a;
    final b = _rows[i+1];
    double mix(double x, double y) => x + (y-x)*(string-1-i);
    return (base: mix(a.base,b.base), tip: mix(a.tip,b.tip));
  }

  final Offset wrist;
  final double depth;
  final List<FingerChain> fingers;
  const HandRig._(this.wrist, this.depth, this.fingers);

  factory HandRig(HandPose pose, NeckView view) {
    final row = _posture(pose.wristString);
    final weights = pose.focus;
    // Approach the neck obliquely. The wrist follows the bend, while
    // aim compensates for this offset at the playing fingertip.
    double x = view.center + 27 + 10*row.base/40;
    for (var i = 0; i < 4; i++) {
      x += weights[i]*_shift[i];
    }
    double aim = 0;
    for (var i = 0; i < 4; i++) {
      aim += weights[i]*(view.contactX(i) - x - _spread[i]);
    }
    // A neutral open hand stays in the same position. Interpolate the
    // wrist targets, never the projected endpoints of the bones.
    final free = 1 - weights.reduce((a,b) => a+b);
    double y = HandPainter.stringY(pose.wristString);
    double z = 0;
    for (var i = 0; i < 4; i++) {
      final weight = weights[i] + (i == 0 ? free : 0.0);
      if (weight > 0) {
        final anchor = _chain(i, aim, row, weights[3], 0);
        y -= weight*anchor.pad.y;
        z += weight*anchor.root.z;
      }
    }
    return HandRig._(Offset(x,y), z, [
      for (var i = 0; i < 4; i++)
        _chain(i, aim, row, weights[3], 1.0-pose.pressure[i], depth: z),
    ]);
  }

  static FingerChain _chain(int i, double aim, _Posture row,
      double pinky, double lift, {double? depth}) {
    final r = const [24.5, 25.5, 24.0, 20.5][i];
    final dx = _spread[i] + aim - roots[i].dx;
    final bow = const [17.0,13.0,9.0,3.0][i] * row.base/40;
    final x1 = .46*dx + bow, x2 = .36*dx - .56*bow;
    final x3 = dx - x1 - x2;
    final (l1,l2,l3) = lengths[i];
    final a = math.sqrt(l1*l1 - x1*x1);
    final b = math.sqrt(l2*l2 - x2*x2);
    final c = math.sqrt(l3*l3 - x3*x3);

    // Keep the middle link parallel to the image plane. Changing either
    // adjacent angle can then foreshorten only the corresponding link.
    const middle = NeckView.elevation;
    final extra = lift*((61-row.tip)*.22 +
        const [0.0,-2.0,3.0,7.0][i] + 6*pinky);
    final tip = middle + (row.tip + extra)*math.pi/180;
    final base = middle - row.base*math.pi/180;
    final clearance = lift*(16 + 9*pinky*(61-row.tip)/51);
    final restDepth = .79*r + clearance + b*math.sin(middle) + c*math.sin(tip);
    // The playing finger sets wrist depth. Solve the base angle of each
    // hovering finger against that same wrist without changing bone lengths.
    final z = depth ?? restDepth + a*math.sin(base);
    final alpha = math.asin(((z-restDepth)/a).clamp(-1.0,1.0));
    final root = (x: roots[i].dx, y: roots[i].dy, z: z);
    Joint step(Joint from, double x, double length, double angle) =>
        (x: from.x+x, y: from.y-length*math.cos(angle),
            z: from.z-length*math.sin(angle));
    final pip = step(root,x1,a,alpha);
    final dip = step(pip,x2,b,middle);
    final pad = step(dip,x3,c,tip);
    return (root: root, pip: pip, dip: dip, pad: pad, radius: r,
        pitch: math.sin(tip-middle));
  }
}

/// At the nut the camera stops. Higher up the neck it trails the wrist by
/// at most a little over one fret, keeping the outer fingertips on screen.
class NeckView {
  final double position;
  final double camera;
  NeckView(this.position, double follow)
      : camera = math.max(1.0, position - 1.14 -
            (position - follow).clamp(-1.14, 1.22).toDouble());

  const NeckView._at(this.position, this.camera);

  // Orthographic view looking down onto the neck. Project
  // depth first, then foreshorten the complete scene once in paint().
  static const elevation = 32 * math.pi / 180;
  static final _parallax = math.tan(elevation);
  static Offset project(Offset xy, double z) => xy.translate(0, z * _parallax);

  // Wire zero is the nut. Fret spacing decreases towards the body.
  double wire(double fret) => 510.0 - 80.0 *
      (1.0 - math.pow(2.0, -(fret - camera + 1) / 12)) /
      (1.0 - math.pow(2.0, -1 / 12));

  double contactX(int i) {
    final fret = position + i;
    // In the overview the upper frets get narrower than the usual inset.
    final width = wire(fret-1) - wire(fret);
    return wire(fret) + math.min(22.0, .40*width);
  }
  double get center => (contactX(0) + contactX(3)) / 2;
}

typedef PlayerDigit = ({
  Offset pad, Offset pip, Offset dip, double radius, double pressure,
});

/// Coordinates looking down from the player's side. The fret index
/// increases to the right and the bass strings are nearest the player.
/// The shader and the vector renderer consume the same joint positions.
class PlayerView {
  final NeckView view;
  static const minZoom = .2, maxZoom = 1.7;
  static const lastFret = 24;
  final double origin, palmX, string, contactY, zoom;
  final Offset eye;
  Rect get viewport => Rect.fromCenter(center: eye, width: 520/zoom, height: 360/zoom);
  Offset project(Offset point) => const Offset(260,180) + (point-eye)*zoom;
  final List<PlayerDigit> fingers;
  const PlayerView._(this.view, this.origin, this.palmX, this.string,
      this.contactY, this.fingers, this.zoom, this.eye);

  // Measure from the little finger's own knuckle so a held bass note
  // stays extended even when another finger takes over the melody.
  Offset get pinkyBase => baseOfPinky(fingers[3].pip);
  static Offset baseOfPinky(Offset joint) {
    // Reveal the base from string 4, tapering the extra reach to zero
    // at string 6 so its fully extended silhouette stays unchanged.
    final extra = .25 * math.max(0.0, 149.0 - joint.dy);
    final visible = math.max(0.0, joint.dy - 123.0 + extra);
    return joint - Offset(.42, 1.36) * visible;
  }

  static const padInset = [3.0, 3.0, 2.0, 0.0];
  static double row(double string) => 132 + 13.6*(string-1);
  // Blend the model's full view into the original player's perspective.
  // A wire leans left near the nut and right beyond the camera centre.
  static double perspective(double zoom) {
    final t = ((zoom - minZoom) / .3).clamp(0.0, 1.0).toDouble();
    return t * t * (3 - 2 * t);
  }

  static double wireSlope(double x, double depth) =>
      .1152 + depth * (.00095 * (x - 260) - .23 - .1152);
  static double screenX(double x, double y, [double depth = 1]) =>
      x + wireSlope(x, depth) * (y - 166);
  static Offset tilt(Offset p) => p.translate(0, .091*(p.dx-260));

  // A contact belongs to the actual string plane, not the projected nail.
  // Never report an intermediate fret or mark a pad while it is in flight.
  ({int fret, Offset point})? get contact {
    final i = fingers.indexWhere((f) => f.pressure >= .99999);
    if (i < 0) return null;
    final fret = view.position.round() + i;
    final targetX = screenX(origin + 510 - view.contactX(i),contactY,perspective(zoom));
    return (fret:fret,point:tilt(Offset(targetX,contactY)));
  }

  // Project the midpoints of the actual lower wire ends. Keep the text
  // upright as the unrounded camera position moves past the fingerboard.
  Iterable<({int fret, Offset center})> get labels sync* {
    double edge(int n) => screenX(origin + 510 - view.wire(n.toDouble()), 223, perspective(zoom));
    final active = contact?.fret;
    final bounds = viewport;
    double mid(int n) => (edge(n-1) + edge(n)) / 2;
    final spacing = 26 / math.min(zoom, 1.0);
    var last = double.negativeInfinity;
    for (var n = 1; n <= lastFret; n++) {
      final x = mid(n);
      if (x > bounds.right - 14/zoom) break;
      if (x < bounds.left + 14/zoom) continue;
      // Keep high fret labels legible without hiding the sounding fret.
      if (n != active && zoom < 1) {
        if (x-last < spacing || (active != null && (mid(active)-x).abs() < spacing)) continue;
      }
      yield (fret: n, center: tilt(Offset(x, zoom < 1 ? 223 + 16/zoom : 239)));
      last = x;
    }
  }

  factory PlayerView(HandPose pose, double follow, {double zoom = 1}) {
    zoom = zoom.clamp(minZoom, maxZoom).toDouble();
    final tracking = NeckView(pose.position, follow);
    // Keep the hand rig independent of the lens. Widening the view pans
    // smoothly back to the nut and eventually locks the whole neck in place.
    final wide = ((1/zoom-1)/1.5).clamp(0.0,1.0).toDouble();
    final full = math.max(0.0, (1/zoom-2.5)/2.5);
    final close = math.max(0.0, (zoom-1)/(maxZoom-1));
    final view = NeckView._at(pose.position, 1+(tracking.camera-1)*(1-wide));
    final rig = HandRig(pose, tracking);
    final origin = 30.0 - (1-wide)*math.max(0.0, 510-tracking.contactX(3)-457);
    final centerX = origin + 510 - view.center;
    const fullNeck = NeckView._at(1,1);
    final overview = 30 + (510-fullNeck.wire(lastFret.toDouble()))/2 + 220*full;
    final pan = 260 + tracking.center-view.center;
    final eyeX = pan + (overview-pan)*wide + (centerX-pan-9)*close;
    final eye = tilt(Offset(eyeX,180-19*close));
    final y = row(pose.string);
    // Keep relaxed pads together. The sounding pad stays exactly on the
    // fingerboard target, even while the camera catches up with the wrist.
    const spacing = [75.0,25.0,-25.0,-61.5];
    final neutral = origin + 510 - view.center;
    double center(List<double> weights) {
      var x = neutral;
      for (var i=0; i<4; i++) {
        final anchor = origin + 510 - view.contactX(i) + spacing[i];
        x += weights[i]*(anchor-neutral);
      }
      return x;
    }
    final x = center(pose.focus);
    final digits = <PlayerDigit>[];

    for (var i=0; i<4; i++) {
      final target = pose._pads[i];
      final padY = row(target.string);
      final reach = target.string - 1;
      final chain = rig.fingers[i];
      final r = const [23.3,23.5,22.0,17.1][i];
      final clearance = 16 + 9*pose.focus[3]*(61-HandRig._posture(pose.wristString).tip)/51;
      final relaxed = ((chain.pad.z-.79*chain.radius)/clearance).clamp(0.0,1.0).toDouble();
      final lift = math.min(relaxed, 1 - target.down);
      final py = padY - .48*r - lift*target.hover;
      final px = screenX(center(target.anchors)-spacing[i],padY,perspective(zoom)) - padInset[i];
      // Keep the projected links independent of the string and the zoom.
      // Retain the middle and little finger as the two length references.
      final scale = const [.94,1.0,.95,.74][i];
      final (_,b,c) = HandRig.lengths[i];
      final dx = const [7.0,5.0,4.0,0.8][i]*(1.18-.056*reach);
      final mx = const [29.0,28.0,21.0,6.0][i]*(1.15-.06*reach);
      final end = math.sqrt(c*c-dx*dx)*(.84+.03*reach);
      final middle = math.sqrt(b*b-mx*mx)*.98;
      final pad = Offset(px,math.max(py,(end+middle)*scale+r+6));
      final dip = pad - Offset(dx,end) * scale;
      digits.add((pad:pad, pip:dip-Offset(mx,middle)*scale, dip:dip,
          radius:r, pressure:pose.pressure[i]));
    }
    return PlayerView._(view, origin, x, pose.wristString, y, digits, zoom, eye);
  }
}

/// Maps the hand rig's nut-spaced coordinates onto the six straight
/// strings. The inverse mapping for the GPU lives in guitar_layers.frag.
/// The tilt is applied once to the whole instrument, including its head.
class StringLayout {
  static const scaleLength = 1425.3723;
  static const bridgePitch = 24.0;
  static const nutPitch = 14.94;
  final double stretch, nut, depth;
  double get heightScale => 1 - .20 * depth;
  double get centerY => 166 + 5 * depth;
  double get nutSlope => PlayerView.wireSlope(nut, depth);

  factory StringLayout(PlayerView scene) {
    final stretch = math.pow(2.0, (scene.view.camera - 1) / 12).toDouble();
    final nut = scene.origin + scaleLength * (1 - stretch);
    return StringLayout._(stretch, nut, PlayerView.perspective(scene.zoom));
  }

  const StringLayout._(this.stretch, this.nut, this.depth);

  double world(double distance) => nut + distance * stretch;

  // Beyond the outer strings keep the binding and the label margin fixed.
  double shift(double x, double row) {
    final z = (row - 166).clamp(-34.0, 34.0).toDouble();
    final start = PlayerView.screenX(nut, 166 + z, depth);
    final run = ((x - start) / (world(scaleLength) - start)).clamp(0.0, 1.0);
    final pitch = nutPitch + (bridgePitch - nutPitch) * run;
    return centerY - 166 + z * (heightScale * pitch / 13.6 - 1);
  }

  Offset board(double x, double row) {
    final px = PlayerView.screenX(x, row, depth);
    return PlayerView.tilt(Offset(px, row + shift(px, row)));
  }

  Offset marker(Offset point, double row) =>
      point.translate(0, shift(point.dx, row));

  // Translate each digit as one unit. Held and sounding fingertips may
  // be on different strings, even while the next finger approaches.
  PlayerDigit finger(PlayerDigit digit, double string, int index) {
    final x = digit.pad.dx + PlayerView.padInset[index];
    final delta = Offset(0, shift(x, PlayerView.row(string)));
    return (pad: digit.pad + delta, pip: digit.pip + delta,
        dip: digit.dip + delta, radius: digit.radius, pressure: digit.pressure);
  }
}

class HandPainter extends CustomPainter {
  final HandPose pose;
  final double glow;
  final StringLight? light;
  final double follow;
  final ui.FragmentShader? shader;
  final double zoom;
  final ui.Image? instrument;
  final PlayerLabels? labels;
  final ui.FragmentShader? rear;
  final bool showHand;
  const HandPainter(this.pose, this.glow, this.follow, this.shader,
      {this.zoom=1, this.instrument, this.rear, this.labels, this.showHand=true, this.light});

  // The model has 20 physical frets. Keep any higher notes playable,
  // including the previous finger while a two-note hold is released.
  bool get _extended {
    for (var i = 0; i < 4; i++) {
      if (pose.position + i > 20 &&
          (pose.focus[i] > 0 || pose.contactDepth(i + 1) > 0)) return true;
    }
    return false;
  }

  static const _frame = Rect.fromLTWH(0, 0, 520, 360);
  // Longitudinal rig coordinates, before turning to the player's side.
  static double stringY(double s) => 173 - (s - 1) * 21;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    // Fill in screen coordinates, before any camera pan, tilt or zoom.
    canvas.drawRect(Offset.zero & size, Paint()..color = playerGreen);
    if (instrument == null) return;
    final scale = math.min(size.width / _frame.width, size.height / _frame.height);
    canvas.save();
    canvas.translate((size.width-_frame.width*scale)/2,
        (size.height-_frame.height*scale)/2);
    canvas.scale(scale);
    canvas.clipRRect(RRect.fromRectAndRadius(_frame,const Radius.circular(16)));
    final scene = PlayerView(pose,follow,zoom:zoom);
    final layout = StringLayout(scene);
    final fingers = [
      for (var i = 0; i < 4; i++)
        layout.finger(scene.fingers[i], pose._pads[i].string, i),
    ];
    final lens = scene.zoom;
    canvas.translate(260,180);
    canvas.scale(lens);
    canvas.translate(-scene.eye.dx,-scene.eye.dy);
    final active = pose.pressure.indexWhere((p)=>p>0);
    final tint = fingerColors[active+1];
    final cue = light;
    final row = cue == null ? -100.0 : PlayerView.row(cue.string.toDouble());
    final finger = cue?.finger ?? 0;
    final color = finger == 0 ? openStringColor : fingerColors[finger];
    final phase = cue?.phase ?? 1.0;
    final visible = scene.viewport;
    final lo = math.max(visible.left, layout.board(layout.nut, row).dx);
    final hi = math.min(visible.right, layout.world(StringLayout.scaleLength));
    final span = math.max(1.0, hi - lo);
    // Launch from the sounding finger, or the picking side of a free string.
    final source = finger == 0 ? lo + .84 * span
        : fingers[finger - 1].pad.dx.clamp(lo, lo + span).toDouble();
    final travel = math.max(hi - source, source - lo);
    final age = phase * stringPulseSeconds;
    final spread = (age / _waveSeconds).clamp(0.0, 1.0);
    const fadeStart = .2 * _waveSeconds;
    final fade = ((age - fadeStart) / (stringPulseSeconds - fadeStart)).clamp(0.0, 1.0);
    final wave = (origin: source, radius: spread * 1.65 * travel,
        width: .11 * span, strength: 1.0 - fade * fade * (3 - 2 * fade));
    final skin = shader;
    final back = rear;
    final image = instrument!;
    void uniforms(ui.FragmentShader skin, double layer) {
      skin..setFloat(0,scene.origin)..setFloat(1,scene.view.camera)
        ..setFloat(2,row)..setFloat(3,glow)
        ..setFloat(4,tint.r)..setFloat(5,tint.g)..setFloat(6,tint.b)
        ..setFloat(7,scene.palmX)..setFloat(8,showHand ? scene.string : -1);
      for (var i=0;i<4;i++) {
        final k = 9+4*i;
        final f = fingers[i];
        skin..setFloat(k,f.pad.dx)..setFloat(k+1,f.pad.dy)
          ..setFloat(k+2,f.radius)..setFloat(k+3,f.pressure)
          ..setFloat(k+16,f.pip.dx)..setFloat(k+17,f.pip.dy)
          ..setFloat(k+18,f.dip.dx)..setFloat(k+19,f.dip.dy);
      }
      skin..setFloat(41, _extended ? 1.0 : 0.0)
        ..setFloat(42, 1.0 / (scale * lens))
        ..setFloat(43, layer)
        ..setFloat(44, layout.depth)
        ..setFloat(45, color.r)..setFloat(46, color.g)..setFloat(47, color.b)
        ..setFloat(48, wave.origin)..setFloat(49, wave.radius)
        ..setFloat(50, wave.width)..setFloat(51, wave.strength);
    }

    if (skin == null || back == null) {
      _vector(canvas,scene,tint,layout,fingers,image,row,color,wave);
    } else {
      final x = scene.palmX;
      // Limit shader work to the hand and the narrow strip of strings.
      Rect tiltedBounds(double left, double top, double right, double bottom) =>
          Rect.fromPoints(PlayerView.tilt(Offset(left,top)),
              PlayerView.tilt(Offset(right,bottom)));
      // The wrist extends down and to the right. Bound it separately so
      // the rear pass does not cover the whole phone on every finger move.
      var left = x - 140, right = x + 150, top = 80.0;
      if (showHand) {
        for (final finger in fingers) {
          left = math.min(left, math.min(finger.pip.dx, finger.pad.dx) - 48);
          right = math.max(right, math.max(finger.pip.dx, finger.pad.dx) + 48);
          top = math.min(top, finger.pip.dy - 48);
        }
        uniforms(back,1);
        final hand = Path()
          ..addRect(tiltedBounds(left,top,right,150))
          ..addRect(tiltedBounds(x-130,105,x+195,320))
          ..addRect(tiltedBounds(x-40,309,x+340,545));
        canvas.drawPath(hand, Paint()..shader=back);
      }
      _drawInstrument(canvas,layout,image);
      uniforms(skin,0);
      final start = layout.nut - 60 * layout.nutSlope.abs() - 8;
      final overlay = Path()..addPolygon([
        for (final corner in [Offset(start,80),
            Offset(layout.world(1438),80), Offset(layout.world(1438),252),
            Offset(start,252)]) PlayerView.tilt(corner),
      ], true);
      if (showHand) {
        overlay.addRect(tiltedBounds(left-60,top-12,right+60,300));
      }
      canvas.drawPath(overlay,Paint()..shader=skin);
    }
    final hit = showHand ? scene.contact : null;
    for (final label in scene.labels) {
      if (label.fret > 20 && !_extended) continue;
      _number(canvas, layout.marker(label.center, 223), label.fret,
          label.fret == hit?.fret, lens);
    }
    if (hit != null) {
      final mark = math.max(1.0, .8/lens);
      final point = layout.marker(hit.point, scene.contactY);
      canvas.drawCircle(point,4.7*mark,Paint()..color=const Color(0xe6111824));
      canvas.drawCircle(point,3.05*mark,Paint()..color=Colors.white);
    }
    canvas.restore();
  }

  void _number(Canvas canvas, Offset center, int fret, bool active, double lens) {
    final text = '$fret';
    final size = (17*lens).clamp(15.0,22.0)/lens;
    final ink = active ? Colors.white : const Color(0xdfe6ebf0);
    TextPainter layout() => TextPainter(
      text: TextSpan(
        text: text,
        style: TextStyle(
          fontFamily: 'IBM Plex Sans Arabic',
          color: ink,
          fontSize: size,
          fontWeight: active ? FontWeight.w700 : FontWeight.w500,
          height: 1,
          shadows: const [
            Shadow(color: Color(0xbd101620), offset: Offset(0, 1), blurRadius: 3),
          ],
        ),
      ),
      textDirection: TextDirection.ltr,
    )..layout();
    final label = labels?.get(text, size, ink, layout) ?? layout();
    label.paint(canvas, center - Offset(label.width, label.height) * .5);
    if (labels == null) label.dispose();
  }

  void _drawInstrument(Canvas c, StringLayout layout, ui.Image image) {
    final stretch = layout.stretch;
    final left = layout.nut;
    // Keep the baked saddle fixed. Match the tuning strings to the new
    // nut line with a local shear, joining under the opaque rosewood.
    final h = layout.heightScale;
    final shear = (layout.nutSlope - .1152 * stretch) * 13.6 / StringLayout.nutPitch;
    final source = Rect.fromLTWH(0, 0, image.width.toDouble(), image.height.toDouble());
    const model = Rect.fromLTWH(-492.8344, -556.4384, 2540.9468, 1164.8273);
    final paint = Paint()..filterQuality = FilterQuality.medium;
    c.save();
    c.transform(Matrix4.fromList([
      1, .091, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      left, layout.centerY+.091*(left-260), 0, 1,
    ]).storage);
    void draw(double skew, Rect? clip) {
      c.save();
      if (clip != null) c.clipRect(clip, doAntiAlias: false);
      c.transform(Matrix4.fromList([
        stretch, h*2.918/StringLayout.scaleLength, 0, 0,
        skew, h, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
      ]).storage);
      c.drawImageRect(image, source, model, paint);
      c.restore();
    }
    if (shear.abs() < .0001) {
      draw(0, null);
    } else {
      final split = 330 * stretch;
      draw(shear, Rect.fromLTRB(-900*stretch, -650, split+1, 650));
      draw(0, Rect.fromLTRB(split, -650, model.right*stretch, 650));
    }
    c.restore();
  }

  // The initial frame and GPUs without runtime shaders retain the same
  // handedness, string order, fret spacing, thumb and occlusion order.
  void _vector(Canvas c, PlayerView scene, Color tint, StringLayout layout,
      List<PlayerDigit> fingers, ui.Image image, double row, Color color,
      ({double origin, double radius, double width, double strength}) wave) {
    Offset pt(double x,double y) => PlayerView.tilt(Offset(x,y));
    final board = layout.board;
    final x = scene.palmX;
    final world = layout.world;
    final left = layout.nut;
    final right = world(_extended ? 1084.0 : 985.0);
    void link(Offset a,Offset b,double r,Color color) {
      final v = b-a;
      final normal = Offset(-v.dy,v.dx)*(r/math.max(.1,v.distance));
      final middle = (a+b)*.5;
      final shade = Color.lerp(color,const Color(0xff283042),.46)!;
      c.drawLine(a,b,Paint()..strokeWidth=2*r..strokeCap=StrokeCap.round
        ..shader=ui.Gradient.linear(middle-normal,middle+normal,
          [shade,color,shade],const [0,.45,1]));
    }
    const palm = Color(0xff858999);
    final pinky = fingers[3];
    final pinkyBase = PlayerView.baseOfPinky(pinky.pip);
    if (showHand) {
      c.saveLayer(scene.viewport, Paint()..color=const Color(0xd9ffffff));
      c.drawLine(pt(x+57,265),pt(x+208,510),Paint()
        ..strokeWidth=109..strokeCap=StrokeCap.round
        ..shader=ui.Gradient.linear(pt(x+105,344),pt(x+208,510),
          [palm,palm.withAlpha(0)]));
      link(pt(x-23,213),pt(x+42,217),79,palm);
      link(pt(x-62,244),pt(x-10,261),33,palm);
      for(final f in fingers) {
        final base = f == pinky ? pinkyBase : f.pip;
        link(PlayerView.tilt(base),pt(f.pad.dx+7,165),f.radius,palm);
      }
      c.restore();
    }
    _drawInstrument(c,layout,image);
    c.drawPath(Path()..addPolygon([board(left,121),board(right,121),
      board(right,214),board(left,214)],true),Paint()..color=const Color(0xff49342f));
    final last = _extended ? PlayerView.lastFret : 20;
    for(var n=0; n<=last; n++) {
      final wire = scene.origin+510-scene.view.wire(n.toDouble());
      c.drawLine(board(wire,121),board(wire,214),Paint()
        ..color=const Color(0xffb7b2aa)..strokeWidth=n==0?6:3);
    }
    for(var i=1;i<=6;i++){
      final y=PlayerView.row(i.toDouble());
      final pinY = (i - 3.5) * StringLayout.bridgePitch;
      final saddle = pt(world(1427.9 + .16 * (y - 166)), layout.centerY + layout.heightScale * pinY);
      c.drawLine(board(left,y),saddle,Paint()
        ..color=const Color(0xffc7bfb4)..strokeWidth=.5+.3*i);
    }
    if (wave.strength > 0) {
      final start = board(left, row);
      final end = pt(world(1427.9 + .16 * (row - 166)),
          layout.centerY + layout.heightScale * (row - 166) / 13.6 * StringLayout.bridgePitch);
      final unit = math.max(1.0, .8 / scene.zoom);
      // A bright edge on either side of the strike, with a dimmer wake.
      final reach = wave.radius + wave.width;
      final edge = .5 * wave.width / reach;
      final clear = color.withAlpha(0);
      final trail = color.withValues(alpha: .78 * wave.strength);
      final crest = Color.lerp(color, Colors.white, .52)!
          .withValues(alpha: wave.strength);
      final strand = Paint()..shader = ui.Gradient.linear(
          Offset(wave.origin - reach, 0), Offset(wave.origin + reach, 0),
          [clear, crest, trail, crest, clear], [0, edge, .5, 1 - edge, 1]);
      for (final (width, alpha) in [(12.0, .10), (6.0, .30), (2.1, .95)]) {
        c.drawLine(start, end, strand..strokeWidth = math.min(13.0, width * unit)
            ..color = Colors.white.withValues(alpha: alpha));
      }
    }
    if (!showHand) return;
    c.saveLayer(scene.viewport,Paint()..color=const Color(0xd9ffffff));
    link(pt(x-108,221+layout.shift(x-108,221)),
        pt(x-55,254+layout.shift(x-55,254)),15.5,palm);
    if (pinkyBase != pinky.pip) {
      link(PlayerView.tilt(pinkyBase),PlayerView.tilt(pinky.pip),pinky.radius,palm);
    }
    for(final f in fingers.reversed) {
      final color = Color.lerp(const Color(0xffc3c4cf),tint,.56*f.pressure)!;
      final dip=PlayerView.tilt(f.dip), pad=PlayerView.tilt(f.pad);
      link(PlayerView.tilt(f.pip),dip,f.radius,color);
      link(dip,pad,.83*f.radius,color);
      c.save();
      c.translate(pad.dx,pad.dy);
      c.rotate((pad-dip).direction-math.pi/2);
      c.drawRRect(RRect.fromRectAndRadius(Rect.fromCenter(
        center:Offset(0,-.16*f.radius), width:.97*f.radius,height:f.radius),
        Radius.circular(.443*f.radius)), Paint()..color=const Color(0x55ffffff));
      c.restore();
    }
    c.restore();
  }

  @override
  bool shouldRepaint(HandPainter old) => pose != old.pose || glow != old.glow || light != old.light ||
      follow != old.follow || shader != old.shader ||
      instrument != old.instrument || rear != old.rear ||
      showHand != old.showHand || zoom != old.zoom;
}
