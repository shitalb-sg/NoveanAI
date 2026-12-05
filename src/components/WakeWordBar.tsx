import React, { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Send, Volume2, VolumeX, PhoneCall } from "lucide-react";
import {
  detectWakeWord,
  getSpeechRecognitionConstructor,
  type SpeechRecognitionLike,
} from "../utils/voice";

interface WakeWordBarProps {
  caregiverName: string;
  wakeWordListeningEnabled: boolean;
  voiceConsentEnabled: boolean;
  voiceMuted: boolean;
  onToggleMute: () => void;
  onSpeakAndShow: (message: string, onEnd?: () => void) => void;
  onCommandSubmit: (commandText: string, viaWakeWord?: string) => Promise<void>;
  onCallForHelp: () => void;
  isProcessing: boolean;
  lastSpokenFeedback: string;
  onUnpromptedTranscript?: (transcript: string) => boolean;
  pauseWakeListener?: boolean;
}

export const WakeWordBar: React.FC<WakeWordBarProps> = ({
  caregiverName,
  wakeWordListeningEnabled,
  voiceConsentEnabled,
  voiceMuted,
  onToggleMute,
  onSpeakAndShow,
  onCommandSubmit,
  onCallForHelp,
  isProcessing,
  lastSpokenFeedback,
  onUnpromptedTranscript,
  pauseWakeListener = false,
}) => {
  const [micActive, setMicActive] = useState(false);
  const [micUnavailableReason, setMicUnavailableReason] = useState<string | null>(null);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [manualInput, setManualInput] = useState("");
  const [detectedWakeLabel, setDetectedWakeLabel] = useState<string | null>(null);
  const [isSpeakingAssurance, setIsSpeakingAssurance] = useState(false);
  const [awaitingFollowUpLabel, setAwaitingFollowUpLabel] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const lastHandledRef = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const awaitingAfterWakeRef = useRef<{ wakeWord: string; expiresAt: number } | null>(null);
  const wakePauseTimerRef = useRef<number | null>(null);
  const pendingWakeTextRef = useRef("");

  const canListen =
    wakeWordListeningEnabled && voiceConsentEnabled && !pauseWakeListener && !isSpeakingAssurance;

  const clearWakePauseTimer = () => {
    if (wakePauseTimerRef.current !== null) {
      window.clearTimeout(wakePauseTimerRef.current);
      wakePauseTimerRef.current = null;
    }
    pendingWakeTextRef.current = "";
  };

  const stopRecognizer = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {
        // ignore abort errors
      }
      recognitionRef.current = null;
    }
    setMicActive(false);
  };

  const triggerAssuringWakeResponse = (wakeLabel: string) => {
    clearWakePauseTimer();
    setDetectedWakeLabel(wakeLabel);
    setAwaitingFollowUpLabel(wakeLabel);
    awaitingAfterWakeRef.current = {
      wakeWord: wakeLabel,
      expiresAt: Date.now() + 20000,
    };

    const assuranceText =
      wakeLabel === "Help Me"
        ? `I'm right here with you, and I'm listening. Tell me what you need help with, or say Call ${caregiverName}.`
        : `I'm right here with you, and I'm listening. How can I help you?`;

    setIsSpeakingAssurance(true);
    onSpeakAndShow(assuranceText, () => {
      awaitingAfterWakeRef.current = {
        wakeWord: wakeLabel,
        expiresAt: Date.now() + 20000,
      };
      setIsSpeakingAssurance(false);
    });
  };

  const startRecognizer = () => {
    if (!canListen) return;
    const SpeechRec = getSpeechRecognitionConstructor();
    if (!SpeechRec) {
      setMicUnavailableReason(
        "Voice listening is unavailable in this browser. Tap any spoken example below or type what you need."
      );
      setMicActive(false);
      return;
    }

    try {
      stopRecognizer();
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = "en-US";

      rec.onresult = (event) => {
        let combined = "";
        let isFinalResult = false;
        for (let i = event.resultIndex; i < event.results.length; i++) {
          combined += event.results[i][0]?.transcript ?? "";
          if (event.results[i].isFinal) {
            isFinalResult = true;
          }
        }
        const trimmed = combined.trim();
        setLiveTranscript(trimmed);

        // If Mom paused briefly after "Maya" and started continuing ("I cannot find WhatsApp"), cancel the bare-wake timer
        if (
          wakePauseTimerRef.current !== null &&
          trimmed &&
          trimmed.toLowerCase() !== pendingWakeTextRef.current.toLowerCase()
        ) {
          clearWakePauseTimer();
        }

        if (!isFinalResult || !trimmed) return;

        const now = Date.now();
        const isDuplicate =
          trimmed === lastHandledRef.current.text && now - lastHandledRef.current.at < 2000;
        if (isDuplicate) return;

        const parsed = detectWakeWord(trimmed, caregiverName);
        if (parsed.matched && parsed.hasCommand) {
          clearWakePauseTimer();
          awaitingAfterWakeRef.current = null;
          setAwaitingFollowUpLabel(null);
          lastHandledRef.current = { text: trimmed, at: now };
          setDetectedWakeLabel(parsed.wakeWord);
          void onCommandSubmit(parsed.commandBody, parsed.wakeWord);
          setTimeout(() => setDetectedWakeLabel(null), 3500);
        } else if (parsed.matched && !parsed.hasCommand) {
          // Mom said just "Maya", "Novaen", or "Help Me" — wait 650ms in case she continues, else give assuring reply & listen
          lastHandledRef.current = { text: trimmed, at: now };
          setDetectedWakeLabel(parsed.wakeWord);
          awaitingAfterWakeRef.current = {
            wakeWord: parsed.wakeWord,
            expiresAt: now + 20000,
          };
          clearWakePauseTimer();
          pendingWakeTextRef.current = trimmed;
          wakePauseTimerRef.current = window.setTimeout(() => {
            wakePauseTimerRef.current = null;
            pendingWakeTextRef.current = "";
            triggerAssuringWakeResponse(parsed.wakeWord);
          }, 650);
        } else if (
          awaitingAfterWakeRef.current &&
          now < awaitingAfterWakeRef.current.expiresAt
        ) {
          clearWakePauseTimer();
          const wake = awaitingAfterWakeRef.current.wakeWord;
          awaitingAfterWakeRef.current = null;
          setAwaitingFollowUpLabel(null);
          lastHandledRef.current = { text: trimmed, at: now };
          setDetectedWakeLabel(wake);
          void onCommandSubmit(trimmed, wake);
          setTimeout(() => setDetectedWakeLabel(null), 3500);
        } else if (/\b(can'?t find|cannot find|where is)\b/i.test(trimmed)) {
          // Even if the mic clipped the opening wake word, always help find a missing app
          clearWakePauseTimer();
          lastHandledRef.current = { text: trimmed, at: now };
          setDetectedWakeLabel(caregiverName);
          void onCommandSubmit(trimmed, caregiverName);
          setTimeout(() => setDetectedWakeLabel(null), 3500);
        } else if (onUnpromptedTranscript && onUnpromptedTranscript(trimmed)) {
          lastHandledRef.current = { text: trimmed, at: now };
        }
      };

      rec.onerror = (ev) => {
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
          setMicUnavailableReason(
            "Microphone access is turned off in this window. Use the large example buttons below or type a request."
          );
          stopRecognizer();
        } else if (ev.error === "audio-capture") {
          setMicUnavailableReason(
            "No microphone was found on this device. Tap any spoken example below instead."
          );
          stopRecognizer();
        }
      };

      rec.onend = () => {
        if (canListen && recognitionRef.current) {
          try {
            rec.start();
          } catch {
            setMicActive(false);
          }
        } else {
          setMicActive(false);
        }
      };

      recognitionRef.current = rec;
      rec.start();
      setMicUnavailableReason(null);
      setMicActive(true);
    } catch {
      setMicUnavailableReason(
        "Voice listening could not start automatically. Tap any spoken example below."
      );
      setMicActive(false);
    }
  };

  useEffect(() => {
    if (pauseWakeListener) {
      clearWakePauseTimer();
      setIsSpeakingAssurance(false);
      setAwaitingFollowUpLabel(null);
    }
  }, [pauseWakeListener]);

  useEffect(() => {
    if (!canListen) {
      stopRecognizer();
      return;
    }
    startRecognizer();
    return () => {
      stopRecognizer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canListen, caregiverName]);

  useEffect(() => {
    return () => {
      clearWakePauseTimer();
      stopRecognizer();
    };
  }, []);

  const handleTapSpeak = () => {
    if (!voiceConsentEnabled) {
      setMicUnavailableReason("Turn on 'Voice & Screen Help' below to use the microphone.");
      return;
    }
    if (micActive) {
      stopRecognizer();
    } else {
      startRecognizer();
    }
  };

  const handleManualSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim() || isProcessing) return;
    const text = manualInput.trim();
    setManualInput("");
    const parsed = detectWakeWord(text, caregiverName);
    if (parsed.matched && !parsed.hasCommand) {
      triggerAssuringWakeResponse(parsed.wakeWord);
      return;
    }
    void onCommandSubmit(
      parsed.matched ? parsed.commandBody : text,
      parsed.matched ? parsed.wakeWord : caregiverName
    );
  };

  const examplePrompts = [
    {
      label: `"${caregiverName}, I can't find WhatsApp"`,
      command: `${caregiverName}, I can't find WhatsApp`,
      wake: caregiverName,
    },
    {
      label: `"Novaen, what is this message?"`,
      command: `Novaen, what is this message?`,
      wake: "Novaen",
    },
    {
      label: `"${caregiverName}, show my medicine"`,
      command: `${caregiverName}, show my medicine`,
      wake: caregiverName,
    },
    {
      label: `"Novaen, call for help"`,
      command: `Novaen, call for help`,
      wake: "Help Me",
      urgent: true,
    },
  ];

  return (
    <section
      aria-label="Voice Wake Word Assistant"
      className="rounded-3xl bg-white border border-[#E5E0D8] p-5 sm:p-6 shadow-sm"
    >
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm font-medium text-[#57534E]">
            <span>
              {pauseWakeListener
                ? "Listening inside active helper"
                : isSpeakingAssurance
                  ? "Speaking calmly — listening right after"
                  : awaitingFollowUpLabel && micActive
                    ? `Listening after "${awaitingFollowUpLabel}" — go ahead`
                    : micActive
                      ? "Listening calmly for your voice"
                      : canListen
                        ? "Tap Speak or choose an example"
                        : "Voice listening paused"}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Say <strong className="text-[#0F766E]">“{caregiverName}”</strong> or{" "}
              <strong className="text-[#0F766E]">“Novaen”</strong> or{" "}
              <strong className="text-[#B91C1C]">“Help Me”</strong>
            </span>
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1C1917] tracking-tight">
            Just Say {caregiverName} or Novaen or Help Me
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleTapSpeak}
            disabled={!voiceConsentEnabled}
            className={`min-h-[52px] px-5 py-3 rounded-2xl font-display font-semibold text-base flex items-center gap-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              micActive
                ? "bg-[#0F766E] text-white hover:bg-[#0D655E]"
                : "bg-[#F2EFE9] text-[#1C1917] hover:bg-[#E7E2D8] disabled:opacity-50"
            }`}
          >
            {micActive ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
            <span>{micActive ? "Listening Now" : "Tap to Speak"}</span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={voiceMuted ? "Turn spoken voice on" : "Mute spoken voice"}
            className="min-h-[52px] min-w-[52px] px-4 py-3 rounded-2xl bg-[#F2EFE9] hover:bg-[#E7E2D8] text-[#1C1917] font-medium text-sm flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {voiceMuted ? <VolumeX className="w-5 h-5 text-[#78716C]" /> : <Volume2 className="w-5 h-5 text-[#0F766E]" />}
            <span>{voiceMuted ? "Voice Off" : "Voice On"}</span>
          </button>

          <button
            type="button"
            onClick={onCallForHelp}
            className="min-h-[52px] px-5 py-3 rounded-2xl bg-[#B91C1C] hover:bg-[#991B1B] text-white font-display font-semibold text-base flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <PhoneCall className="w-5 h-5" />
            <span>Call {caregiverName}</span>
          </button>
        </div>
      </div>

      {/* Live transcript or calm voice feedback */}
      {(detectedWakeLabel || liveTranscript || lastSpokenFeedback || micUnavailableReason) && (
        <div className="mt-4 pt-4 border-t border-[#EFECE6] space-y-2">
          {detectedWakeLabel && (
            <p className="text-sm font-semibold text-[#0F766E]">
              Heard wake word: “{detectedWakeLabel}”
            </p>
          )}
          {liveTranscript && (
            <p className="text-base text-[#44403C]">
              Heard: <span className="font-medium text-[#1C1917]">“{liveTranscript}”</span>
            </p>
          )}
          {lastSpokenFeedback && (
            <div className="rounded-2xl bg-[#F0FDFA] border border-[#CCFBF1] px-4 py-3 text-base sm:text-lg text-[#134E4A] font-medium">
              {lastSpokenFeedback}
            </div>
          )}
          {micUnavailableReason && (
            <p className="text-sm text-[#78716C]">{micUnavailableReason}</p>
          )}
        </div>
      )}

      {/* One-tap spoken example fallbacks */}
      <div className="mt-4 pt-4 border-t border-[#EFECE6]">
        <p className="text-sm font-medium text-[#57534E] mb-2.5">
          Try saying, or tap a spoken command directly:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {examplePrompts.map((item) => (
            <button
              key={item.label}
              type="button"
              disabled={isProcessing}
              onClick={() => void onCommandSubmit(item.command, item.wake)}
              className={`min-h-[48px] px-4 py-2.5 rounded-xl text-left text-sm sm:text-base font-medium transition-colors cursor-pointer disabled:opacity-60 ${
                item.urgent
                  ? "bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] border border-[#FECACA]"
                  : "bg-[#FAF8F5] hover:bg-[#F0ECE4] text-[#1C1917] border border-[#E5E0D8]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Simple type-what-you-need fallback */}
        <form onSubmit={handleManualSend} className="mt-3 flex flex-col sm:flex-row gap-2.5">
          <label htmlFor="parent-voice-fallback" className="sr-only">
            Type what you need help with
          </label>
          <input
            id="parent-voice-fallback"
            type="text"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            placeholder={`Or type here, like "${caregiverName}, I can't hear my friend"`}
            className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FAF8F5] border border-[#D6D3CD] text-base text-[#1C1917] placeholder:text-[#78716C]"
          />
          <button
            type="submit"
            disabled={isProcessing || !manualInput.trim()}
            className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[#1C1917] hover:bg-[#292524] disabled:opacity-40 text-white font-semibold text-base flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>{isProcessing ? "Thinking..." : "Ask Now"}</span>
          </button>
        </form>
      </div>
    </section>
  );
};
