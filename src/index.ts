/**
 * zan-speaker — MCP Server for Audio-to-Text Transcription
 *
 * An MCP (Model Context Protocol) server that exposes audio transcription
 * tools using Transformers.js (Whisper). Designed for use with AI coding
 * agents.
 *
 * Transport: HTTP/SSE (Streamable HTTP)
 * Endpoint:  http://localhost:3000/mcp
 *
 * Tools:
 *   - transcribe:       Transcribe audio from a local file path with chunk streaming
 *   - transcribe_url:   Transcribe audio from a URL with chunk streaming
 *   - detect_language:  Detect language via auto-detection transcription
 *
 * Streaming:
 *   Each transcription chunk is sent as a notifications/progress event over
 *   the SSE stream, allowing real-time feedback in VS Code. The final result
 *   is split into multiple content items (header + one per chunk) to avoid
 *   truncation of large transcriptions.
 */

import { randomUUID } from "node:crypto";
import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import type { ServerNotification } from "@modelcontextprotocol/sdk/types.js";
import * as z from "zod";

import { transcribe, detectLanguage } from "./transcriber.js";
import { loadAudioFromFile, loadAudioFromUrl } from "./audio.js";

// --- Configuration ---

const PORT = parseInt(process.env.PORT || "3000", 10);
const HOST = process.env.HOST || "127.0.0.1";

// --- MCP Server ---

const server = new McpServer({
  name: "zan-speaker",
  version: "1.0.0",
});

// --- Tool: transcribe ---

server.registerTool(
  "transcribe",
  {
    description:
      "Transcribe audio from a local WAV file path to text. " +
      "Uses Whisper for speech recognition, optimized for Portuguese (PT-BR). " +
      "Streams each transcribed chunk as a progress notification. " +
      "Returns full text split into multiple content items to avoid truncation.",
    inputSchema: z.object({
      file_path: z
        .string()
        .describe(
          "Absolute path to the audio file (WAV format, 16kHz recommended)",
        ),
      language: z
        .string()
        .optional()
        .describe(
          'Language for transcription (e.g., "portuguese", "english", "spanish"). ' +
            'Defaults to "portuguese".',
        ),
      return_timestamps: z
        .boolean()
        .optional()
        .describe(
          "Whether to return timestamps for each chunk. Defaults to true.",
        ),
    }),
  },
  async ({ file_path, language, return_timestamps }, extra) => {
    try {
      const audio = loadAudioFromFile(file_path);
      const progressToken = extra._meta?.progressToken as string | undefined;

      // Track chunks for progress streaming
      const streamedChunks: Array<{ index: number; text: string }> = [];

      const result = await transcribe(
        audio,
        {
          language,
          returnTimestamps: return_timestamps,
        },
        // onChunk callback — sends progress notifications via SSE
        async (chunkText, index, total) => {
          streamedChunks.push({ index, text: chunkText });
          if (progressToken !== undefined) {
            try {
              await extra.sendNotification({
                method: "notifications/progress",
                params: {
                  progressToken,
                  progress: index,
                  total,
                  message: chunkText.substring(0, 200), // preview in progress bar
                },
              } as ServerNotification);
            } catch {
              // Progress notification failed — non-fatal, continue transcription
            }
          }
        },
      );

      // Build multi-content response: header + one item per chunk
      const header = `Transcrição completa (${result.language || "auto"}, ${result.duration?.toFixed(2)}s, ${result.chunks?.length || 0} chunks):\n\n`;
      const contentItems: Array<{ type: "text"; text: string }> = [
        { type: "text" as const, text: header },
      ];

      // Append each chunk with timestamp as a separate content item
      if (result.chunks && result.chunks.length > 0) {
        for (const chunk of result.chunks) {
          const ts =
            chunk.timestamp[0] != null
              ? `[${chunk.timestamp[0].toFixed(1)}s`
              : "[?";
          const tsEnd =
            chunk.timestamp[1] != null
              ? `-${chunk.timestamp[1].toFixed(1)}s]`
              : "]";
          contentItems.push({
            type: "text" as const,
            text: `${ts}${tsEnd} ${chunk.text}`,
          });
        }
      } else {
        // No chunks available — return full text in one item
        contentItems.push({ type: "text" as const, text: result.text });
      }

      // Send final progress = 100%
      if (progressToken !== undefined) {
        try {
          await extra.sendNotification({
            method: "notifications/progress",
            params: {
              progressToken,
              progress: streamedChunks.length,
              total: streamedChunks.length,
              message: "Transcription complete.",
            },
          } as ServerNotification);
        } catch {
          // Non-fatal
        }
      }

      return { content: contentItems };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  },
);

// --- Tool: transcribe_url ---

server.registerTool(
  "transcribe_url",
  {
    description:
      "Transcribe audio from a URL to text. " +
      "Fetches the audio file from the given URL and transcribes it using Whisper. " +
      "Streams each transcribed chunk as a progress notification. " +
      "Returns full text split into multiple content items to avoid truncation.",
    inputSchema: z.object({
      url: z.string().url().describe("URL to the audio file (WAV format)"),
      language: z
        .string()
        .optional()
        .describe(
          'Language for transcription (e.g., "portuguese", "english", "spanish"). ' +
            'Defaults to "portuguese".',
        ),
      return_timestamps: z
        .boolean()
        .optional()
        .describe(
          "Whether to return timestamps for each chunk. Defaults to true.",
        ),
    }),
  },
  async ({ url, language, return_timestamps }, extra) => {
    try {
      const audio = await loadAudioFromUrl(url);
      const progressToken = extra._meta?.progressToken as string | undefined;

      const streamedChunks: Array<{ index: number; text: string }> = [];

      const result = await transcribe(
        audio,
        {
          language,
          returnTimestamps: return_timestamps,
        },
        async (chunkText, index, total) => {
          streamedChunks.push({ index, text: chunkText });
          if (progressToken !== undefined) {
            try {
              await extra.sendNotification({
                method: "notifications/progress",
                params: {
                  progressToken,
                  progress: index,
                  total,
                  message: chunkText.substring(0, 200),
                },
              } as ServerNotification);
            } catch {
              // Non-fatal
            }
          }
        },
      );

      const header = `Transcrição completa (${result.language || "auto"}, ${result.duration?.toFixed(2)}s, ${result.chunks?.length || 0} chunks):\n\n`;
      const contentItems: Array<{ type: "text"; text: string }> = [
        { type: "text" as const, text: header },
      ];

      if (result.chunks && result.chunks.length > 0) {
        for (const chunk of result.chunks) {
          const ts =
            chunk.timestamp[0] != null
              ? `[${chunk.timestamp[0].toFixed(1)}s`
              : "[?";
          const tsEnd =
            chunk.timestamp[1] != null
              ? `-${chunk.timestamp[1].toFixed(1)}s]`
              : "]";
          contentItems.push({
            type: "text" as const,
            text: `${ts}${tsEnd} ${chunk.text}`,
          });
        }
      } else {
        contentItems.push({ type: "text" as const, text: result.text });
      }

      if (progressToken !== undefined) {
        try {
          await extra.sendNotification({
            method: "notifications/progress",
            params: {
              progressToken,
              progress: streamedChunks.length,
              total: streamedChunks.length,
              message: "Transcription complete.",
            },
          } as ServerNotification);
        } catch {
          // Non-fatal
        }
      }

      return { content: contentItems };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  },
);

// --- Tool: detect_language ---

server.registerTool(
  "detect_language",
  {
    description:
      "Detect the language of an audio file by running Whisper with auto-detection. " +
      "Returns a transcription preview. The model auto-detects the language " +
      "from the audio content. Provide either file_path or url.",
    inputSchema: z.object({
      file_path: z
        .string()
        .optional()
        .describe("Absolute path to the audio file (WAV format)"),
      url: z.string().optional().describe("URL to the audio file (WAV format)"),
    }),
  },
  async ({ file_path, url }, _extra) => {
    try {
      let audio: Float32Array;

      if (url) {
        audio = await loadAudioFromUrl(url);
      } else if (file_path) {
        audio = loadAudioFromFile(file_path);
      } else {
        return {
          content: [
            {
              type: "text" as const,
              text: "Error: Either file_path or url must be provided.",
            },
          ],
          isError: true,
        };
      }

      const result = await detectLanguage(audio);

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                language: result.language,
                transcription: result.transcription,
                duration_seconds: result.duration?.toFixed(2),
              },
              null,
              2,
            ),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  },
);

// --- Express HTTP Server with Streamable HTTP Transport ---

const app = express();
app.use(express.json());

// Track active sessions
const transports = new Map<string, StreamableHTTPServerTransport>();

// POST /mcp — Handle MCP requests (initialize, tool calls, etc.)
app.post("/mcp", async (req, res) => {
  const sessionId = req.headers["mcp-session-id"] as string | undefined;

  if (sessionId && transports.has(sessionId)) {
    // Reuse existing session
    await transports.get(sessionId)!.handleRequest(req, res, req.body);
  } else if (!sessionId && isInitializeRequest(req.body)) {
    // Create new session
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (id: string) => {
        transports.set(id, transport);
      },
    });

    transport.onclose = () => {
      if (transport.sessionId) {
        transports.delete(transport.sessionId);
      }
    };

    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } else if (sessionId) {
    // Unknown/expired session
    res.status(404).json({
      jsonrpc: "2.0",
      error: { code: -32001, message: "Session not found" },
      id: null,
    });
  } else {
    // Invalid request (no session ID and not an initialize request)
    res.status(400).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Bad Request: No valid session ID or initialize request",
      },
      id: null,
    });
  }
});

