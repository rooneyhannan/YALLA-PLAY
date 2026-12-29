# Model for a guitar alone (Yalla Studio)

`sound.onnx` and `sequence.onnx`, the two halves of one network, run in the browser with ONNX Runtime Web (`../../vendor/ort/`, MIT).
The audio never leaves the device.

- **guitar-gaps**: the guitar transcription network of Xavier Riley, Zixun Guo, Drew
  Edwards and Simon Dixon, "GAPS: A Large and Diverse Classical Guitar Dataset and
  Benchmark Transcription Model" (ISMIR 2024, arXiv 2408.08653), published at
  https://huggingface.co/xavriley/midi-transcription-models under the MIT license.
  Its architecture is the piano transcription network of Qiuqiang Kong et al.
- Changed here: exported to ONNX in two parts, the convolutions with the mel filters
  (`sound.onnx`) and the recurrent layers (`sequence.onnx`), so that the first can run in
  small pieces; weights stored as int8, one scale a channel, and unpacked on load. The
  two together answer exactly as the network in one piece.
- `sound.onnx`: `power` [1, frames, 1025], |STFT|² at 16 kHz, 2048 points, Hann, hop 160,
  to `features` [1, frames, 3072]; a frame needs the 8 before and after it.
  `sequence.onnx`: `features` to `onset`, `offset`, `frame` [1, frames, 88] from MIDI 21 on.
