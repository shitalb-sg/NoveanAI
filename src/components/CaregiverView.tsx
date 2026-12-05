import React, { useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Mic,
  Play,
  Send,
  Settings2,
  Sparkles,
  Square,
  Volume2,
} from "lucide-react";
import type {
  ActivityEvent,
  CaregiverSettings,
  ConsentSettings,
  EscalationBrief,
  MedicineSnapshot,
  VoiceNote,
} from "../types";
import { generateCaregiverSummary } from "../services/api";
import { getSpeechRecognitionConstructor, speakCalmly, type SpeechRecognitionLike } from "../utils/voice";

const CAREGIVER_AVATAR = "/src/assets/images/avatar_caregiver_maya_1796439928243.jpg";
const PARENT_AVATAR = "/src/assets/images/avatar_senior_parent_1796439928161.jpg";

interface CaregiverViewProps {
  settings: CaregiverSettings;
  onUpdateSettings: (next: Partial<CaregiverSettings>) => void;
  consent: ConsentSettings;
  escalationBriefs: EscalationBrief[];
  onDispatchBrief: (briefId: string) => void;
  onResolveBrief: (briefId: string) => void;
  onTriggerTestEscalation: () => Promise<void>;
  isEscalating: boolean;
  activityLog: ActivityEvent[];
  medicineSnapshots: MedicineSnapshot[];
  voiceNotes: VoiceNote[];
  onSendCaregiverNote: (text: string, autoRead: boolean) => void;
}

