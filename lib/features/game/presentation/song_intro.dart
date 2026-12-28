import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../../core/models/song.dart';
import '../../../core/theme/forest.dart';
import '../../../core/widgets/design_widgets.dart';
import '../../home/presentation/azef_mark.dart';
import '../../song_library/data/practice_history.dart';

enum _Step { song, headphones, ball }

class SongIntro extends StatefulWidget {
  final Song song;
  final int bpm;
  final Attempt? previous;
  final Future<void> Function() onPlay, onPractice, onPreview;

  const SongIntro({
    super.key,
    required this.song,
    required this.bpm,
    required this.previous,
    required this.onPlay,
    required this.onPractice,
    required this.onPreview,
  });

  @override
  State<SongIntro> createState() => _SongIntroState();
}

enum _Mode {
  play('game-start', Icons.mic_rounded, 'العزف', 'اعزف الأغنية كاملة واحصل على تقييم'),
  practice('game-start-practice', Icons.school_outlined, 'التدريب', 'نتوقّف عند كل نغمة حتى تعزفها'),
  preview('game-start-preview', Icons.play_circle_outline_rounded, 'المشاهدة', 'شاهد واستمع من دون ميكروفون');

  final String key, title, caption;
  final IconData icon;
  const _Mode(this.key, this.icon, this.title, this.caption);
}

class _SongIntroState extends State<SongIntro> {
  _Step step = _Step.song;
  _Mode mode = _Mode.play;
  bool launching = false;

  void _back() {
    if (step == _Step.song || launching) {
      Navigator.of(context).maybePop();
    } else {
      setState(() => step = step == _Step.ball ? _Step.headphones : _Step.song);
    }
  }

  Future<void> _next() async {
    if (launching) return;
    if (step == _Step.headphones) {
      setState(() => step = _Step.ball);
      return;
    }
    // Start audio directly from this final tap, including on mobile Safari.
    setState(() => launching = true);
    final start = switch (mode) {
      _Mode.play => widget.onPlay,
      _Mode.practice => widget.onPractice,
      _Mode.preview => widget.onPreview,
    };
    try {
      await start();
    } finally {
      if (mounted) setState(() => launching = false);
    }
  }

