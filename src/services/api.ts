import type {
  ActivityEvent,
  EscalationBrief,
  MedicineSnapshot,
  RoutedCommandResult,
  ScamCheckResult,
  TroubleshootStep,
  VoiceNote,
} from "../types";

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export function routeSpokenCommand(payload: {
  transcript: string;
  caregiverName: string;
  missingApps: string[];
}): Promise<RoutedCommandResult> {
  return postJson<RoutedCommandResult>("/api/ai/route-command", payload);
}

export function requestTroubleshootStep(payload: {
  issue: string;
  stepsTried: string[];
  caregiverName: string;
  imageBase64?: string;
  mimeType?: string;
}): Promise<TroubleshootStep> {
  return postJson<TroubleshootStep>("/api/ai/troubleshoot", payload);
}

export function runScamCheck(payload: {
  sourceLabel: string;
  sender: string;
  messageText?: string;
  imageBase64?: string;
  mimeType?: string;
  caregiverName: string;
}): Promise<Omit<ScamCheckResult, "checkedSource" | "checkedAt">> {
  return postJson<Omit<ScamCheckResult, "checkedSource" | "checkedAt">>("/api/ai/scam-check", payload);
}

export function analyzeMedicineFrame(payload: {
  imageBase64?: string;
  mimeType?: string;
  simulatedBlur?: boolean;
}): Promise<{
  isClear: boolean;
  cue: string;
  medicationName: string;
  dosageInstructions: string;
  plainGuidance: string;
}> {
  return postJson("/api/ai/analyze-medicine", payload);
}

export function generateEscalationBrief(payload: {
  caregiverName: string;
  parentName: string;
  triggerReason: string;
  issueContext: string;
  stepsAttempted: string[];
  stepsSucceeded: string[];
  stepsFailed: string[];
  recentActivity: ActivityEvent[];
}): Promise<
  Omit<EscalationBrief, "id" | "createdAt" | "triggerReason" | "caregiverName" | "dispatched" | "resolvedByCaregiver">
> {
  return postJson("/api/ai/escalation-brief", payload);
}

export function generateCaregiverSummary(payload: {
  caregiverName: string;
  parentName: string;
  activityLog: ActivityEvent[];
  medicineSnapshots: MedicineSnapshot[];
  parentNotes: VoiceNote[];
}): Promise<{ summaryText: string }> {
  return postJson("/api/ai/caregiver-summary", payload);
}