// GET /mcp — Handle SSE streaming for server-to-client notifications
app.get("/mcp", async (req, res) => {
  const sessionId = req.headers["mcp-session-id"] as string | undefined;

  if (!sessionId || !transports.has(sessionId)) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  const transport = transports.get(sessionId)!;
  await transport.handleRequest(req, res);
});

// DELETE /mcp — Handle session termination
app.delete("/mcp", async (req, res) => {
  const sessionId = req.headers["mcp-session-id"] as string | undefined;

  if (!sessionId || !transports.has(sessionId)) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  const transport = transports.get(sessionId)!;
  await transport.handleRequest(req, res);
  transports.delete(sessionId);
});

// Health check endpoint
app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    server: "zan-speaker",
    version: "1.0.0",
    model: process.env.WHISPER_MODEL || "Xenova/whisper-small",
    default_language: process.env.WHISPER_LANGUAGE || "portuguese",
  });
});

// --- Start server ---

app.listen(PORT, HOST, () => {
  console.error(
    `[zan-speaker] MCP server listening on http://${HOST}:${PORT}/mcp`,
  );
  console.error(`[zan-speaker] Health check: http://${HOST}:${PORT}/health`);
  console.error(
    `[zan-speaker] Model: ${process.env.WHISPER_MODEL || "Xenova/whisper-small"}`,
  );
  console.error(
    `[zan-speaker] Default language: ${process.env.WHISPER_LANGUAGE || "portuguese"}`,
  );
  console.error(
    "[zan-speaker] Model loads lazily on first transcription request.",
  );
});
