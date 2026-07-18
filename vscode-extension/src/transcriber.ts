/**
 * HTTP client for the zan-speaker MCP server.
 *
 * Communicates via simple HTTP POST to the /mcp endpoint using
 * MCP Streamable HTTP transport (stateless mode).
 */

import * as vscode from "vscode";

interface TranscriptionResult {
  text: string;
  language?: string;
  duration_seconds?: string;
  chunks?: Array<{ timestamp: [number, number | null]; text: string }>;
}

interface TranscriptionResponse {
  content: Array<{ type: string; text: string }>;
  isError?: boolean;
}

/**
 * Get the zan-speaker server URL from settings.
 */
function getServerUrl(): string {
  const config = vscode.workspace.getConfiguration("zanSpeaker");
  return (config.get<string>("serverUrl") || "http://127.0.0.1:3000").replace(
    /\/$/,
    "",
  );
}

/**
 * Send an MCP initialize request and return the session ID.
 */
async function initializeMcpSession(
  serverUrl: string,
  token: vscode.CancellationToken,
): Promise<string> {
  const initRequest = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "zan-speaker-vscode", version: "1.0.0" },
    },
  };

  const response = await fetch(`${serverUrl}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "mcp-protocol-version": "2025-11-25",
    },
    body: JSON.stringify(initRequest),
    signal: token
      ? AbortSignal.any([token as unknown as AbortSignal])
      : undefined,
  });

  if (!response.ok) {
    throw new Error(
      `Falha ao conectar ao servidor MCP: HTTP ${response.status}`,
    );
  }

  const data = await response.json();

  // Send initialized notification
  const initialized = {
    jsonrpc: "2.0",
    method: "notifications/initialized",
  };

  await fetch(`${serverUrl}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "mcp-protocol-version": "2025-11-25",
      "mcp-session-id": response.headers.get("mcp-session-id") || "",
    },
    body: JSON.stringify(initialized),
  });

  return response.headers.get("mcp-session-id") || "";
}

/**
 * Call the transcribe tool on the zan-speaker MCP server.
 *
 * @param filePath - Path to the audio file to transcribe
 * @param language - Optional language hint
 * @param progress - Optional progress callback
 * @param token - Cancellation token
 * @returns The transcribed text
 */
export async function transcribeAudio(
  filePath: string,
  options?: {
    language?: string;
    onProgress?: (message: string) => void;
  },
  token?: vscode.CancellationToken,
): Promise<string> {
  const serverUrl = getServerUrl();

  // Initialize MCP session
  options?.onProgress?.("Conectando ao servidor zan-speaker...");
  let sessionId: string;
  try {
    sessionId = await initializeMcpSession(serverUrl, token!);
  } catch (err) {
    throw new Error(
      `Servidor zan-speaker não está rodando em ${serverUrl}. Inicie com: npm run dev`,
    );
  }

  // Call transcribe tool
  options?.onProgress?.(
    "Transcrevendo áudio... (isso pode levar alguns minutos)",
  );

  const toolRequest = {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      name: "transcribe",
      arguments: {
        file_path: filePath,
        language: options?.language || undefined,
        return_timestamps: false, // faster, less data
      },
    },
  };

  const response = await fetch(`${serverUrl}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-11-25",
      "mcp-session-id": sessionId,
    },
    body: JSON.stringify(toolRequest),
    signal: token
      ? AbortSignal.any([token as unknown as AbortSignal])
      : undefined,
  });

  if (!response.ok) {
    throw new Error(`Erro na transcrição: HTTP ${response.status}`);
  }

  const data = (await response.json()) as TranscriptionResponse;

  if (data.isError) {
    const errorMsg =
      data.content?.[0]?.text || "Erro desconhecido na transcrição";
    throw new Error(errorMsg);
  }

  // Parse content items into a single text
  const fullText = data.content
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");

  return fullText;
}

/**
 * Check if the zan-speaker server is reachable.
 */
export async function isServerRunning(): Promise<boolean> {
  try {
    const serverUrl = getServerUrl();
    const response = await fetch(`${serverUrl}/health`, {
      method: "GET",
      signal: AbortSignal.timeout(2000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
