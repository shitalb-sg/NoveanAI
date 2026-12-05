import { useState } from "react";
import { SeniorView } from "./components/SeniorView";
import { CaregiverView } from "./components/CaregiverView";
import { generateEscalationBrief, routeSpokenCommand } from "./services/api";
import type {
  ActivityEvent,
  AppViewMode,
  CaregiverSettings,
  ConsentSettings,
  EscalationBrief,
  FavoriteApp,
  MedicineSnapshot,
  ScamCheckResult,
  ScamTargetMessage,
  SeniorTool,
  VoiceNote,
} from "./types";
import { formatNowTime, setVoiceCaregiverName, setVoiceMuted, speakCalmly } from "./utils/voice";

const POPUP_PHOTO = "/src/assets/images/screen_popup_alert_1796439929289.jpg";
const MEDICINE_PHOTO = "/src/assets/images/medicine_bottle_clear_1796439928761.jpg";

const INITIAL_APPS: FavoriteApp[] = [
  {
    id: "phone",
    name: "Phone",
    description: "Call family, friends, or your doctor in one tap.",
    color: "#0F766E",
    accentBg: "bg-[#CCFBF1]",
    accentText: "text-[#0F766E]",
    status: "visible",
  },
  {
    id: "messages",
    name: "Messages",
    description: "Read and reply to text messages calmly.",
    color: "#0284C7",
    accentBg: "bg-[#E0F2FE]",
    accentText: "text-[#0369A1]",
    status: "visible",
  },
  {
    id: "photos",
    name: "Photos",
    description: "Look at family pictures and saved moments.",
    color: "#D97706",
    accentBg: "bg-[#FEF3C7]",
    accentText: "text-[#B45309]",
    status: "visible",
  },
  {
    id: "camera",
    name: "Camera",
    description: "Take a photo or show your medicine bottle.",
    color: "#6D28D9",
    accentBg: "bg-[#F3E8FF]",
    accentText: "text-[#6D28D9]",
    status: "visible",
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    description: "Family chats and voice calls with Maya.",
    color: "#15803D",
    accentBg: "bg-[#D1FAE5]",
    accentText: "text-[#047857]",
    status: "hidden_folder",
    folderName: "Extra Apps",
  },
];

const INITIAL_SCAM_MESSAGES: ScamTargetMessage[] = [
  {
    id: "sms",
    sourceLabel: "Latest Text Message (SMS)",
    sender: "+1 (833) 555-0194",
    previewText:
      "USPS Notice: Your package is on hold due to an unpaid $2.95 redelivery fee. Verify card immediately at http://usps-parcel-pay-verify.info to avoid return.",
    receivedAt: "9:42 AM",
  },
  {
    id: "whatsapp",
    sourceLabel: "Latest WhatsApp Message",
    sender: "Maya (Daughter)",
    previewText:
      "Hi Mom! Bringing fresh peaches and soup over around 5:30 PM tonight. Love you!",
    receivedAt: "9:15 AM",
  },
  {
    id: "popup",
    sourceLabel: "Recent Pop-Up / Screen Photo",
    sender: "Browser Pop-Up",
    previewText:
      "URGENT SECURITY ALERT! Your device is severely infected with (3) viruses! Click here to clean now.",
    receivedAt: "Just now",
    imageUrl: POPUP_PHOTO,
  },
];

const INITIAL_NOTES: VoiceNote[] = [
  {
    id: "note-1",
    from: "caregiver",
    senderName: "Maya",
    text: "Did you take your tablet? I am in a meeting, will call you in sometime. Just tell me your reply whenever you're ready.",
    createdAt: "8:30 AM",
    autoRead: true,
  },
  {
    id: "note-2",
    from: "parent",
    senderName: "Mom",
    text: "Good morning sweetheart, I just finished my tea and I'm feeling good today.",
    createdAt: "8:45 AM",
  },
];

const INITIAL_ACTIVITY: ActivityEvent[] = [
  {
    id: "act-1",
    title: "Morning check-in voice note delivered",
    category: "voice_note",
    status: "Resolved",
    detail: "Parent heard Maya's voice note and replied calmly.",
    time: "8:45 AM",
  },
];

