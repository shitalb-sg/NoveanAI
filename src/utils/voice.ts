let preferredVoice: SpeechSynthesisVoice | null = null;
let voiceMuted = false;
let activeCaregiverName = "Maya";
let activePlaybackToken = 0;
let activeAbortController: AbortController | null = null;
let sharedAudioCtx: AudioContext | null = null;
let activeSources: AudioBufferSourceNode[] = [];
let activeEndTimers: number[] = [];

const pcmCache = new Map<string, Uint8Array>();

const FEMALE_VOICE_PRIORITY = [
  "aria online",
  "jenny online",
  "ava",
  "samantha",
  "allison",
  "susan",
  "karen",
  "moira",
  "serena",
  "tessa",
  "victoria",
  "zira",
  "google uk english female",
  "google us english",
  "natural",
  "female",
];

const EXCLUDED_VOICE_HINTS = [
  "male",
  "david",
  "mark",
  "alex",
  "daniel",
  "fred",
  "albert",
  "ralph",
  "bruce",
  "junior",
  "zarvox",
  "whisper",
  "trinoids",
];

function selectSoftFemaleVoice(): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return null;
  }
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const englishVoices = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  const pool = englishVoices.length > 0 ? englishVoices : voices;

  const filtered = pool.filter(
    (v) => !EXCLUDED_VOICE_HINTS.some((bad) => v.name.toLowerCase().includes(bad))
  );
  const candidates = filtered.length > 0 ? filtered : pool;

  for (const hint of FEMALE_VOICE_PRIORITY) {
    const match = candidates.find((v) => v.name.toLowerCase().includes(hint));
    if (match) return match;
  }
  return candidates[0] ?? null;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx({ sampleRate: 24000 });
  }
  if (sharedAudioCtx.state === "suspended") {
    void sharedAudioCtx.resume();
  }
  return sharedAudioCtx;
}

export function setVoiceCaregiverName(name: string) {
  activeCaregiverName = name.trim() || "Maya";
}

export function setVoiceMuted(muted: boolean) {
  voiceMuted = muted;
  if (muted) {
    stopSpeaking();
  }
}

export function isVoiceMuted(): boolean {
  return voiceMuted;
}

export function stopSpeaking() {
  activePlaybackToken += 1;
  for (const timerId of activeEndTimers) {
    window.clearTimeout(timerId);
  }
  activeEndTimers = [];
  if (activeAbortController) {
    try {
      activeAbortController.abort();
    } catch {
      // ignore
    }
    activeAbortController = null;
  }
  for (const src of activeSources) {
    try {
      src.stop();
      src.disconnect();
    } catch {
      // ignore
    }
  }
  activeSources = [];
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

function speakViaBrowserFallback(text: string, onEnd?: () => void, token?: number) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    onEnd?.();
    return;
  }

  let finished = false;
  let safetyTimer: number | null = null;
  const done = () => {
    if (finished) return;
    finished = true;
    if (safetyTimer !== null) {
      window.clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    if (token === undefined || token === activePlaybackToken) {
      onEnd?.();
    }
  };

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    if (!preferredVoice) {
      preferredVoice = selectSoftFemaleVoice();
    }
    if (preferredVoice) {
      utterance.voice = preferredVoice;
    }
    // Natural, normal conversational pace with soft warm tone
    utterance.rate = 0.99;
    utterance.pitch = 1.03;
    utterance.volume = 0.9;
    if (onEnd) {
      utterance.onend = done;
      utterance.onerror = done;
      // Guarantee callback fires even if browser TTS stalls or fails silently
      const fallbackMs = Math.min(18000, Math.max(2400, text.length * 80));
      safetyTimer = window.setTimeout(done, fallbackMs);
      activeEndTimers.push(safetyTimer);
    }
    window.speechSynthesis.speak(utterance);
  } catch {
    done();
  }
}

function schedulePcmChunk(
  ctx: AudioContext,
  pcmBytes: Uint8Array,
  nextStartTime: number,
  playbackRate: number
): number {
  const evenByteLen = pcmBytes.byteLength - (pcmBytes.byteLength % 2);
  if (evenByteLen <= 0) return nextStartTime;

  const sampleCount = evenByteLen / 2;
  const float32 = new Float32Array(sampleCount);
  const view = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, evenByteLen);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }

  const audioBuffer = ctx.createBuffer(1, sampleCount, 24000);
  audioBuffer.copyToChannel(float32, 0);

  const source = ctx.createBufferSource();
  source.buffer = audioBuffer;
  source.playbackRate.value = playbackRate;
  source.connect(ctx.destination);

  const startAt = Math.max(ctx.currentTime + 0.01, nextStartTime);
  source.start(startAt);
  activeSources.push(source);
  source.onended = () => {
    activeSources = activeSources.filter((s) => s !== source);
  };

  return startAt + audioBuffer.duration / playbackRate;
}