  @override
  Widget build(BuildContext context) => PopScope<void>(
    canPop: step == _Step.song || launching,
    onPopInvokedWithResult: (popped, _) {
      if (!popped && step != _Step.song && !launching) _back();
    },
    child: Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: Forest.base,
        body: DecoratedBox(
          decoration: const BoxDecoration(
            gradient: RadialGradient(
              center: Alignment(.15, -.5),
              radius: 1.12,
              colors: [Color(0xff174838), Forest.base],
            ),
          ),
          child: SafeArea(
            child: Column(children: [
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 1000),
                child: SizedBox(width: double.infinity, height: 56, child: Stack(alignment: Alignment.center, children: [
                  Semantics(
                    image: true, label: 'azef',
                    child: const CustomPaint(size: Size(87, 30), painter: AzefMark()),
                  ),
                  PositionedDirectional(end: 0, start: 0, child: Align(
                    alignment: AlignmentDirectional.centerStart,
                    child: IconButton(
                      key: const ValueKey('intro-back'),
                      tooltip: 'رجوع',
                      onPressed: _back,
                      color: Forest.paper,
                      icon: const Icon(Icons.arrow_back_rounded),
                    ),
                  )),
                ])),
              ),
              Expanded(child: LayoutBuilder(builder: (context, box) {
                final wide = box.maxWidth >= 700;
                final compact = box.maxHeight < 610;
                final side = math.min(
                  box.maxWidth * (wide ? .30 : .60),
                  (box.maxHeight * (wide ? .57 : .33)).clamp(115.0, 330.0),
                ).toDouble();
                return SingleChildScrollView(
                  key: ValueKey(step),
                  child: ConstrainedBox(
                    constraints: BoxConstraints(minHeight: box.maxHeight),
                    child: Center(child: Padding(
                      padding: EdgeInsets.fromLTRB(20, compact ? 4 : 16, 20, compact ? 12 : 32),
                      child: ConstrainedBox(
                        constraints: BoxConstraints(maxWidth: wide && step == _Step.song ? 920 : 430),
                        child: step != _Step.song ? _tip() : wide
                          ? Row(children: [
                              Expanded(child: _cover(side, compact)),
                              const SizedBox(width: 36),
                              Expanded(child: _choices(compact)),
                            ])
                          : Column(mainAxisSize: MainAxisSize.min, children: [
                              _cover(side, compact),
                              SizedBox(height: compact ? 12 : 28),
                              _choices(compact),
                            ]),
                      ),
                    )),
                  ),
                );
              })),
            ]),
          ),
        ),
      ),
    ),
  );

  Widget _cover(double size, bool compact) {
    final song = widget.song;
    return Column(mainAxisSize: MainAxisSize.min, children: [
      SizedBox(
        width: size * 1.26,
        height: size,
        child: Stack(alignment: Alignment.centerLeft, children: [
          CustomPaint(size: Size.square(size * .95), painter: const _Vinyl()),
          Align(alignment: Alignment.centerRight, child: Container(
            key: const ValueKey('song-cover'),
            width: size, height: size,
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              boxShadow: const [BoxShadow(color: Colors.black45, blurRadius: 22, offset: Offset(-4, 9))],
            ),
            child: DesignImage(song.image),
          )),
        ]),
      ),
      SizedBox(height: compact ? 10 : 20),
      Text(song.title, maxLines: 2, overflow: TextOverflow.ellipsis, textAlign: TextAlign.center,
        style: TextStyle(color: Forest.paper, fontSize: compact ? 23 : 29, height: 1.35, fontWeight: FontWeight.w700)),
      const SizedBox(height: 4),
      DefaultTextStyle(
        style: const TextStyle(fontFamily: 'IBM Plex Sans Arabic', color: Color(0xffb3d0c4), fontSize: 15),
        child: Wrap(alignment: WrapAlignment.center, crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 10, children: [
            if (song.artist.isNotEmpty) ...[Text(song.artist), const Text('·')],
            Text('${widget.bpm} BPM', textDirection: TextDirection.ltr),
          ]),
      ),
    ]);
  }

  Widget _choices(bool compact) => Column(mainAxisSize: MainAxisSize.min, children: [
    if (widget.previous case final attempt?) ...[
      Row(children: [
        const Icon(Icons.history_rounded, color: Forest.muted, size: 19),
        const SizedBox(width: 6),
        Expanded(child: Text(attempt.practice ? 'آخر تدريب' : 'آخر عزف',
          key: const ValueKey('song-history'),
          style: const TextStyle(color: Forest.paper, fontSize: 14))),
        Text('${attempt.hits} من ${attempt.total} نغمة صحيحة',
          style: const TextStyle(color: Forest.paper, fontSize: 13)),
      ]),
      const SizedBox(height: 7),
      LinearProgressIndicator(
        key: const ValueKey('song-hits'),
        value: attempt.hits / attempt.total,
        color: const Color(0xff91d7b4), backgroundColor: Forest.line,
        borderRadius: BorderRadius.circular(8),
      ),
      SizedBox(height: compact ? 12 : 24),
    ],
    for (final option in _Mode.values) ...[
      if (option != _Mode.play) SizedBox(height: compact ? 8 : 12),
      _choice(option, compact),
    ],
  ]);

  Widget _choice(_Mode option, bool compact) {
    final primary = option == _Mode.play;
    final ink = primary ? Forest.base : Forest.paper;
    return Material(
      color: primary ? Forest.paper : const Color(0xff103328),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18),
        side: BorderSide(color: primary ? Forest.paper : Forest.line)),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        key: ValueKey(option.key),
        onTap: () => setState(() {
          mode = option;
          step = _Step.headphones;
        }),
        child: Padding(
          padding: EdgeInsets.symmetric(horizontal: 15, vertical: compact ? 10 : 15),
          child: Row(children: [
            Icon(option.icon, color: ink, size: 27),
            const SizedBox(width: 14),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(option.title, style: TextStyle(color: ink, fontWeight: FontWeight.w700, fontSize: 18, height: 1.32)),
              const SizedBox(height: 3),
              Text(option.caption, style: TextStyle(fontSize: 13, height: 1.45,
                color: primary ? const Color(0xff34544b) : const Color(0xffb3d0c4))),
            ])),
            const SizedBox(width: 4),
            Icon(Icons.arrow_forward_ios_rounded, size: 15, color: ink),
          ]),
        ),
      ),
    );
  }

  Widget _tip() {
    final audio = step == _Step.headphones;
    final watching = mode == _Mode.preview;
    final caption = audio
        ? watching
            ? 'استخدم سماعات الرأس لسماع تفاصيل اللحن بوضوح. لن نستخدم الميكروفون.'
            : 'استخدم سماعات الرأس لتسمع الموسيقى بوضوح ويلتقط الميكروفون صوت غيتارك فقط.'
        : switch (mode) {
            _Mode.preview => 'راقب الأصابع واستمع إلى النغمة عند هبوط الكرة على الرقم.',
            _Mode.play => 'اعزف النغمة لحظة هبوط الكرة على الرقم، وتابع مع الإيقاع.',
            _Mode.practice => 'اعزف النغمة عند هبوط الكرة على الرقم. سننتظر حتى تعزفها بشكل صحيح.',
          };
    return Column(mainAxisSize: MainAxisSize.min, children: [
      Text('${widget.song.title}  ·  ${mode.title}',
        textAlign: TextAlign.center, style: const TextStyle(color: Color(0xffb3d0c4), fontSize: 16)),
      const SizedBox(height: 30),
      if (audio)
        Container(
          width: 140, height: 140,
          decoration: BoxDecoration(shape: BoxShape.circle, color: Forest.raised,
            border: Border.all(color: Forest.line)),
          child: const Icon(Icons.headphones_rounded, color: Forest.paper, size: 76),
        )
      else
        const FittedBox(fit: BoxFit.scaleDown,
          child: CustomPaint(size: Size(298, 140), painter: _BallGuide())),
      const SizedBox(height: 24),
      Semantics(header: true, liveRegion: true, child: Text(
        audio ? 'جهّز سماعاتك' : watching ? 'تابع الكرة' : 'اعزف مع الكرة',
        key: ValueKey(audio ? 'game-headphones-tip' : 'game-ball-tip'),
        textAlign: TextAlign.center,
        style: const TextStyle(color: Forest.paper, fontSize: 28, fontWeight: FontWeight.w700))),
      const SizedBox(height: 10),
      Padding(padding: const EdgeInsets.symmetric(horizontal: 12),
        child: Text(caption, textAlign: TextAlign.center,
          style: const TextStyle(color: Color(0xffc2dace), fontSize: 17, height: 1.65))),
      const SizedBox(height: 32),
      SizedBox(width: double.infinity, child: FilledButton(
        key: ValueKey(audio ? 'intro-next' : 'intro-start'),
        onPressed: launching ? null : _next,
        child: Text(launching ? 'لحظة…' : audio ? 'متابعة' : switch (mode) {
          _Mode.play => 'ابدأ العزف',
          _Mode.practice => 'ابدأ التدريب',
          _Mode.preview => 'ابدأ المشاهدة',
        }),
      )),
    ]);
  }
}

