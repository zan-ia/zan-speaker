/**
 * Audio recorder using system tools (arecord / sox / ffmpeg).
 *
 * Linux:   arecord (ALSA) — preinstalled on most distros
 * Fallback: sox or ffmpeg
 *
 * Records mono, 16-bit, 16kHz WAV for optimal Whisper compatibility.
 */

import { execSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as vscode from "vscode";

export interface RecordingResult {
  /** Path to the recorded WAV file */
  filePath: string;
  /** Recording duration in seconds */
  duration: number;
}

/**
 * Detect available recording command on the system.
 * Returns the best available: arecord > sox > ffmpeg.
 */
function detectRecorder(): string {
  const config = vscode.workspace.getConfiguration("zanSpeaker");
  const configured = config.get<string>("recordingCommand") || "arecord";

  // If user configured a specific command, use it
  if (configured !== "arecord") {
    return configured;
  }

  // Auto-detect
  try {
    execSync("which arecord", { stdio: "ignore" });
    return "arecord";
  } catch {
    try {
      execSync("which sox", { stdio: "ignore" });
      return "sox";
    } catch {
      try {
        execSync("which ffmpeg", { stdio: "ignore" });
        return "ffmpeg";
      } catch {
        throw new Error(
          "Nenhum gravador de áudio encontrado. Instale 'arecord' (alsa-utils), 'sox', ou 'ffmpeg'.",
        );
      }
    }
  }
}

/**
 * Build the recording command with appropriate arguments.
 * All produce: mono, 16-bit, 16kHz WAV.
 */
function buildRecordCommand(
  outputPath: string,
  device?: string,
): { command: string; args: string[] } {
  const recorder = detectRecorder();
  const dev = device || "default";

  switch (recorder) {
    case "arecord":
      return {
        command: "arecord",
        args: [
          "-f",
          "S16_LE", // 16-bit signed little-endian
          "-r",
          "16000", // 16 kHz
          "-c",
          "1", // mono
          "-D",
          dev,
          "-t",
          "wav",
          outputPath,
        ],
      };
    case "sox":
      return {
        command: "sox",
        args: [
          "-t",
          "alsa",
          dev,
          "-r",
          "16000",
          "-c",
          "1",
          "-b",
          "16",
          outputPath,
        ],
      };
    case "ffmpeg":
      return {
        command: "ffmpeg",
        args: [
          "-f",
          "alsa",
          "-i",
          dev,
          "-ar",
          "16000",
          "-ac",
          "1",
          "-sample_fmt",
          "s16",
          "-y",
          outputPath,
        ],
      };
    default:
      throw new Error(`Gravador desconhecido: ${recorder}`);
  }
}

/**
 * Start recording audio from the microphone.
 *
 * @param onStatus - Callback for status updates
 * @returns A controller with stop(), and the file path promise
 */
export function startRecording(onStatus?: (status: string) => void): {
  stop: () => Promise<RecordingResult>;
  process: ChildProcess;
} {
  const config = vscode.workspace.getConfiguration("zanSpeaker");
  const device = config.get<string>("recordingDevice") || "default";
  const maxSeconds = config.get<number>("maxRecordingSeconds") || 300;

  const outputPath = join(tmpdir(), `zan-speaker-recording-${Date.now()}.wav`);
  const { command, args } = buildRecordCommand(outputPath, device);
  const startTime = Date.now();

  onStatus?.(`🎙️ Gravando... (${command} ${args.join(" ")})`);

  const proc = spawn(command, args, {
    stdio: ["ignore", "pipe", "pipe"],
  });

  // Auto-stop after max duration
  const timeout = setTimeout(() => {
    try {
      proc.kill("SIGTERM");
    } catch {
      // Already stopped
    }
  }, maxSeconds * 1000);

  // Log stderr for debugging
  if (proc.stderr) {
    proc.stderr.on("data", (data: Buffer) => {
      const msg = data.toString().trim();
      if (msg) {
        console.error(`[zan-speaker recorder] ${msg}`);
      }
    });
  }

  const stop = (): Promise<RecordingResult> => {
    return new Promise((resolve, reject) => {
      clearTimeout(timeout);

      proc.once("exit", (code) => {
        const duration = (Date.now() - startTime) / 1000;

        if (code !== 0 && code !== null && code !== 255) {
          // Clean up partial file
          try {
            unlinkSync(outputPath);
          } catch {
            // ignore
          }
          reject(new Error(`Gravação falhou (exit code: ${code})`));
          return;
        }

        if (!existsSync(outputPath) || duration < 0.5) {
          reject(new Error("Gravação muito curta ou arquivo não encontrado."));
          return;
        }

        onStatus?.(
          `✅ Gravado: ${duration.toFixed(1)}s — ${(duration / 60).toFixed(1)} min`,
        );
        resolve({ filePath: outputPath, duration });
      });

      proc.once("error", (err) => {
        clearTimeout(timeout);
        reject(new Error(`Erro ao iniciar gravação: ${err.message}`));
      });

      // Send SIGTERM for clean stop
      try {
        proc.kill("SIGTERM");
      } catch {
        // Already dead
      }
    });
  };

  return { stop, process: proc };
}

/**
 * Clean up a recording file.
 */
export function cleanupRecording(filePath: string): void {
  try {
    if (existsSync(filePath)) {
      unlinkSync(filePath);
    }
  } catch {
    // Best effort cleanup
  }
}
