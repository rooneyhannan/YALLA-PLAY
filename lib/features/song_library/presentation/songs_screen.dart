import 'package:flutter/material.dart';

import '../../../core/models/song.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/design_widgets.dart';
import '../data/library_sections.dart';
import '../data/my_songs.dart';
import '../data/studio_link.dart';

/// The song page: rows that scroll sideways, one per section, each only
/// when it has something in it. The plus button adds a song from Yalla
/// Studio.
class SongsScreen extends StatefulWidget {
  final ValueChanged<Song> onSong, onFavorite;
  final Set<String> favorites;

  /// The ids of the songs played lately, the latest first.
  final List<String> recent;
  const SongsScreen({
    super.key,
    required this.onSong,
    required this.onFavorite,
    required this.favorites,
    this.recent = const [],
  });
  @override
  State<SongsScreen> createState() => _SongsScreenState();
}

/// The size of a song in a row: its square picture, and the row's height
/// with the title and artist under it.
const _tile = 110.0, _songRow = 150.0;

/// The size of a genre or level, and of an artist's round picture.
const _groupWidth = 124.0, _groupRow = 60.0, _artist = 72.0, _artistRow = 98.0;

/// How each way into the Studio is offered: icon, name, what it takes.
const _ways = {
  StudioStart.record: (
    Icons.mic_rounded,
    'سجّل الآن',
    'اعزف بالميكروفون ويحوّلها الاستوديو إلى تاب',
  ),
  StudioStart.audio: (
    Icons.audio_file_outlined,
    'ارفع ملفاً صوتياً',
    'MP3 أو WAV أو M4A …',
  ),
  StudioStart.gp: (
    Icons.library_music_outlined,
    'افتح ملف Guitar Pro',
    'ملف ‎.gp',
  ),
  StudioStart.json: (
    Icons.data_object_rounded,
    'افتح ملف أغنية Yalla',
    'ملف ‎.json محفوظ من الاستوديو',
  ),
  StudioStart.youtube: (
    Icons.smart_display_outlined,
    'رابط يوتيوب',
    'حوّل أغنية من يوتيوب إلى تاب',
  ),
  StudioStart.instagram: (
    Icons.photo_camera_outlined,
    'رابط إنستغرام',
    'حوّل مقطع ريلز من إنستغرام إلى تاب',
  ),
  StudioStart.score: (
    Icons.description_outlined,
    'نوتة موسيقية',
    'MusicXML أو PDF',
  ),
};

class _SongsScreenState extends State<SongsScreen> {
  @override
  Widget build(BuildContext context) => ValueListenableBuilder(
    valueListenable: MySongs.changes,
    builder: (context, _, _) => _page(
      Library.of(
        songs: songs,
        mine: MySongs.all(),
        recent: widget.recent,
        favorites: widget.favorites,
      ),
    ),
  );