export const CaregiverView: React.FC<CaregiverViewProps> = ({
  settings,
  onUpdateSettings,
  consent,
  escalationBriefs,
  onDispatchBrief,
  onResolveBrief,
  onTriggerTestEscalation,
  isEscalating,
  activityLog,
  medicineSnapshots,
  voiceNotes,
  onSendCaregiverNote,
}) => {
  const [activityFilter, setActivityFilter] = useState<"All" | "Resolved" | "Escalated">("All");
  const [copiedBriefId, setCopiedBriefId] = useState<string | null>(null);

  // Caregiver outgoing note
  const [noteText, setNoteText] = useState("");
  const [autoReadNote, setAutoReadNote] = useState(true);
  const [noteSentToast, setNoteSentToast] = useState(false);
  const [isRecordingNote, setIsRecordingNote] = useState(false);
  const recogRef = React.useRef<SpeechRecognitionLike | null>(null);

  // Caregiver Summary
  const [summaryText, setSummaryText] = useState<string>("");
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const activeBrief = escalationBriefs[0] ?? null;
  const parentNotes = voiceNotes.filter((n) => n.from === "parent");

  const filteredActivity = activityLog.filter((item) => {
    if (activityFilter === "All") return true;
    return item.status === activityFilter;
  });

  const resolvedCount = activityLog.filter((a) => a.status === "Resolved").length;
  const escalatedCount = activityLog.filter((a) => a.status === "Escalated").length;

  const formatBriefAsTxt = (brief: EscalationBrief): string => {
    return [
      "NOVAENAI — CAREGIVER ESCALATION BRIEF",
      `Generated: ${brief.createdAt}`,
      `Caregiver: ${brief.caregiverName} · Parent: ${settings.parentName}`,
      `Trigger: ${brief.triggerReason}`,
      "------------------------------------------------------------",
      "",
      "1. SUMMARY",
      brief.summary,
      "",
      "2. WHAT HAPPENED",
      brief.whatHappened,
      "",
      "3. WHAT AI TRIED",
      brief.whatAiTried,
      "",
      "4. WHAT SUCCEEDED",
      brief.whatSucceeded,
      "",
      "5. WHAT FAILED",
      brief.whatFailed,
      "",
      "6. RECOMMENDED NEXT ACTION",
      brief.recommendedNextAction,
      "",
      "------------------------------------------------------------",
      `Status: ${brief.resolvedByCaregiver ? "Resolved by Caregiver" : brief.dispatched ? "Dispatched to Caregiver" : "Pending Review"}`,
    ].join("\n");
  };

  const handleCopyBrief = async (brief: EscalationBrief) => {
    await navigator.clipboard.writeText(formatBriefAsTxt(brief));
    setCopiedBriefId(brief.id);
    setTimeout(() => setCopiedBriefId(null), 2200);
  };

  const handleExportBriefTxt = (brief: EscalationBrief) => {
    const content = formatBriefAsTxt(brief);
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `carebridge-brief-${dateStamp}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleSendNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    onSendCaregiverNote(noteText.trim(), autoReadNote);
    setNoteText("");
    setNoteSentToast(true);
    setTimeout(() => setNoteSentToast(false), 3000);
  };

  const toggleDictateNote = () => {
    if (isRecordingNote) {
      recogRef.current?.stop();
      recogRef.current = null;
      setIsRecordingNote(false);
      return;
    }
    const SpeechRec = getSpeechRecognitionConstructor();
    if (!SpeechRec) {
      setNoteText(`Hi ${settings.parentName}, just checking in — did everything go okay with your morning routine?`);
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = "en-US";
      rec.onresult = (ev) => {
        let txt = "";
        for (let i = 0; i < ev.results.length; i++) {
          txt += ev.results[i][0]?.transcript ?? "";
        }
        setNoteText(txt.trim());
      };
      rec.onerror = () => setIsRecordingNote(false);
      rec.start();
      recogRef.current = rec;
      setIsRecordingNote(true);
    } catch {
      setIsRecordingNote(false);
    }
  };

  const handleGenerateSummary = async () => {
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const res = await generateCaregiverSummary({
        caregiverName: settings.caregiverName,
        parentName: settings.parentName,
        activityLog,
        medicineSnapshots,
        parentNotes,
      });
      setSummaryText(res.summaryText);
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : "Could not generate summary.");
    } finally {
      setSummaryLoading(false);
    }
  };

  const handleCopySummary = async () => {
    if (!summaryText) return;
    await navigator.clipboard.writeText(summaryText);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2200);
  };

  return (
    <div className="space-y-6">
      {/* Caregiver Overview Header */}
      <section className="rounded-2xl bg-white border border-[#E5E0D8] p-5 sm:p-6 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
        <div className="flex items-center gap-4">
          <img
            src={CAREGIVER_AVATAR}
            alt={settings.caregiverName}
            referrerPolicy="no-referrer"
            className="w-14 h-14 rounded-2xl object-cover border border-[#E5E0D8]"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#78716C] font-mono tabular-nums">
              <span>Family Summary Mode</span>
              <span aria-hidden="true">·</span>
              <span>Parent: {settings.parentName}</span>
              <span aria-hidden="true">·</span>
              <span>Wake Word: “{settings.caregiverName}”</span>
            </div>
            <h2 className="font-display text-2xl font-bold text-[#1C1917] mt-0.5">
              {settings.caregiverName}’s Caregiver Console
            </h2>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4 sm:gap-6 pt-3 lg:pt-0 border-t lg:border-t-0 border-[#EFECE6]">
          <div>
            <p className="text-xs text-[#78716C]">Resolved</p>
            <p className="font-display text-2xl font-bold text-[#059669] tabular-nums">{resolvedCount}</p>
          </div>
          <div>
            <p className="text-xs text-[#78716C]">Escalated</p>
            <p className="font-display text-2xl font-bold text-[#B91C1C] tabular-nums">{escalatedCount}</p>
          </div>
          <div>
            <p className="text-xs text-[#78716C]">Med Snapshots</p>
            <p className="font-display text-2xl font-bold text-[#1C1917] tabular-nums">
              {medicineSnapshots.length}
            </p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left / Main Column: AI Auto-Escalation Brief + Activity Log */}
        <div className="lg:col-span-7 space-y-6">
          {/* AI Auto-Escalation 6-Part Caregiver Brief */}
          <section
            aria-label="AI Auto-Escalation Caregiver Brief"
            className="rounded-2xl bg-white border border-[#E5E0D8] p-5 sm:p-6 shadow-sm space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#78716C]">
                  Antigravity AI Auto-Escalation · 6-Part Structured Brief
                </p>
                <h3 className="font-display text-xl font-bold text-[#1C1917]">
                  Caregiver Escalation Brief
                </h3>
              </div>
              <button
                type="button"
                disabled={isEscalating}
                onClick={() => void onTriggerTestEscalation()}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F2EFE9] hover:bg-[#E7E2D8] text-[#1C1917] font-semibold text-sm whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {isEscalating ? "Antigravity Generating..." : "Simulate Auto-Escalation"}
              </button>
            </div>

            {isEscalating && (
              <div className="rounded-xl bg-[#F0FDFA] border border-[#99F6E4] p-4 text-sm text-[#134E4A] font-medium">
                Antigravity is reviewing recent activity and compiling the 6-part Caregiver Brief...
              </div>
            )}

            {activeBrief ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EFECE6] text-xs text-[#57534E]">
                  <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                    <span
                      className={`font-sans font-semibold ${
                        activeBrief.resolvedByCaregiver ? "text-[#059669]" : "text-[#B91C1C]"
                      }`}
                    >
                      {activeBrief.resolvedByCaregiver
                        ? "Resolved by Caregiver"
                        : activeBrief.dispatched
                          ? "Auto-Sent to Caregiver"
                          : "Ready to Send"}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{activeBrief.createdAt}</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeBrief.triggerReason}</span>
                  </div>
                </div>

                <div className="rounded-xl bg-[#FAF8F5] border border-[#EFECE6] divide-y divide-[#EFECE6]">
                  {[
                    { label: "Summary", body: activeBrief.summary },
                    { label: "What happened", body: activeBrief.whatHappened },
                    { label: "What AI tried", body: activeBrief.whatAiTried },
                    { label: "What succeeded", body: activeBrief.whatSucceeded },
                    { label: "What failed", body: activeBrief.whatFailed },
                    { label: "Next action", body: activeBrief.recommendedNextAction, highlight: true },
                  ].map((part) => (
                    <div
                      key={part.label}
                      className={`px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3 ${
                        part.highlight ? "bg-[#F0FDFA]" : ""
                      }`}
                    >
                      <span className="text-xs font-bold text-[#57534E] sm:w-28 shrink-0">
                        {part.label}
                      </span>
                      <span className="text-sm text-[#1C1917] font-medium leading-snug">
                        {part.body}
                      </span>
                    </div>
                  ))}
                </div>

                {activeBrief.agentSteps && activeBrief.agentSteps.length > 0 && (
                  <details className="rounded-xl bg-[#FAF8F5] border border-[#EFECE6] p-3.5 text-xs text-[#57534E]">
                    <summary className="font-semibold text-[#1C1917] cursor-pointer">
                      Antigravity reasoning steps ({activeBrief.agentSteps.length})
                    </summary>
                    <ul className="mt-2 space-y-1.5 list-disc pl-4">
                      {activeBrief.agentSteps.map((stepText, idx) => (
                        <li key={idx} className="leading-relaxed">
                          {stepText}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}

                <div className="flex flex-wrap items-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => handleExportBriefTxt(activeBrief)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1C1917] hover:bg-[#292524] text-white font-semibold text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Export as Report (.txt)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyBrief(activeBrief)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-white border border-[#D6D3CD] hover:bg-[#FAF8F5] text-[#1C1917] font-semibold text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    {copiedBriefId === activeBrief.id ? (
                      <>
                        <Check className="w-4 h-4 text-[#059669]" />
                        <span>Copied Brief</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>Copy Brief</span>
                      </>
                    )}
                  </button>
                  {!activeBrief.dispatched && (
                    <button
                      type="button"
                      onClick={() => onDispatchBrief(activeBrief.id)}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-semibold text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                      <span>Send Brief</span>
                    </button>
                  )}
                  {!activeBrief.resolvedByCaregiver && (
                    <button
                      type="button"
                      onClick={() => onResolveBrief(activeBrief.id)}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#ECFDF5] hover:bg-[#D1FAE5] border border-[#A7F3D0] text-[#065F46] font-semibold text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Mark Resolved</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-[#FAF8F5] border border-[#EFECE6] p-6 text-center space-y-2">
                <FileText className="w-8 h-8 text-[#78716C] mx-auto" />
                <p className="font-display font-semibold text-base text-[#1C1917]">
                  No active escalations right now
                </p>
                <p className="text-sm text-[#57534E] max-w-md mx-auto">
                  Whenever NovaenAI cannot fix an issue or {settings.parentName} says “Call for help”, a short 6-part brief appears here automatically.
                </p>
              </div>
            )}
          </section>

          {/* Activity Log: Resolved vs Escalated */}
          <section
            aria-label="Resolved and Escalated Activity"
            className="rounded-2xl bg-white border border-[#E5E0D8] p-5 sm:p-6 shadow-sm space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <h3 className="font-display text-xl font-bold text-[#1C1917]">
                Activity &amp; Resolutions
              </h3>
              <div className="flex items-center gap-1 p-1 bg-[#F2EFE9] rounded-xl self-start">
                {(["All", "Resolved", "Escalated"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActivityFilter(tab)}
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      activityFilter === tab
                        ? "bg-white text-[#1C1917] shadow-sm"
                        : "text-[#57534E] hover:text-[#1C1917]"
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            {filteredActivity.length === 0 ? (
              <p className="text-sm text-[#78716C] py-6 text-center">
                No {activityFilter.toLowerCase()} items logged yet.
              </p>
            ) : (
              <div className="divide-y divide-[#EFECE6]">
                {filteredActivity.map((item) => (
                  <div key={item.id} className="py-3.5 first:pt-0 last:pb-0 flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        {item.status === "Resolved" ? (
                          <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
                        ) : (
                          <AlertCircle className="w-4 h-4 text-[#B91C1C] shrink-0" />
                        )}
                        <p className="font-display font-semibold text-sm text-[#1C1917]">
                          {item.title}
                        </p>
                      </div>
                      <p className="text-sm text-[#57534E] pl-6">{item.detail}</p>
                    </div>
                    <div className="text-right shrink-0 space-y-0.5">
                      <span
                        className={`block text-xs font-semibold ${
                          item.status === "Resolved" ? "text-[#059669]" : "text-[#B91C1C]"
                        }`}
                      >
                        {item.status}
                      </span>
                      <span className="block text-xs font-mono text-[#78716C] tabular-nums">
                        {item.time}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* One-Click Copyable Caregiver Summary */}
          <section
            aria-label="Daily Caregiver Summary"
            className="rounded-2xl bg-white border border-[#E5E0D8] p-5 sm:p-6 shadow-sm space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-bold text-[#1C1917]">
                  One-Click Family Summary
                </h3>
                <p className="text-sm text-[#57534E]">
                  Ready to paste into a family group chat or doctor check-in.
                </p>
              </div>
              <button
                type="button"
                disabled={summaryLoading}
                onClick={() => void handleGenerateSummary()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white font-semibold text-sm flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>{summaryLoading ? "Writing Summary..." : "Generate Caregiver Summary"}</span>
              </button>
            </div>

            {summaryError && (
              <p className="text-sm text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-xl p-3">
                {summaryError}
              </p>
            )}

            {summaryText && (
              <div className="rounded-xl bg-[#FAF8F5] border border-[#EFECE6] p-4 space-y-3">
                <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-[#1C1917]">
                  {summaryText}
                </pre>
                <button
                  type="button"
                  onClick={() => void handleCopySummary()}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-white border border-[#D6D3CD] hover:bg-[#F2EFE9] text-[#1C1917] font-semibold text-sm flex items-center gap-2 cursor-pointer"
                >
                  {copiedSummary ? (
                    <>
                      <Check className="w-4 h-4 text-[#059669]" />
                      <span>Copied Summary</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>Copy Caregiver Summary</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Settings, Inbox/Voice Notes & Medicine Snapshots */}
        <div className="lg:col-span-5 space-y-6">
          {/* Configurable Caregiver & Wake Word Settings */}
          <section
            aria-label="Caregiver and Wake Word Settings"
            className="rounded-2xl bg-white border border-[#E5E0D8] p-5 sm:p-6 shadow-sm space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <Settings2 className="w-5 h-5 text-[#0F766E]" />
              <h3 className="font-display text-lg font-bold text-[#1C1917]">
                Caregiver &amp; Wake-Word Settings
              </h3>
            </div>

            <div className="space-y-3">
              <div>
                <label htmlFor="caregiver-name-input" className="block text-xs font-semibold text-[#57534E] mb-1">
                  Trusted Caregiver Name (Primary Wake Word)
                </label>
                <input
                  id="caregiver-name-input"
                  type="text"
                  value={settings.caregiverName}
                  onChange={(e) => onUpdateSettings({ caregiverName: e.target.value || "Maya" })}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F5] border border-[#D6D3CD] text-sm font-semibold text-[#1C1917]"
                />
                <p className="text-xs text-[#78716C] mt-1">
                  Updates Senior View wake word immediately (“{settings.caregiverName}”, “NovaenAI”, “Help Me”).
                </p>
              </div>

              <div className="divide-y divide-[#EFECE6] pt-1">
                <div className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#1C1917]">Wake-Word Listening</p>
                    <p className="text-xs text-[#57534E]">Listen for “{settings.caregiverName}” on Senior View</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.wakeWordListening}
                    onClick={() => onUpdateSettings({ wakeWordListening: !settings.wakeWordListening })}
                    className={`min-h-[38px] min-w-[68px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                      settings.wakeWordListening ? "bg-[#0F766E] text-white" : "bg-[#E7E5E4] text-[#44403C]"
                    }`}
                  >
                    {settings.wakeWordListening ? "On" : "Off"}
                  </button>
                </div>

                <div className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#1C1917]">Auto-Escalation on Failure</p>
                    <p className="text-xs text-[#57534E]">Generate &amp; send 6-part Brief automatically</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.autoEscalateOnFailure}
                    onClick={() => onUpdateSettings({ autoEscalateOnFailure: !settings.autoEscalateOnFailure })}
                    className={`min-h-[38px] min-w-[68px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                      settings.autoEscalateOnFailure ? "bg-[#0F766E] text-white" : "bg-[#E7E5E4] text-[#44403C]"
                    }`}
                  >
                    {settings.autoEscalateOnFailure ? "On" : "Off"}
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-[#EFECE6] text-xs text-[#57534E] flex flex-wrap gap-x-3 gap-y-1">
                <span>Parent Permissions:</span>
                <span>Camera {consent.cameraHelp ? "On" : "Off"}</span>
                <span aria-hidden="true">·</span>
                <span>Voice {consent.voiceAndScreenHelp ? "On" : "Off"}</span>
                <span aria-hidden="true">·</span>
                <span>Sharing {consent.caregiverSharing ? "On" : "Off"}</span>
              </div>
            </div>
          </section>

          {/* Caregiver Inbox: Send Note & Play Parent Voice Replies */}
          <section
            aria-label="Caregiver Voice Notes Inbox"
            className="rounded-2xl bg-white border border-[#E5E0D8] p-5 sm:p-6 shadow-sm space-y-4"
          >
            <h3 className="font-display text-lg font-bold text-[#1C1917]">
              Send Note to {settings.parentName}
            </h3>

            <form onSubmit={handleSendNote} className="space-y-3">
              <textarea
                rows={3}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder={`Write or dictate a calm reminder for ${settings.parentName}...`}
                className="w-full p-3.5 rounded-xl bg-[#FAF8F5] border border-[#D6D3CD] text-sm text-[#1C1917]"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs text-[#57534E] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoReadNote}
                    onChange={(e) => setAutoReadNote(e.target.checked)}
                    className="w-4 h-4 accent-[#0F766E]"
                  />
                  <span>Auto-read aloud in Senior View</span>
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleDictateNote}
                    className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                      isRecordingNote
                        ? "bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]"
                        : "bg-[#F2EFE9] text-[#1C1917]"
                    }`}
                  >
                    {isRecordingNote ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                    <span>{isRecordingNote ? "Stop" : "Dictate"}</span>
                  </button>
                  <button
                    type="submit"
                    disabled={!noteText.trim()}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send Note</span>
                  </button>
                </div>
              </div>
              {noteSentToast && (
                <p className="text-xs font-semibold text-[#059669]">
                  Sent to {settings.parentName}’s screen.
                </p>
              )}
            </form>

            <div className="pt-4 border-t border-[#EFECE6] space-y-3">
              <h4 className="font-display text-sm font-bold text-[#1C1917]">
                Parent Voice Replies ({parentNotes.length})
              </h4>
              {parentNotes.length === 0 ? (
                <p className="text-xs text-[#78716C]">No voice replies from {settings.parentName} yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {parentNotes.map((note) => (
                    <div
                      key={note.id}
                      className="rounded-xl bg-[#FAF8F5] border border-[#EFECE6] p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <img
                            src={PARENT_AVATAR}
                            alt={note.senderName}
                            referrerPolicy="no-referrer"
                            className="w-6 h-6 rounded-lg object-cover"
                          />
                          <span className="text-xs font-semibold text-[#1C1917]">{note.senderName}</span>
                        </div>
                        <span className="text-xs font-mono text-[#78716C] tabular-nums">
                          {note.createdAt}
                        </span>
                      </div>
                      <p className="text-sm text-[#1C1917]">“{note.text}”</p>
                      <div className="flex flex-wrap items-center gap-2">
                        {note.audioUrl ? (
                          <audio controls src={note.audioUrl} className="h-8 max-w-full" />
                        ) : (
                          <button
                            type="button"
                            onClick={() => speakCalmly(note.text)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-[#D6D3CD] text-xs font-semibold text-[#1C1917] flex items-center gap-1.5 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5 text-[#0F766E]" />
                            <span>Play Reply</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => speakCalmly(note.text)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-[#D6D3CD] text-xs font-semibold text-[#1C1917] flex items-center gap-1.5 cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5 text-[#0F766E]" />
                          <span>Read Aloud</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Medicine Snapshots */}
          <section
            aria-label="Medicine Snapshots"
            className="rounded-2xl bg-white border border-[#E5E0D8] p-5 sm:p-6 shadow-sm space-y-4"
          >
            <h3 className="font-display text-lg font-bold text-[#1C1917]">
              Saved Medicine Snapshots
            </h3>
            {!consent.caregiverSharing ? (
              <p className="text-sm text-[#78716C]">
                Caregiver Sharing is currently turned off in Parent Mode.
              </p>
            ) : medicineSnapshots.length === 0 ? (
              <p className="text-sm text-[#78716C]">No medicine snapshots saved yet.</p>
            ) : (
              <div className="space-y-3">
                {medicineSnapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="rounded-xl bg-[#FAF8F5] border border-[#EFECE6] p-3 flex items-center gap-3.5"
                  >
                    <img
                      src={snap.imageUrl}
                      alt={snap.medicationName}
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 rounded-lg object-cover border border-[#E5E0D8] shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-display font-bold text-sm text-[#1C1917] truncate">
                        {snap.medicationName}
                      </p>
                      <p className="text-xs text-[#57534E]">{snap.dosageInstructions}</p>
                      <p className="text-xs text-[#059669] font-medium mt-0.5 tabular-nums">
                        {snap.cue} · {snap.capturedAt}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
