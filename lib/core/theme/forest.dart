import 'package:flutter/material.dart';

/// Local to the menu and library. SongLoader opens outside this theme.
abstract final class Forest {
  static const base = Color(0xFF041A14);
  static const bar = Color(0xFF031510);
  static const sheet = Color(0xFF08241C);
  static const surface = Color(0xB80A261E);
  static const raised = Color(0xC7103429);
  static const line = Color(0x1F86C5AE);
  static const paper = Color(0xFFF4EEDB);
  static const muted = Color(0xFF8FAEA3);
  static const gold = Color(0xFFF2CA5A);

  static ThemeData menu(ThemeData parent) => parent.copyWith(
    colorScheme: parent.colorScheme.copyWith(
      primary: paper,
      onPrimary: base,
      surface: sheet,
      onSurface: paper,
      onSurfaceVariant: muted,
      surfaceContainerLow: sheet,
      surfaceContainerHigh: sheet,
    ),
    textTheme: parent.textTheme.apply(bodyColor: paper, displayColor: paper),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: sheet,
      modalBackgroundColor: sheet,
      dragHandleColor: muted,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: parent.filledButtonTheme.style?.copyWith(
        backgroundColor: const WidgetStatePropertyAll(paper),
        foregroundColor: const WidgetStatePropertyAll(base),
      ),
    ),
  );

  static BoxDecoration panel(double radius, {Color color = surface}) =>
      BoxDecoration(
        color: color,
        border: Border.all(color: line),
        borderRadius: BorderRadius.circular(radius),
      );
}
