FROM onerahmet/openai-whisper-asr-webservice:latest

ENV ASR_ENGINE=faster_whisper \
    ASR_MODEL=base \
    ASR_MODEL_PATH=/tmp/whisper \
    ASR_BEAM_SIZE=1 \
    ASR_CPU_THREADS=2 \
    HOME=/tmp \
    HF_HOME=/tmp/huggingface \
    XDG_CACHE_HOME=/tmp/cache

EXPOSE 7860

ENTRYPOINT ["whisper-asr-webservice", "--port", "7860"]
