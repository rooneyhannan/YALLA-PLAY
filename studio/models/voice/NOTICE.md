# Models for the singing voice (Yalla Studio)

These ONNX files run in the browser with ONNX Runtime Web (`../../vendor/ort/`, MIT).
The audio never leaves the device.

- `vocals.onnx`: **UVR-MDX-NET-Voc_FT**, from the Ultimate Vocal Remover project
  (MIT; credit to UVR and its developers Anjok07 and aufr33; MDX-Net architecture by
  kuielab, Woosung Choi, Minseok Kim et al., MIT). Weights stored as float16 and
  turned back into float32 on load; otherwise unchanged.
- `rmvpe.onnx.0` + `rmvpe.onnx.1` (one file cut in two, joined on load): **RMVPE**
  pitch model as used by ROSVOT (weights from the ROSVOT/SoulX-Singer-Preprocess
  release, Apache-2.0). Weights stored per channel as int8.
- `mel.onnx`, `rwbd.onnx`, `rosvot.onnx`, `pitch.onnx`: **ROSVOT** (Ruiqi Li et al.,
  MIT, see `LICENSE-ROSVOT.txt`): its mel spectrum, word boundaries, note
  boundaries and note pitches, exported in four pieces. Weights stored as float16.

How they were exported and checked against the original Python code is
described in `studio/README.md` (section "Gesang").