  Widget _page(Library library) => Align(
    alignment: Alignment.topCenter,
    child: ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 1280),
      child: ListView(
        key: const PageStorageKey('songs'),
        padding: const EdgeInsets.only(top: 8, bottom: 24),
        children: [
          _header(library),
          if (library.recent.isNotEmpty)
            _songs('recent', 'لعبت مؤخراً', library.recent),
          if (library.favorites.isNotEmpty)
            _songs('favorites', 'مفضلاتك', library.favorites),
          if (library.mine.isNotEmpty)
            _songs('mine', MySongs.category, library.mine),
          if (library.all.isNotEmpty) _songs('all', 'كل الأغاني', library.all),
          if (library.genres.isNotEmpty)
            _groups('genres', 'الأنماط الموسيقية', library.genres),
          if (library.levels.isNotEmpty)
            _groups('levels', 'مستويات الصعوبة', library.levels),
          if (library.artists.isNotEmpty)
            _groups('artists', 'الفنانون', library.artists),
        ],
      ),
    ),
  );

  Widget _header(Library library) => Padding(
    padding: const EdgeInsetsDirectional.fromSTEB(16, 0, 8, 4),
    child: Row(
      children: [
        Expanded(
          child: Text('الأغاني', style: Theme.of(context).textTheme.titleLarge),
        ),
        IconButton.filled(
          key: const ValueKey('add-song'),
          tooltip: 'أضف أغنية',
          onPressed: _addSong,
          icon: const Icon(Icons.add),
        ),
        IconButton(
          key: const ValueKey('song-search'),
          tooltip: 'البحث',
          onPressed: () => _search(library.all),
          icon: const Icon(Icons.search),
        ),
        IconButton(
          tooltip: 'الإعدادات',
          onPressed: () => showPreviewInfo(
            context,
            title: 'الإعدادات',
            message:
                'العرض باللغة العربية، مع ضبط قياسي للغيتار. مزيد من الإعدادات قريباً.',
          ),
          icon: const Icon(Icons.settings_outlined),
        ),
      ],
    ),
  );

  // ------------------------------------------------------------ sections

  /// A section: its heading, which opens the whole list, over one row
  /// that scrolls sideways, from the right as the app reads.
  Widget _section(
    String id,
    String title, {
    required VoidCallback onAll,
    required double height,
    required int count,
    required IndexedWidgetBuilder item,
  }) => Padding(
    key: ValueKey('section-$id'),
    padding: const EdgeInsets.only(top: 6),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        InkWell(
          key: ValueKey('section-$id-all'),
          onTap: onAll,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 6),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 16,
                      height: 1.3,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                const Text(
                  'عرض الكل',
                  style: TextStyle(
                    fontSize: 12,
                    height: 1.3,
                    color: AppTheme.gold,
                  ),
                ),
                const Icon(Icons.chevron_left, size: 18, color: AppTheme.gold),
              ],
            ),
          ),
        ),
        SizedBox(
          height: height,
          child: ListView.separated(
            key: ValueKey('row-$id'),
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            itemCount: count,
            separatorBuilder: (_, _) => const SizedBox(width: 10),
            itemBuilder: item,
          ),
        ),
      ],
    ),
  );

  Widget _songs(String id, String title, List<Song> entries) => _section(
    id,
    title,
    onAll: () => _collection(title, entries),
    height: _songRow,
    count: entries.length,
    item: (context, i) => _songTile(id, entries[i]),
  );

  Widget _groups(String id, String title, List<SongGroup> groups) => _section(
    id,
    title,
    onAll: () => _groupList(id, title, groups),
    height: id == 'artists' ? _artistRow : _groupRow,
    count: groups.length,
    item: (context, i) =>
        id == 'artists' ? _artistTile(groups[i]) : _groupTile(id, groups[i]),
  );

  // --------------------------------------------------------------- tiles

  Widget _songTile(String section, Song song) {
    final mine = song.source != null;
    final favorite = widget.favorites.contains(song.id);
    return SizedBox(
      width: _tile,
      child: InkWell(
        key: ValueKey(
          section == 'all' ? 'song-${song.id}' : '$section-${song.id}',
        ),
        onTap: () => widget.onSong(song),
        onLongPress: mine ? () => _remove(song) : null,
        borderRadius: BorderRadius.circular(8),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox.square(
              dimension: _tile,
              child: ClipRRect(
                borderRadius: BorderRadius.circular(8),
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    DesignImage(song.image),
                    if (song.isPremium)
                      PositionedDirectional(
                        top: 0,
                        start: 0,
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 6,
                            vertical: 1,
                          ),
                          decoration: const BoxDecoration(
                            color: AppTheme.gold,
                            borderRadius: BorderRadiusDirectional.only(
                              bottomEnd: Radius.circular(8),
                            ),
                          ),
                          child: const Text(
                            'مميز+',
                            style: TextStyle(
                              color: Color(0xFF241A00),
                              fontSize: 10,
                              height: 1.4,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ),
                    if (mine && section == 'mine')
                      PositionedDirectional(
                        top: 4,
                        end: 4,
                        child: _tileButton(
                          key: ValueKey('remove-${song.id}'),
                          tooltip: 'حذف من هذا الجهاز',
                          icon: Icons.delete_outline,
                          onTap: () => _remove(song),
                        ),
                      ),
                    PositionedDirectional(
                      bottom: 4,
                      end: 4,
                      child: _tileButton(
                        key: ValueKey('favorite-$section-${song.id}'),
                        tooltip: 'إضافة أو إزالة من المفضلة',
                        icon: favorite ? Icons.favorite : Icons.favorite_border,
                        color: favorite ? AppTheme.gold : Colors.white,
                        onTap: () => widget.onFavorite(song),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 5),
            Text(
              song.title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontSize: 13,
                height: 1.3,
                fontWeight: FontWeight.w600,
              ),
            ),
            Text(
              _byline(song),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontSize: 11,
                height: 1.3,
                color: AppTheme.cream,
              ),
            ),
          ],
        ),
      ),
    );
  }

  static Widget _tileButton({
    required Key key,
    required String tooltip,
    required IconData icon,
    required VoidCallback onTap,
    Color color = Colors.white,
  }) => Tooltip(
    message: tooltip,
    child: Material(
      color: Colors.black54,
      shape: const CircleBorder(),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        key: key,
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(5),
          child: Icon(icon, size: 16, color: color),
        ),
      ),
    ),
  );

  /// The artist, or for a song without one its genre.
  static String _byline(Song song) =>
      song.artist.isNotEmpty ? song.artist : song.category;

  /// Muted colours for the genres and levels, which have no pictures.
  static const _tints = [
    Color(0xFF4A3B1C),
    Color(0xFF2E4038),
    Color(0xFF4A2D2A),
    Color(0xFF2D3550),
    Color(0xFF41304A),
    Color(0xFF3C4224),
  ];

  static Color _tint(String name) =>
      _tints[name.runes.fold(0, (a, b) => a + b) % _tints.length];

  Widget _groupTile(String section, SongGroup group) {
    final level = section == 'levels' ? levelOrder.indexOf(group.name) : -1;
    return SizedBox(
      width: _groupWidth,
      child: Material(
        color: _tint(group.name),
        borderRadius: BorderRadius.circular(10),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          key: ValueKey('$section-${group.name}'),
          onTap: () => _collection(group.name, group.songs),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        group.name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 14,
                          height: 1.3,
                          fontWeight: FontWeight.w700,
                          color: Colors.white,
                        ),
                      ),
                      Text(
                        songCount(group.songs.length),
                        maxLines: 1,
                        style: const TextStyle(
                          fontSize: 11,
                          height: 1.3,
                          color: AppTheme.cream,
                        ),
                      ),
                    ],
                  ),
                ),
                if (level >= 0) _levelBars(level),
              ],
            ),
          ),
        ),
      ),
    );
  }

  /// One to three rising bars for a level.
  static Widget _levelBars(int level) => Row(
    crossAxisAlignment: CrossAxisAlignment.end,
    textDirection: TextDirection.ltr,
    children: [
      for (var i = 0; i < 3; i++)
        Container(
          width: 4,
          height: 8.0 + 5 * i,
          margin: const EdgeInsets.only(left: 2),
          decoration: BoxDecoration(
            color: i <= level ? AppTheme.gold : Colors.white24,
            borderRadius: BorderRadius.circular(2),
          ),
        ),
    ],
  );

  Widget _artistTile(SongGroup group) => SizedBox(
    width: _artist + 8,
    child: InkWell(
      key: ValueKey('artists-${group.name}'),
      onTap: () => _collection(group.name, group.songs),
      borderRadius: BorderRadius.circular(12),
      child: Column(
        children: [
          SizedBox.square(
            dimension: _artist,
            child: ClipOval(child: DesignImage(group.songs.first.image)),
          ),
          const SizedBox(height: 5),
          Text(
            group.name,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 12, height: 1.3),
          ),
        ],
      ),
    ),
  );

  // --------------------------------------------------------- full lists

  void _collection(String title, List<Song> entries) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: .72,
        maxChildSize: .9,
        minChildSize: .4,
        builder: (context, controller) => StatefulBuilder(
          builder: (context, refresh) => ListView(
            controller: controller,
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 32),
            children: [
              Text(title, style: Theme.of(context).textTheme.titleLarge),
              const SizedBox(height: 8),
              for (final song in entries)
                ListTile(
                  key: ValueKey('collection-${song.id}'),
                  contentPadding: const EdgeInsets.symmetric(horizontal: 4),
                  leading: SizedBox.square(
                    dimension: 48,
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(6),
                      child: DesignImage(song.image),
                    ),
                  ),
                  title: Text(
                    song.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                  subtitle: Text(
                    _byline(song),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                  trailing: IconButton(
                    tooltip: 'إضافة أو إزالة من المفضلة',
                    icon: Icon(
                      widget.favorites.contains(song.id)
                          ? Icons.favorite
                          : Icons.favorite_border,
                      color: AppTheme.gold,
                    ),
                    onPressed: () {
                      widget.onFavorite(song);
                      refresh(() {});
                    },
                  ),
                  onTap: () {
                    Navigator.pop(context);
                    widget.onSong(song);
                  },
                ),
            ],
          ),
        ),
      ),
    );
  }

  /// Every genre, level or artist, each opening its songs.
  void _groupList(String section, String title, List<SongGroup> groups) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: .6,
        maxChildSize: .9,
        minChildSize: .3,
        builder: (context, controller) => ListView(
          controller: controller,
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 32),
          children: [
            Text(title, style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 8),
            for (final group in groups)
              ListTile(
                key: ValueKey('group-$section-${group.name}'),
                contentPadding: const EdgeInsets.symmetric(horizontal: 4),
                leading: section == 'artists'
                    ? SizedBox.square(
                        dimension: 44,
                        child: ClipOval(
                          child: DesignImage(group.songs.first.image),
                        ),
                      )
                    : CircleAvatar(
                        backgroundColor: _tint(group.name),
                        child: const Icon(
                          Icons.queue_music_rounded,
                          color: AppTheme.cream,
                        ),
                      ),
                title: Text(group.name),
                subtitle: Text(songCount(group.songs.length)),
                trailing: const Icon(Icons.chevron_left),
                onTap: () {
                  Navigator.pop(context);
                  _collection(group.name, group.songs);
                },
              ),
          ],
        ),
      ),
    );
  }

  void _search(List<Song> all) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) {
        var query = '';
        return StatefulBuilder(
          builder: (context, refresh) {
            final results = all
                .where(
                  (s) => '${s.title} ${s.artist}'.toLowerCase().contains(
                    query.toLowerCase(),
                  ),
                )
                .toList();
            return SafeArea(
              child: Padding(
                padding: EdgeInsets.fromLTRB(
                  20,
                  0,
                  20,
                  MediaQuery.viewInsetsOf(context).bottom + 16,
                ),
                child: SizedBox(
                  height: MediaQuery.sizeOf(context).height * .65,
                  child: Column(
                    children: [
                      TextField(
                        autofocus: true,
                        decoration: const InputDecoration(
                          hintText: 'ابحث عن أغنية أو فنان',
                          prefixIcon: Icon(Icons.search),
                        ),
                        onChanged: (value) => refresh(() => query = value),
                      ),
                      const SizedBox(height: 16),
                      Expanded(
                        child: results.isEmpty
                            ? const Center(child: Text('لا توجد نتائج'))
                            : ListView(
                                children: [
                                  for (final song in results)
                                    ListTile(
                                      key: ValueKey('search-${song.id}'),
                                      title: Text(song.title),
                                      subtitle: Text(
                                        _byline(song),
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                      trailing: const Icon(
                                        Icons.play_circle_outline,
                                        color: AppTheme.gold,
                                      ),
                                      onTap: () {
                                        Navigator.pop(context);
                                        widget.onSong(song);
                                      },
                                    ),
                                ],
                              ),
                      ),
                    ],
                  ),
                ),
              ),
            );
          },
        );
      },
    );
  }

  // ------------------------------------------------------------ add a song

  /// The ways to add a song, each opening Yalla Studio at its step; those
  /// the Studio cannot do yet are shown greyed out as coming soon.
  void _addSong() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
          child: Column(
            key: const ValueKey('add-song-sheet'),
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('أضف أغنية', style: Theme.of(context).textTheme.titleLarge),
              const Padding(
                padding: EdgeInsets.only(top: 2, bottom: 8),
                child: Text(
                  'يحوّلها استوديو يلا إلى تاب، ثم تجدها هنا في «أغانيّ».',
                  style: TextStyle(fontSize: 13, color: AppTheme.cream),
                ),
              ),
              for (final MapEntry(key: way, value: (icon, name, hint))
                  in _ways.entries)
                ListTile(
                  key: ValueKey('add-${way.name}'),
                  enabled: way.available,
                  contentPadding: const EdgeInsets.symmetric(horizontal: 4),
                  leading: CircleAvatar(
                    backgroundColor: way.available
                        ? AppTheme.gold.withValues(alpha: .15)
                        : AppTheme.card,
                    child: Icon(
                      icon,
                      color: way.available ? AppTheme.gold : Colors.white38,
                    ),
                  ),
                  title: Text(name),
                  subtitle: Text(hint),
                  trailing: way.available
                      ? const Icon(Icons.chevron_left)
                      : Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 2,
                          ),
                          decoration: BoxDecoration(
                            border: Border.all(color: AppTheme.border),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: const Text(
                            'قريباً',
                            style: TextStyle(fontSize: 11),
                          ),
                        ),
                  onTap: () {
                    Navigator.pop(context);
                    StudioLink.start(way);
                  },
                ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _remove(Song song) async {
    final remove = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('حذف الأغنية؟'),
        content: Text(
          '«${song.title}» ستُحذف من هذا الجهاز. يمكنك إضافتها مجدداً من الاستوديو.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('إلغاء'),
          ),
          TextButton(
            key: const ValueKey('remove-song-confirm'),
            onPressed: () => Navigator.pop(context, true),
            child: const Text('حذف'),
          ),
        ],
      ),
    );
    if (remove ?? false) MySongs.remove(song.id);
  }
}
