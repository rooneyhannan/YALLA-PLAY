import 'package:flutter/foundation.dart';

import 'studio_link_stub.dart'
    if (dart.library.js_interop) 'studio_link_web.dart'
    as platform;

/// The ways into Yalla Studio that the app offers to add a song. Each opens
/// the Studio at `studio/?start=<name>`, which goes straight to that step;
/// see `startOf` in studio/transcribe.js, which knows the same names.
enum StudioStart {
  record,
  audio,
  gp,
  json,

  /// A YouTube link: the Studio plays the video and fetches its sound.
  youtube,

  /// An Instagram reel's link: the same, for a reel (often someone playing
  /// the guitar alone).
  instagram,

  /// Sheet music, MusicXML or PDF. To come: the Studio reads `start=score`
  /// already and shows that it cannot yet; set [available] once it can.
  score;

  /// Whether the Studio can do this yet. Those that cannot are shown, but
  /// greyed out as coming soon.
  bool get available => this != score;

  /// The Studio's address for this way in, relative to the app's.
  String get path => 'studio/?start=$name';
}

/// Opens Yalla Studio from the app.
class StudioLink {
  /// Opens [path], relative to the app's address. In the browser the Studio
  /// opens in place of the app; its back button and the button after saving
  /// lead back to the song page ([songsTab]).
  @visibleForTesting
  static void Function(String path) open = platform.open;

  static void start(StudioStart way) => open(way.path);

  /// The value of `?tab=` with which the Studio links back to the song page.
  static const songsTab = 'songs';

  /// Whether the app was opened from the Studio to show the song page.
  static bool get backFromStudio => Uri.base.queryParameters['tab'] == songsTab;
}
