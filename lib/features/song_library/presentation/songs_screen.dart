import 'package:flutter/material.dart';

import '../../../core/models/song.dart';
import '../../../core/theme/forest.dart';
import '../../../core/widgets/design_widgets.dart';
import '../data/library_sections.dart';
import '../data/my_songs.dart';
import 'add_song.dart';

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

class _SongsScreenState extends State<SongsScreen> {
  final _search = TextEditingController();
  String _query = '';
  String _filter = 'all';

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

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

  Widget _page(Library library) {
    final groups = {
      for (final g in library.levels) 'levels-${g.name}': g,
      for (final g in library.genres) 'genres-${g.name}': g,
    };
    final selected = _filter == 'favorites'
        ? library.favorites
        : groups[_filter]?.songs ?? library.all;
    final matches = _query.isEmpty
        ? selected
        : selected
              .where(
                (s) => '${s.title} ${s.artist} ${s.category}'
                    .toLowerCase()
                    .contains(_query),
              )
              .toList();
    final browsing = _query.isEmpty && identical(selected, library.all);
    final shelves = [
      _header(),
      const SizedBox(height: 20),
      SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(
          children: [
            _chip('all', 'الكل', identical(selected, library.all)),
            for (final e in groups.entries)
              _chip(e.key, e.value.name, e.key == _filter),
            _chip('favorites', 'المفضلة', _filter == 'favorites'),
          ],
        ),
      ),
      if (browsing) ...[
        if (library.recent.isNotEmpty)
          _shelf('recent', 'تابِع العزف', library.recent),
        if (library.mine.isNotEmpty)
          _shelf('mine', 'أغانيّ المضافة', library.mine),
        if (library.favorites.isNotEmpty)
          _shelf('favorites', 'المفضلة', library.favorites),
      ],
      _heading(
        'all',
        browsing ? 'المكتبة الكاملة' : 'نتائج البحث',
        songCount(matches.length),
        () => _collection('الأغاني', matches),
      ),
    ];
    return Align(
      alignment: Alignment.topCenter,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 652),
        child: ListView(
          key: const PageStorageKey('songs'),
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
          children: [
            ...shelves,
            if (matches.isEmpty)
              Container(
                padding: const EdgeInsets.all(24),
                decoration: Forest.panel(16),
                alignment: Alignment.center,
                child: const Text(
                  'لا توجد نتائج',
                  style: TextStyle(color: Forest.muted, fontSize: 13),
                ),
              ),
            for (var i = 0; i < matches.length; i++)
              _row(matches[i], first: i == 0, last: i == matches.length - 1),
            if (browsing && library.artists.isNotEmpty) ...[
              _heading(
                'artists',
                'الفنانون',
                'عرض الكل',
                () => _groupList('artists', 'الفنانون', library.artists),
              ),
              SizedBox(
                height: 84 + MediaQuery.textScalerOf(context).scale(18),
                child: ListView.separated(
                  key: const ValueKey('row-artists'),
                  scrollDirection: Axis.horizontal,
                  separatorBuilder: (_, _) => const SizedBox(width: 12),
                  itemCount: library.artists.length,
                  itemBuilder: (_, i) => _artistTile(library.artists[i]),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _header() => Row(
    children: [
      Expanded(
        child: TextField(
          key: const ValueKey('song-search'),
          controller: _search,
          textInputAction: TextInputAction.search,
          style: const TextStyle(fontSize: 14, color: Forest.paper),
          decoration: InputDecoration(
            isDense: true,
            filled: true,
            fillColor: Forest.raised,
            contentPadding: const EdgeInsets.symmetric(
              vertical: 11,
              horizontal: 12,
            ),
            hintText: 'ابحث عن أغنية أو فنان...',
            hintStyle: const TextStyle(fontSize: 14, color: Forest.muted),
            prefixIcon: const Icon(Icons.search, size: 19, color: Forest.muted),
            prefixIconConstraints: const BoxConstraints.tightFor(
              width: 40,
              height: 42,
            ),
            suffixIcon: _search.text.isEmpty
                ? null
                : IconButton(
                    tooltip: 'مسح البحث',
                    icon: const Icon(Icons.close, size: 18),
                    onPressed: () => setState(() {
                      _search.clear();
                      _query = '';
                    }),
                  ),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(16)),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(16),
              borderSide: const BorderSide(color: Forest.line),
            ),
          ),
          onChanged: (value) =>
              setState(() => _query = value.trim().toLowerCase()),
        ),
      ),
      const SizedBox(width: 10),
      FilledButton.icon(
        key: const ValueKey('add-song'),
        onPressed: () => showAddSong(context),
        style: FilledButton.styleFrom(
          minimumSize: const Size(48, 42),
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          padding: const EdgeInsets.symmetric(horizontal: 14),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
        ),
        icon: const Icon(Icons.add, size: 17),
        label: const Text(
          'استيراد',
          style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
        ),
      ),
    ],
  );

  Widget _chip(String id, String label, bool active) => Padding(
    padding: const EdgeInsetsDirectional.only(end: 8),
    child: Semantics(
      selected: active,
      button: true,
      child: InkWell(
        key: ValueKey(id),
        onTap: () => setState(() => _filter = id),
        borderRadius: BorderRadius.circular(32),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
          decoration: Forest.panel(
            32,
            color: active ? Forest.paper : Forest.raised,
          ),
          child: Text(
            label,
            style: TextStyle(
              fontSize: 12,
              height: 1.5,
              color: active ? Forest.base : Forest.muted,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
      ),
    ),
  );

  Widget _heading(String id, String title, String hint, VoidCallback showAll) =>
      Padding(
        key: ValueKey('section-$id'),
        padding: const EdgeInsets.only(top: 20, bottom: 8),
        child: InkWell(
          key: ValueKey('section-$id-all'),
          onTap: showAll,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    title,
                    style: const TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
                Text(
                  hint,
                  style: const TextStyle(fontSize: 11, color: Forest.muted),
                ),
              ],
            ),
          ),
        ),
      );

  Widget _shelf(String id, String title, List<Song> entries) {
    final compact = id == 'mine';
    final scaler = MediaQuery.textScalerOf(context);
    return Column(
      children: [
        _heading(
          id,
          title,
          id == 'recent' ? 'آخر التدريبات' : '${entries.length}',
          () => _collection(title, entries),
        ),
        SizedBox(
          height: compact ? 32 + scaler.scale(36) : 116 + scaler.scale(36),
          child: ListView.separated(
            key: ValueKey('row-$id'),
            scrollDirection: Axis.horizontal,
            itemCount: entries.length,
            separatorBuilder: (_, _) => const SizedBox(width: 12),
            itemBuilder: (_, i) {
              final song = entries[i];
              return InkWell(
                key: ValueKey('$id-${song.id}'),
                onTap: () => widget.onSong(song),
                onLongPress: song.source == null ? null : () => _remove(song),
                borderRadius: BorderRadius.circular(16),
                child: Container(
                  width: compact ? 210 : 152,
                  decoration: Forest.panel(16),
                  clipBehavior: Clip.antiAlias,
                  child: compact
                      ? Padding(
                          padding: const EdgeInsetsDirectional.only(start: 8),
                          child: Row(
                            children: [
                              _cover(song),
                              const SizedBox(width: 10),
                              Expanded(child: _labels(song)),
                              IconButton(
                                key: ValueKey('remove-${song.id}'),
                                tooltip: 'حذف من هذا الجهاز',
                                iconSize: 18,
                                color: Forest.muted,
                                onPressed: () => _remove(song),
                                icon: const Icon(Icons.delete_outline),
                              ),
                            ],
                          ),
                        )
                      : Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            SizedBox(
                              height: 96,
                              child: Stack(
                                fit: StackFit.expand,
                                children: [
                                  DesignImage(song.image),
                                  Positioned(
                                    top: 6,
                                    left: 6,
                                    child: DecoratedBox(
                                      decoration: const BoxDecoration(
                                        color: Colors.black54,
                                        shape: BoxShape.circle,
                                      ),
                                      child: _heart(song, id),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            Padding(
                              padding: const EdgeInsets.fromLTRB(10, 8, 10, 6),
                              child: _labels(song),
                            ),
                          ],
                        ),
                ),
              );
            },
          ),
        ),
      ],
    );
  }

  Widget _cover(Song song) => SizedBox.square(
    dimension: 48,
    child: ClipRRect(
      borderRadius: BorderRadius.circular(12),
      child: DesignImage(song.image),
    ),
  );

  Widget _labels(Song song, {bool detailed = false}) {
    final info = [
      _byline(song),
      if (detailed) ...[song.difficulty, if (song.isPremium) 'مميز+'],
    ].where((s) => s.isNotEmpty).join(' • ');
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          song.title,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            fontSize: detailed ? 14 : 12,
            height: 1.5,
            fontWeight: FontWeight.w600,
          ),
        ),
        if (info.isNotEmpty)
          Text(
            info,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 11,
              height: 1.5,
              color: Forest.muted,
            ),
          ),
      ],
    );
  }