class _Vinyl extends CustomPainter {
  const _Vinyl();
  @override
  void paint(Canvas canvas, Size size) {
    final bounds = Offset.zero & size;
    final center = bounds.center;
    final radius = size.width / 2;
    final ink = Paint()..shader = const SweepGradient(
      colors: [Color(0xff09100f), Color(0xff435750), Color(0xff060b0a),
        Color(0xff121b18), Color(0xff435750), Color(0xff09100f)],
      stops: [0, .12, .28, .52, .66, 1],
    ).createShader(bounds);
    canvas.drawCircle(center, radius, ink);
    final groove = Paint()..style = PaintingStyle.stroke..color = const Color(0x35000000);
    for (var r = radius - 4; r > radius * .37; r -= 3) {
      canvas.drawCircle(center, r, groove);
    }
    canvas.drawCircle(center, radius - 1, groove..color = Colors.white24);
  }
  @override
  bool shouldRepaint(_Vinyl oldDelegate) => false;
}

class _BallGuide extends CustomPainter {
  const _BallGuide();
  @override
  void paint(Canvas canvas, Size size) {
    final ink = Paint()..color = Forest.paper;
    canvas.drawRRect(RRect.fromRectAndRadius(Offset.zero & size, const Radius.circular(16)), ink);
    ink.color = const Color(0x77403528);
    for (var i = 0; i < 6; i++) {
      final y = 44.0 + 15 * i;
      canvas.drawLine(Offset(18, y), Offset(280, y), ink);
    }
    for (final (x, y, fret) in [(56.0, 89.0, '2'), (149.0, 74.0, '3'), (242.0, 89.0, '1')]) {
      final mark = Rect.fromCenter(center: Offset(x, y), width: 25, height: 21);
      canvas.drawRRect(RRect.fromRectAndRadius(mark, const Radius.circular(5)),
        ink..color = x == 149 ? const Color(0xff91d7b4) : Forest.paper);
      final text = TextPainter(text: TextSpan(text: fret,
        style: const TextStyle(color: Forest.base, fontSize: 21, fontFamily: 'YallaPen')),
        textDirection: TextDirection.ltr)..layout();
      text.paint(canvas, Offset(x - text.width / 2, y - text.height / 2));
      text.dispose();
    }
    ink.color = const Color(0x80337c63);
    for (var i = 1; i < 12; i++) {
      final t = i / 12;
      canvas.drawCircle(Offset(56 + 93*t, 70 - 15*t - 160*t*(1-t)), 1.5, ink);
    }
    const ball = Offset(149, 54);
    canvas.drawCircle(ball, 9, Paint()..shader = const RadialGradient(
      center: Alignment(-.35, -.4), radius: .72,
      colors: [Color(0xffa5ddc1), Color(0xff21654c), Forest.base],
    ).createShader(Rect.fromCircle(center: ball, radius: 9)));
  }
  @override
  bool shouldRepaint(_BallGuide oldDelegate) => false;
}
