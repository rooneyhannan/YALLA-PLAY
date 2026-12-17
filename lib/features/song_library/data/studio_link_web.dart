import 'package:web/web.dart' as web;

/// Goes to [path], relative to the page's base, which is the app's root.
void open(String path) => web.window.location.assign(
  Uri.parse(web.document.baseURI).resolve(path).toString(),
);
