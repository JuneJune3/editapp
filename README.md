# The speech model behind EditApp's offline AI

These four files are one model, cut into pieces: [Whisper](https://github.com/openai/whisper) base by OpenAI (MIT License, © 2022 OpenAI), in the ONNX form published by [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0), made smaller and given word timings by `scripts/speech/build.py` on the main branch. The app checks each piece against the SHA-256 in `scripts/speech/pieces.json`.
