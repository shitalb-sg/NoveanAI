export type AppViewMode = "senior" | "caregiver";

export type SeniorTool =
  | "home"
  | "find_app"
  | "troubleshoot"
  | "medicine"
  | "scam_check"
  | "voice_notes";

export type AppStatus = "visible" | "hidden_folder" | "uninstalled";

export interface FavoriteApp {
  id: string;
  name: string;
  description: string;
  color: string;
  accentBg: string;
  accentText: string;
  status: AppStatus;
  folderName?: string;
}

export interface ConsentSettings {
  cameraHelp: boolean;
  voiceAndScreenHelp: boolean;
  caregiverSharing: boolean;
}

export interface CaregiverSettings {
  caregiverName: string;
  parentName: string;
  wakeWordListening: boolean;
  autoEscalateOnFailure: boolean;
}

export interface ScamTargetMessage {
  id: "sms" | "whatsapp" | "popup";
  sourceLabel: string;
  sender: string;
  previewText: string;
  receivedAt: string;
  imageUrl?: string;
}

export interface ScamCheckResult {
  riskLevel: "Low" | "Medium" | "High";
  headline: string;
  plainReason: string;
  safeNextAction: string;
  spokenVerdict: string;
  checkedSource: string;
  checkedAt: string;
}

export interface MedicineSnapshot {
  id: string;
  imageUrl: string;
  medicationName: string;
  dosageInstructions: string;
  isClear: boolean;
  cue: string;
  capturedAt: string;
}

export interface VoiceNote {
  id: string;
  from: "caregiver" | "parent";
  senderName: string;
  text: string;
  createdAt: string;
  autoRead?: boolean;
  audioUrl?: string;
}

export interface ActivityEvent {
  id: string;
  title: string;
  category: "app_recovery" | "medicine" | "scam_check" | "troubleshoot" | "voice_note" | "escalation";
  status: "Resolved" | "Escalated";
  detail: string;
  time: string;
}

export interface EscalationBrief {
  id: string;
  createdAt: string;
  triggerReason: string;
  caregiverName: string;
  summary: string;
  whatHappened: string;
  whatAiTried: string;
  whatSucceeded: string;
  whatFailed: string;
  recommendedNextAction: string;
  parentReassurance: string;
  dispatched: boolean;
  resolvedByCaregiver: boolean;
  interactionId?: string;
  agentModel?: string;
  agentSteps?: string[];
}

export interface TroubleshootStep {
  stepTitle: string;
  instruction: string;
  spokenCue: string;
  shouldEscalate: boolean;
  failureReason: string;
}

export interface RoutedCommandResult {
  intent:
    | "find_app"
    | "scam_check"
    | "medicine_check"
    | "troubleshoot"
    | "voice_notes"
    | "call_for_help"
    | "general_help";
  targetApp: string;
  spokenReply: string;
  summaryTitle: string;
}
