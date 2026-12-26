# Yalla Studio's transcriber on a Hugging Face Space (Docker, hardware "T4 small").
# The Space holds only this file: it takes app.py from the Yalla repository,
# so "Factory rebuild" in the Space's settings brings the latest version.
FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends git curl libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

# PyTorch with CUDA 12.6 (runs with older graphics drivers too), then MuScriptor
# at a fixed version. Without a graphics card it falls back to the CPU: far too slow.
RUN pip install --no-cache-dir torch torchaudio --index-url https://download.pytorch.org/whl/cu126 \
    && pip install --no-cache-dir "muscriptor @ git+https://github.com/muscriptor/muscriptor.git@2d8f3289cd65b743fb2aee9ce78131214a744ca4"

# Spaces run as user 1000; the model is cached in its home.
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user PYTHONUNBUFFERED=1 PORT=7860
WORKDIR /home/user/app

ARG YALLA_BRANCH=main
ADD --chown=user https://raw.githubusercontent.com/rooneyhannan/YALLA-PLAY/${YALLA_BRANCH}/transcriber/app.py app.py

EXPOSE 7860
CMD ["python", "app.py"]
