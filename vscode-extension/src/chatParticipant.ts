/**
 * Chat Participant: @transcriber
 *
 * This participant integrates with Copilot Chat, allowing users to:
 *   - Type "@transcriber record" to record from microphone
 *   - Type "@transcriber file <path>" to transcribe a file
 *   - Type "@transcriber <path>" for shorthand file transcription
 *
 * The audio is sent to the zan-speaker MCP server for transcription via Whisper.
 */

import * as vscode from "vscode";
import { startRecording, cleanupRecording } from "./recorder";
import { transcribeAudio, isServerRunning } from "./transcriber";

export function registerChatParticipant(
  context: vscode.ExtensionContext,
): vscode.Disposable {
  const handler: vscode.ChatRequestHandler = async (
    request: vscode.ChatRequest,
    chatContext: vscode.ChatContext,
    stream: vscode.ChatResponseStream,
    token: vscode.CancellationToken,
  ) => {
    const prompt = request.prompt.trim();
    const command = request.command;

    // Determine if this is a "record" command or "file" command
    if (
      command === "record" ||
      prompt === "record" ||
      prompt === "gravar" ||
      prompt === ""
    ) {
      // --- Record from microphone ---
      await handleRecording(stream, token);
    } else if (
      command === "file" ||
      prompt.startsWith("file ") ||
      prompt.startsWith("arquivo ")
    ) {
      // --- Transcribe file ---
      let filePath = prompt;
      if (filePath.startsWith("file ")) filePath = filePath.slice(5).trim();
      else if (filePath.startsWith("arquivo "))
        filePath = filePath.slice(8).trim();
      await handleFileTranscription(filePath, stream, token);
    } else if (prompt) {
      // --- Try as file path ---
      // If prompt looks like a file path, transcribe it
      const fs = await import("node:fs/promises");
      try {
        await fs.access(prompt);
        await handleFileTranscription(prompt, stream, token);
      } catch {
        // Not a file path — explain usage
        stream.markdown(
          `## 🎙️ Zan Speaker — Transcriber\n\n` +
            `**Comandos disponíveis:**\n\n` +
            `- \`@transcriber record\` — Grava áudio do microfone e transcreve\n` +
            `- \`@transcriber file <caminho>\` — Transcreve um arquivo WAV\n` +
            `- \`@transcriber <caminho>\` — Atalho para arquivo\n\n` +
            `**Exemplo:** \`@transcriber /home/user/audio.wav\``,
        );
      }
    }
  };

  const participant = vscode.chat.createChatParticipant(
    "zan-speaker.transcriber",
    handler,
  );

  participant.iconPath = vscode.Uri.joinPath(context.extensionUri, "icon.png");

  return participant;
}

/**
 * Handle the "record" flow: show recording UI, record, transcribe.
 */
async function handleRecording(
  stream: vscode.ChatResponseStream,
  token: vscode.CancellationToken,
): Promise<void> {
  // Check server
  stream.progress("Verificando servidor zan-speaker...");
  const running = await isServerRunning();
  if (!running) {
    stream.markdown(
      "❌ **Servidor zan-speaker não está rodando!**\n\n" +
        "Inicie o servidor primeiro:\n\n" +
        "```bash\ncd /path/to/zan-speaker && npm run dev\n```\n\n" +
        "Depois tente novamente.",
    );
    return;
  }

  // Start recording with status bar feedback
  stream.progress("Gravando... fale algo e pressione Parar");
  const recording = startRecording((status) => {
    stream.progress(status);
  });

  // Show a "Stop" button via a hidden progress notification
  const stopPromise = new Promise<void>((resolve, reject) => {
    vscode.window
      .showInformationMessage(
        "🎙️ Gravando áudio... Clique para parar",
        { modal: false },
        "⏹️ Parar Gravação",
      )
      .then((selection) => {
        if (selection === "⏹️ Parar Gravação") {
          resolve();
        } else if (token.isCancellationRequested) {
          reject(new Error("Gravação cancelada"));
        } else {
          // User dismissed — still resolve for safety
          setTimeout(resolve, 500);
        }
      });
  });

  try {
    await Promise.race([
      stopPromise,
      new Promise((_, reject) =>
        token.onCancellationRequested(() =>
          reject(new Error("Gravação cancelada")),
        ),
      ),
    ]);

    // Stop recording
    stream.progress("Parando gravação e transcrevendo...");
    const result = await recording.stop();

    // Transcribe
    stream.progress("Transcrevendo com Whisper...");
    const text = await transcribeAudio(
      result.filePath,
      {
        onProgress: (msg) => stream.progress(msg),
      },
      token,
    );

    // Clean up temp file
    cleanupRecording(result.filePath);

    // Output result
    stream.markdown(
      `## 🎙️ Transcrição (${result.duration.toFixed(1)}s)\n\n${text}`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    stream.markdown(`❌ **Erro:** ${msg}`);
  }
}

/**
 * Handle the "file" flow: transcribe a given audio file path.
 */
async function handleFileTranscription(
  filePath: string,
  stream: vscode.ChatResponseStream,
  token: vscode.CancellationToken,
): Promise<void> {
  // Check server
  stream.progress("Verificando servidor zan-speaker...");
  const running = await isServerRunning();
  if (!running) {
    stream.markdown(
      "❌ **Servidor zan-speaker não está rodando!**\n\n" +
        "Inicie com: `npm run dev` no diretório do zan-speaker.",
    );
    return;
  }

  // Check file exists
  const fs = await import("node:fs/promises");
  try {
    await fs.access(filePath);
  } catch {
    stream.markdown(`❌ **Arquivo não encontrado:** \`${filePath}\``);
    return;
  }

  // Transcribe
  stream.progress("Transcrevendo arquivo...");
  const text = await transcribeAudio(
    filePath,
    {
      onProgress: (msg) => stream.progress(msg),
    },
    token,
  );

  stream.markdown(`## 📁 Transcrição\n\n${text}`);
}
