import 'package:flutter/material.dart';

import '../../../core/theme/forest.dart';
import '../data/studio_link.dart';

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

/// The ways to add a song, each opening Yalla Studio at its step; those
/// the Studio cannot do yet are shown greyed out as coming soon.
  void showAddSong(BuildContext context) {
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
                  style: TextStyle(fontSize: 13, color: Forest.muted),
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
                        ? Forest.paper.withValues(alpha: .15)
                        : Forest.raised,
                    child: Icon(
                      icon,
                      color: way.available ? Forest.paper : Colors.white38,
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
                            border: Border.all(color: Forest.line),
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