export function speakCalmly(
  text: string,
  optionsOrCallback?: { fastCueOnly?: boolean; onEnd?: () => void } | (() => void)
) {
  const options =
    typeof optionsOrCallback === "function"
      ? { onEnd: optionsOrCallback }
      : optionsOrCallback ?? {};

  if (voiceMuted || !text.trim()) {
    options.onEnd?.();
    return;
  }

  const cleanText = text.trim();
  stopSpeaking();
  const token = ++activePlaybackToken;

  // Use zero-latency local soft voice for rapid 1.5s camera framing cues
  if (options.fastCueOnly || cleanText.length <= 16) {
    speakViaBrowserFallback(cleanText, options.onEnd, token);
    return;
  }

  const ctx = getAudioContext();
  if (!ctx) {
    speakViaBrowserFallback(cleanText, options.onEnd, token);
    return;
  }

  const PLAYBACK_RATE = 1.08; // Slightly brisker, closer to natural everyday speech
  const cacheKey = `${activeCaregiverName}::${cleanText}`;
  const cachedPcm = pcmCache.get(cacheKey);
  if (cachedPcm) {
    const endTime = schedulePcmChunk(ctx, cachedPcm, ctx.currentTime, PLAYBACK_RATE);
    if (options.onEnd) {
      const waitMs = Math.max(0, (endTime - ctx.currentTime) * 1000);
      const timer = window.setTimeout(() => {
        if (token === activePlaybackToken) options.onEnd?.();
      }, waitMs);
      activeEndTimers.push(timer);
    }
    return;
  }

  // Stream PCM directly so playback starts on the very first chunk (~300ms)
  const controller = new AbortController();
  activeAbortController = controller;
  const firstByteTimeout = setTimeout(() => controller.abort(), 1600);

  fetch("/api/ai/speak-stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: cleanText,
      caregiverName: activeCaregiverName,
    }),
    signal: controller.signal,
  })
    .then(async (res) => {
      if (!res.ok || !res.body) {
        throw new Error("Stream unavailable");
      }

      const reader = res.body.getReader();
      let nextStartTime = ctx.currentTime;
      let leftover: Uint8Array | null = null;
      const allChunks: Uint8Array[] = [];
      let gotFirstByte = false;

      while (true) {
        const { done, value } = await reader.read();
        if (token !== activePlaybackToken || voiceMuted) {
          void reader.cancel();
          return;
        }
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        if (!gotFirstByte) {
          gotFirstByte = true;
          clearTimeout(firstByteTimeout);
        }

        let merged = value;
        if (leftover && leftover.byteLength > 0) {
          merged = new Uint8Array(leftover.byteLength + value.byteLength);
          merged.set(leftover, 0);
          merged.set(value, leftover.byteLength);
          leftover = null;
        }

        const evenLen = merged.byteLength - (merged.byteLength % 2);
        if (merged.byteLength > evenLen) {
          leftover = merged.slice(evenLen);
        }

        if (evenLen > 0) {
          const playable = merged.slice(0, evenLen);
          allChunks.push(playable);
          nextStartTime = schedulePcmChunk(ctx, playable, nextStartTime, PLAYBACK_RATE);
        }
      }

      clearTimeout(firstByteTimeout);

      if (allChunks.length > 0) {
        const totalLen = allChunks.reduce((acc, c) => acc + c.byteLength, 0);
        const full = new Uint8Array(totalLen);
        let offset = 0;
        for (const c of allChunks) {
          full.set(c, offset);
          offset += c.byteLength;
        }
        if (pcmCache.size > 40) {
          const oldest = pcmCache.keys().next().value;
          if (oldest) pcmCache.delete(oldest);
        }
        pcmCache.set(cacheKey, full);
      }

      if (options.onEnd) {
        const waitMs = Math.max(0, (nextStartTime - ctx.currentTime) * 1000);
        const timer = window.setTimeout(() => {
          if (token === activePlaybackToken) options.onEnd?.();
        }, waitMs);
        activeEndTimers.push(timer);
      }
    })
    .catch(() => {
      clearTimeout(firstByteTimeout);
      if (token === activePlaybackToken && !voiceMuted) {
        speakViaBrowserFallback(cleanText, options.onEnd, token);
      }
    });
}

if (typeof window !== "undefined" && "speechSynthesis" in window) {
  window.speechSynthesis.onvoiceschanged = () => {
    preferredVoice = selectSoftFemaleVoice();
  };
}

export interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [subIndex: number]: { transcript: string };
    };
  };
}

export function getSpeechRecognitionConstructor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function detectWakeWord(transcript: string, caregiverName: string): {
  matched: boolean;
  wakeWord: string;
  commandBody: string;
  hasCommand: boolean;
} {
  const clean = transcript.trim();
  const nameClean = caregiverName.trim();

  const candidateGroups: Array<{ label: string; aliases: string[] }> = [
    ...(nameClean ? [{ label: nameClean, aliases: [nameClean] }] : []),
    {
      label: "Novaen",
      aliases: ["novaenai", "novaen ai", "novaen", "novan", "noven", "nova in", "nova", "carebridge", "care bridge"],
    },
    {
      label: "Help Me",
      aliases: ["help me"],
    },
  ];

  for (const group of candidateGroups) {
    for (const alias of group.aliases) {
      const regex = new RegExp(`\\b${escapeRegex(alias)}\\b`, "i");
      const match = regex.exec(clean);
      if (match) {
        const after = clean
          .slice(match.index + match[0].length)
          .replace(/^[\s,.:;!?-]+/, "")
          .trim();
        return {
          matched: true,
          wakeWord: group.label,
          commandBody: after || clean,
          hasCommand: Boolean(after),
        };
      }
    }
  }
  return { matched: false, wakeWord: "", commandBody: clean, hasCommand: false };
}

export async function urlToBase64(imageUrl: string): Promise<{ base64: string; mimeType: string }> {
  const response = await fetch(imageUrl);
  const blob = await response.blob();
  const mimeType = blob.type || "image/jpeg";
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      const base64 = result.includes(",") ? result.split(",")[1] : result;
      resolve({ base64, mimeType });
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export function formatNowTime(): string {
  return new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
