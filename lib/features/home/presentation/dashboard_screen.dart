import 'dart:convert';

import 'package:flutter/material.dart';

import '../../../core/models/song.dart';
import '../../../core/theme/forest.dart';
import '../../../core/widgets/design_widgets.dart';
import '../../song_library/data/library_sections.dart';
import '../../song_library/data/my_songs.dart';
import '../../song_library/presentation/add_song.dart';

class DashboardScreen extends StatelessWidget {
  final VoidCallback onSongs, onTuner;
  final ValueChanged<Song> onSong;
  final List<String> recent;

  const DashboardScreen({
    super.key,
    required this.onSongs,
    required this.onTuner,
    required this.onSong,
    required this.recent,
  });

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
    key: const PageStorageKey('dashboard'),
    padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
    child: Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 620),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _daily(songs.first),
            const SizedBox(height: 20),
            _tuning(),
            const SizedBox(height: 20),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  'أغانيك',
                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                ),
                InkWell(
                  onTap: onSongs,
                  key: const ValueKey('home-songs'),
                  child: const Padding(
                    padding: EdgeInsets.symmetric(vertical: 4),
                    child: Text(
                      'عرض الكل',
                      style: TextStyle(
                        fontWeight: FontWeight.w600,
                        fontSize: 12,
                      ),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 9),
            ValueListenableBuilder(
              valueListenable: MySongs.changes,
              builder: (context, _, _) {
                final library = Library.of(
                  songs: songs,
                  mine: MySongs.all(),
                  recent: recent,
                );
                final shelf = {...library.recent, ...library.all}.toList();
                return SizedBox(
                  height: 146 + MediaQuery.textScalerOf(context).scale(36),
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    itemCount: shelf.length,
                    separatorBuilder: (_, _) => const SizedBox(width: 12),
                    itemBuilder: (_, index) => _cover(shelf[index]),
                  ),
                );
              },
            ),
            const SizedBox(height: 20),
            _import(context),
          ],
        ),
      ),
    ),
  );

  Widget _daily(Song song) {
    // Match the daily chart's default tempo or its local Studio edit.
    final edit = SongEdits.of(song.chart!);
    final bpm = edit == null ? 90 : jsonDecode(edit)['bpm'];
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: Forest.panel(24).copyWith(
        boxShadow: const [
          BoxShadow(
            color: Colors.black26,
            offset: Offset(0, 8),
            blurRadius: 18,
          ),
        ],
      ),
      child: Column(
        children: [
          SizedBox(
            height: 144,
            child: Stack(
              fit: StackFit.expand,
              children: [
                DesignImage(song.image),
                const DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [
                        Colors.transparent,
                        Colors.black26,
                        Color(0xB3000000),
                      ],
                    ),
                  ),
                ),
                Positioned(
                  top: 12,
                  left: 12,
                  child: _badge('الجلسة اليومية', 20),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${song.title} — تمرين اليوم',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            '${song.artist}  •  ${song.difficulty}',
                            style: const TextStyle(
                              color: Forest.muted,
                              fontSize: 12,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 12),
                    Container(
                      height: 46,
                      width: 46,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        border: Border.all(color: Forest.paper, width: 2),
                      ),
                      child: FittedBox(
                        child: Text(
                          '$bpm\nBPM',
                          textAlign: TextAlign.center,
                          textDirection: TextDirection.ltr,
                          style: const TextStyle(
                            fontSize: 11,
                            height: 1.15,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 16),
                FilledButton.icon(
                  key: const ValueKey('daily-start'),
                  onPressed: () => onSong(song),
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(48, 44),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 8,
                    ),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16),
                    ),
                  ),
                  icon: const Icon(Icons.play_arrow_rounded, size: 19),
                  label: const Text(
                    'ابدأ العزف',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _badge(String label, double radius) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
    decoration: BoxDecoration(
      color: Forest.paper,
      borderRadius: BorderRadius.circular(radius),
    ),
    child: Text(
      label,
      style: const TextStyle(
        fontWeight: FontWeight.bold,
        color: Forest.base,
        fontSize: 10,
        height: 1.5,
      ),
    ),
  );

  Widget _cover(Song song) => SizedBox(
    width: 134,
    child: InkWell(
      onTap: () => onSong(song),
      key: ValueKey('home-${song.id}'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            height: 134,
            clipBehavior: Clip.antiAlias,
            decoration: Forest.panel(16),
            child: Stack(
              fit: StackFit.expand,
              children: [
                DesignImage(song.image),
                const DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [Colors.transparent, Color(0x70000000)],
                    ),
                  ),
                ),
                if (song.category.isNotEmpty || song.source != null)
                  Positioned(
                    top: 8,
                    right: 8,
                    child: _badge(
                      song.source != null ? 'Studio' : song.category,
                      6,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 8),
          Text(
            song.title,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 12,
              height: 1.5,
              fontWeight: FontWeight.bold,
            ),
          ),
          Text(
            song.artist,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 11,
              height: 1.5,
              color: Forest.muted,
            ),
          ),
        ],
      ),
    ),
  );

  Widget _tuning() => InkWell(
    key: const ValueKey('home-tuner'),
    onTap: onTuner,
    borderRadius: BorderRadius.circular(16),
    child: Container(
      decoration: Forest.panel(16),
      padding: const EdgeInsets.all(14),
      child: Row(
        children: [
          Container(
            width: 40,
            height: 40,
            alignment: Alignment.center,
            decoration: Forest.panel(12, color: const Color(0x661E5C49)),
            child: Container(
              width: 10,
              height: 10,
              decoration: const BoxDecoration(
                color: Forest.paper,
                shape: BoxShape.circle,
                boxShadow: [
                  BoxShadow(color: Color(0xA6F4EEDB), blurRadius: 10),
                ],
              ),
            ),
          ),
          const SizedBox(width: 12),
          const Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'هل جيتارك مضبوط؟',
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                ),
                Text(
                  'تأكد من دقة الأوتار قبل البدء',
                  style: TextStyle(fontSize: 11, color: Forest.muted),
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            decoration: BoxDecoration(
              color: const Color(0x26ECE3CC),
              border: Border.all(color: const Color(0x40F4EEDB)),
              borderRadius: BorderRadius.circular(24),
            ),
            child: const Text(
              'اضبط الآن',
              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    ),
  );

  Widget _import(BuildContext context) => InkWell(
    key: const ValueKey('home-import'),
    onTap: () => showAddSong(context),
    borderRadius: BorderRadius.circular(16),
    child: CustomPaint(
      painter: const _ImportBorder(),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            Container(
              width: 36,
              height: 36,
              decoration: Forest.panel(12, color: const Color(0x26F4EEDB)),
              child: const Icon(Icons.add, size: 18, color: Forest.paper),
            ),
            const SizedBox(width: 12),
            const Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'استورد أغنية برابط',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
                  ),
                  Text(
                    'YouTube أو Instagram ← تحويل إلى Tab',
                    style: TextStyle(fontSize: 11, color: Forest.muted),
                  ),
                ],
              ),
            ),
            const Icon(Icons.chevron_left, color: Forest.muted, size: 18),
          ],
        ),
      ),
    ),
  );
}

class _ImportBorder extends CustomPainter {
  const _ImportBorder();
  @override
  void paint(Canvas canvas, Size size) {
    final path = Path()
      ..addRRect(
        RRect.fromRectAndRadius(Offset.zero & size, const Radius.circular(16)),
      );
    canvas.drawPath(path, Paint()..color = const Color(0x660A261E));
    final border = Paint()
      ..color = const Color(0x6686C5AE)
      ..style = PaintingStyle.stroke;
    final outline = path.computeMetrics().first;
    for (double offset = 0; offset < outline.length; offset += 7) {
      canvas.drawPath(outline.extractPath(offset, offset + 4), border);
    }
  }

  @override
  bool shouldRepaint(_ImportBorder oldDelegate) => false;
}
