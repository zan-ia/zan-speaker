/**
 * Type definitions for zan-speaker MCP server.
 */

export interface TranscribeOptions {
  /** Language code for transcription (e.g., "portuguese", "english", "spanish"). */
  language?: string;
  /** Whether to return timestamps for each chunk. Defaults to true. */
  returnTimestamps?: boolean;
  /** Chunk length in seconds for long audio. Defaults to 30. */
  chunkLengthS?: number;
  /** Stride length in seconds for chunk overlap. Defaults to 5. */
  strideLengthS?: number;
}

export interface TranscribeChunk {
  /** [start_time, end_time] in seconds. end_time may be null for the last chunk. */
  timestamp: [number, number | null];
  /** Transcribed text for this chunk. */
  text: string;
}

export interface TranscribeResult {
  /** Full transcribed text. */
  text: string;
  /** Individual chunks with timestamps (if returnTimestamps is true). */
  chunks?: TranscribeChunk[];
  /** Language used for transcription. */
  language?: string;
  /** Processing duration in seconds. */
  duration?: number;
}

export interface DetectLanguageResult {
  /** Detected or auto-detected language info. */
  language: string;
  /** Transcription preview (first segment). */
  transcription: string;
  /** Processing duration in seconds. */
  duration?: number;
}