  Widget _heart(Song song, String section) {
    final liked = widget.favorites.contains(song.id);
    return IconButton(
      key: ValueKey('favorite-$section-${song.id}'),
      tooltip: 'إضافة أو إزالة من المفضلة',
      visualDensity: section == 'all'
          ? VisualDensity.standard
          : VisualDensity.compact,
      icon: Icon(
        liked ? Icons.favorite : Icons.favorite_border,
        size: 18,
        color: liked || section != 'all' ? Forest.paper : Forest.muted,
      ),
      onPressed: () => widget.onFavorite(song),
    );
  }

  Widget _row(Song song, {required bool first, required bool last}) {
    const edge = BorderSide(color: Forest.line);
    const round = Radius.circular(16);
    return InkWell(
      key: ValueKey('${_query.isEmpty ? "song" : "search"}-${song.id}'),
      onTap: () => widget.onSong(song),
      onLongPress: song.source == null ? null : () => _remove(song),
      child: Container(
        decoration: BoxDecoration(
          color: Forest.surface,
          border: Border(
            top: first
                ? edge
                : const BorderSide(
                    color: Forest.line,
                    width: 0,
                    style: BorderStyle.none,
                  ),
            bottom: edge,
            left: edge,
            right: edge,
          ),
          borderRadius: BorderRadius.vertical(
            top: first ? round : Radius.zero,
            bottom: last ? round : Radius.zero,
          ),
        ),
        padding: const EdgeInsetsDirectional.fromSTEB(12, 12, 4, 12),
        child: Row(
          children: [
            _cover(song),
            const SizedBox(width: 12),
            Expanded(child: _labels(song, detailed: true)),
            _heart(song, 'all'),
          ],
        ),
      ),
    );
  }

  static String _byline(Song song) =>
      song.artist.isNotEmpty ? song.artist : song.category;

  static const _artist = 72.0;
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
                      color: Forest.paper,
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
                        backgroundColor: Forest.raised,
                        child: const Icon(
                          Icons.queue_music_rounded,
                          color: Forest.muted,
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
