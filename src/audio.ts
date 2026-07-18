/**
 * Audio loading and preprocessing utilities.
 *
 * Whisper requires audio as a Float32Array at 16 kHz, mono, 32-bit float.
 * This module handles loading from file paths and URLs, then converting
 * to the required format using the `wavefile` library.
 */

import { readFileSync } from "node:fs";
import wavefile from "wavefile";

/**
 * Load and preprocess audio from a local file path.
 *
 * @param filePath - Absolute path to a WAV audio file
 * @returns Float32Array of audio samples at 16 kHz, mono
 * @throws if the file cannot be read or is not a valid WAV file
 */
export function loadAudioFromFile(filePath: string): Float32Array {
  const buffer = readFileSync(filePath);
  return preprocessAudio(buffer);
}

/**
 * Load and preprocess audio from a URL.
 *
 * @param url - URL to a WAV audio file
 * @returns Float32Array of audio samples at 16 kHz, mono
 * @throws if the URL cannot be fetched or the audio is not a valid WAV file
 */
export async function loadAudioFromUrl(url: string): Promise<Float32Array> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Failed to fetch audio from URL: ${response.status} ${response.statusText}`,
    );
  }
  const arrayBuffer = await response.arrayBuffer();
  return preprocessAudio(Buffer.from(arrayBuffer));
}

/**
 * Convert a WAV buffer to the format required by Whisper:
 * - 32-bit float
 * - 16 kHz sample rate
 * - Mono (merge channels if stereo)
 *
 * @param buffer - Buffer containing WAV audio data
 * @returns Float32Array of audio samples
 */
function preprocessAudio(buffer: Buffer): Float32Array {
  const wav = new wavefile.WaveFile(buffer);

  // Pipeline expects input as a Float32Array
  wav.toBitDepth("32f");

  // Whisper expects audio with a sampling rate of 16000 Hz
  wav.toSampleRate(16000);

  let audioData = wav.getSamples() as unknown as Float32Array | Float32Array[];

  // Handle multi-channel audio (merge to mono)
  if (Array.isArray(audioData)) {
    if (audioData.length > 1) {
      const SCALING_FACTOR = Math.sqrt(2);

      // Merge channels (into first channel to save memory)
      for (let i = 0; i < audioData[0].length; ++i) {
        audioData[0][i] =
          (SCALING_FACTOR * (audioData[0][i] + audioData[1][i])) / 2;
      }
    }

    // Select first channel (mono)
    audioData = audioData[0];
  }

  return audioData;
}
