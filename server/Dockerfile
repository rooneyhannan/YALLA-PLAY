# Yalla Studio's YouTube helper, see server.py. yt-dlp is installed fresh
# with every build: YouTube changes often, and only a recent yt-dlp keeps up.
FROM python:3.12-slim
RUN pip install --no-cache-dir -U yt-dlp
WORKDIR /app
COPY server.py .
ENV PYTHONUNBUFFERED=1
EXPOSE 8080
CMD ["python", "server.py"]
