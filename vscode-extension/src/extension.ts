/**
 * Zan Speaker — VS Code Extension
 *
 * Adds audio recording and transcription to Copilot Chat via:
 *   1. Chat Participant @transcriber — record/file commands within chat
 *   2. Command Palette — "Gravar Áudio" / "Transcrever Arquivo"
 *   3. Status Bar button — quick microphone access
 *
 * Requires zan-speaker MCP server running on http://127.0.0.1:3000
 */

import * as vscode from "vscode";
import { registerChatParticipant } from "./chatParticipant";
import { startRecording, cleanupRecording } from "./recorder";
import { transcribeAudio, isServerRunning } from "./transcriber";

let statusBarItem: vscode.StatusBarItem;

export function activate(context: vscode.ExtensionContext) {
  console.log("[zan-speaker] Extension activated");

  // --- Status Bar Button ---
  statusBarItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100,
  );
  statusBarItem.command = "zan-speaker.recordAudio";
  statusBarItem.text = "$(mic) Gravar Áudio";
  statusBarItem.tooltip =
    "Gravar áudio do microfone e transcrever (Zan Speaker)";
  statusBarItem.backgroundColor = undefined;
  statusBarItem.show();
  context.subscriptions.push(statusBarItem);

  // Update status bar color based on server availability
  updateStatusBar();

  // --- Chat Participant ---
  const chatDisposable = registerChatParticipant(context);
  context.subscriptions.push(chatDisposable);

  // --- Command: Record Audio ---
  const recordCommand = vscode.commands.registerCommand(
    "zan-speaker.recordAudio",
    async () => {
      await recordAudioFlow();
    },
  );
  context.subscriptions.push(recordCommand);

  // --- Command: Record and Send to Chat ---
  const recordSendCommand = vscode.commands.registerCommand(
    "zan-speaker.recordAndSendToChat",
    async () => {
      await recordAndSendToChat();
    },
  );
  context.subscriptions.push(recordSendCommand);

  // --- Command: Transcribe File ---
  const transcribeFileCommand = vscode.commands.registerCommand(
    "zan-speaker.transcribeFile",
    async () => {
      const files = await vscode.window.showOpenDialog({
        canSelectMany: false,
        filters: { "Arquivos de áudio": ["wav", "mp3", "flac", "ogg", "m4a"] },
        title: "Selecionar arquivo de áudio para transcrever",
      });
      if (files && files.length > 0) {
        await transcribeFileFlow(files[0].fsPath);
      }
    },
  );
  context.subscriptions.push(transcribeFileCommand);
}

export function deactivate() {
  console.log("[zan-speaker] Extension deactivated");
}

/**
 * Update status bar icon color based on server status.
 */
async function updateStatusBar(): Promise<void> {
  const running = await isServerRunning();
  if (running) {
    statusBarItem.text = "$(mic) Gravar Áudio";
    statusBarItem.tooltip = "Gravar áudio (zan-speaker online)";
    statusBarItem.backgroundColor = undefined;
  } else {
    statusBarItem.text = "$(warning) Zan Speaker Offline";
    statusBarItem.tooltip =
      "Servidor zan-speaker não está rodando. Inicie com 'npm run dev'.";
    statusBarItem.backgroundColor = new vscode.ThemeColor(
      "statusBarItem.warningBackground",
    );
  }

  // Re-check every 30 seconds
  setTimeout(updateStatusBar, 30_000);
}

/**
 * Full audio recording flow:
 * 1. Check server
 * 2. Start recording with UI feedback
 * 3. Transcribe
 * 4. Show result in editor or notification
 */
