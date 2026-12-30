/// How a string is bent: pulled up and held, up and back down, or pulled
/// before it is struck and let down.
enum Bend { up, release, down }

class Note {
  final int s; // string (1-6)
  final int f; // fret
  final int d; // duration

  /// How far the string is pulled up, in semitones: 0 for a plain note,
  /// else a multiple of a quarter tone (.5) up to 4.
  final double b;
  final Bend bend;

  const Note(this.s, this.f, this.d, {this.b = 0, this.bend = Bend.up});

  /// The bend as tabs write it, in whole tones: ¼, ½, ¾, 1, 1½ …
  String get bendText {
    final tones = b ~/ 2;
    return '${tones == 0 ? '' : tones}'
        '${const ['', '¼', '½', '¾'][((b - 2 * tones) * 2).round()]}';
  }
}
