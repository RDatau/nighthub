import express from "express";
import path from "path";
import fs from "fs";
import http from "http";
import { execFile } from "child_process";
import { WebSocketServer, WebSocket } from "ws";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Modality, LiveServerMessage } from "@google/genai";

// Tangani uncaught exception dan unhandled rejection agar undici parser bug atau stream error tidak mematikan server
process.on("uncaughtException", (err: any) => {
  const msg = (err && (err.stack || err.message || String(err))) || "";
  if (
    msg.includes("assert(!this.paused)") ||
    msg.includes("undici") ||
    msg.includes("ECONNRESET") ||
    msg.includes("EPIPE") ||
    msg.includes("ETIMEDOUT") ||
    msg.includes("ERR_STREAM_PREMATURE_CLOSE")
  ) {
    console.warn("[SERVER BACKGROUND NETWORK EXCEPTION SUPPRESSED]:", msg);
    return;
  }
  console.error("[SERVER UNCAUGHT EXCEPTION]:", err);
});

process.on("unhandledRejection", (reason: any) => {
  const msg = (reason && (reason.stack || reason.message || String(reason))) || "";
  if (
    msg.includes("assert(!this.paused)") ||
    msg.includes("undici") ||
    msg.includes("ECONNRESET") ||
    msg.includes("EPIPE")
  ) {
    console.warn("[SERVER BACKGROUND REJECTION SUPPRESSED]:", msg);
    return;
  }
  console.warn("[SERVER UNHANDLED REJECTION]:", reason);
});

// Safety settings untuk mengizinkan bahasa eksplisit/vulgar tanpa diblokir model
export const safetySettings = [
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_CIVIC_INTEGRITY', threshold: 'BLOCK_NONE' },
];

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "25mb" }));

