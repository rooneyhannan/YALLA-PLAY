import 'package:flutter/material.dart';

import '../../../core/app_build.dart';
import '../../../core/models/song.dart';
import '../../../core/theme/forest.dart';
import '../../../core/widgets/design_widgets.dart';
import '../../game/presentation/song_loader.dart';
import '../../song_library/presentation/add_song.dart';
import '../../song_library/data/studio_link.dart';
import '../../song_library/presentation/songs_screen.dart';
import '../../tuner/presentation/tuner_screen.dart';
import 'azef_mark.dart';
import 'dashboard_screen.dart';

enum _Tab {
  home(0, 'الرئيسية', Icons.home_rounded),
  songs(2, 'الأغاني', Icons.music_note_rounded),
  tuner(3, 'دوزان', Icons.tune_rounded);

  const _Tab(this.id, this.label, this.icon);
  final int id;
  final String label;
  final IconData icon;
}

class MainScreen extends StatefulWidget {
  const MainScreen({super.key});
  @override
  State<MainScreen> createState() => _MainScreenState();
}

class _MainScreenState extends State<MainScreen> {
  /// The song page when the Studio sent the player back to it.
  _Tab _selected = StudioLink.backFromStudio ? _Tab.songs : _Tab.home;
  final Set<String> _favorites = {};

  /// The ids of the songs played, the latest first.
  final List<String> _recent = [];

  /// Plays [song] and remembers it as played last.
  void _openSong(Song song) {
    setState(() {
      _recent
        ..remove(song.id)
        ..insert(0, song.id);
      if (_recent.length > 20) _recent.removeLast();
    });
    Navigator.of(
      context,
    ).push(MaterialPageRoute<void>(builder: (_) => SongLoader(song: song)));
  }

  void _toggleFavorite(Song song) => setState(() {
    if (!_favorites.add(song.id)) _favorites.remove(song.id);
  });

  void _select(_Tab tab) {
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _selected = tab);
  }

  Widget _nav({required bool wide}) => Row(
    mainAxisSize: wide ? MainAxisSize.min : MainAxisSize.max,
    children: _Tab.values.map((tab) {
      final selected = _selected == tab;
      final button = Semantics(
        selected: selected,
        child: TextButton(
          key: ValueKey('nav-${tab.id}'),
          onPressed: () => _select(tab),
          style: TextButton.styleFrom(
            foregroundColor: selected ? Forest.paper : Forest.muted,
            minimumSize: Size(wide ? 100 : 48, 64),
            padding: const EdgeInsets.symmetric(horizontal: 6),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(tab.icon, size: 21),
              const SizedBox(height: 4),
              Text(
                tab.label,
                style: const TextStyle(
                  fontSize: 11,
                  height: 1.4,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
        ),
      );
      return wide ? button : Expanded(child: button);
    }).toList(),
  );

  Widget _header(BuildContext context, bool wide) => Container(
    height: wide ? 84 : 65,
    decoration: const BoxDecoration(
      color: Forest.base,
      border: Border(bottom: BorderSide(color: Forest.line)),
    ),
    padding: EdgeInsets.symmetric(horizontal: wide ? 32 : 16),
    child: Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Row(
          children: [
            Tooltip(
              message: 'ملفك الشخصي',
              child: InkWell(
                onTap: () => showPreviewInfo(
                  context,
                  title: 'ملفك الشخصي',
                  message:
                      'ملفك الشخصي والإنجازات ستتوفر قريباً. استكشف الأغاني وابدأ العزف الآن.\n\nالإصدار $appBuild',
                ),
                customBorder: const CircleBorder(),
                child: const SizedBox.square(
                  dimension: 36,
                  child: ClipOval(child: DesignImage('s1_1.png')),
                ),
              ),
            ),
            const SizedBox(width: 8),
            Tooltip(
              message: 'معاينة النقاط من التصميم',
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 4,
                ),
                decoration: Forest.panel(24, color: Forest.raised),
                child: const Row(
                  children: [
                    Icon(Icons.star_rounded, color: Forest.paper, size: 15),
                    SizedBox(width: 5),
                    Text(
                      '1200',
                      style: TextStyle(
                        fontSize: 12,
                        height: 1.4,
                        color: Forest.paper,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
        if (wide) _nav(wide: true),
        const Flexible(child: _Wordmark()),
        IconButton(
          key: const ValueKey('quick-import'),
          tooltip: 'استيراد أغنية',
          style: IconButton.styleFrom(
            backgroundColor: Forest.raised,
            side: const BorderSide(color: Forest.line),
            foregroundColor: Forest.paper,
            minimumSize: const Size.square(36),
          ),
          icon: const Icon(Icons.add, size: 19),
          onPressed: () => showAddSong(context),
        ),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, constraints) {
      final wide = constraints.maxWidth >= 850;
      final theme = Forest.menu(Theme.of(context));
      return Scaffold(
        backgroundColor: Forest.base,
        body: SafeArea(
          bottom: false,
          child: Column(
            children: [
              if (_selected != _Tab.tuner || wide)
                Theme(
                  data: theme,
                  child: Builder(builder: (context) => _header(context, wide)),
                ),
              Expanded(
                child: DecoratedBox(
                  decoration: const BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [Forest.base, Forest.bar, Color(0xFF02120E)],
                    ),
                  ),
                  child: DecoratedBox(
                    decoration: const BoxDecoration(
                      gradient: RadialGradient(
                        center: Alignment(0, -1.25),
                        radius: .88,
                        colors: [Color(0xEB0A3629), Color(0x000A3629)],
                      ),
                    ),
                    child: DecoratedBox(
                      decoration: const BoxDecoration(
                        gradient: RadialGradient(
                          center: Alignment(-.7, 1.1),
                          radius: .8,
                          colors: [Color(0xA60A3629), Color(0x000A3629)],
                        ),
                      ),
                      child: IndexedStack(
                        index: _selected.index,
                        children: [
                          Theme(
                            data: theme,
                            child: DashboardScreen(
                              onSongs: () => _select(_Tab.songs),
                              onTuner: () => _select(_Tab.tuner),
                              onSong: _openSong,
                              recent: _recent,
                            ),
                          ),
                          Theme(
                            data: theme,
                            child: SongsScreen(
                              onSong: _openSong,
                              favorites: _favorites,
                              onFavorite: _toggleFavorite,
                              recent: _recent,
                            ),
                          ),
                          TunerScreen(
                            active: _selected == _Tab.tuner,
                            onBack: () => _select(_Tab.home),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
        bottomNavigationBar: wide
            ? null
            : Container(
                decoration: const BoxDecoration(
                  color: Forest.bar,
                  border: Border(top: BorderSide(color: Forest.line)),
                ),
                child: SafeArea(
                  top: false,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 4,
                    ),
                    child: _nav(wide: false),
                  ),
                ),
              ),
      );
    },
  );
}

class _Wordmark extends StatelessWidget {
  const _Wordmark();
  @override
  Widget build(BuildContext context) => Semantics(
    label: 'azef',
    image: true,
    child: const CustomPaint(size: Size(81.2, 28), painter: AzefMark()),
  );
}
