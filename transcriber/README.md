# Yalla Studio transcriber (MuScriptor)

The Studio's exact note recognition: [MuScriptor](https://github.com/muscriptor/muscriptor)
(Kyutai x Mirelo, code MIT) behind the small job API in `app.py`, on a free
Hugging Face Space (Docker, CPU basic). The Studio sends the sound of a
recording (16 kHz mono PCM) and polls for the notes and MuScriptor's beat
grid; it uses them for „Melodie mit Begleitung“ and „Eine Stimme“ when
„🎯 Genau erkennen“ is ticked. Nothing is kept on the server.

**License:** the MuScriptor weights are CC BY-NC 4.0, *non-commercial use only*.
Should Yalla Guitar ever earn money, ask Kyutai/Mirelo for a license or
swap the model here: the API (`notes`, `grid`) stays the same.

## Setting up the Space

1. On huggingface.co, accept the license on
   https://huggingface.co/MuScriptor/muscriptor-medium (access is granted at once).
2. Settings → Access Tokens → create a token of type *Read*.
3. New Space: name `yalla-muscriptor`, SDK *Docker* (blank), hardware *CPU basic (free)*, public.
4. Space → Settings → Variables and secrets → *New secret* `HF_TOKEN` = the token.
5. Space → Files → add the file `Dockerfile` with the content of `transcriber/Dockerfile`.
6. The Space builds (about 10 minutes) and then answers at
   `https://<user>-yalla-muscriptor.hf.space/health`. That address goes into
   `TRANSCRIBER` in `studio/transcribe.js`.

The Space takes `app.py` from `main` of this repository when it is built: after
a change here, *Factory rebuild* in the Space's settings brings it.
`MUSCRIPTOR_MODEL` (a Space variable) picks `small`, `medium` (default) or `large`.

Test without the model: `python3 -m unittest discover -s transcriber` (needs numpy).