const INITIAL_MEDICINE_SNAPSHOTS: MedicineSnapshot[] = [
  {
    id: "med-initial",
    imageUrl: MEDICINE_PHOTO,
    medicationName: "Lisinopril 10mg",
    dosageInstructions: "Take 1 tablet daily by mouth (morning)",
    isClear: true,
    cue: "Clear — saved for family",
    capturedAt: "Yesterday",
  },
];

export function App() {
  const [viewMode, setViewMode] = useState<AppViewMode>("senior");
  const [activeTool, setActiveTool] = useState<SeniorTool>("home");
  const [selectedAppToOpen, setSelectedAppToOpen] = useState<FavoriteApp | null>(null);

  const [caregiverSettings, setCaregiverSettings] = useState<CaregiverSettings>({
    caregiverName: "Maya",
    parentName: "Mom",
    wakeWordListening: true,
    autoEscalateOnFailure: true,
  });

  const [consent, setConsent] = useState<ConsentSettings>({
    cameraHelp: true,
    voiceAndScreenHelp: true,
    caregiverSharing: true,
  });

  const [favoriteApps, setFavoriteApps] = useState<FavoriteApp[]>(INITIAL_APPS);
  const [scamMessages, setScamMessages] = useState<ScamTargetMessage[]>(INITIAL_SCAM_MESSAGES);
  const [selectedScamId, setSelectedScamId] = useState<"sms" | "whatsapp" | "popup" | null>(null);
  const [scamResult, setScamResult] = useState<ScamCheckResult | null>(null);
  const [medicineBlurred, setMedicineBlurred] = useState(false);
  const [medicineSnapshots, setMedicineSnapshots] = useState<MedicineSnapshot[]>(INITIAL_MEDICINE_SNAPSHOTS);
  const [voiceNotes, setVoiceNotes] = useState<VoiceNote[]>(INITIAL_NOTES);
  const [activityLog, setActivityLog] = useState<ActivityEvent[]>(INITIAL_ACTIVITY);
  const [escalationBriefs, setEscalationBriefs] = useState<EscalationBrief[]>([]);

  const [muted, setMuted] = useState(false);
  const [lastSpokenFeedback, setLastSpokenFeedback] = useState("");
  const [isRoutingCommand, setIsRoutingCommand] = useState(false);
  const [isEscalating, setIsEscalating] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  // One-shot triggers for demo presets & voice commands
  const [pendingAppScan, setPendingAppScan] = useState<{
    appId: string;
    simulateFailure: boolean;
    seq: number;
  } | null>(null);
  const [autoTriggerScamId, setAutoTriggerScamId] = useState<"sms" | "whatsapp" | "popup" | null>(null);
  const [scamPromptSeq, setScamPromptSeq] = useState(0);
  const [voiceNotePromptSeq, setVoiceNotePromptSeq] = useState(0);
  const [medicineTrigger, setMedicineTrigger] = useState<{
    seq: number;
    useSampleDemo: boolean;
  } | null>(null);
  const [activePresetName, setActivePresetName] = useState<string | null>(null);
  const [showPresets, setShowPresets] = useState(false);

  const speakAndShow = (message: string, onEnd?: () => void) => {
    setLastSpokenFeedback(message);
    if (consent.voiceAndScreenHelp) {
      speakCalmly(message, onEnd);
    } else {
      onEnd?.();
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setVoiceMuted(next);
  };

  const handleToggleConsent = (key: keyof ConsentSettings) => {
    setConsent((prev) => {
      const nextVal = !prev[key];
      const label =
        key === "cameraHelp"
          ? "Camera Help"
          : key === "voiceAndScreenHelp"
            ? "Voice and Screen Help"
            : `Sharing with ${caregiverSettings.caregiverName}`;
      if (key !== "voiceAndScreenHelp" || nextVal) {
        speakCalmly(`${label} is now ${nextVal ? "on" : "off"}.`);
      }
      return { ...prev, [key]: nextVal };
    });
  };

  const handleRestoreApp = (appId: string, _mode: "folder" | "install") => {
    setFavoriteApps((prev) =>
      prev.map((app) => (app.id === appId ? { ...app, status: "visible" } : app))
    );
  };

  const handleLogResolvedActivity = (
    title: string,
    category: ActivityEvent["category"],
    detail: string
  ) => {
    setActivityLog((prev) => [
      {
        id: `act-${Date.now()}`,
        title,
        category,
        status: "Resolved",
        detail,
        time: formatNowTime(),
      },
      ...prev,
    ]);
  };

  const handleTriggerEscalation = async (params: {
    triggerReason: string;
    issueContext: string;
    stepsAttempted: string[];
    stepsSucceeded: string[];
    stepsFailed: string[];
  }) => {
    setIsEscalating(true);
    setGlobalError(null);
    try {
      const generated = await generateEscalationBrief({
        caregiverName: caregiverSettings.caregiverName,
        parentName: caregiverSettings.parentName,
        triggerReason: params.triggerReason,
        issueContext: params.issueContext,
        stepsAttempted: params.stepsAttempted,
        stepsSucceeded: params.stepsSucceeded,
        stepsFailed: params.stepsFailed,
        recentActivity: activityLog,
      });

      const newBrief: EscalationBrief = {
        id: `brief-${Date.now()}`,
        createdAt: formatNowTime(),
        triggerReason: params.triggerReason,
        caregiverName: caregiverSettings.caregiverName,
        ...generated,
        dispatched: caregiverSettings.autoEscalateOnFailure,
        resolvedByCaregiver: false,
      };

      setEscalationBriefs((prev) => [newBrief, ...prev]);
      setActivityLog((prev) => [
        {
          id: `act-esc-${Date.now()}`,
          title: `Escalated to ${caregiverSettings.caregiverName}: ${params.triggerReason}`,
          category: "escalation",
          status: "Escalated",
          detail: generated.summary,
          time: formatNowTime(),
        },
        ...prev,
      ]);

      speakAndShow(generated.parentReassurance);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Could not generate Caregiver Brief.");
    } finally {
      setIsEscalating(false);
    }
  };

  const resolveAppIdFromText = (text: string, hintedApp?: string): string => {
    const combined = `${hintedApp || ""} ${text}`.toLowerCase();
    if (
      combined.includes("whatsapp") ||
      combined.includes("whats app") ||
      combined.includes("whatapp") ||
      combined.includes("what app")
    ) {
      return "whatsapp";
    }
    if (combined.includes("phone")) return "phone";
    if (combined.includes("message")) return "messages";
    if (combined.includes("photo")) return "photos";
    if (combined.includes("camera")) return "camera";
    return "whatsapp";
  };

  const handleVoiceCommand = async (commandText: string, _viaWakeWord?: string) => {
    setGlobalError(null);

    // Deterministic fast-path: "I can't find / cannot find <app>" immediately starts the reassuring
    // find-and-restore workflow (never asking "I am right here with you" or calling Maya unless restore fails).
    const isLookingForApp =
      /\b(can'?t find|cannot find|where is|missing|lost)\b/i.test(commandText) &&
      !/\bcall\s+(for\s+)?help\b/i.test(commandText);

    if (isLookingForApp) {
      const targetId = resolveAppIdFromText(commandText);
      setActiveTool("find_app");
      setPendingAppScan({
        appId: targetId,
        simulateFailure: false,
        seq: Date.now(),
      });
      return;
    }

    setIsRoutingCommand(true);
    const missingNames = favoriteApps.filter((a) => a.status !== "visible").map((a) => a.name);

    try {
      const routed = await routeSpokenCommand({
        transcript: commandText,
        caregiverName: caregiverSettings.caregiverName,
        missingApps: missingNames,
      });

      switch (routed.intent) {
        case "find_app": {
          const targetId = resolveAppIdFromText(commandText, routed.targetApp);
          setActiveTool("find_app");
          setPendingAppScan({
            appId: targetId,
            simulateFailure: false,
            seq: Date.now(),
          });
          break;
        }
        case "scam_check": {
          const lowerCmd = commandText.toLowerCase();
          const chosenId: "sms" | "whatsapp" | "popup" | null =
            /\b(whatsapp|whats app|whatapp|what app)\b/.test(lowerCmd)
              ? "whatsapp"
              : /\b(pop\s*-?\s*up|popup|alert|virus)\b/.test(lowerCmd)
                ? "popup"
                : /\b(sms|delivery|usps|package|parcel)\b/.test(lowerCmd) ||
                    (activeTool === "scam_check" && /\b(text|message|first|one)\b/.test(lowerCmd))
                  ? "sms"
                  : null;

          setScamResult(null);
          setSelectedScamId(null);
          setActiveTool("scam_check");
          if (chosenId) {
            setAutoTriggerScamId(chosenId);
          } else {
            setScamPromptSeq((n) => n + 1);
          }
          break;
        }
        case "medicine_check":
          setMedicineBlurred(false);
          setActiveTool("medicine");
          setMedicineTrigger({ seq: Date.now(), useSampleDemo: false });
          break;
        case "troubleshoot":
          speakAndShow(routed.spokenReply);
          setActiveTool("troubleshoot");
          break;
        case "voice_notes":
          setActiveTool("voice_notes");
          setVoiceNotePromptSeq((n) => n + 1);
          break;
        case "call_for_help":
          speakAndShow(routed.spokenReply);
          await handleTriggerEscalation({
            triggerReason: `Parent said "${commandText}"`,
            issueContext: `${caregiverSettings.parentName} used voice command asking for immediate human help.`,
            stepsAttempted: ["Recognized urgent voice wake-word request"],
            stepsSucceeded: ["Responded calmly in soft caregiver voice"],
            stepsFailed: ["Requires direct human attention from caregiver"],
          });
          break;
        default:
          speakAndShow(routed.spokenReply);
          break;
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Could not process voice command.");
    } finally {
      setIsRoutingCommand(false);
    }
  };

  const handleSendCaregiverNote = (text: string, autoRead: boolean) => {
    const newNote: VoiceNote = {
      id: `note-cg-${Date.now()}`,
      from: "caregiver",
      senderName: caregiverSettings.caregiverName,
      text,
      createdAt: formatNowTime(),
      autoRead,
    };
    setVoiceNotes((prev) => [newNote, ...prev]);
    handleLogResolvedActivity(
      `${caregiverSettings.caregiverName} sent a voice note`,
      "voice_note",
      text
    );
    if (autoRead && viewMode === "senior") {
      speakAndShow(`New message from ${caregiverSettings.caregiverName}: ${text}`);
    }
  };

  const handleSendParentReply = (text: string, audioUrl?: string) => {
    const newReply: VoiceNote = {
      id: `note-parent-${Date.now()}`,
      from: "parent",
      senderName: caregiverSettings.parentName,
      text,
      createdAt: formatNowTime(),
      audioUrl,
    };
    setVoiceNotes((prev) => [newReply, ...prev]);
    handleLogResolvedActivity(
      `${caregiverSettings.parentName} sent a voice reply`,
      "voice_note",
      text
    );
  };

  const handleSaveMedicineSnapshot = (snapshot: MedicineSnapshot) => {
    if (!consent.caregiverSharing) return;
    setMedicineSnapshots((prev) => [snapshot, ...prev]);
  };

  // One-click Demo Presets
  const runDemoPreset = (
    preset:
      | "whatsapp_missing"
      | "unfixable_app"
      | "voice_reply"
      | "blurry_medicine"
      | "suspicious_delivery"
  ) => {
    setGlobalError(null);
    setActivePresetName(preset);
    setViewMode("senior");

    if (preset === "whatsapp_missing") {
      setFavoriteApps((prev) =>
        prev.map((a) =>
          a.id === "whatsapp" ? { ...a, status: "hidden_folder", folderName: "Extra Apps" } : a
        )
      );
      setActiveTool("find_app");
      setPendingAppScan({ appId: "whatsapp", simulateFailure: false, seq: Date.now() });
    } else if (preset === "unfixable_app") {
      setFavoriteApps((prev) =>
        prev.map((a) => (a.id === "whatsapp" ? { ...a, status: "uninstalled" } : a))
      );
      setActiveTool("find_app");
      setPendingAppScan({ appId: "whatsapp", simulateFailure: true, seq: Date.now() });
    } else if (preset === "voice_reply") {
      const incoming: VoiceNote = {
        id: `note-demo-${Date.now()}`,
        from: "caregiver",
        senderName: caregiverSettings.caregiverName,
        text: "Did you take your tablet? I am in a meeting, will call you in sometime. Just tell me your reply whenever you're ready.",
        createdAt: formatNowTime(),
        autoRead: true,
      };
      setVoiceNotes((prev) => [incoming, ...prev]);
      setActiveTool("voice_notes");
      setVoiceNotePromptSeq((n) => n + 1);
    } else if (preset === "blurry_medicine") {
      setMedicineBlurred(true);
      setActiveTool("medicine");
      setMedicineTrigger({ seq: Date.now(), useSampleDemo: true });
    } else if (preset === "suspicious_delivery") {
      const deliverySms: ScamTargetMessage = {
        id: "sms",
        sourceLabel: "Latest Text Message (SMS)",
        sender: "+1 (833) 555-0194",
        previewText:
          "USPS Delivery Alert: Your parcel cannot be delivered without a $2.95 address confirmation fee. Tap http://usps-redeliver-now.info within 2 hours.",
        receivedAt: formatNowTime(),
      };
      setScamMessages((prev) => prev.map((m) => (m.id === "sms" ? deliverySms : m)));
      setScamResult(null);
      setSelectedScamId(null);
      setAutoTriggerScamId(null);
      setActiveTool("scam_check");
      setScamPromptSeq((n) => n + 1);
    }
  };

  const unresolvedCount = escalationBriefs.filter((b) => !b.resolvedByCaregiver).length;

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#1C1917] flex flex-col">
      {/* Top Bar: NovaenAI brand + Senior/Caregiver side-by-side + Presets toggle for clean demo recording */}
      <header className="sticky top-0 z-30 bg-[#FAF8F5]/95 backdrop-blur-md border-b border-[#E5E0D8]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 sm:gap-4 shrink-0">
            <button
              type="button"
              onClick={() => {
                setViewMode("senior");
                setActiveTool("home");
              }}
              className="text-left cursor-pointer group"
            >
              <span className="block font-display text-xl font-extrabold tracking-tight text-[#0F766E] leading-tight whitespace-nowrap">
                NovaenAI
              </span>
              <span className="block text-xs text-[#57534E] font-medium whitespace-nowrap">
                Simplified care for your loved one
              </span>
            </button>

            {/* Senior View & Caregiver View side by side */}
            <div
              role="group"
              aria-label="View Mode Switcher"
              className="inline-flex items-center p-1 bg-[#EAE5DC] rounded-xl shrink-0"
            >
              <button
                type="button"
                onClick={() => setViewMode("senior")}
                className={`min-h-[36px] px-3 sm:px-4 py-1.5 rounded-lg font-display font-semibold text-xs sm:text-sm whitespace-nowrap transition-colors cursor-pointer ${
                  viewMode === "senior"
                    ? "bg-white text-[#1C1917] shadow-sm"
                    : "text-[#57534E] hover:text-[#1C1917]"
                }`}
              >
                Senior View
              </button>
              <button
                type="button"
                onClick={() => setViewMode("caregiver")}
                className={`min-h-[36px] px-3 sm:px-4 py-1.5 rounded-lg font-display font-semibold text-xs sm:text-sm whitespace-nowrap transition-colors cursor-pointer ${
                  viewMode === "caregiver"
                    ? "bg-white text-[#1C1917] shadow-sm"
                    : "text-[#57534E] hover:text-[#1C1917]"
                }`}
              >
                Caregiver View{unresolvedCount > 0 ? ` (${unresolvedCount})` : ""}
              </button>
            </div>
          </div>

          {/* Demo Presets toggle + optional tabs for clean demo recording */}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {showPresets && (
              <div
                role="tablist"
                aria-label="Demo Presets"
                className="flex flex-wrap items-center justify-end gap-1.5 p-1 bg-[#F2EFE9] border border-[#E5E0D8] rounded-xl"
              >
                {[
                  { id: "whatsapp_missing" as const, label: "WhatsApp missing" },
                  { id: "unfixable_app" as const, label: "Unfixable app" },
                  { id: "voice_reply" as const, label: "Maya voice note" },
                  { id: "blurry_medicine" as const, label: "Blurry medicine" },
                  { id: "suspicious_delivery" as const, label: "Suspicious text" },
                ].map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    role="tab"
                    aria-selected={activePresetName === preset.id}
                    onClick={() => runDemoPreset(preset.id)}
                    className={`min-h-[34px] px-2.5 sm:px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      activePresetName === preset.id
                        ? "bg-[#0F766E] text-white shadow-sm"
                        : "bg-white/80 hover:bg-white text-[#1C1917]"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowPresets((v) => !v)}
              aria-expanded={showPresets}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#F2EFE9] hover:bg-[#E7E2D8] border border-[#E5E0D8] text-xs font-semibold text-[#57534E] hover:text-[#1C1917] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {showPresets ? "Hide Presets" : "Show Presets"}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-6">

        {globalError && (
          <div role="alert" className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] p-4 text-sm font-medium text-[#991B1B]">
            {globalError}
          </div>
        )}

        {viewMode === "senior" ? (
          <SeniorView
            caregiverSettings={caregiverSettings}
            consent={consent}
            onToggleConsent={handleToggleConsent}
            favoriteApps={favoriteApps}
            onRestoreApp={handleRestoreApp}
            activeTool={activeTool}
            onSelectTool={setActiveTool}
            selectedAppToOpen={selectedAppToOpen}
            onOpenFavoriteApp={(app) => {
              setSelectedAppToOpen(app);
              speakAndShow(`Opening ${app.name}.`);
            }}
            onCloseFavoriteApp={() => setSelectedAppToOpen(null)}
            onQuickActionFeedback={(msg) => {
              setLastSpokenFeedback(msg);
              handleLogResolvedActivity(msg, "app_recovery", msg);
            }}
            scamMessages={scamMessages}
            selectedScamId={selectedScamId}
            scamResult={scamResult}
            onSetScamResult={(result, sourceId) => {
              setScamResult(result);
              setSelectedScamId(sourceId);
            }}
            medicineBlurred={medicineBlurred}
            onSetMedicineBlurred={setMedicineBlurred}
            onSaveMedicineSnapshot={handleSaveMedicineSnapshot}
            voiceNotes={voiceNotes}
            onSendParentReply={handleSendParentReply}
            voiceMuted={muted}
            onToggleMute={toggleMute}
            lastSpokenFeedback={lastSpokenFeedback}
            onSpeakAndShow={speakAndShow}
            onVoiceCommand={handleVoiceCommand}
            isRoutingCommand={isRoutingCommand}
            onTriggerEscalation={handleTriggerEscalation}
            latestEscalationBrief={escalationBriefs[0] ?? null}
            isEscalating={isEscalating}
            onLogResolvedActivity={handleLogResolvedActivity}
            pendingAppScan={pendingAppScan}
            onClearPendingAppScan={() => setPendingAppScan(null)}
            autoTriggerScamId={autoTriggerScamId}
            onClearAutoScam={() => setAutoTriggerScamId(null)}
            scamPromptSeq={scamPromptSeq}
            voiceNotePromptSeq={voiceNotePromptSeq}
            medicineTrigger={medicineTrigger}
            onClearMedicineTrigger={() => setMedicineTrigger(null)}
          />
        ) : (
          <CaregiverView
            settings={caregiverSettings}
            onUpdateSettings={(next) => {
              if (next.caregiverName) {
                setVoiceCaregiverName(next.caregiverName);
              }
              setCaregiverSettings((prev) => ({ ...prev, ...next }));
            }}
            consent={consent}
            escalationBriefs={escalationBriefs}
            onDispatchBrief={(briefId) =>
              setEscalationBriefs((prev) =>
                prev.map((b) => (b.id === briefId ? { ...b, dispatched: true } : b))
              )
            }
            onResolveBrief={(briefId) =>
              setEscalationBriefs((prev) =>
                prev.map((b) => (b.id === briefId ? { ...b, resolvedByCaregiver: true } : b))
              )
            }
            onTriggerTestEscalation={() =>
              handleTriggerEscalation({
                triggerReason: "Caregiver simulated auto-escalation test",
                issueContext: `${caregiverSettings.parentName} encountered a screen pop-up that stayed unresponsive after guided step 1.`,
                stepsAttempted: [
                  "Opened calm step-by-step troubleshooting",
                  "Asked parent to tap Back or Home",
                ],
                stepsSucceeded: ["Kept parent calm with soft voice guidance"],
                stepsFailed: ["Screen remained unresponsive after initial guided step"],
              })
            }
            isEscalating={isEscalating}
            activityLog={activityLog}
            medicineSnapshots={medicineSnapshots}
            voiceNotes={voiceNotes}
            onSendCaregiverNote={handleSendCaregiverNote}
          />
        )}
      </main>
    </div>
  );
}

export default App;
