# zan-speaker

> MCP server for audio-to-text transcription using Transformers.js (Whisper)

`zan-speaker` is a [Model Context Protocol](https://modelcontextprotocol.io) server that exposes audio transcription tools for AI coding agents. It uses [Transformers.js](https://huggingface.co/docs/transformers.js) with OpenAI's Whisper model to transcribe audio files to text, optimized for Portuguese (PT-BR).

## Features

- **3 MCP tools**: `transcribe`, `transcribe_url`, `detect_language`
- **Whisper ASR**: Multilingual speech recognition via Transformers.js
- **PT-BR optimized**: Defaults to Portuguese, configurable per-request
- **HTTP/SSE transport**: Streamable HTTP transport for remote agent connections
- **GPU support**: Uses ONNX Runtime with CUDA when available (RTX 3050 6GB compatible)
- **Lazy model loading**: Model downloads on first request, then cached

## Quick Start

```bash
# Install dependencies
npm install

# Copy environment config
cp .env.example .env

# Start development server (with hot reload)
npm run dev

# Or build and run
npm run build
npm start
```

The server starts at `http://127.0.0.1:3000/mcp`.

> **Note:** The first transcription request will download the Whisper model (~250MB for `whisper-small`). Subsequent requests use the cached model.

## MCP Tools

### `transcribe`

Transcribe audio from a local file path.

| Parameter           | Type    | Required | Description                                       |
| ------------------- | ------- | -------- | ------------------------------------------------- |
| `file_path`         | string  | ✅       | Absolute path to the audio file (WAV format)      |
| `language`          | string  | ❌       | Language name (e.g., `"portuguese"`, `"english"`) |
| `return_timestamps` | boolean | ❌       | Return timestamps per chunk (default: `true`)     |

### `transcribe_url`

Transcribe audio from a URL.

| Parameter           | Type    | Required | Description                                       |
| ------------------- | ------- | -------- | ------------------------------------------------- |
| `url`               | string  | ✅       | URL to the audio file (WAV format)                |
| `language`          | string  | ❌       | Language name (e.g., `"portuguese"`, `"english"`) |
| `return_timestamps` | boolean | ❌       | Return timestamps per chunk (default: `true`)     |

### `detect_language`

Detect the language of an audio file via auto-detection transcription.

| Parameter   | Type   | Required | Description                     |
| ----------- | ------ | -------- | ------------------------------- |
| `file_path` | string | ❌\*     | Absolute path to the audio file |
| `url`       | string | ❌\*     | URL to the audio file           |

\* Either `file_path` or `url` must be provided.

## Configuration

Environment variables (see `.env.example`):

| Variable           | Default                | Description                        |
| ------------------ | ---------------------- | ---------------------------------- |
| `PORT`             | `3000`                 | Server port                        |
| `HOST`             | `127.0.0.1`            | Server bind address                |
| `WHISPER_MODEL`    | `Xenova/whisper-small` | Hugging Face model ID              |
| `WHISPER_LANGUAGE` | `portuguese`           | Default language for transcription |

### Model Selection

Models compatible with RTX 3050 6GB:

| Model                   | Params | Quality | Speed   | PT-BR Support    |
| ----------------------- | ------ | ------- | ------- | ---------------- |
| `Xenova/whisper-small`  | 244M   | Good    | Medium  | ✅ (recommended) |
| `Xenova/whisper-medium` | 769M   | Better  | Slow    | ✅               |
| `Xenova/whisper-base`   | 74M    | Fair    | Fast    | ✅               |
| `Xenova/whisper-tiny`   | 39M    | Basic   | Fastest | ✅               |

## VS Code Integration

Add to `.vscode/mcp.json`:

```json
{
  "servers": {
    "zan-speaker": {
      "type": "http",
      "url": "http://127.0.0.1:3000/mcp"
    }
  }
}
```

## Audio Format

- **Supported**: WAV (16 kHz recommended, auto-resampled)
- **Preprocessing**: Auto-converts to 32-bit float, 16 kHz, mono
- **Long audio**: Chunked at 30s with 5s overlap for files longer than 30 seconds

For non-WAV formats (MP3, FLAC, etc.), convert to WAV first:

```bash
ffmpeg -i input.mp3 -ar 16000 -ac 1 output.wav
```

## GPU Acceleration (CUDA)

Transformers.js uses ONNX Runtime, which supports CUDA in Node.js via `onnxruntime-node`. To enable GPU:

1. Install CUDA toolkit and cuDNN on your system
2. The runtime auto-detects CUDA if available
3. No code changes needed — the model runs on GPU automatically

## Architecture

```
src/
├── index.ts         # MCP server + Express HTTP transport
├── transcriber.ts   # Transformers.js ASR pipeline (singleton)
├── audio.ts         # Audio loading & preprocessing (wavefile)
└── types.ts         # TypeScript type definitions
```

## Tech Stack

- **MCP SDK**: `@modelcontextprotocol/sdk` (Streamable HTTP transport)
- **ASR**: `@huggingface/transformers` (Transformers.js with Whisper)
- **Audio**: `wavefile` (WAV decoding & preprocessing)
- **Server**: Express.js
- **Validation**: Zod

## License

MIT