async function recordAudioFlow(): Promise<void> {
  // Check server
  const running = await isServerRunning();
  if (!running) {
    const startServer = await vscode.window.showErrorMessage(
      "Servidor zan-speaker não está rodando. Deseja iniciar agora?",
      "Iniciar Servidor",
      "Cancelar",
    );
    if (startServer === "Iniciar Servidor") {
      const terminal = vscode.window.createTerminal("Zan Speaker");
      terminal.show();
      terminal.sendText("cd ~/Projects/zan.ia/zan-speaker && npm run dev");
      vscode.window.showInformationMessage(
        "Aguardando servidor iniciar... Tente gravar novamente em alguns segundos.",
      );
    }
    return;
  }

  // Start recording
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: "🎙️ Gravando áudio...",
      cancellable: true,
    },
    async (progress, token) => {
      return new Promise<void>(async (resolve) => {
        try {
          const recording = startRecording((status) => {
            progress.report({ message: status });
          });

          // Show stop button
          const stopAction = await vscode.window.showInformationMessage(
            "🎙️ Gravando... Clique para parar e transcrever.",
            { modal: false },
            "⏹️ Parar e Transcrever",
          );

          if (stopAction !== "⏹️ Parar e Transcrever") {
            // User dismissed notification — still stop recording
            await new Promise((r) => setTimeout(r, 500));
          }

          if (token.isCancellationRequested) {
            recording.process.kill("SIGKILL");
            resolve();
            return;
          }

          // Stop recording
          progress.report({ message: "Parando gravação..." });
          const result = await recording.stop();

          // Transcribe
          progress.report({ message: "Transcrevendo com Whisper..." });
          const text = await transcribeAudio(
            result.filePath,
            {
              onProgress: (msg) => progress.report({ message: msg }),
            },
            token,
          );

          // Clean up
          cleanupRecording(result.filePath);

          // Show result
          if (token.isCancellationRequested) {
            resolve();
            return;
          }

          const action = await vscode.window.showInformationMessage(
            `✅ Transcrição concluída! (${result.duration.toFixed(1)}s)`,
            { modal: false },
            "📋 Copiar para Área de Transferência",
            "📝 Inserir no Editor",
            "💬 Enviar para o Chat",
          );

          if (action === "📋 Copiar para Área de Transferência") {
            await vscode.env.clipboard.writeText(text);
            vscode.window.showInformationMessage("Texto copiado!");
          } else if (action === "📝 Inserir no Editor") {
            const editor = vscode.window.activeTextEditor;
            if (editor) {
              editor.edit((editBuilder) => {
                editBuilder.insert(editor.selection.active, text);
              });
            }
          } else if (action === "💬 Enviar para o Chat") {
            // Open Copilot Chat and insert transcribed text
            await vscode.commands.executeCommand("workbench.action.chat.open", {
              query: text,
              isPartialQuery: false,
            });
          }

          resolve();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          vscode.window.showErrorMessage(`Erro na gravação: ${msg}`);
          resolve();
        }
      });
    },
  );
}

/**
 * Record audio and directly send to Copilot Chat.
 */
async function recordAndSendToChat(): Promise<void> {
  const running = await isServerRunning();
  if (!running) {
    vscode.window.showErrorMessage(
      "Servidor zan-speaker não está rodando. Inicie com: npm run dev",
    );
    return;
  }

  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: "🎙️ Gravando para o Chat...",
      cancellable: true,
    },
    async (progress, token) => {
      const recording = startRecording((status) => {
        progress.report({ message: status });
      });

      // Auto-stop after a brief pause... or wait for user action
      const stopAction = await vscode.window.showInformationMessage(
        "🎙️ Gravando... Clique para parar e enviar ao Chat.",
        { modal: false },
        "⏹️ Parar e Enviar",
      );

      if (stopAction !== "⏹️ Parar e Enviar") {
        await new Promise((r) => setTimeout(r, 500));
      }

      if (token.isCancellationRequested) {
        recording.process.kill("SIGKILL");
        return;
      }

      try {
        const result = await recording.stop();
        progress.report({ message: "Transcrevendo..." });

        const text = await transcribeAudio(
          result.filePath,
          { onProgress: (msg) => progress.report({ message: msg }) },
          token,
        );
        cleanupRecording(result.filePath);

        // Send to chat
        await vscode.commands.executeCommand("workbench.action.chat.open", {
          query: text,
          isPartialQuery: false,
        });

        vscode.window.showInformationMessage(
          `✅ Áudio enviado ao Chat! (${result.duration.toFixed(1)}s)`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        vscode.window.showErrorMessage(`Erro: ${msg}`);
      }
    },
  );
}

/**
 * Transcribe an audio file from disk.
 */
async function transcribeFileFlow(filePath: string): Promise<void> {
  const running = await isServerRunning();
  if (!running) {
    vscode.window.showErrorMessage(
      "Servidor zan-speaker não está rodando. Inicie com: npm run dev",
    );
    return;
  }

  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: "📁 Transcrevendo arquivo...",
      cancellable: true,
    },
    async (progress, token) => {
      try {
        const text = await transcribeAudio(
          filePath,
          {
            onProgress: (msg) => progress.report({ message: msg }),
          },
          token,
        );

        const action = await vscode.window.showInformationMessage(
          "✅ Transcrição concluída!",
          { modal: false },
          "📋 Copiar",
          "💬 Enviar ao Chat",
        );

        if (action === "📋 Copiar") {
          await vscode.env.clipboard.writeText(text);
        } else if (action === "💬 Enviar ao Chat") {
          await vscode.commands.executeCommand("workbench.action.chat.open", {
            query: text,
            isPartialQuery: false,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        vscode.window.showErrorMessage(`Erro: ${msg}`);
      }
    },
  );
}
