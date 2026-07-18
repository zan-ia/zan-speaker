/**
 * Transformers.js ASR (Automatic Speech Recognition) wrapper.
 *
 * Uses Whisper models via the Hugging Face Transformers.js library
 * to transcribe audio to text. Optimized for Portuguese (PT-BR).
 *
 * Model: Xenova/whisper-small (multilingual, ~244M params)
 *   - Good Portuguese support
 *   - Fits comfortably in 6GB VRAM (RTX 3050)
 *   - Can use CUDA via onnxruntime-node if available
 */

import {
  pipeline,
  env,
  type AutomaticSpeechRecognitionPipeline,
} from "@huggingface/transformers";
import type {
  TranscribeOptions,
  TranscribeResult,
  DetectLanguageResult,
} from "./types.js";

// --- Configuration ---

// Allow remote models from Hugging Face Hub
env.allowLocalModels = false;
env.allowRemoteModels = true;

const DEFAULT_MODEL = process.env.WHISPER_MODEL || "Xenova/whisper-small";
const DEFAULT_LANGUAGE = process.env.WHISPER_LANGUAGE || "portuguese";

// --- Singleton pipeline ---

let transcriberPromise: Promise<AutomaticSpeechRecognitionPipeline> | null =
  null;

/**
 * Get or create the ASR pipeline singleton.
 * The model is loaded lazily on first call and reused for subsequent calls.
 *
 * @param model - Optional model ID override
 * @returns The ASR pipeline instance
 */
async function getTranscriber(
  model?: string,
): Promise<AutomaticSpeechRecognitionPipeline> {
  if (!transcriberPromise) {
    const modelId = model || DEFAULT_MODEL;
    console.error(`[zan-speaker] Loading ASR model: ${modelId}`);
    console.error(
      "[zan-speaker] First call will download the model — this may take a while...",
    );
    transcriberPromise = pipeline("automatic-speech-recognition", modelId);
  }
  return transcriberPromise;
}

/**
 * Transcribe audio to text using Whisper, streaming chunks via callback.
 *
 * @param audio - Float32Array of audio samples (16 kHz, mono) or a URL string
 * @param options - Transcription options
 * @param onChunk - Optional callback invoked with each transcribed chunk as it becomes available
 * @returns Transcription result with full text, chunks, and metadata
 */
export async function transcribe(
  audio: Float32Array | string,
  options: TranscribeOptions = {},
  onChunk?: (chunk: string, index: number, total: number) => void,
): Promise<TranscribeResult> {
  const transcriber = await getTranscriber();

  const language = options.language || DEFAULT_LANGUAGE;
  const returnTimestamps = options.returnTimestamps ?? true;
  const chunkLengthS = options.chunkLengthS ?? 30;
  const strideLengthS = options.strideLengthS ?? 5;

  const startTime = performance.now();

  const output = await transcriber(audio, {
    language,
    task: "transcribe",
    return_timestamps: returnTimestamps,
    chunk_length_s: chunkLengthS,
    stride_length_s: strideLengthS,
  });

  const endTime = performance.now();
  const duration = (endTime - startTime) / 1000;

  // Pipeline can return a single result or an array; we pass single audio so expect single
  const result = Array.isArray(output) ? output[0] : output;

  // Stream chunks via callback if provided
  if (onChunk && result.chunks && result.chunks.length > 0) {
    const total = result.chunks.length;
    for (let i = 0; i < total; i++) {
      onChunk(result.chunks[i].text, i + 1, total);
    }
  }

  return {
    text: result.text,
    chunks: result.chunks,
    language,
    duration,
  };
}

/**
 * Detect the language of an audio file by running Whisper with auto-detection.
 *
 * When no language is specified, Whisper automatically detects the language
 * from the audio. This function returns the transcription preview and
 * indicates that the language was auto-detected.
 *
 * @param audio - Float32Array of audio samples (16 kHz, mono) or a URL string
 * @returns Detection result with transcription preview
 */
export async function detectLanguage(
  audio: Float32Array | string,
): Promise<DetectLanguageResult> {
  const transcriber = await getTranscriber();

  const startTime = performance.now();

  // Run without specifying a language to trigger Whisper's auto-detection
  const output = await transcriber(audio, {
    task: "transcribe",
    return_timestamps: true,
    chunk_length_s: 30,
    stride_length_s: 5,
  });

  const endTime = performance.now();
  const duration = (endTime - startTime) / 1000;

  const result = Array.isArray(output) ? output[0] : output;

  return {
    language: "auto-detected",
    transcription: result.text,
    duration,
  };
}

/**
 * Preload the model (useful for warm-up before serving requests).
 */
export async function preloadModel(): Promise<void> {
  await getTranscriber();
  console.error("[zan-speaker] Model loaded and ready.");
}
