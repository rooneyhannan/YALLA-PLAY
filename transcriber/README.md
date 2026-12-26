# Yalla Studio transcriber (MuScriptor)

The Studio's exact note recognition: [MuScriptor](https://github.com/muscriptor/muscriptor)
(Kyutai x Mirelo, code MIT) behind the small job API in `app.py`, on a
Hugging Face Space (Docker) with a graphics card, or on a Mac. The Studio sends the sound of a
recording (16 kHz mono PCM) and polls for the notes and MuScriptor's beat
grid; it uses them for „Melodie mit Begleitung“ and „Eine Stimme“ when
„🎯 Genau erkennen“ is ticked. Nothing is kept on the server.

**License:** the MuScriptor weights are CC BY-NC 4.0, *non-commercial use only*.
Should Yalla Guitar ever earn money, ask Kyutai/Mirelo for a license or
swap the model here: the API (`notes`, `grid`) stays the same.

## Running it on a Mac (Apple Silicon)

MuScriptor uses the Mac's graphics chip by itself. Accept the model's license
(step 1 below), then once `uvx hf auth login` with a *Read* token, and:

```bash
uv run --no-project --python 3.12 --with "muscriptor @ https://github.com/muscriptor/muscriptor/archive/2d8f3289cd65b743fb2aee9ce78131214a744ca4.zip" https://raw.githubusercontent.com/rooneyhannan/YALLA-PLAY/main/transcriber/app.py
```

Then open the Studio in Chrome on that Mac with `?transcriber=http://localhost:7860`.
The window prints how long each recording took.

`MUSCRIPTOR_BATCH` (default 8) is how many 5-second pieces run at once. `1` is
several times slower, but carries notes held across two pieces over exactly.

## Setting up the Space

1. On huggingface.co, accept the license on
   https://huggingface.co/MuScriptor/muscriptor-medium (access is granted at once).
2. Settings → Access Tokens → create a token of type *Read*.
3. New Space: name `yalla-muscriptor`, SDK *Docker* (blank), public. Hardware *Nvidia T4 small*
   ($0.40 per hour while awake) with *Sleep time* 5 minutes. On processors alone
   ("CPU upgrade") an 83-second reel was not done after 30 minutes.
4. Space → Settings → Variables and secrets → *New secret* `HF_TOKEN` = the token.
   A second secret `ACCESS_CODE` = a long password of your own: only who types it
   into the Studio can send recordings, since the graphics card costs you money.
5. Space → Files → add the file `Dockerfile` with the content of `transcriber/Dockerfile`.
6. The Space builds and then answers at
   `https://<user>-yalla-muscriptor.hf.space/health`; `"device": "cuda"` there
   means the graphics card is used (`null`: the model is still loading). That address goes into
   `TRANSCRIBER` in `studio/transcribe.js`.

The Space takes `app.py` from `main` of this repository when it is built: after
a change here, *Factory rebuild* in the Space's settings brings it.
`MUSCRIPTOR_MODEL` (a Space variable) picks `small`, `medium` (default) or `large`.

Test without the model: `python3 -m unittest discover -s transcriber` (needs numpy).
