# Zan Speaker — VS Code Extension

> 🎙️ Grave áudio do microfone e transcreva diretamente no Copilot Chat

Extensão VS Code que integra gravação de áudio com o servidor MCP [zan-speaker](https://github.com/zan-ia/zan-speaker), permitindo enviar voz como texto para o Copilot Chat.

## Funcionalidades

- **🎙️ Botão na Status Bar** — acesso rápido para gravar
- **💬 Chat Participant `@transcriber`** — use dentro do chat:
  - `@transcriber record` — grava do microfone
  - `@transcriber file <caminho>` — transcreve arquivo WAV
  - `@transcriber <caminho>` — atalho para arquivo
- **⌨️ Comandos** (`Ctrl+Shift+P`):
  - `Gravar Áudio (Transcrever)` — grava e mostra opções (copiar/inserir/enviar)
  - `Gravar e Enviar para o Chat` — grava e envia direto pro Copilot
  - `Transcrever Arquivo de Áudio` — seleciona arquivo do disco
- **🔴 Indicador de servidor** — status bar mostra se zan-speaker está online

## Pré-requisitos

1. **Servidor zan-speaker rodando** — veja [instruções](../README.md)
2. **Gravador de áudio** instalado no sistema:
   - Linux: `arecord` (vem com `alsa-utils`), ou `sox`, ou `ffmpeg`
   - Ubuntu/Debian: `sudo apt install alsa-utils`

## Instalação

```bash
cd vscode-extension
npm install
npm run build
```

Depois, no VS Code:

1. `Ctrl+Shift+P` → `Developer: Install Extension from Location...`
2. Selecione a pasta `vscode-extension/`
3. Reinicie o VS Code

## Como usar

### 1. Pelo Chat (recomendado)

No Copilot Chat, digite `@transcriber record` e grave seu áudio.

### 2. Pelo botão na Status Bar

Clique no 🎙️ na barra inferior direita.

### 3. Pelo atalho de teclado

Configure um atalho em `File > Preferences > Keyboard Shortcuts` para `zan-speaker.recordAndSendToChat`.

## Configurações

| Config                           | Padrão                  | Descrição                                |
| -------------------------------- | ----------------------- | ---------------------------------------- |
| `zanSpeaker.serverUrl`           | `http://127.0.0.1:3000` | URL do servidor zan-speaker              |
| `zanSpeaker.recordingCommand`    | `arecord`               | Comando de gravação (arecord/sox/ffmpeg) |
| `zanSpeaker.recordingDevice`     | `default`               | Dispositivo de áudio                     |
| `zanSpeaker.maxRecordingSeconds` | `300`                   | Duração máxima (5 min)                   |

## Arquitetura

```
Microfone → arecord/sox → WAV 16kHz mono
    ↓
zan-speaker MCP Server (Whisper) → texto transcrito
    ↓
Copilot Chat ← texto inserido automaticamente
```
