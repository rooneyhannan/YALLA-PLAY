import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';

import '../../../core/models/song.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/theme/forest.dart';
import '../../home/presentation/azef_mark.dart';
import '../../tuner/data/tuner_engine.dart';
import '../../tuner/data/tuning.dart';
import '../data/arrangement.dart';
import '../data/ball_path.dart';
import '../data/fingering.dart';
import '../data/note_judge.dart';
import '../data/song_chart.dart';
import '../data/sound_engine.dart';
import '../data/sound_scheduler.dart';
import '../data/synth.dart';
import 'hand_painter.dart';
import 'highway_painter.dart';

export 'highway_painter.dart' show GameNote;

/// Playing runs the song through and scores it; practice waits at every
/// note until it is played.
enum GameMode { play, practice }

class GameScreen extends StatefulWidget {
  final Song song;
  final SongChart chart;
  final TunerEngine Function() engineFactory;
  final SoundEngine Function() soundFactory;
  const GameScreen({
    super.key,
    required this.song,
    required this.chart,
    this.engineFactory = createTunerEngine,
    this.soundFactory = createSoundEngine,
  });
  @override
  State<GameScreen> createState() => _GameScreenState();
}

class _GameScreenState extends State<GameScreen>
    with SingleTickerProviderStateMixin, WidgetsBindingObserver {
  // Only live regions subscribe to playback ticks. Keep the header,
  // transport controls and zoom slider out of the per-frame widget build.
  final _frames = ValueNotifier<int>(0);
  final _tabLabels = PlayerLabels();
  late final NoteWindow _window;
  static const _countdownSeconds = 3.0;

  /// A beat and a half before the first note, to see it coming.
  late final double _leadTicks = widget.chart.ticksPerBeat * 1.5;

  /// Time from a pluck to its pitch reaching us: one analysis window.
  static const _micLatency = .08;

  /// How clearly an expected note must repeat to count while other strings
  /// ring; tuned on recordings so a semitone off does not pass.
  static const _presence = .6;

  /// How far ahead sounds are handed to the audio clock, in seconds.
  static const _soundAhead = .2;
  late final List<GameNote> _notes;
  late final List<HandPose> _poses;

  // The hand prepares early. A light pulse belongs to the actual strike.
  int _nextStrike = 0;
  int? _litNote;
  double _lightAge = 0;
  static const _pulseSeconds = .26;
  late final BallPath _ball;
  late final NoteJudge _judge;
  late final Ticker _ticker;
  late final TunerEngine _engine = widget.engineFactory();
  late final SoundEngine _sound = widget.soundFactory();
  late final SoundScheduler _scheduler;
  bool _metronome = true, _backing = true;
  final _onsets = OnsetDetector();
  final _expected = ExpectedNoteDetector();
  final _feedback = <FeedbackMark>[];
  double _seconds = 0, _currentTick = 0, _speed = 1, _countdown = 0;
  Duration _lastElapsed = Duration.zero;

  /// Time since the last frame, so a pitch heard between two slow frames
  /// is placed exactly in the song, not at the older frame.
  final _sinceFrame = Stopwatch()..start();
  bool _started = false, _playing = false, _listening = false;
  GameMode _mode = GameMode.play;
  double _level = 0;
  final _idlePose = HandPose.at((position: 1, finger: 0, string: 3));
  double _handZoom = 1;
  bool _manualZoom = false;

  // Show the whole instrument during the count-in. Settle on the playing
  // position before beat one and yield immediately to a manual zoom.
  double get _displayZoom {
    if (_manualZoom || MediaQuery.disableAnimationsOf(context)) return _handZoom;
    if (!_started) return PlayerView.minZoom;
    if (_countdown <= .5) return _handZoom;
    final t = ((1.8 - _countdown) / 1.3).clamp(0.0, 1.0).toDouble();
    return PlayerView.minZoom +
        (_handZoom - PlayerView.minZoom) * Curves.easeInOut.transform(t);
  }

  /// Seconds practice has been waiting at the next note, or null while
  /// the song moves.
  double? _waited;

  /// Tick of the last pluck, while its pitch may still settle.
  double? _pluckTick;

  /// The newest microphone frame, for checking the expected notes in it.
  List<double>? _frame;
  num _sampleRate = 48000;
  double get _end => _notes.last.absoluteTime + _notes.last.note.d + _leadTicks;
  bool get _finished => _currentTick >= _end;
  double get _ticksPerSecond => widget.chart.ticksPerSecond * _speed;
  bool get _practicing => _listening && _mode == GameMode.practice;

  /// Song time for judging: stands still at a note practice waits at, so
  /// the waiting is counted in as lateness.
  double get _clock =>
      _currentTick +
      ((_waited ?? 0) +
              (_playing && !_finished
                  ? math.min(.25, _sinceFrame.elapsedMicroseconds / 1e6)
                  : 0)) *
          _ticksPerSecond;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    final chart = widget.chart.notes;
    // Fingers the chart leaves open follow the one-finger-per-fret rule.
    final fingers = assignFingers([for (final n in chart) n.note]);
    _notes = [
      for (var i = 0; i < chart.length; i++)
        GameNote(
          chart[i].note,
          chart[i].tick.toDouble(),
          finger: chart[i].note.f == 0 ? 0 : chart[i].finger ?? fingers[i],
        ),
    ];
    _window = NoteWindow(_notes);
    _poses = HandPose.sequence(
      handStops(_notes.map((n) => (
        fret: n.note.f, string: n.note.s, finger: n.finger,
      ))),
      // Only coincident tab notes are a chord. Backing chords are separate.
      simultaneous: {
        for (var i = 1; i < chart.length; i++)
          if (chart[i].tick == chart[i - 1].tick) i,
      },
    );
    _ball = BallPath(
      landings: [for (final n in _notes) n.absoluteTime + _leadTicks],
      strings: [for (final n in _notes) n.note.s - 1],
    );
    _judge = NoteJudge(
      starts: [for (final n in _notes) n.absoluteTime + _leadTicks],
      frequencies: [for (final n in _notes) noteFrequency(n.note)],
    );
    _scheduler = SoundScheduler(
      Arrangement.of(
        [
          for (final n in _notes)
            (
              start: n.absoluteTime + _leadTicks,
              length: n.note.d.toDouble(),
              frequency: noteFrequency(n.note),
            ),
        ],
        firstBeat: _leadTicks,
        end: _end,
        beatTicks: widget.chart.ticksPerBeat.toDouble(),
        barTicks: (widget.chart.ticksPerBeat * widget.chart.beatsPerBar)
            .toDouble(),
        ticksPerSecond: widget.chart.ticksPerSecond,
        chords: [
          for (final c in widget.chart.chords)
            (
              start: c.tick + _leadTicks,
              length: c.length.toDouble(),
              chord: c.chord,
            ),
        ],
        style: widget.chart.backing,
      ).events,
    );
    _ticker = createTicker(_onTick)..start();
  }

  /// Starts the song after a countdown; with a [mode], the microphone
  /// scores the playing. Must run from a tap, for the browser's sake.
  Future<void> _start(GameMode? mode) async {
    // Before any await, so the browser sees it as started by the tap.
    final sound = _sound.start();
    if (mode != null) {
      _mode = mode;
      _judge.patient = mode == GameMode.practice;
      try {
        await _engine.start(_onPitch, onFrame: _onFrame);
        _listening = true;
      } on TunerException {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('تعذّر تشغيل الميكروفون. ستعمل الأغنية دون تقييم.'),
            ),
          );
        }
      }
    }
    await sound;
    if (!mounted) return;
    // The strings and the voices under the melody take longest to build:
    // built now, before the countdown, they cannot hold up the first bars.
    for (final (voice, f) in {
      for (final e in _scheduler.events)
        if (e.voice == Voice.strings || e.voice == Voice.harmony)
          (e.voice, e.frequency),
    }) {
      _sound.prepare(voice, f);
    }
    setState(() {
      _started = true;
      _countdown = _countdownSeconds;
    });
    _countIn();
  }

  /// One click for each second of the countdown, stressed on the last.
  void _countIn() {
    final now = _sound.time;
    if (now == null || !_metronome) return;
    for (var i = 0; i < _countdownSeconds; i++) {
      _sound.play(
        i == _countdownSeconds - 1 ? Voice.accent : Voice.click,
        0,
        at: now + i,
        length: .05,
        gain: 1,
      );
    }
  }

  /// Which sounds play: the metronome and the backing by their switches,
  /// the melody only while nobody plays along, so the microphone never
  /// hears it.
  bool _audible(SoundEvent e) => switch (e.voice) {
    Voice.click || Voice.accent => _metronome,
    Voice.chord ||
    Voice.picked ||
    Voice.bass ||
    Voice.strings ||
    Voice.harmony ||
    Voice.doum ||
    Voice.tek ||
    Voice.ka => _backing,
    Voice.guitar => _backing && !_listening,
  };

  /// Starts the sounds over from the current tick, after a pause, a seek,
  /// a new speed or a switch.
  void _resound() {
    _sound.silence();
    _scheduler.seek(_currentTick);
  }

  void _onTick(Duration elapsed) {
    // Ticker's elapsed time, rather than frame count, keeps 60/120 Hz displays in sync.
    final seconds =
        (elapsed - _lastElapsed).inMicroseconds /
        Duration.microsecondsPerSecond;
    _lastElapsed = elapsed;
    _sinceFrame.reset();
    _seconds += seconds;
    if (_countdown > 0) {
      setState(() {
        _countdown = math.max(0, _countdown - seconds);
        if (_countdown == 0) {
          _playing = true;
          _scheduler.seek(_currentTick);
        }
      });
      return;
    }
    if (!_playing) return;
    _advance(seconds);
    if (_finished) {
      setState(() => _playing = false);
    } else {
      _frames.value++;
    }
  }

  void _advance(double seconds) {
      var next = _currentTick + seconds * _ticksPerSecond;
      final open = _practicing ? _judge.firstOpen : null;
      if (open != null && next >= _judge.starts[open]) {
        // Practice holds the song at the note until it is played.
        _waited =
            (_waited ?? 0) + (next - _judge.starts[open]) / _ticksPerSecond;
        next = _judge.starts[open];
      }
      _currentTick = math.min(_end, next);
      _lightAge += seconds;
      // Use elapsed song time rather than frame count. A slow frame can
      // cross several onsets, so only keep the newest one.
      while (_nextStrike < _notes.length && _judge.starts[_nextStrike] <= _currentTick) {
        final index = _nextStrike++;
        if (!_practicing && (!_listening || _judge.verdicts[index] == null)) {
          _litNote = index;
          _lightAge = (_currentTick - _judge.starts[index]) / _ticksPerSecond;
        }
      }
      final now = _sound.time;
      if (now != null) {
        var until = _currentTick + _soundAhead * _ticksPerSecond;
        // While practice waits at a note, nothing after it may sound yet.
        final open = _practicing ? _judge.firstOpen : null;
        if (open != null) until = math.min(until, _judge.starts[open]);
        _scheduler.run(
          _sound,
          tick: _currentTick,
          until: until,
          now: now,
          ticksPerSecond: _ticksPerSecond,
          enabled: _audible,
        );
      }
      if (_listening) {
        for (final i in _judge.expire(
          _currentTick,
          ticksPerSecond: _ticksPerSecond,
        )) {
          _feedback.add(
            FeedbackMark(Verdict.missed, _notes[i].note.s - 1, _seconds),
          );
        }
        _feedback.removeWhere((mark) => _seconds - mark.shownAt > 1);
      }
  }

  void _onFrame(List<double> samples, num sampleRate) {
    _frame = samples;
    _sampleRate = sampleRate;
  }

  /// Whether the pluck sounds like [wanted]: the detected pitch matches, or
  /// the note is clearly there although other strings still ring.
  bool _sounds(double? heard, double wanted) =>
      (heard != null && pitchMatches(heard, wanted)) ||
      (_frame != null &&
          periodicityAt(_frame!, _sampleRate, wanted) >= _presence);

  void _onPitch(double? frequency, double level) {
    if (!mounted) return;
    _level = level;
    final frame = _frame;
    _frame = null;
    if (!_playing) return;
    if (frame != null) _listenForNotes(frame, level);
    if (_onsets.feed(level, frequency)) {
      _pluckTick = _clock - _micLatency * _ticksPerSecond;
    }
    final pluck = _pluckTick;
    if (pluck == null || (frequency == null && frame == null)) return;
    // The pitch settles a few readings after the attack; give it a moment.
    if (_clock - pluck > .3 * _ticksPerSecond) {
      _pluckTick = null;
      return;
    }
    _frame = frame;
    final index = _judge.pluckWhere(
      pluck,
      (wanted) => _sounds(frequency, wanted),
      ticksPerSecond: _ticksPerSecond,
    );
    _frame = null;
    if (index != null) _hit(index);
  }

  /// Checks each note due about now for itself in [frame]: this still hears
  /// the guitar when the backing is louder than it.
  void _listenForNotes(List<double> frame, double rms) {
    final at = _clock - _micLatency * _ticksPerSecond;
    for (var i = _judge.firstOpen ?? _notes.length; i < _notes.length; i++) {
      if (_judge.verdicts[i] != null) continue;
      final offset = (at - _judge.starts[i]) / _ticksPerSecond;
      // Listened for a little before its early window, to learn how quiet
      // it was before the pluck.
      if (offset < -NoteJudge.earlyWindow - .3) break;
      if (offset > NoteJudge.lateWindow && !_practicing) continue;
      final frequency = _judge.frequencies[i];
      if (!_expected.heard(i, frame, _sampleRate, frequency, rms)) continue;
      if (_judge.pluckNote(i, at, ticksPerSecond: _ticksPerSecond)) {
        _hit(i);
        return;
      }
    }
  }

  void _hit(int index) {
    _pluckTick = null;
    setState(() {
      _waited = null;
      _litNote = index;
      _lightAge = 0;
      _feedback.add(
        FeedbackMark(
          _judge.verdicts[index]!,
          _notes[index].note.s - 1,
          _seconds,
        ),
      );
    });
  }

  void _toggle() {
    if (!_started) return;
    if (_finished) {
      _restart();
      return;
    }
    setState(() {
      _playing = !_playing;
      if (!_playing) _litNote = null;
      _countdown = 0;
    });
    _resound();
  }

  void _restart() {
    setState(() {
      _currentTick = 0;
      _nextStrike = 0;
      _litNote = null;
      _lightAge = 0;
      _playing = _started;
      _countdown = 0;
      _judge.reset();
      _expected.reset();
      _feedback.clear();
      _pluckTick = null;
      _waited = null;
    });
    _resound();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed && _playing) _toggle();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _engine.stop();
    _sound.dispose();
    _ticker.dispose();
    _frames.dispose();
    _tabLabels.dispose();
    super.dispose();
  }

  // Visual timing only. Budget both travel and a small settled lead before
  // the next onset. Keep at least 45% of a fast interval on the old grip.
  ({double travel, double lead}) _handTiming(int i) {
    if (i == 0) return (travel: 0.0, lead: 0.0);
    final gap = (_judge.starts[i] - _judge.starts[i - 1]) / _ticksPerSecond;
    final shift = _poses[i].position != _poses[i - 1].position;
    final length = _notes[i].note.d / _ticksPerSecond;
    final travel = shift
        ? (length * .62).clamp(.070, .205).toDouble()
        : (length * .36).clamp(.035, .155).toDouble();
    return (travel: math.min(travel, gap * .40), lead: math.min(.055, gap * .15));
  }

  /// In practice the open note always wins, even during a long wait.
  /// Preserve the existing early preparation after a hit or during a rest.
  int? get _currentNote {
    if (_practicing) return _judge.firstOpen;
    final first = _window.firstAt(_currentTick - _leadTicks - 1e-8);
    for (var i = first; i < _notes.length; i++) {
      if (_listening && _judge.verdicts[i] != null) continue;
      if (_judge.starts[i] + _notes[i].note.d <= _currentTick) continue;
      if (i + 1 < _notes.length) {
        final next = _handTiming(i + 1);
        final until = (_judge.starts[i + 1] - _currentTick) / _ticksPerSecond;
        if (until <= next.travel + next.lead) continue;
      }
      return i;
    }
    return null;
  }

  Widget _live(Widget Function() build) => RepaintBoundary(
    child: ListenableBuilder(
      listenable: _frames,
      builder: (context, child) => build(),
    ),
  );

  @override
  Widget build(BuildContext context) {
    // Scope the primary colour to this route, including the default Material
    // buttons, focus states and progress bars.
    final theme = Theme.of(context);
    return Theme(
      data: theme.copyWith(
        colorScheme: theme.colorScheme.copyWith(
          primary: Forest.paper,
          onPrimary: Forest.base,
        ),
        filledButtonTheme: FilledButtonThemeData(
          style: (theme.filledButtonTheme.style ?? const ButtonStyle()).copyWith(
            backgroundColor: const WidgetStatePropertyAll(Forest.paper),
            foregroundColor: const WidgetStatePropertyAll(Forest.base),
          ),
        ),
      ),
      child: _player(),
    );
  }

  Widget _player() => Scaffold(
    backgroundColor: playerGreen,
    body: SafeArea(
      child: Directionality(
        textDirection: TextDirection.ltr,
        child: LayoutBuilder(
          builder: (context, box) {
            final portrait = box.maxHeight > box.maxWidth;

            final stacked = portrait && box.maxHeight >= 480;
            final board = ClipRRect(
              borderRadius: const BorderRadius.vertical(top: Radius.circular(18)),
              child: Stack(
                fit: StackFit.expand,
                children: [
                  const RepaintBoundary(child: CustomPaint(painter: TabPaper())),
                  Positioned.fill(
                    child: Semantics(
                      label:
                          'ستة أوتار مع نغمات متحركة وكرة تقفز من نغمة إلى نغمة',
                      child: _live(() => CustomPaint(
                        key: const ValueKey('guitar-board'),
                        painter: HighwayPainter(
                          notes: _notes,
                          ball: _ball,
                          window: _window,
                          labels: _tabLabels,
                          currentTick: _currentTick,
                          leadTicks: _leadTicks,
                          beatTicks: widget.chart.ticksPerBeat.toDouble(),
                          barTicks:
                              (widget.chart.ticksPerBeat *
                                      widget.chart.beatsPerBar)
                                  .toDouble(),
                          totalTicks: _end,
                          seconds: _seconds,
                          verdicts: _listening ? _judge.verdicts : null,
                          feedback: _feedback,
                          waiting: _waited != null ? _judge.firstOpen : null,
                        ),
                      )),
                    ),
                  ),

                  Align(alignment: Alignment.topCenter,
                    child: FractionallySizedBox(heightFactor: .235, child: _header())),
                ],
              ),
            );
            final guide = Stack(fit: StackFit.expand, children: [
              ListenableBuilder(
                listenable: _frames,
                builder: (context, zoom) => _handGuide(stacked, zoom),
                child: _started ? _zoomBar(stacked) : null,
              ),
              if (_listening)
                Align(alignment: Alignment.topCenter,
                  child: FittedBox(fit: BoxFit.scaleDown,child: _live(_scoreBoard))),
              if (_practicing && _playing)
                Positioned(left: 0, right: 0, top: 32,
                  child: _live(() => _waited != null && _judge.firstOpen != null
                      ? _waitingHint() : const SizedBox.shrink())) ,
            ]);
            return Stack(
              children: [
                if (stacked)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(6,4,6,0),
                    child: Column(children: [
                      SizedBox(height: box.maxHeight * .30, child: board),
                      Expanded(child: guide),
                      _portraitControls(box.maxHeight),
                    ]),
                  )
                else
                  Column(children: [
                    Expanded(child: Row(children: [
                      Expanded(child: board),
                      SizedBox(width: math.min(320,box.maxWidth*.32), child: guide),
                    ])),
                    _controls(),
                  ]),
                if (!_started)
                  Center(child: SingleChildScrollView(child: _startCard()))
                else if (_countdown > 0)
                  Center(child: _countdownNumber())
                else if (_finished && _listening)
                  Center(child: SingleChildScrollView(child: _resultCard()))
                else if (!_playing)
                  Center(child: _pauseCard()),
              ],
            );
          },
        ),
      ),
    ),
  );

  // A held or upcoming grip never illuminates a string on its own.
  StringLight? _stringLight() {
    final index = _litNote;
    if (!_playing || index == null || _lightAge >= _pulseSeconds ||
        MediaQuery.disableAnimationsOf(context)) return null;
    final note = _notes[index];
    return (string: note.note.s, finger: note.finger, phase: _lightAge / _pulseSeconds);
  }

  /// The fretting hand with the finger for the current note lit, and what
  /// to play in words.
  Widget _handGuide(bool stacked, Widget? zoom) {
    final i = _currentNote;
    final note = i == null ? null : _notes[i];
    final finger = note?.finger ?? 0;
    var move = Duration.zero;
    var glow = 0.0;
    if (i != null) {
      final ahead = (_judge.starts[i] - _currentTick) / _ticksPerSecond;
      final timing = _handTiming(i);
      // A late frame or a practice hit can leave less time than planned.
      final remaining = (ahead - timing.lead).clamp(0.0, timing.travel);
      move = Duration(microseconds: (remaining * Duration.microsecondsPerSecond).round());
      glow = ahead <= .1 ? 1 : (1 - ahead / 1.5).clamp(0, 1).toDouble();
      glow = (glow * 30).round() / 30;
    }
    return Padding(
      padding: stacked ? const EdgeInsets.only(bottom: 8) : const EdgeInsets.fromLTRB(12,6,12,4),
      child: Column(
        children: [
          Expanded(
            child: RepaintBoundary(
              // Preserve the decoded guitar and shaders across silent frames.
              child: FrettingHand(
                target: i == null ? _idlePose : _poses[i],
                showHand: i != null,
                glow: glow,
                light: _stringLight(),
                duration: move,
                zoom: _displayZoom,
              ),
            ),
          ),
          // A rest must not resize the hand viewport and shift the neck.
          Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                note == null ? ' ' : finger == 0
                    ? '${fingerNames[0]} • الوتر ${note.note.s}'
                    : '${fingerNames[finger]} • الوتر ${note.note.s} • العتبة ${note.note.f}',
                key: const ValueKey('finger-label'),
                textDirection: TextDirection.rtl,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: stacked ? const Color(0xffe6f4ea) : fingerColors[finger],
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          if (stacked) const SizedBox(height: 12),
          if (zoom != null) zoom,
        ],
      ),
    );
  }

  void _zoomTo(double value) {
    final next = value.clamp(PlayerView.minZoom,PlayerView.maxZoom).toDouble();
    if (next != _handZoom || !_manualZoom) {
      setState(() {
        _manualZoom = true;
        _handZoom = next;
      });
    }
  }

  Widget _zoomBar(bool stacked) => SizedBox(
    height: 40,
    child: ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 350),
      child: LayoutBuilder(builder: (context, box) {
        final compact = box.maxWidth < 220;
        Widget step(bool plus) => SizedBox(
          width: compact ? 32 : 40,
          child: IconButton(
            key: ValueKey(plus ? 'hand-zoom-in' : 'hand-zoom-out'),
            tooltip: plus ? 'تكبير لوحة الأصابع' : 'تصغير لوحة الأصابع',
            padding: EdgeInsets.zero,
            iconSize: 20,
            color: Forest.paper,
            onPressed: (plus ? _displayZoom >= PlayerView.maxZoom : _displayZoom <= PlayerView.minZoom)
                ? null : () => _zoomTo((_displayZoom * 10 + (plus ? 1 : -1)).round()/10),
            icon: Icon(plus ? Icons.add_rounded : Icons.remove_rounded),
          ),
        );
        return Row(children: [
          step(false),
          Expanded(
            child: Semantics(
              label: 'تقريب لوحة الأصابع',
              child: SliderTheme(
                data: SliderTheme.of(context).copyWith(
                  trackHeight: 3,
                  thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 7),
                  overlayShape: const RoundSliderOverlayShape(overlayRadius: 12),
                ),
                child: Slider(
                  key: const ValueKey('hand-zoom'),
                  min: PlayerView.minZoom,
                  max: PlayerView.maxZoom,
                  value: _displayZoom,
                  activeColor: const Color(0xffa0c9b8),
                  inactiveColor: const Color(0xff345a50),
                  semanticFormatterCallback: (v) => '${(100*v).round()}%',
                  onChanged: _zoomTo,
                ),
              ),
            ),
          ),
          step(true),
          if (!stacked && box.maxWidth >= 158)
            Tooltip(
              message: 'استعادة الحجم الأصلي',
              child: SizedBox(
                width: 48, height: 40,
                child: TextButton(
                  key: const ValueKey('hand-zoom-reset'),
                  onPressed: () => _zoomTo(1),
                  style: TextButton.styleFrom(
                    padding: EdgeInsets.zero,
                    foregroundColor: Forest.paper,
                  ),
                  child: FittedBox(child: Text('${(_displayZoom*100).round()}%')),
                ),
              ),
            ),
        ]);
      }),
    ),
  );


  static const _ink = Color(0xff173b30);

  Widget _header() => LayoutBuilder(builder: (context, constraints) {
    final u = math.min(1.2, math.min(constraints.maxWidth/475, constraints.maxHeight/60));
    return Center(child: SizedBox(height: math.max(42,60*u).toDouble(),
      child: Padding(padding: EdgeInsets.symmetric(horizontal: 10*u),
        child: Row(children: [
          IconButton(
            key: const ValueKey('game-back'),
            tooltip: 'العودة للأغاني',
            onPressed: () => Navigator.pop(context),
            padding: EdgeInsets.zero,
            icon: Transform.rotate(angle: -.24,
              child: Container(width: 26*u, height: 28*u,
                decoration: const BoxDecoration(color: _ink,
                  borderRadius: BorderRadius.only(topLeft: Radius.circular(14),
                    topRight: Radius.circular(14),bottomLeft: Radius.circular(22),
                    bottomRight: Radius.circular(7))),
                child: Transform.rotate(angle: .24,
                  child: Icon(Icons.chevron_left_rounded, color: const Color(0xfff6f0df),size: 22*u)))),
          ),
          Flexible(fit: FlexFit.tight, child: Align(alignment: Alignment.centerLeft,
            child: FittedBox(fit: BoxFit.scaleDown,
              child: Semantics(
                label: 'azef',
                image: true,
                child: CustomPaint(
                  size: Size(104.4 * u, 36 * u),
                  painter: const AzefMark(color: _ink),
                ),
              ),
            ),
          )),
          Tooltip(message: _metronome ? 'إيقاف المترونوم' : 'تشغيل المترونوم',
            child: TextButton.icon(
              key: const ValueKey('game-metronome'),
              onPressed: () {
                setState(() => _metronome = !_metronome);
                _resound();
              },
              style: TextButton.styleFrom(foregroundColor: _ink,
                padding: EdgeInsets.symmetric(horizontal: 6*u)),
              icon: Icon(_metronome ? Icons.music_note_rounded : Icons.music_off_rounded,
                size: math.max(16.0,20*u)),
              label: Text('${(widget.chart.bpm*_speed).round()} BPM',
                style: TextStyle(fontSize: math.max(11.0,14*u), fontWeight: FontWeight.w700)),
            )),
          Container(width: 1,height: 18*u,color: const Color(0x50554f42),
            margin: EdgeInsets.symmetric(horizontal: 12*u)),
          Text('${widget.chart.beatsPerBar}/4',style: TextStyle(fontFamily:'YallaPen',
            fontSize: 21*u,fontWeight: FontWeight.w700,color: _ink)),
          SizedBox(width: 18*u),
        ]))));
  });

  Widget _portraitControls(double height) {
    final diameter = (height * .084).clamp(54.0,76.0).toDouble();
    return SizedBox(height: height*.16,
      child: Padding(padding: const EdgeInsets.symmetric(horizontal: 16),
        child: Column(children: [
          Padding(padding: const EdgeInsets.symmetric(horizontal: 12),
            child: _live(() => LinearProgressIndicator(
              key: const ValueKey('session-progress'),
              value: (_currentTick/_end).clamp(0,1).toDouble(),
              minHeight: 1.5, color: const Color(0xffa0c9b8),backgroundColor: Colors.white12,
            ))),
          Expanded(child: Padding(padding: EdgeInsets.only(bottom:height*.031),
            child: Row(children: [
              Expanded(child: Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly,children: [
              Flexible(child: FittedBox(fit: BoxFit.scaleDown,child: _tempo())),
              IconButton(
                key: const ValueKey('game-restart'),
                tooltip: 'إعادة من البداية',
                onPressed: _restart,
                icon: const Icon(Icons.skip_previous_rounded, color: Color(0xffd9eee5)),
              ),
              ])),
              Container(width:diameter,height:diameter,padding: const EdgeInsets.all(5),
                decoration: BoxDecoration(shape: BoxShape.circle,
                  border: Border.all(color: Forest.paper,width: 1.5)),
                child: IconButton.filled(
                  key: const ValueKey('game-toggle'),
                  tooltip: _playing ? 'إيقاف مؤقت' : 'متابعة',
                  onPressed: _toggle,
                  padding: EdgeInsets.zero,
                  style: IconButton.styleFrom(backgroundColor: Forest.paper,
                    foregroundColor: _ink),
                  iconSize: diameter*.49,
                  icon: Icon(_playing ? Icons.pause_rounded : Icons.play_arrow_rounded))),
              Expanded(child: Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly,children: [
              _soundSwitch(
                key: 'game-backing',
                on: _backing,
                icon: Icons.music_note_rounded,
                label: 'المرافقة الموسيقية',
                onChanged: (on) => _backing = on,
              ),
              IconButton(
                key: const ValueKey('hand-zoom-reset'),
                tooltip: 'استعادة الحجم الأصلي',
                onPressed: () => _zoomTo(1),
                padding: EdgeInsets.zero,
                icon: Column(mainAxisSize: MainAxisSize.min,children: [
                  const Icon(Icons.center_focus_strong_rounded,color: Color(0xffd9eee5)),
                  Text('${(_displayZoom*100).round()}%',
                    style: const TextStyle(fontSize: 10, color: Color(0xffd9eee5))),
                ]),
              ),
              ])),
            ]))),
        ])));
  }

  Widget _tempo() => DropdownButton<double>(
          value: _speed,
          underline: const SizedBox(),
          items: [
            for (final speed in [.5, .75, 1.0, 1.25])
              DropdownMenuItem(
                value: speed,
                child: Text(
                  '$speed×',
                  style: const TextStyle(color: Forest.paper),
                ),
              ),
          ],
          onChanged: (speed) {
            if (speed == null) return;
            setState(() => _speed = speed);
            _resound();
          },
        );

  Widget _controls() => Padding(
    padding: const EdgeInsets.fromLTRB(8, 0, 8, 6),
    child: Row(
      children: [
        IconButton.filled(
          key: const ValueKey('game-toggle'),
          tooltip: _playing ? 'إيقاف مؤقت' : 'متابعة',
          onPressed: _toggle,
          style: IconButton.styleFrom(
            backgroundColor: Forest.paper,
            foregroundColor: Forest.base,
          ),
          icon: Icon(_playing ? Icons.pause_rounded : Icons.play_arrow_rounded),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: _live(() => Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              SizedBox(
                height: 30,
                width: double.infinity,
                child: CustomPaint(
                  painter: SongOverviewPainter(
                    notes: _notes,
                    verdicts: _listening ? _judge.verdicts : null,
                    progress: (_currentTick / _end).clamp(0, 1).toDouble(),
                    totalTicks: _end,
                  ),
                ),
              ),
              const SizedBox(height: 3),
              LinearProgressIndicator(
                key: const ValueKey('session-progress'),
                value: (_currentTick / _end).clamp(0, 1).toDouble(),
                minHeight: 2,
                backgroundColor: Colors.transparent,
              ),
            ],
          )),
        ),
        _soundSwitch(
          key: 'game-backing',
          on: _backing,
          icon: Icons.music_note_rounded,
          label: 'المرافقة الموسيقية',
          onChanged: (on) => _backing = on,
        ),
        IconButton(
          key: const ValueKey('game-restart'),
          tooltip: 'إعادة من البداية',
          onPressed: _restart,
          icon: const Icon(Icons.replay_rounded),
        ),
        _tempo(),
      ],
    ),
  );

  /// A sound on/off switch: cream while on, crossed out and dim while off.
  Widget _soundSwitch({
    required String key,
    required bool on,
    required IconData icon,
    required String label,
    required void Function(bool) onChanged,
  }) => IconButton(
    key: ValueKey(key),
    tooltip: on ? 'إيقاف $label' : 'تشغيل $label',
    isSelected: on,
    visualDensity: VisualDensity.compact,
    onPressed: () {
      setState(() => onChanged(!on));
      _resound();
    },
    icon: Stack(
      alignment: Alignment.center,
      children: [
        Icon(icon, color: on ? Forest.paper : Colors.white38),
        if (!on)
          Transform.rotate(
            angle: -.8,
            child: Container(width: 24, height: 2, color: Colors.white54),
          ),
      ],
    ),
  );

  Widget _pauseCard() => Container(
    padding: const EdgeInsets.all(22),
    decoration: BoxDecoration(
      color: AppTheme.surface.withValues(alpha: .95),
      borderRadius: BorderRadius.circular(20),
      border: Border.all(color: Forest.paper.withValues(alpha: .18)),
    ),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(
          _finished ? Icons.check_circle_outline : Icons.pause_circle_outline,
          size: 40,
          color: Forest.paper,
        ),
        const SizedBox(height: 8),
        Text(
          _finished ? 'انتهت المعاينة' : 'متوقف مؤقتاً',
          style: const TextStyle(fontSize: 20),
        ),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: _toggle,
          child: Text(_finished ? 'إعادة العزف' : 'متابعة'),
        ),
      ],
    ),
  );

  /// Multiplier, score and a microphone light, as the playing is scored.
  Widget _scoreBoard() => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Icon(
        Icons.mic_rounded,
        size: 18,
        color: Color.lerp(
          Colors.white24,
          const Color(0xFF3CD98A),
          (_level * 12).clamp(0, 1).toDouble(),
        ),
      ),
      const SizedBox(width: 10),
      if (_practicing)
        Text(
          '${_judge.judged} / ${_notes.length}',
          key: const ValueKey('game-practice-count'),
          style: const TextStyle(
            fontSize: 22,
            fontWeight: FontWeight.w700,
            color: Forest.paper,
          ),
        )
      else ...[
        Text(
          '×${_judge.multiplier}',
          key: const ValueKey('game-multiplier'),
          style: const TextStyle(
            fontSize: 22,
            fontWeight: FontWeight.w700,
            color: Forest.paper,
          ),
        ),
        const SizedBox(width: 14),
        Text(
          '${_judge.score}',
          key: const ValueKey('game-score'),
          style: const TextStyle(
            fontSize: 26,
            fontWeight: FontWeight.w700,
            color: Forest.paper,
          ),
        ),
      ],
    ],
  );

  /// Tells which note practice waits for.
  Widget _waitingHint() {
    final note = _notes[_judge.firstOpen!].note;
    return Center(
      child: Container(
        key: const ValueKey('game-waiting'),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
        decoration: BoxDecoration(
          color: AppTheme.surface.withValues(alpha: .9),
          borderRadius: BorderRadius.circular(20),
          border: Border.all(
            color: fingerColors[_notes[_judge.firstOpen!].finger],
          ),
        ),
        child: Text(
          'اعزف النغمة: الوتر ${note.s} • العتبة ${note.f}',
          textDirection: TextDirection.rtl,
          style: const TextStyle(fontSize: 14, color: Forest.paper),
        ),
      ),
    );
  }

  Widget _card(List<Widget> children) => Container(
    constraints: const BoxConstraints(maxWidth: 360),
    margin: const EdgeInsets.all(20),
    padding: const EdgeInsets.all(22),
    decoration: BoxDecoration(
      color: AppTheme.surface.withValues(alpha: .96),
      borderRadius: BorderRadius.circular(20),
      border: Border.all(color: Forest.paper.withValues(alpha: .18)),
    ),
    child: Directionality(
      textDirection: TextDirection.rtl,
      child: Column(mainAxisSize: MainAxisSize.min, children: children),
    ),
  );

  Widget _startCard() => _card([
    Text(widget.song.title, maxLines: 1, overflow: TextOverflow.ellipsis,
        style: const TextStyle(fontSize: 18, color: Forest.paper)),
    Text(widget.song.artist, maxLines: 1, overflow: TextOverflow.ellipsis,
        style: const TextStyle(fontSize: 12, color: Forest.paper)),
    const SizedBox(height: 10),
    const Text(
      'اعزف مع الكرة',
      style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700),
    ),
    const SizedBox(height: 8),
    const Text(
      'نستمع إلى عزفك عبر الميكروفون: الصوت الصحيح في الوقت الصحيح.',
      textAlign: TextAlign.center,
      style: TextStyle(color: Forest.paper, fontSize: 14),
    ),
    const SizedBox(height: 6),
    const Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        Icon(Icons.headphones_rounded, size: 16, color: Forest.paper),
        SizedBox(width: 6),
        Flexible(
          child: Text(
            'مع السماعات يكون التعرّف على عزفك أدق.',
            key: ValueKey('game-headphones-tip'),
            textAlign: TextAlign.center,
            style: TextStyle(color: Forest.paper, fontSize: 12),
          ),
        ),
      ],
    ),
    const SizedBox(height: 18),
    SizedBox(
      width: double.infinity,
      child: FilledButton.icon(
        key: const ValueKey('game-start'),
        onPressed: () => _start(GameMode.play),
        icon: const Icon(Icons.mic_rounded),
        label: const Text('العزف'),
      ),
    ),
    const Text(
      'الأغنية كاملة دون توقف، وكل نغمة تُقيَّم.',
      textAlign: TextAlign.center,
      style: TextStyle(color: Forest.paper, fontSize: 12),
    ),
    const SizedBox(height: 12),
    SizedBox(
      width: double.infinity,
      child: OutlinedButton.icon(
        key: const ValueKey('game-start-practice'),
        onPressed: () => _start(GameMode.practice),
        icon: const Icon(Icons.school_rounded),
        label: const Text('التدريب'),
      ),
    ),
    const Text(
      'تتوقف الأغنية عند كل نغمة حتى تعزفها صحيحة.',
      textAlign: TextAlign.center,
      style: TextStyle(color: Forest.paper, fontSize: 12),
    ),
    const SizedBox(height: 10),
    TextButton(
      key: const ValueKey('game-start-preview'),
      onPressed: () => _start(null),
      child: const Text('مشاهدة فقط، بدون ميكروفون'),
    ),
  ]);

  Widget _countdownNumber() => Text(
    '${_countdown.ceil()}',
    key: const ValueKey('game-countdown'),
    style: TextStyle(
      fontSize: 96,
      fontWeight: FontWeight.w700,
      color: Forest.paper.withValues(alpha: .4 + .6 * (_countdown % 1)),
      shadows: const [Shadow(blurRadius: 24, color: Colors.black)],
    ),
  );

  Widget _resultCard() {
    final judged = _judge.verdicts;
    int count(Verdict v) => judged.where((x) => x == v).length;
    final practice = [
      const Icon(Icons.school_rounded, size: 40, color: perfectColor),
      const SizedBox(height: 8),
      const Text(
        'انتهى التدريب',
        key: ValueKey('game-practice-done'),
        style: TextStyle(fontSize: 24, fontWeight: FontWeight.w700),
      ),
      Text(
        'في الوقت ${count(Verdict.perfect)} من ${_notes.length}',
        style: const TextStyle(color: Forest.paper),
      ),
    ];
    return _card([
      if (_practicing)
        ...practice
      else ...[
        Row(
          key: const ValueKey('game-stars'),
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            for (var i = 0; i < 3; i++)
              Icon(
                i < _judge.stars
                    ? Icons.star_rounded
                    : Icons.star_border_rounded,
                size: 44,
                color: Forest.paper,
              ),
          ],
        ),
        const SizedBox(height: 8),
        Text(
          '${_judge.score} نقطة',
          style: const TextStyle(
            fontSize: 26,
            fontWeight: FontWeight.w700,
            color: Forest.paper,
          ),
        ),
        Text(
          'الدقة ${(_judge.accuracy * 100).round()}٪ • أطول سلسلة ${_judge.bestStreak}',
          style: const TextStyle(color: Forest.paper),
        ),
      ],
      const SizedBox(height: 14),
      Wrap(
        spacing: 14,
        alignment: WrapAlignment.center,
        children: [
          Text(
            'ممتاز ${count(Verdict.perfect)}',
            style: const TextStyle(color: perfectColor),
          ),
          Text(
            'مبكر ${count(Verdict.early)}',
            style: const TextStyle(color: offTimeColor),
          ),
          Text(
            'متأخر ${count(Verdict.late)}',
            style: const TextStyle(color: offTimeColor),
          ),
          if (!_practicing)
            Text(
              'فائت ${count(Verdict.missed)}',
              style: const TextStyle(color: missedColor),
            ),
        ],
      ),
      const SizedBox(height: 18),
      Row(
        children: [
          Expanded(
            child: FilledButton(
              onPressed: _restart,
              child: const Text('مرة أخرى'),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: OutlinedButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('الأغاني'),
            ),
          ),
        ],
      ),
    ]);
  }
}