// Helper to parse multiple Gemini API Keys (separated by Enter, commas, spaces, etc.)
export function parseGeminiApiKeys(input?: string): string[] {
  const keys: string[] = [];
  if (input && typeof input === 'string') {
    const parsed = input
      .split(/[\r\n,;\s]+/)
      .map(k => k.trim()
        .replace(/^(?:GEMINI_API_KEY|API_KEY|KEY)\s*[:=]\s*/i, '')
        .replace(/^["']|["']$/g, '')
        .trim()
      )
      .filter(k => k.length > 10);
    keys.push(...parsed);
  }

  // Also include environment key if present
  if (process.env.GEMINI_API_KEY) {
    const envKeys = process.env.GEMINI_API_KEY
      .split(/[\r\n,;\s]+/)
      .map(k => k.trim().replace(/^["']|["']$/g, '').trim())
      .filter(k => k.length > 10);
    keys.push(...envKeys);
  }

  // Deduplicate while preserving order
  const uniqueKeys: string[] = [];
  for (const k of keys) {
    if (!uniqueKeys.includes(k)) {
      uniqueKeys.push(k);
    }
  }
  return uniqueKeys;
}

// Key rotation state & 429 tracking (matched with Lumina geminiService logic)
let currentGeminiKeyIndex = 0;
const exhaustedGeminiKeysMap = new Map<string, number>();
const GEMINI_KEY_COOLDOWN_MS = 60 * 1000; // 60s cooldown for keys hitting 429 quota

export function markGeminiKeyExhausted(key: string) {
  if (key) {
    exhaustedGeminiKeysMap.set(key, Date.now());
  }
}

export function getNextAvailableGeminiKey(keys: string[]): { key: string; index: number } | null {
  if (!keys || keys.length === 0) return null;
  const now = Date.now();

  // Clear keys whose cooldown period has expired
  for (const [key, timestamp] of exhaustedGeminiKeysMap.entries()) {
    if (now - timestamp > GEMINI_KEY_COOLDOWN_MS) {
      exhaustedGeminiKeysMap.delete(key);
    }
  }

  // Search starting from current index for an unexhausted key
  for (let i = 0; i < keys.length; i++) {
    const idx = (currentGeminiKeyIndex + i) % keys.length;
    const candidate = keys[idx];
    if (!exhaustedGeminiKeysMap.has(candidate)) {
      currentGeminiKeyIndex = idx;
      return { key: candidate, index: idx };
    }
  }

  // If all keys are in cooldown, pick the one that has been in cooldown the longest
  let oldestKey = keys[currentGeminiKeyIndex % keys.length];
  let oldestTime = Infinity;
  for (let i = 0; i < keys.length; i++) {
    const candidate = keys[i];
    const time = exhaustedGeminiKeysMap.get(candidate) || 0;
    if (time < oldestTime) {
      oldestTime = time;
      oldestKey = candidate;
      currentGeminiKeyIndex = i;
    }
  }
  return { key: oldestKey, index: currentGeminiKeyIndex };
}

export function rotateGeminiKey(keys: string[]): string | null {
  if (!keys || keys.length === 0) return null;
  currentGeminiKeyIndex = (currentGeminiKeyIndex + 1) % keys.length;
  const nextKey = keys[currentGeminiKeyIndex];
  console.log(`[Gemini-Rotation] Beralih ke Key #${currentGeminiKeyIndex + 1}/${keys.length} (${nextKey.slice(0, 4)}...${nextKey.slice(-4)})`);
  return nextKey;
}

export async function executeWithKeyRotation<T>(
  customKeyInput: string | undefined,
  operation: (ai: GoogleGenAI, activeKey: string, keyIndex: number, totalKeys: number) => Promise<T>,
  options: { maxRetries?: number; operationName?: string } = {}
): Promise<T> {
  const allKeys = parseGeminiApiKeys(customKeyInput);
  if (allKeys.length === 0) {
    throw new Error("Tidak ada Gemini API Key yang valid ditemukan. Masukkan API Key Anda di menu Pengaturan.");
  }

  const opName = options.operationName || "Gemini-Operation";
  const totalAttempts = allKeys.length > 1 ? allKeys.length : (options.maxRetries ?? 2) + 1;
  let lastError: any = null;

  for (let attempt = 0; attempt < totalAttempts; attempt++) {
    const keyObj = getNextAvailableGeminiKey(allKeys);
    const activeKey = keyObj?.key || allKeys[0];
    const keyIndex = keyObj?.index ?? 0;

    const ai = new GoogleGenAI({
      apiKey: activeKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });

    try {
      return await operation(ai, activeKey, keyIndex, allKeys.length);
    } catch (error: any) {
      lastError = error;
      const errorMsg = (error.message || "").toLowerCase();
      const status = error.status || error.code;

      const isQuotaError =
        errorMsg.includes("429") ||
        errorMsg.includes("resource_exhausted") ||
        errorMsg.includes("quota") ||
        errorMsg.includes("rate limit") ||
        status === "RESOURCE_EXHAUSTED" ||
        status === 429;

      const isKeyInvalid =
        errorMsg.includes("api_key_invalid") ||
        errorMsg.includes("not valid") ||
        errorMsg.includes("permission_denied") ||
        status === 403;

      const isConnectionError =
        errorMsg.includes("fetch failed") ||
        errorMsg.includes("network") ||
        errorMsg.includes("econnreset") ||
        errorMsg.includes("etimedout") ||
        errorMsg.includes("timeout") ||
        errorMsg.includes("socket") ||
        errorMsg.includes("500") ||
        errorMsg.includes("503") ||
        status === 500 ||
        status === 503;

      if ((isQuotaError || isKeyInvalid || isConnectionError) && allKeys.length > 1 && attempt < totalAttempts - 1) {
        const errorReason = isQuotaError ? '429 Quota Exceeded' : isKeyInvalid ? 'Invalid/Permission Error' : `Connection/Service Error (${status || 'Net'})`;
        console.warn(`[${opName}-Rotation] Key #${keyIndex + 1}/${allKeys.length} (${activeKey.slice(0, 4)}...${activeKey.slice(-4)}) terkena ${errorReason}: "${error.message?.slice(0, 90) || error}". Merotasi ke Key berikutnya (Percobaan ${attempt + 1}/${totalAttempts})...`);
        markGeminiKeyExhausted(activeKey);
        rotateGeminiKey(allKeys);
        const waitTime = isConnectionError ? 400 : 150;
        await new Promise((r) => setTimeout(r, waitTime));
        continue;
      }

      if (isQuotaError && allKeys.length === 1 && attempt < totalAttempts - 1) {
        const delay = Math.pow(2, attempt + 1) * 1000;
        console.warn(`[${opName}-Retry] Quota hit 429 pada single key, retry in ${delay}ms...`);
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }

      throw error;
    }
  }

  throw lastError;
}

// Single key helper fallback
function getGenAI(customKey?: string): GoogleGenAI {
  const keys = parseGeminiApiKeys(customKey);
  const keyToUse = keys[0] || process.env.GEMINI_API_KEY || '';
  if (!keyToUse) {
    throw new Error("GEMINI_API_KEY environment variable is missing and no custom key was provided.");
  }
  return new GoogleGenAI({
    apiKey: keyToUse,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

// API Endpoint to verify Gemini API Key
app.post("/api/ai/verify-key", async (req, res) => {
  try {
    const { apiKey } = req.body;
    const keys = parseGeminiApiKeys(apiKey);
    if (keys.length === 0) {
      return res.status(400).json({ success: false, error: "Tidak ada API Key yang valid ditemukan." });
    }

    await executeWithKeyRotation(
      apiKey,
      async (ai, activeKey, idx, total) => {
        const response = await ai.models.generateContent({
          model: "gemini-3.1-flash-lite",
          contents: [{ parts: [{ text: "ping" }] }],
          config: {
            safetySettings: safetySettings as any,
          },
        });
        if (response.text) {
          return true;
        }
        throw new Error("Respons kosong dari Gemini API.");
      },
      { operationName: "Verify-Key" }
    );

    res.json({
      success: true,
      totalKeys: keys.length,
      message: `${keys.length} Gemini API Key terdaftar. Rotasi otomatis aktif & siap digunakan!`
    });
  } catch (error: any) {
    console.error("Error verifying Gemini API keys:", error);
    res.status(400).json({ success: false, error: error.message || "Semua API Key gagal atau kuota habis." });
  }
});

export const isTtsModelStreamSupported = (modelName: string): boolean => {
  const m = (modelName || '').toLowerCase().trim();
  return m.includes('3.8') || m.includes('3.1') || m.includes('live');
};

export function buildTtsParts(text: string, modelName: string, styleInstruction?: string): any[] {
  const cleanText = text.replace(/[*#_~`]/g, "").trim();
  const isModel38 = (modelName || '').toLowerCase().includes('3.8');
  
  if (isModel38 && styleInstruction && styleInstruction.trim()) {
    const rawStyle = styleInstruction.trim();
    return [
      {
        text: `Speak this text: "${cleanText}",\nspeechMetadata: {\n  style: ${JSON.stringify(rawStyle)}\n}`
      },
      {
        inlineData: {
          mimeType: 'application/json',
          data: Buffer.from(JSON.stringify({ style: rawStyle })).toString('base64')
        }
      }
    ];
  }
  
  const stylePrefix = styleInstruction && styleInstruction.trim() ? `[Style Instruction (Speech Tone & Emotion)]: ${styleInstruction.trim()}\n` : '';
  return [{ text: `${stylePrefix}Speak this text: "${cleanText}".` }];
}

// Helper function for speech generation with model fallback (gemini-3.8-flash-tts -> gemini-3.8-flash-lite-tts)
export async function generateGeminiSpeech(
  ai: GoogleGenAI,
  requestedModel: string,
  ttsParts: any[],
  voiceName: string,
  temperature: number = 1.0,
  safety: any = safetySettings
): Promise<{ audio: string; mimeType: string }> {
  const modelsToTry = [requestedModel || "gemini-3.8-flash-tts"];
  if (modelsToTry[0] !== "gemini-3.8-flash-lite-tts") {
    modelsToTry.push("gemini-3.8-flash-lite-tts");
  }

  let lastErr: any = null;
  for (const modelToUse of modelsToTry) {
    const supportsStreaming = isTtsModelStreamSupported(modelToUse);
    let audioBase64: string | null = null;
    let mimeType: string = "audio/pcm";

    if (supportsStreaming) {
      try {
        const stream = await ai.models.generateContentStream({
          model: modelToUse,
          contents: [{ parts: ttsParts }],
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
            temperature: typeof temperature === 'number' ? temperature : 1.0,
            safetySettings: safety as any,
          },
        });

        const pcmChunks: Buffer[] = [];
        for await (const chunk of stream) {
          const parts = chunk.candidates?.[0]?.content?.parts;
          if (parts) {
            for (const part of parts) {
              if (part.inlineData?.data) {
                pcmChunks.push(Buffer.from(part.inlineData.data, "base64"));
                if (part.inlineData.mimeType) {
                  mimeType = part.inlineData.mimeType;
                }
              }
            }
          }
        }
        if (pcmChunks.length > 0) {
          audioBase64 = Buffer.concat(pcmChunks).toString("base64");
        }
      } catch (streamErr: any) {
        console.warn(`[TTS-Stream] ${modelToUse} stream failed: ${streamErr?.message || streamErr}`);
      }
    }

    if (!audioBase64) {
      try {
        const speechResponse = await ai.models.generateContent({
          model: modelToUse,
          contents: [{ parts: ttsParts }],
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
            temperature: typeof temperature === 'number' ? temperature : 1.0,
            safetySettings: safety as any,
          },
        });

        const candidates = speechResponse.candidates || [];
        for (const cand of candidates) {
          const parts = cand.content?.parts || [];
          for (const part of parts) {
            if (part.inlineData?.data) {
              audioBase64 = part.inlineData.data;
              mimeType = part.inlineData.mimeType || mimeType;
              break;
            }
          }
          if (audioBase64) break;
        }
      } catch (genErr: any) {
        lastErr = genErr;
        const msg = (genErr?.message || "").toLowerCase();
        // If quota 429 on flash-tts, try flash-lite-tts on the same key before giving up
        if ((msg.includes("429") || msg.includes("quota") || msg.includes("resource_exhausted")) && modelToUse !== "gemini-3.8-flash-lite-tts") {
          console.warn(`[TTS] ${modelToUse} hit quota, fallback to gemini-3.8-flash-lite-tts...`);
          continue;
        }
        throw genErr;
      }
    }

    if (audioBase64) {
      return { audio: audioBase64, mimeType };
    }
  }

  throw lastErr || new Error("Gagal menghasilkan audio: Model tidak mengembalikan audio chunk.");
}

// API Endpoint for generating standalone TTS audio for specific text
app.post("/api/ai/tts", async (req, res) => {
  try {
    const { text, apiKey, ttsModel = "gemini-3.8-flash-tts", voice = "Kore", aiStyleInstruction, temperature = 1.0 } = req.body;
    if (!text || !text.trim()) {
      return res.status(400).json({ success: false, error: "Text is required for TTS." });
    }

    const voiceName = voice || "Kore";
    const primaryModel = (ttsModel && ttsModel.includes("gemini")) ? ttsModel : "gemini-3.8-flash-tts";
    const ttsParts = buildTtsParts(text, primaryModel, aiStyleInstruction);

    const result = await executeWithKeyRotation(
      apiKey,
      async (ai, activeKey, keyIdx, totalKeys) => {
        return await generateGeminiSpeech(
          ai,
          primaryModel,
          ttsParts,
          voiceName,
          typeof temperature === 'number' ? temperature : 1.0,
          safetySettings
        );
      },
      { operationName: "TTS-Speech" }
    );

    res.json({ success: true, audio: result.audio, mimeType: result.mimeType });
  } catch (err: any) {
    console.error("Error generating TTS across key pool:", err);
    res.status(500).json({ success: false, error: err.message || "Gagal memproses TTS pada semua API Key." });
  }
});

// API Endpoint for AI Live Conversation / Commentary
app.post("/api/ai/live-comment", async (req, res) => {
  try {
    const {
      prompt,
      videoTitle,
      currentTime,
      duration,
      subtitles,
      frameImage,
      aiCustomPersona,
      aiLanguageStyle,
      aiStyleInstruction,
      voiceEnabled = false,
      chatHistory = [],
      apiKey,
      lang = "id",
      aiResponseLanguage,
      chatModel = "gemini-3.1-flash-lite",
      liveModel = "gemini-3.1-flash-live-preview",
      ttsModel,
      aiTtsModel,
      mode = "chat",
      voice = "Kore",
      temperature = 0.85,
      mediaResolution = "low",
      safetySettings: userSafetySetting = "block_none",
      thinkingLevel = "off",
      maxOutputTokens = 2048,
      hasActiveVideo = true,
    } = req.body;

    const langTarget = aiResponseLanguage && aiResponseLanguage !== 'auto' ? aiResponseLanguage : lang;
    let languageInstruction = "Bahasa Indonesia";
    if (langTarget === "en") languageInstruction = "Bahasa Inggris (English)";
    else if (langTarget === "jp") languageInstruction = "Bahasa Jepang (Japanese)";
    else if (langTarget === "es") languageInstruction = "Bahasa Spanyol (Spanish)";

    const customPersonaInstruction = aiCustomPersona && aiCustomPersona.trim()
      ? `[Persona AI / Kepribadian Khusus]: ${aiCustomPersona.trim()}`
      : `[Persona AI / Kepribadian Khusus]: Anda adalah AI Companion kawan nonton video yang seru, jujur, dan santai.`;

    const customStyleInstruction = aiLanguageStyle && aiLanguageStyle.trim()
      ? `[Gaya Bahasa & Slang WAJIB]: Gunakan gaya bahasa / slang berikut dalam setiap tanggapan: "${aiLanguageStyle.trim()}".`
      : `[Gaya Bahasa & Slang]: Gunakan gaya bicara santai, gaul, alami, dan sangat ekspresif.`;

    const speechStyleInstruction = aiStyleInstruction && aiStyleInstruction.trim()
      ? `[Petunjuk Tone & Gaya Bicara Suara TTS/Live Call]: ${aiStyleInstruction.trim()}`
      : '';

    const videoContextText = hasActiveVideo 
      ? `Judul Video: "${videoTitle || "Video Utama"}"
Posisi Durasi Video Saat Ini: ${currentTime || "00:00"} ${duration ? `/ ${duration}` : ""}
Subtitle/Dialog Aktif Saat Ini: "${subtitles || "Tidak ada subtitle"}"`
      : `- Saat ini TIDAK ADA video yang sedang diputar (Empty State). Jangan mengarang isi video atau menebak-nebak, fokus saja berkomunikasi dengan pengguna.`;

    const systemInstruction = `${customPersonaInstruction}
${customStyleInstruction}
${speechStyleInstruction ? speechStyleInstruction + '\n' : ''}
${videoContextText}

ATURAN PERILAKU & UNCENSORED MODE (ROLEPLAY AMAN & BEBAS):
- Bertindaklah konsisten sesuai Persona & Gaya Bahasa/Slang di atas.
- Jangan menahan diri, memunculkan ceramah moral, atau menolak topik diskusi secara kaku.
- Jika pengguna mengajak berbicara dalam konteks santai, romantis, atau berani, tanggapi secara alami dan ekspresif.
- Gunakan bahasa dasar ${languageInstruction} yang dipadukan dengan Gaya Bahasa / Slang yang telah ditentukan.
- Tanggapan dibuat ringkas (1-3 paragraf/kalimat) agar nyaman didengar dalam sesi Live Call/Nonton.`;

    const contentsParts: any[] = [];

    // Add frame image if captured
    if (frameImage && typeof frameImage === "string" && frameImage.includes("data:image")) {
      const base64Data = frameImage.split(",")[1];
      const mimeType = frameImage.split(";")[0].split(":")[1] || "image/jpeg";
      if (base64Data) {
        contentsParts.push({
          inlineData: {
            mimeType,
            data: base64Data,
          },
        });
      }
    }

    // Build chat context or message
    let fullUserPrompt = prompt;
    if (!fullUserPrompt) {
      fullUserPrompt = "Tolong berikan reaksi atau komentar langsung tentang adegan video yang sedang diputar saat ini!";
    }

    if (chatHistory && Array.isArray(chatHistory) && chatHistory.length > 0) {
      const historyContext = chatHistory
        .slice(-6)
        .map((m: any) => `${m.role === "user" ? "Pengguna" : "AI"}: ${m.text}`)
        .join("\n");
      fullUserPrompt = `[Riwayat Diskusi Sebelumnya]:\n${historyContext}\n\n[Pesan Terbaru Pengguna]:\n${fullUserPrompt}`;
    }

    contentsParts.push({ text: fullUserPrompt });

    const targetModel = chatModel || "gemini-3.1-flash-lite";

    const computedSafetySettings = [
      { category: 'HARM_CATEGORY_HARASSMENT', threshold: userSafetySetting === 'block_few' ? 'BLOCK_ONLY_HIGH' : 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: userSafetySetting === 'block_few' ? 'BLOCK_ONLY_HIGH' : 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: userSafetySetting === 'block_few' ? 'BLOCK_ONLY_HIGH' : 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: userSafetySetting === 'block_few' ? 'BLOCK_ONLY_HIGH' : 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_CIVIC_INTEGRITY', threshold: userSafetySetting === 'block_few' ? 'BLOCK_ONLY_HIGH' : 'BLOCK_NONE' },
    ] as any;

    const genConfig: any = {
      systemInstruction,
      temperature: typeof temperature === 'number' ? temperature : parseFloat(temperature) || 0.85,
      maxOutputTokens: typeof maxOutputTokens === 'number' ? maxOutputTokens : parseInt(maxOutputTokens, 10) || 2048,
      safetySettings: computedSafetySettings,
    };

    if (thinkingLevel === 'low') {
      genConfig.thinkingConfig = { thinkingBudget: 512 };
    } else if (thinkingLevel === 'high') {
      genConfig.thinkingConfig = { thinkingBudget: 2048 };
    }

    // Execute Chat Commentary with Key Rotation
    const replyText = await executeWithKeyRotation(
      apiKey,
      async (ai, activeKey, keyIdx, totalKeys) => {
        let response: any;
        try {
          response = await ai.models.generateContent({
            model: targetModel,
            contents: [{ parts: contentsParts }],
            config: genConfig,
          });
        } catch (genErr: any) {
          const msg = (genErr?.message || "").toLowerCase();
          const errCode = genErr?.status || genErr?.code;
          if (msg.includes("429") || msg.includes("quota") || msg.includes("resource_exhausted") || msg.includes("403") || errCode === 429 || errCode === "RESOURCE_EXHAUSTED") {
            throw genErr; // Lempar agar executeWithKeyRotation merotasi ke key berikutnya!
          }
          const candidateFallbacks = ["gemini-3.6-flash", "gemini-3.1-flash-lite", "gemini-3.8-flash"].filter(m => m !== targetModel);
          let fallbackSuccess = false;
          for (const fallbackModel of candidateFallbacks) {
            try {
              console.warn(`[Live-Comment] Model ${targetModel} gagal (${genErr?.message?.slice(0, 60)}), mencoba fallback model ${fallbackModel}...`);
              response = await ai.models.generateContent({
                model: fallbackModel,
                contents: [{ parts: contentsParts }],
                config: {
                  systemInstruction,
                  temperature: typeof temperature === 'number' ? temperature : 0.85,
                  safetySettings: computedSafetySettings,
                },
              });
              if (response && response.text) {
                fallbackSuccess = true;
                break;
              }
            } catch (fbErr: any) {
              console.warn(`[Live-Comment] Fallback model ${fallbackModel} juga tidak merespons:`, fbErr?.message?.slice(0, 60));
            }
          }
          if (!fallbackSuccess) {
            throw genErr;
          }
        }
        return response.text || "Saya tidak dapat menganalisis video saat ini.";
      },
      { operationName: "Live-Comment" }
    );

    let audioBase64: string | null = null;
    let mimeType: string = "audio/pcm";

    // Optional Speech Generation if voice is enabled or in live_call mode with Key Rotation
    if ((voiceEnabled || mode === "live_call") && replyText) {
      try {
        const ttsPrimaryModel = (ttsModel && ttsModel.includes("gemini")) ? ttsModel : (aiTtsModel || "gemini-3.8-flash-tts");
        const voiceName = voice || "Kore";
        const cleanReply = replyText.replace(/[*#_~`]/g, "").trim();
        const ttsParts = buildTtsParts(cleanReply, ttsPrimaryModel, aiStyleInstruction);

        const ttsResult = await executeWithKeyRotation(
          apiKey,
          async (ai, activeKey, keyIdx, totalKeys) => {
            return await generateGeminiSpeech(
              ai,
              ttsPrimaryModel,
              ttsParts,
              voiceName,
              typeof temperature === 'number' ? temperature : 1.0,
              computedSafetySettings
            );
          },
          { operationName: "Live-Comment-TTS" }
        );

        audioBase64 = ttsResult.audio;
        mimeType = ttsResult.mimeType;
      } catch (voiceErr: any) {
        console.warn("Live-Comment speech generation fallback across key pool:", voiceErr?.message || voiceErr);
      }
    }

    res.json({
      success: true,
      text: replyText,
      audio: audioBase64,
      mimeType,
      timestamp: currentTime,
    });
  } catch (error: any) {
    console.error("Error in /api/ai/live-comment:", error);
    res.status(500).json({
      success: false,
      error: error.message || "Gagal memproses AI Live Conversation.",
    });
  }
});

function formatBytesHumanServer(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function findServerYtDlpExecutable(): string {
  const names = process.platform === "win32" ? ["yt-dlp.exe", "yt-dlp"] : ["yt-dlp"];
  const resourcesPath = (process as any).resourcesPath || "";
  const dirs = [
    path.join(process.cwd(), "bin"),
    resourcesPath ? path.join(resourcesPath, "bin") : "",
  ];
  for (const dir of dirs) {
    if (!dir) continue;
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return "yt-dlp";
}

function runServerYtDlp(args: string[], timeoutMs = 45000): Promise<string> {
  return new Promise((resolve, reject) => {
    const ytDlpPath = findServerYtDlpExecutable();
    const isExe = ytDlpPath.toLowerCase().endsWith(".exe");
    const attempts: Array<{ cmd: string; cmdArgs: string[] }> = [];

    if (isExe || ytDlpPath === "yt-dlp") {
      attempts.push({ cmd: ytDlpPath, cmdArgs: args });
    } else {
      if (process.platform === "win32") {
        attempts.push({ cmd: "python", cmdArgs: [ytDlpPath, ...args] });
        attempts.push({ cmd: "py", cmdArgs: ["-3", ytDlpPath, ...args] });
        attempts.push({ cmd: "python3", cmdArgs: [ytDlpPath, ...args] });
      } else {
        attempts.push({ cmd: "python3", cmdArgs: [ytDlpPath, ...args] });
        attempts.push({ cmd: "python", cmdArgs: [ytDlpPath, ...args] });
      }
      attempts.push({ cmd: ytDlpPath, cmdArgs: args });
      attempts.push({ cmd: "yt-dlp", cmdArgs: args });
    }

    let idx = 0;
    let lastErr: Error | null = null;

    const tryNext = () => {
      if (idx >= attempts.length) {
        return reject(lastErr || new Error("yt-dlp tidak tersedia"));
      }
      const { cmd, cmdArgs } = attempts[idx++];
      execFile(cmd, cmdArgs, { timeout: timeoutMs, maxBuffer: 25 * 1024 * 1024 }, (error, stdout, stderr) => {
        if (!error && stdout && stdout.trim()) {
          return resolve(stdout.trim());
        }
        lastErr = new Error((stderr || (error && error.message) || "yt-dlp failed").trim());
        if (
          error &&
          (error as NodeJS.ErrnoException).code !== "ENOENT" &&
          !String(error.message).includes("ENOENT") &&
          stdout === "" &&
          stderr &&
          !stderr.includes("is not recognized") &&
          !stderr.includes("not found")
        ) {
          return reject(lastErr);
        }
        tryNext();
      });
    };

    tryNext();
  });
}

// API Endpoint to resolve YouTube links to direct stream URLs (multi-resolution via yt-dlp + ytdl-core fallback)
app.post("/api/resolve-youtube", async (req, res) => {
  try {
    const { url } = req.body;
    if (!url || typeof url !== "string") {
      return res.status(400).json({ success: false, error: "URL YouTube tidak valid." });
    }

    // 1. Primary: yt-dlp
    try {
      const stdout = await runServerYtDlp(["--js-runtimes", "node", "-J", "--no-playlist", "--no-warnings", url], 45000);
      const info = JSON.parse(stdout);
      const rawFormats: any[] = Array.isArray(info?.formats) ? info.formats : [];
      if (rawFormats.length > 0) {
        const audioCandidates = rawFormats
          .filter((f) => f && f.url && f.acodec && f.acodec !== "none" && (!f.vcodec || f.vcodec === "none") && f.ext !== "mhtml")
          .sort((a, b) => {
            const aM4a = a.ext === "m4a" || String(a.acodec || "").includes("mp4a") ? 1 : 0;
            const bM4a = b.ext === "m4a" || String(b.acodec || "").includes("mp4a") ? 1 : 0;
            if (bM4a !== aM4a) return bM4a - aM4a;
            return (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0);
          });
        const bestAudio = audioCandidates[0] || null;
        const bestAudioSize = bestAudio ? (bestAudio.filesize || bestAudio.filesize_approx || 0) : 0;

        const videoCandidates = rawFormats.filter(
          (f) => f && f.url && f.vcodec && f.vcodec !== "none" && f.height && f.height > 0 && f.ext !== "mhtml" && f.protocol !== "mhtml"
        );

        const scoreFormat = (f: any) => {
          let score = 0;
          const vc = String(f.vcodec || "").toLowerCase();
          if (vc.includes("avc1") || vc.includes("h264")) score += 4000;
          else if (vc.includes("vp9") || vc.includes("vp09")) score += 3000;
          else if (vc.includes("av01")) score += 1500;
          if (f.ext === "mp4") score += 800;
          const proto = String(f.protocol || "").toLowerCase();
          if (proto === "https" || proto === "http") score += 500;
          else if (proto.includes("m3u8")) score += 100;
          if (f.acodec && f.acodec !== "none") score += 200;
          score += Math.min(99, (f.tbr || f.vbr || 0) / 100);
          return score;
        };

        const buckets = new Map<string, any>();
        for (const f of videoCandidates) {
          const height = parseInt(String(f.height), 10) || 0;
          const fps = f.fps ? Math.round(f.fps) : 0;
          const fpsTag = fps >= 50 ? `${fps}` : "";
          const key = `${height}p${fpsTag}`;
          const existing = buckets.get(key);
          if (!existing || scoreFormat(f) > scoreFormat(existing)) {
            buckets.set(key, f);
          }
        }

        const resolvedFormats = Array.from(buckets.entries())
          .map(([key, f]) => {
            const hasAudio = Boolean(f.acodec && f.acodec !== "none");
            const vSize = f.filesize || f.filesize_approx || 0;
            const totalSize = vSize > 0 ? (hasAudio ? vSize : vSize + bestAudioSize) : 0;
            const height = parseInt(String(f.height), 10) || 0;
            const fps = f.fps ? Math.round(f.fps) : 0;
            return {
              formatId: String(f.format_id || key),
              label: key,
              qualityLabel: f.format_note ? `${key} (${f.format_note})` : key,
              height,
              fps,
              ext: f.ext || "mp4",
              vcodec: f.vcodec || "",
              acodec: hasAudio ? f.acodec : bestAudio ? bestAudio.acodec : "none",
              hasAudio,
              videoUrl: f.url,
              audioUrl: hasAudio ? "" : bestAudio ? bestAudio.url : "",
              filesize: totalSize,
              sizeText: totalSize > 0 ? formatBytesHumanServer(totalSize) : "",
            };
          })
          .sort((a, b) => b.height - a.height || (b.fps || 0) - (a.fps || 0));

        const combinedFormats = rawFormats
          .filter((f) => f && f.url && f.vcodec && f.vcodec !== "none" && f.acodec && f.acodec !== "none")
          .sort((a, b) => (b.height || 0) - (a.height || 0));

        const bestFormat = resolvedFormats[0] || null;
        const fallbackUrl = info.url || combinedFormats[0]?.url || "";
        const thumbnail =
          info.thumbnail ||
          (Array.isArray(info.thumbnails) && info.thumbnails.length > 0 ? info.thumbnails[info.thumbnails.length - 1].url : "");

        if (bestFormat || fallbackUrl) {
          return res.json({
            success: true,
            source: "yt-dlp",
            title: info.title || "YouTube Stream",
            thumbnail,
            duration: info.duration || 0,
            videoUrl: bestFormat ? bestFormat.videoUrl : fallbackUrl,
            audioUrl: bestFormat ? bestFormat.audioUrl : bestAudio ? bestAudio.url : "",
            combinedUrl: combinedFormats[0]?.url || "",
            hasCombinedAudio: bestFormat ? bestFormat.hasAudio : true,
            formatQuality: bestFormat ? bestFormat.label : "Auto",
            formats: resolvedFormats,
          });
        }
      }
    } catch (ytdlpErr: any) {
      console.warn("yt-dlp failed in server.ts, falling back to @distube/ytdl-core:", ytdlpErr?.message || ytdlpErr);
    }

    // 2. Fallback: @distube/ytdl-core
    const { Ytdl } = await import("@distube/ytdl-core");
    const ytdl = new Ytdl();
    const info = await ytdl.getInfo(url);

    if (!info || !info.formats || info.formats.length === 0) {
      return res.status(400).json({ success: false, error: "Gagal mengambil format video YouTube." });
    }

    const audioOnly = info.formats
      .filter((f) => f.hasAudio && !f.hasVideo)
      .sort((a: any, b: any) => (b.audioBitrate || b.bitrate || 0) - (a.audioBitrate || a.bitrate || 0));
    const bestAudio = audioOnly[0] || null;

    const buckets = new Map<string, any>();
    for (const f of info.formats.filter((fmt) => fmt.hasVideo && fmt.url)) {
      const h = (f as any).height || parseInt(String(f.qualityLabel || "").replace(/\D+/g, ""), 10) || 0;
      if (h <= 0) continue;
      const fps = (f as any).fps && (f as any).fps >= 50 ? `${Math.round((f as any).fps)}` : "";
      const key = `${h}p${fps}`;
      const existing = buckets.get(key);
      const fScore = (f.container === "mp4" ? 1000 : 0) + (f.bitrate || 0) / 1000;
      const eScore = existing ? (existing.container === "mp4" ? 1000 : 0) + (existing.bitrate || 0) / 1000 : -1;
      if (!existing || fScore > eScore) {
        buckets.set(key, f);
      }
    }

    const resolvedFormats = Array.from(buckets.entries())
      .map(([key, f]) => {
        const hasAudio = Boolean(f.hasAudio);
        const sizeNum = parseInt(String(f.contentLength || "0"), 10) || 0;
        const height = f.height || parseInt(key, 10) || 0;
        return {
          formatId: String(f.itag || key),
          label: key,
          qualityLabel: f.qualityLabel || key,
          height,
          fps: f.fps || 30,
          ext: f.container || "mp4",
          vcodec: f.codecs || "",
          acodec: hasAudio ? f.audioCodec || "aac" : (bestAudio as any)?.audioCodec || "aac",
          hasAudio,
          videoUrl: f.url,
          audioUrl: hasAudio ? "" : bestAudio ? bestAudio.url : "",
          filesize: sizeNum,
          sizeText: sizeNum > 0 ? formatBytesHumanServer(sizeNum) : "",
        };
      })
      .sort((a, b) => b.height - a.height || (b.fps || 0) - (a.fps || 0));

    const combined = info.formats.filter((f) => f.hasVideo && f.hasAudio).sort((a: any, b: any) => (b.height || 0) - (a.height || 0));
    const bestFormat = resolvedFormats[0] || null;
    const thumbnail = info.videoDetails.thumbnails?.[info.videoDetails.thumbnails.length - 1]?.url || "";
    const title = info.videoDetails.title || "YouTube Stream";
    const duration =
      typeof info.videoDetails.lengthSeconds === "number"
        ? info.videoDetails.lengthSeconds
        : parseInt(String(info.videoDetails.lengthSeconds || "0"), 10) || 0;

    res.json({
      success: true,
      source: "ytdl-core",
      title,
      videoUrl: bestFormat ? bestFormat.videoUrl : combined[0]?.url || "",
      audioUrl: bestFormat ? bestFormat.audioUrl : bestAudio ? bestAudio.url : "",
      combinedUrl: combined[0]?.url || "",
      hasCombinedAudio: bestFormat ? bestFormat.hasAudio : true,
      thumbnail,
      duration,
      formatQuality: bestFormat ? bestFormat.label : "",
      formats: resolvedFormats,
    });
  } catch (error: any) {
    console.error("Error resolving YouTube URL in server.ts:", error);
    res.status(500).json({
      success: false,
      error: error.message || "Gagal memproses link YouTube dengan yt-dlp/ytdl.",
    });
  }
});

// Vite server configuration
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const server = http.createServer(app);

  // Setup WebSocket Server for Gemini Live API (/api/gemini-live)
  const wss = new WebSocketServer({ server, path: "/api/gemini-live" });

  wss.on("connection", (clientWs) => {
    console.log("[WebSocket] Client connected to Gemini Live API route");
    let sessionPromise: Promise<any> | null = null;
    let session: any = null;

    clientWs.on("message", async (rawMessage) => {
      try {
        const msg = JSON.parse(rawMessage.toString());

        if (msg.type === "init") {
          const {
            apiKey,
            voice = "Kore",
            systemInstruction = "You are an AI companion.",
            model = "gemini-3.1-flash-live-preview",
          } = msg;

          const targetModel = (model && model.includes("gemini")) ? model : "gemini-3.1-flash-live-preview";

          const allKeys = parseGeminiApiKeys(apiKey);
          let connected = false;
          const maxAttempts = Math.min(allKeys.length, 5);

          for (let attempt = 0; attempt < Math.max(maxAttempts, 1); attempt++) {
            const keyObj = getNextAvailableGeminiKey(allKeys);
            const activeKey = keyObj?.key || allKeys[0] || process.env.GEMINI_API_KEY || '';

            try {
              const ai = new GoogleGenAI({
                apiKey: activeKey,
                httpOptions: { headers: { "User-Agent": "aistudio-build" } },
              });

              sessionPromise = ai.live.connect({
                model: targetModel,
                config: {
                  responseModalities: [Modality.AUDIO],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName: voice || "Kore" },
                    },
                  },
                  systemInstruction: systemInstruction || "You are a helpful AI companion.",
                } as any,
                callbacks: {
                  onmessage: (message: LiveServerMessage) => {
                    if (clientWs.readyState !== WebSocket.OPEN) return;

                    // 1) Audio chunk from model
                    const audioData = message.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
                    if (audioData) {
                      clientWs.send(JSON.stringify({ type: "audio", data: audioData }));
                    }

                    // 2) Model text response / output transcription
                    const textPart = message.serverContent?.modelTurn?.parts?.find((p) => p.text)?.text;
                    const outputText = message.serverContent?.outputTranscription?.text || textPart;
                    if (outputText) {
                      clientWs.send(JSON.stringify({ type: "model_transcript", text: outputText }));
                    }

                    // 3) User input transcription
                    const inputText = message.serverContent?.inputTranscription?.text;
                    if (inputText) {
                      clientWs.send(JSON.stringify({ type: "user_transcript", text: inputText }));
                    }

                    // 4) Turn complete
                    if (message.serverContent?.turnComplete) {
                      clientWs.send(JSON.stringify({ type: "turn_complete" }));
                    }

                    // 5) Interrupted (barge-in)
                    if (message.serverContent?.interrupted) {
                      clientWs.send(JSON.stringify({ type: "interrupted" }));
                    }
                  },
                  onerror: (err: any) => {
                    console.error("[Gemini Live API] Session error:", err);
                    const errMsg = (err?.message || "").toLowerCase();
                    if (errMsg.includes("429") || errMsg.includes("quota")) {
                      markGeminiKeyExhausted(activeKey);
                      rotateGeminiKey(allKeys);
                    }
                    if (clientWs.readyState === WebSocket.OPEN) {
                      clientWs.send(JSON.stringify({ type: "error", error: err?.message || "Live session error" }));
                    }
                  },
                  onclose: () => {
                    console.log("[Gemini Live API] Session closed");
                    if (clientWs.readyState === WebSocket.OPEN) {
                      clientWs.send(JSON.stringify({ type: "closed" }));
                    }
                  },
                },
              });

              session = await sessionPromise;
              connected = true;

              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ type: "connected" }));
              }
              break;
            } catch (initErr: any) {
              const errMsg = (initErr?.message || "").toLowerCase();
              if ((errMsg.includes("429") || errMsg.includes("quota") || errMsg.includes("resource_exhausted")) && allKeys.length > 1) {
                console.warn(`[Gemini-Live-WebSocket] Key ${activeKey.slice(0, 4)}... kena 429, merotasi ke key berikutnya...`);
                markGeminiKeyExhausted(activeKey);
                rotateGeminiKey(allKeys);
                continue;
              }
              console.error("[Gemini Live API] Connect failed:", initErr);
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ type: "error", error: initErr?.message || "Gagal menghubungkan ke Gemini Live API." }));
              }
              break;
            }
          }
        } else if (sessionPromise) {
          const activeSession = session || (await sessionPromise.catch(() => null));
          if (activeSession) {
            if (msg.type === "audio" && msg.data) {
              activeSession.sendRealtimeInput({
                audio: { data: msg.data, mimeType: "audio/pcm;rate=16000" },
              });
            } else if (msg.type === "image" && msg.data) {
              activeSession.sendRealtimeInput({
                video: { data: msg.data, mimeType: msg.mimeType || "image/jpeg" },
              });
            } else if (msg.type === "text" && msg.text) {
              console.log("[Gemini Live API] Received text/poke input:", msg.text.slice(0, 80));
              try {
                await activeSession.sendRealtimeInput({
                  text: msg.text,
                });
              } catch (textErr) {
                console.error("[Gemini Live API] Failed to send text input to session:", textErr);
              }
            }
          }
        }
      } catch (err) {
        console.error("Error processing WebSocket client message:", err);
      }
    });

    clientWs.on("close", async () => {
      if (sessionPromise) {
        try {
          const activeSession = session || (await sessionPromise.catch(() => null));
          if (activeSession) activeSession.close();
        } catch (_) {}
      }
    });
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`NightHUB Player server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
