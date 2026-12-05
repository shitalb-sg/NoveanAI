import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronRight,
  FolderSearch,
  HeartHandshake,
  HelpCircle,
  MessageSquare,
  Mic,
  Phone,
  Pill,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  Volume2,
  AlertTriangle,
  Image as ImageIcon,
  MessageCircle,
  RefreshCw,
} from "lucide-react";
import { AppLauncherModal } from "./AppLauncherModal";
import type {
  CaregiverSettings,
  ConsentSettings,
  EscalationBrief,
  FavoriteApp,
  MedicineSnapshot,
  ScamCheckResult,
  ScamTargetMessage,
  SeniorTool,
  TroubleshootStep,
  VoiceNote,
} from "../types";
import { WakeWordBar } from "./WakeWordBar";
import {
  analyzeMedicineFrame,
  requestTroubleshootStep,
  runScamCheck,
} from "../services/api";
import {
  formatNowTime,
  getSpeechRecognitionConstructor,
  speakCalmly,
  stopSpeaking,
  urlToBase64,
  type SpeechRecognitionLike,
} from "../utils/voice";

const CAREGIVER_AVATAR = "/src/assets/images/avatar_caregiver_maya_1796439928243.jpg";
const PARENT_AVATAR = "/src/assets/images/avatar_senior_parent_1796439928161.jpg";
const MEDICINE_BOTTLE_PHOTO = "/src/assets/images/medicine_bottle_clear_1796439928761.jpg";

interface SeniorViewProps {
  caregiverSettings: CaregiverSettings;
  consent: ConsentSettings;
  onToggleConsent: (key: keyof ConsentSettings) => void;
  favoriteApps: FavoriteApp[];
  onRestoreApp: (appId: string, mode: "folder" | "install") => void;
  activeTool: SeniorTool;
  onSelectTool: (tool: SeniorTool) => void;
  selectedAppToOpen: FavoriteApp | null;
  onOpenFavoriteApp: (app: FavoriteApp) => void;
  onCloseFavoriteApp: () => void;
  onQuickActionFeedback: (message: string) => void;
  scamMessages: ScamTargetMessage[];
  selectedScamId: "sms" | "whatsapp" | "popup" | null;
  scamResult: ScamCheckResult | null;
  onSetScamResult: (result: ScamCheckResult | null, sourceId: "sms" | "whatsapp" | "popup" | null) => void;
  medicineBlurred: boolean;
  onSetMedicineBlurred: (blurred: boolean) => void;
  onSaveMedicineSnapshot: (snapshot: MedicineSnapshot) => void;
  voiceNotes: VoiceNote[];
  onSendParentReply: (text: string, audioUrl?: string) => void;
  voiceMuted: boolean;
  onToggleMute: () => void;
  lastSpokenFeedback: string;
  onSpeakAndShow: (message: string, onEnd?: () => void) => void;
  onVoiceCommand: (commandText: string, viaWakeWord?: string) => Promise<void>;
  isRoutingCommand: boolean;
  onTriggerEscalation: (params: {
    triggerReason: string;
    issueContext: string;
    stepsAttempted: string[];
    stepsSucceeded: string[];
    stepsFailed: string[];
  }) => Promise<void>;
  latestEscalationBrief: EscalationBrief | null;
  isEscalating: boolean;
  onLogResolvedActivity: (
    title: string,
    category: "app_recovery" | "medicine" | "scam_check" | "troubleshoot" | "voice_note",
    detail: string
  ) => void;
  pendingAppScan?: { appId: string; simulateFailure: boolean; seq: number } | null;
  onClearPendingAppScan?: () => void;
  autoTriggerScamId?: "sms" | "whatsapp" | "popup" | null;
  onClearAutoScam?: () => void;
  scamPromptSeq?: number;
  voiceNotePromptSeq?: number;
  medicineTrigger?: { seq: number; useSampleDemo: boolean } | null;
  onClearMedicineTrigger?: () => void;
}

export const SeniorView: React.FC<SeniorViewProps> = ({
  caregiverSettings,
  consent,
  onToggleConsent,
  favoriteApps,
  onRestoreApp,
  activeTool,
  onSelectTool,
  selectedAppToOpen,
  onOpenFavoriteApp,
  onCloseFavoriteApp,
  onQuickActionFeedback,
  scamMessages,
  selectedScamId,
  scamResult,
  onSetScamResult,
  medicineBlurred,
  onSetMedicineBlurred,
  onSaveMedicineSnapshot,
  voiceNotes,
  onSendParentReply,
  voiceMuted,
  onToggleMute,
  lastSpokenFeedback,
  onSpeakAndShow,
  onVoiceCommand,
  isRoutingCommand,
  onTriggerEscalation,
  latestEscalationBrief,
  isEscalating,
  onLogResolvedActivity,
  pendingAppScan,
  onClearPendingAppScan,
  autoTriggerScamId,
  onClearAutoScam,
  scamPromptSeq,
  voiceNotePromptSeq,
  medicineTrigger,
  onClearMedicineTrigger,
}) => {
  const { caregiverName } = caregiverSettings;
  const activeToolRef = useRef<SeniorTool>(activeTool);
  const consentVoiceRef = useRef<boolean>(consent.voiceAndScreenHelp);

  useEffect(() => {
    activeToolRef.current = activeTool;
  }, [activeTool]);

  useEffect(() => {
    consentVoiceRef.current = consent.voiceAndScreenHelp;
  }, [consent.voiceAndScreenHelp]);

  // Missing App Finder state
  const [scanStage, setScanStage] = useState<
    "idle" | "scanning" | "found_hidden" | "uninstalled" | "attempting_restore" | "restored" | "failed"
  >("idle");
  const [targetMissingAppId, setTargetMissingAppId] = useState<string>("whatsapp");
  const [simulateInstallFailure, setSimulateInstallFailure] = useState(false);

  // Troubleshoot state
  const [issueInput, setIssueInput] = useState("");
  const [troubleshootStepsTried, setTroubleshootStepsTried] = useState<string[]>([]);
  const [currentStep, setCurrentStep] = useState<TroubleshootStep | null>(null);
  const [troubleshootLoading, setTroubleshootLoading] = useState(false);
  const [troubleshootResolved, setTroubleshootResolved] = useState(false);
  const [toolError, setToolError] = useState<string | null>(null);

  // Medicine Camera Check state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const suppressLiveCamRef = useRef(false);
  const [cameraStatus, setCameraStatus] = useState<"idle" | "live" | "fallback" | "captured">("idle");
  const [capturedSnapshotUrl, setCapturedSnapshotUrl] = useState<string | null>(null);
  const [medicineScanning, setMedicineScanning] = useState(false);
  const [medicineCue, setMedicineCue] = useState<string>("Hold bottle in front of the camera");
  const [medicineSavedResult, setMedicineSavedResult] = useState<{
    medicationName: string;
    dosageInstructions: string;
    plainGuidance: string;
  } | null>(null);
  const scanTickRef = useRef(0);

  // Scam Check state
  const [scamLoading, setScamLoading] = useState(false);
  const [uploadedScreenPhotoUrl, setUploadedScreenPhotoUrl] = useState<string | null>(null);
  const [scamPromptSpeaking, setScamPromptSpeaking] = useState(false);
  const [isListeningScamChoice, setIsListeningScamChoice] = useState(false);
  const [scamVoiceHeard, setScamVoiceHeard] = useState<string | null>(null);
  const [scamVoiceStatus, setScamVoiceStatus] = useState<string | null>(null);
  const scamPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const scamRecogRef = useRef<SpeechRecognitionLike | null>(null);
  const scamStartTimeoutRef = useRef<number | null>(null);
  const scamFlowTokenRef = useRef(0);

  // Voice-led Note Reply state
  type VoiceReplyPhase =
    | "idle"
    | "playing_maya"
    | "prompting_reply"
    | "listening_reply"
    | "confirming_audio"
    | "listening_confirm"
    | "sent";
  const [voiceReplyPhase, setVoiceReplyPhase] = useState<VoiceReplyPhase>("idle");
  const [voiceReplyStatus, setVoiceReplyStatus] = useState<string | null>(null);
  const [isRecordingReply, setIsRecordingReply] = useState(false);
  const [replyTranscript, setReplyTranscript] = useState("");
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | undefined>(undefined);
  const [recordingFallbackNote, setRecordingFallbackNote] = useState<string | null>(null);
  const [replySentBanner, setReplySentBanner] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const replyRecogRef = useRef<SpeechRecognitionLike | null>(null);
  const confirmRecogRef = useRef<SpeechRecognitionLike | null>(null);
  const voiceFlowTokenRef = useRef(0);
  const replyStartTimerRef = useRef<number | null>(null);
  const replySilenceTimerRef = useRef<number | null>(null);
  const replyNoSpeechTimerRef = useRef<number | null>(null);
  const replyTranscriptRef = useRef("");
  const recordedAudioUrlRef = useRef<string | undefined>(undefined);

  const latestCaregiverNote = voiceNotes.find((n) => n.from === "caregiver");
  const missingApps = favoriteApps.filter((a) => a.status !== "visible");
  const visibleApps = favoriteApps.filter((a) => a.status === "visible");

  // Missing app automatic scan (never calls/informs Maya unless repair actually fails)
  const startMissingAppScan = (appId = "whatsapp", autoAttemptAndFail = false) => {
    setTargetMissingAppId(appId);
    setSimulateInstallFailure(autoAttemptAndFail);
    setScanStage("scanning");
    const appObj =
      favoriteApps.find((a) => a.id === appId) ?? favoriteApps.find((a) => a.status !== "visible");
    const appName = appObj?.name ?? "WhatsApp";
    onSpeakAndShow(`Don't worry. Let me look for ${appName} on your phone right now.`);

    setTimeout(() => {
      if (appObj && appObj.status === "hidden_folder") {
        onRestoreApp(appObj.id, "folder");
        setScanStage("found_hidden");
        onLogResolvedActivity(
          `Restored ${appName} to Home Screen`,
          "app_recovery",
          `Found ${appName} tucked inside ${appObj.folderName || "Extra Apps"} folder and placed it back on the Home Screen.`
        );
        onSpeakAndShow(
          `Good news! I found ${appName} tucked inside a folder and put it right back on your Home Screen. Tap Open ${appName} whenever you're ready.`
        );
      } else if (appObj && appObj.status === "uninstalled") {
        if (autoAttemptAndFail) {
          setScanStage("attempting_restore");
          onSpeakAndShow(
            `${appName} was removed from this phone. Let me try to put it back for you right now.`
          );
          setTimeout(() => {
            void handleOneTapReinstall(appObj.id, true);
          }, 900);
        } else {
          setScanStage("uninstalled");
          onSpeakAndShow(
            `${appName} was removed from the phone. Tap Restore ${appName} below and I will bring it back for you.`
          );
        }
      } else {
        setScanStage("restored");
        onSpeakAndShow(`${appName} is right here on your Home Screen. You can open it anytime.`);
      }
    }, 350);
  };

  useEffect(() => {
    if (activeTool === "find_app" && pendingAppScan) {
      const { appId, simulateFailure } = pendingAppScan;
      onClearPendingAppScan?.();
      startMissingAppScan(appId, simulateFailure);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTool, pendingAppScan]);

  // Trigger scam check automatically when demo preset selects one
  useEffect(() => {
    if (activeTool === "scam_check" && autoTriggerScamId) {
      const target = scamMessages.find((m) => m.id === autoTriggerScamId);
      onClearAutoScam?.();
      if (target) {
        void handleCheckMessage(target);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTool, autoTriggerScamId]);

  // Ask in audio which message to check and auto-listen when opened via voice command or Suspicious text preset
  useEffect(() => {
    if (activeTool === "scam_check" && scamPromptSeq && scamPromptSeq > 0) {
      activeToolRef.current = "scam_check";
      startScamPromptAndAutoListen();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scamPromptSeq]);

  // Start voice-led Maya reply flow automatically when triggered via preset or voice command
  useEffect(() => {
    if (activeTool === "voice_notes" && voiceNotePromptSeq && voiceNotePromptSeq > 0) {
      startVoiceLedMayaFlow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceNotePromptSeq]);

  const handleOneTapReinstall = async (overrideAppId?: string, forceFailure?: boolean) => {
    const resolvedId = overrideAppId ?? targetMissingAppId;
    const appObj = favoriteApps.find((a) => a.id === resolvedId);
    const appName = appObj?.name ?? "WhatsApp";
    const shouldFail = forceFailure ?? simulateInstallFailure;

    if (shouldFail) {
      setScanStage("failed");
      onSpeakAndShow(
        `I couldn't restore ${appName} on my own because app store sign-in is needed. I am sending a full report to ${caregiverName} right now so she can help you.`
      );
      await onTriggerEscalation({
        triggerReason: `Could not fix missing app (${appName})`,
        issueContext: `Parent could not find ${appName}. NovaenAI found it was uninstalled and attempted automatic store restoration, which failed due to an account/device lock that requires caregiver intervention.`,
        stepsAttempted: [
          `Scanned Home Screen and folders for ${appName}`,
          `Detected ${appName} was uninstalled from the device`,
          `Attempted automatic app restoration for ${appName}`,
        ],
        stepsSucceeded: ["Identified exact missing app state without confusing the parent"],
        stepsFailed: [
          `Automatic reinstall for ${appName} blocked by app store sign-in lock`,
        ],
      });
      return;
    }

    onRestoreApp(resolvedId, "install");
    setScanStage("restored");
    onLogResolvedActivity(
      `Reinstalled ${appName}`,
      "app_recovery",
      `Restored uninstalled app ${appName} to the parent's Home Screen in one tap.`
    );
    onSpeakAndShow(`All set! ${appName} is back on your Home Screen. Tap Open ${appName} to use it.`);
  };

  // Troubleshooting handlers
  const handleStartTroubleshoot = async (issueText: string) => {
    const cleanIssue = issueText.trim();
    if (!cleanIssue) return;
    setToolError(null);
    setTroubleshootResolved(false);
    setIssueInput(cleanIssue);
    setTroubleshootStepsTried([]);
    setTroubleshootLoading(true);
    try {
      const step = await requestTroubleshootStep({
        issue: cleanIssue,
        stepsTried: [],
        caregiverName,
      });
      setCurrentStep(step);
      onSpeakAndShow(step.spokenCue);
    } catch (err) {
      setToolError(err instanceof Error ? err.message : "Could not reach troubleshooting helper.");
    } finally {
      setTroubleshootLoading(false);
    }
  };

  const handleStepStillNotWorking = async () => {
    if (!currentStep) return;
    const nextTried = [...troubleshootStepsTried, currentStep.stepTitle];
    setTroubleshootStepsTried(nextTried);
    setTroubleshootLoading(true);
    setToolError(null);

    try {
      const nextStep = await requestTroubleshootStep({
        issue: issueInput,
        stepsTried: nextTried,
        caregiverName,
      });
      if (nextStep.shouldEscalate && caregiverSettings.autoEscalateOnFailure) {
        setCurrentStep(nextStep);
        onSpeakAndShow(
          `That didn't clear it up, and that's okay. I'm letting ${caregiverName} know right now so she can step in.`
        );
        await onTriggerEscalation({
          triggerReason: "AI troubleshooting failed after guided steps",
          issueContext: `Parent reported: "${issueInput}"`,
          stepsAttempted: nextTried,
          stepsSucceeded: ["Guided parent calmly through initial checks without panic"],
          stepsFailed: [nextStep.failureReason || `Issue "${issueInput}" persisted after ${nextTried.length} steps`],
        });
      } else {
        setCurrentStep(nextStep);
        onSpeakAndShow(nextStep.spokenCue);
      }
    } catch (err) {
      setToolError(err instanceof Error ? err.message : "Could not load next step.");
    } finally {
      setTroubleshootLoading(false);
    }
  };

  const handleStepFixedIt = () => {
    setTroubleshootResolved(true);
    onLogResolvedActivity(
      `Resolved: ${issueInput}`,
      "troubleshoot",
      `Guided parent through ${troubleshootStepsTried.length + 1} calm step(s). Parent confirmed issue is fixed.`
    );
    onSpeakAndShow(`Wonderful! I'm glad that fixed it. I'll let ${caregiverName} know everything is working again.`);
  };

  // Medicine Camera Setup & Throttled ~1.5s Framing Loop
  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const startLiveCamera = async () => {
    suppressLiveCamRef.current = false;
    setCapturedSnapshotUrl(null);
    setMedicineSavedResult(null);
    onSetMedicineBlurred(false);
    if (!consent.cameraHelp) {
      setCameraStatus("fallback");
      setMedicineCue("Camera Help is turned off below. Showing sample bottle preview.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraStatus("fallback");
      setMedicineCue("Hold bottle steady");
      setMedicineScanning(true);
      return;
    }
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "environment",
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => {});
      }
      setCameraStatus("live");
      setMedicineCue("Hold steady");
      setMedicineScanning(true);
    } catch {
      setCameraStatus("fallback");
      setMedicineCue("Hold steady");
      setMedicineScanning(true);
    }
  };

  useEffect(() => {
    if (cameraStatus === "live" && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, [cameraStatus]);

  // Handle demo preset / voice command medicine triggers
  useEffect(() => {
    if (activeTool !== "medicine" || !medicineTrigger) return;
    const { useSampleDemo } = medicineTrigger;
    onClearMedicineTrigger?.();
    setCapturedSnapshotUrl(null);
    setMedicineSavedResult(null);
    setToolError(null);

    if (useSampleDemo) {
      suppressLiveCamRef.current = true;
      stopCamera();
      setCameraStatus("fallback");
      onSetMedicineBlurred(true);
      setMedicineCue("Move closer");
      setMedicineScanning(true);
      onSpeakAndShow("Hold your medicine bottle up. Move closer so I can read the label clearly.");
    } else {
      suppressLiveCamRef.current = false;
      void startLiveCamera();
      onSpeakAndShow("Hold your medicine bottle steady in front of the camera. I'll take the photo for you.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTool, medicineTrigger]);

  useEffect(() => {
    if (activeTool !== "medicine") {
      stopCamera();
      setMedicineScanning(false);
      suppressLiveCamRef.current = false;
      return;
    }

    if (suppressLiveCamRef.current) {
      return;
    }

    if (!consent.cameraHelp) {
      setCameraStatus("fallback");
      setMedicineCue("Camera Help is turned off below. Turn it on or use the sample bottle.");
      return;
    }

    if (cameraStatus === "captured" || cameraStatus === "live") {
      return;
    }

    let cancelled = false;
    async function initCam() {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          setCameraStatus("fallback");
          setMedicineCue("Hold steady");
          setMedicineScanning(true);
        }
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "environment",
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        setCameraStatus("live");
        setMedicineCue("Hold steady");
        setMedicineScanning(true);
      } catch {
        if (!cancelled) {
          setCameraStatus("fallback");
          setMedicineCue("Hold steady");
          setMedicineScanning(true);
        }
      }
    }
    void initCam();

    return () => {
      cancelled = true;
      stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTool, consent.cameraHelp]);

  const captureAndAnalyzeMedicine = async () => {
    setMedicineScanning(false);
    setToolError(null);
    setMedicineCue("Taking photo now...");

    let base64: string;
    let mimeType = "image/jpeg";
    let snapshotDataUrl = MEDICINE_BOTTLE_PHOTO;

    try {
      if (
        cameraStatus === "live" &&
        videoRef.current &&
        canvasRef.current &&
        videoRef.current.videoWidth > 0
      ) {
        const canvas = canvasRef.current;
        canvas.width = videoRef.current.videoWidth;
        canvas.height = videoRef.current.videoHeight;
        const ctx = canvas.getContext("2d");
        ctx?.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
        snapshotDataUrl = canvas.toDataURL("image/jpeg", 0.92);
        base64 = snapshotDataUrl.split(",")[1];
      } else {
        const converted = await urlToBase64(MEDICINE_BOTTLE_PHOTO);
        base64 = converted.base64;
        mimeType = converted.mimeType;
      }

      // Stop the camera preview right after snapping the photo
      stopCamera();
      onSetMedicineBlurred(false);
      setCapturedSnapshotUrl(snapshotDataUrl);
      setCameraStatus("captured");
      setMedicineCue("Photo taken — reading label...");

      const analysis = await analyzeMedicineFrame({
        imageBase64: base64,
        mimeType,
        simulatedBlur: false,
      });

      if (!analysis.isClear) {
        const capturedCue = "Photo taken — sent to family to check";
        setMedicineCue(capturedCue);
        setMedicineSavedResult({
          medicationName: analysis.medicationName || "Bottle photo captured",
          dosageInstructions: "Shared with caregiver to confirm label details",
          plainGuidance:
            "You can rest your hand now. I took the photo, stopped the camera, and sent it to " +
            caregiverName +
            " to double-check.",
        });
        onSaveMedicineSnapshot({
          id: `med-${Date.now()}`,
          imageUrl: snapshotDataUrl,
          medicationName: analysis.medicationName || "Needs caregiver check",
          dosageInstructions: "Captured after hold-steady attempts",
          isClear: false,
          cue: capturedCue,
          capturedAt: formatNowTime(),
        });

        if (caregiverSettings.autoEscalateOnFailure) {
          onSpeakAndShow(
            `You can rest your hand now. I took the photo and sent it to ${caregiverName} so she can confirm the label for you.`
          );
          await onTriggerEscalation({
            triggerReason: "Medicine bottle label needed caregiver confirmation",
            issueContext:
              "Parent held the medicine bottle through hold-steady framing checks; NovaenAI captured the snapshot and stopped the camera.",
            stepsAttempted: [
              "Guided parent with 'Hold steady' framing cues",
              "Auto-captured bottle photo after hold-steady attempts and stopped camera",
            ],
            stepsSucceeded: ["Saved bottle snapshot without tiring the parent"],
            stepsFailed: ["Live bottle angle/lighting was not sharp enough to read every word automatically"],
          });
        } else {
          onSpeakAndShow(`You can rest your hand now. I saved the photo for ${caregiverName}.`);
        }
        return;
      }

      setMedicineCue("Clear — saved for family");
      setMedicineSavedResult({
        medicationName: analysis.medicationName,
        dosageInstructions: analysis.dosageInstructions,
        plainGuidance: analysis.plainGuidance,
      });
      onSaveMedicineSnapshot({
        id: `med-${Date.now()}`,
        imageUrl: snapshotDataUrl,
        medicationName: analysis.medicationName,
        dosageInstructions: analysis.dosageInstructions,
        isClear: true,
        cue: "Clear — saved for family",
        capturedAt: formatNowTime(),
      });
      onLogResolvedActivity(
        `Medicine checked: ${analysis.medicationName}`,
        "medicine",
        `Clear label saved for ${caregiverName}: ${analysis.dosageInstructions}`
      );
      onSpeakAndShow(
        `You can rest your hand now. Photo taken and saved for ${caregiverName}. This is ${analysis.medicationName}. ${analysis.dosageInstructions}.`
      );
    } catch (err) {
      stopCamera();
      setCameraStatus("captured");
      setToolError(err instanceof Error ? err.message : "Could not check the medicine bottle.");
    }
  };

  useEffect(() => {
    if (activeTool !== "medicine" || !medicineScanning) return;
    scanTickRef.current = 0;

    const interval = setInterval(() => {
      scanTickRef.current += 1;
      const tick = scanTickRef.current;

      if (tick === 1) {
        const cue = medicineBlurred ? "Move closer" : "Hold steady";
        setMedicineCue(cue);
        speakCalmly(cue, { fastCueOnly: true });
        return;
      }

      if (tick === 2) {
        if (medicineBlurred) {
          onSetMedicineBlurred(false);
        }
        setMedicineCue("Hold steady — taking photo");
        speakCalmly("Hold steady", { fastCueOnly: true });
        return;
      }

      // After a few hold-steady attempts, automatically snap the photo & stop camera
      void captureAndAnalyzeMedicine();
    }, 1450);

    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTool, medicineScanning, medicineBlurred, cameraStatus]);

  // Point-to-Latest-Message Scam Check
  const handleCheckMessage = async (target: ScamTargetMessage) => {
    scamFlowTokenRef.current += 1;
    setScamPromptSpeaking(false);
    stopScamChoiceVoice();
    setScamVoiceStatus(null);
    setScamLoading(true);
    setToolError(null);
    onSetScamResult(null, target.id);

    try {
      let imageBase64: string | undefined;
      let mimeType: string | undefined;

      if (target.imageUrl) {
        if (target.imageUrl.startsWith("data:")) {
          const [header, data] = target.imageUrl.split(",");
          const mimeMatch = header.match(/data:(.*?);/);
          mimeType = mimeMatch?.[1] || "image/jpeg";
          imageBase64 = data;
        } else {
          const converted = await urlToBase64(target.imageUrl);
          imageBase64 = converted.base64;
          mimeType = converted.mimeType;
        }
      }

      const result = await runScamCheck({
        sourceLabel: target.sourceLabel,
        sender: target.sender,
        messageText: target.previewText,
        imageBase64,
        mimeType,
        caregiverName,
      });

      const fullResult: ScamCheckResult = {
        ...result,
        checkedSource: target.sourceLabel,
        checkedAt: formatNowTime(),
      };
      onSetScamResult(fullResult, target.id);
      onSpeakAndShow(result.spokenVerdict);
      onLogResolvedActivity(
        `Checked ${target.sourceLabel}: ${result.riskLevel} Risk`,
        "scam_check",
        `${result.headline} — ${result.safeNextAction}`
      );
    } catch (err) {
      setToolError(err instanceof Error ? err.message : "Could not check this message right now.");
    } finally {
      setScamLoading(false);
    }
  };

  const handleScreenPhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    scamFlowTokenRef.current += 1;
    setScamPromptSpeaking(false);
    stopScamChoiceVoice();
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      setUploadedScreenPhotoUrl(dataUrl);
      const customTarget: ScamTargetMessage = {
        id: "popup",
        sourceLabel: "Provided Screen Photo",
        sender: "Screen Photo",
        previewText: "Please read the attached screen photo and tell me if it is safe or a scam.",
        receivedAt: formatNowTime(),
        imageUrl: dataUrl,
      };
      void handleCheckMessage(customTarget);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleScamAudioTranscript = (transcript: string): boolean => {
    if (activeToolRef.current !== "scam_check" || scamLoading) return false;
    const lower = transcript.toLowerCase().trim();

    if (/\b(photo|picture|upload|camera|screenshot|image|screen photo|screen image)\b/.test(lower)) {
      setScamVoiceHeard(transcript);
      setScamVoiceStatus(null);
      onSpeakAndShow("Opening your photo picker so you can provide a screen photo.");
      scamPhotoInputRef.current?.click();
      return true;
    }

    if (/\b(whatsapp|whats app|whatapp|what app|maya|second|two|2)\b/.test(lower)) {
      const waMsg = scamMessages.find((m) => m.id === "whatsapp");
      if (waMsg) {
        setScamVoiceHeard(transcript);
        setScamVoiceStatus(null);
        void handleCheckMessage(waMsg);
        return true;
      }
    }

    if (/\b(pop\s*-?\s*up|popup|pop|alert|virus|security|third|three|3)\b/.test(lower)) {
      const popupMsg = scamMessages.find((m) => m.id === "popup");
      if (popupMsg) {
        setScamVoiceHeard(transcript);
        setScamVoiceStatus(null);
        void handleCheckMessage(popupMsg);
        return true;
      }
    }

    if (/\b(sms|text|message|delivery|usps|package|parcel|suspicious|first|one|1|latest)\b/.test(lower)) {
      const smsMsg = scamMessages.find((m) => m.id === "sms");
      if (smsMsg) {
        setScamVoiceHeard(transcript);
        setScamVoiceStatus(null);
        void handleCheckMessage(smsMsg);
        return true;
      }
    }

    return false;
  };

  const stopScamChoiceVoice = () => {
    if (scamStartTimeoutRef.current !== null) {
      window.clearTimeout(scamStartTimeoutRef.current);
      scamStartTimeoutRef.current = null;
    }
    if (scamRecogRef.current) {
      try {
        scamRecogRef.current.onresult = null;
        scamRecogRef.current.onerror = null;
        scamRecogRef.current.onend = null;
        scamRecogRef.current.abort();
      } catch {
        // ignore
      }
      scamRecogRef.current = null;
    }
    setIsListeningScamChoice(false);
  };

  useEffect(() => {
    if (activeTool !== "scam_check") {
      scamFlowTokenRef.current += 1;
      setScamPromptSpeaking(false);
      stopScamChoiceVoice();
      setScamVoiceStatus(null);
    }
  }, [activeTool]);

  const startScamChoiceVoice = (autoStarted = false) => {
    if (!autoStarted && isListeningScamChoice) {
      stopScamChoiceVoice();
      setScamVoiceStatus(null);
      return;
    }

    stopScamChoiceVoice();
    const SpeechRec = getSpeechRecognitionConstructor();
    if (!SpeechRec) {
      setScamVoiceStatus("Voice recognition is not supported in this browser. Tap a message card or Provide Screen Photo below.");
      return;
    }

    // Stop spoken TTS and pause WakeWordBar so microphone is freed before starting single-choice recognition
    if (!autoStarted) {
      stopSpeaking();
    }
    setScamVoiceHeard(null);
    setScamVoiceStatus("Listening automatically — say Latest SMS, Latest WhatsApp, Pop-Up, or Screen Photo...");
    setIsListeningScamChoice(true);

    scamStartTimeoutRef.current = window.setTimeout(() => {
      scamStartTimeoutRef.current = null;
      try {
        const rec = new SpeechRec();
        rec.continuous = false;
        rec.interimResults = true;
        rec.lang = "en-US";
        let resolved = false;

        rec.onresult = (ev) => {
          let text = "";
          let isFinal = false;
          for (let i = 0; i < ev.results.length; i++) {
            text += ev.results[i][0]?.transcript ?? "";
            if (ev.results[i].isFinal) isFinal = true;
          }
          const trimmed = text.trim();
          if (!trimmed) return;
          setScamVoiceHeard(trimmed);

          if (!resolved && handleScamAudioTranscript(trimmed)) {
            resolved = true;
            try {
              rec.stop();
            } catch {
              // ignore
            }
            scamRecogRef.current = null;
            setIsListeningScamChoice(false);
            return;
          }

          if (isFinal && !resolved) {
            setIsListeningScamChoice(false);
            scamRecogRef.current = null;
            setScamVoiceStatus("Didn't catch SMS, WhatsApp, or Pop-Up — tap Listen again or choose a card below.");
          }
        };

        rec.onerror = (ev) => {
          scamRecogRef.current = null;
          setIsListeningScamChoice(false);
          if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
            setScamVoiceStatus("Microphone permission is blocked in this window. Tap one of the 3 message cards or Provide Screen Photo below.");
          } else if (ev.error === "no-speech") {
            setScamVoiceStatus("Didn't hear anything — tap Listen again or tap a card below.");
          } else if (ev.error !== "aborted") {
            setScamVoiceStatus("Microphone couldn't start here — tap a card below or Provide Screen Photo.");
          }
        };

        rec.onend = () => {
          scamRecogRef.current = null;
          setIsListeningScamChoice(false);
        };

        scamRecogRef.current = rec;
        rec.start();
      } catch {
        scamRecogRef.current = null;
        setIsListeningScamChoice(false);
        setScamVoiceStatus("Could not start microphone here — tap a message card or Provide Screen Photo below.");
      }
    }, 240);
  };

  const startScamPromptAndAutoListen = () => {
    stopAllReplyRecording();
    voiceFlowTokenRef.current += 1;
    setVoiceReplyPhase("idle");
    stopScamChoiceVoice();

    const token = ++scamFlowTokenRef.current;
    onSetScamResult(null, null);
    setScamVoiceHeard(null);
    setScamVoiceStatus("Asking which message to check — listening starts automatically...");
    setScamPromptSpeaking(true);

    onSpeakAndShow(
      "Which one do you want to check — your latest SMS, your latest WhatsApp, or a pop-up? Just say which one out loud, tap it on screen, or provide a screen photo.",
      () => {
        if (token !== scamFlowTokenRef.current || activeToolRef.current !== "scam_check") {
          setScamPromptSpeaking(false);
          return;
        }
        setScamPromptSpeaking(false);
        if (consentVoiceRef.current) {
          startScamChoiceVoice(true);
        } else {
          setScamVoiceStatus("Voice Help is turned off. Tap a card below or Provide Screen Photo.");
        }
      }
    );
  };

  // Voice-led Maya Message -> Auto-Record Reply -> Audio Confirm -> Auto-Send -> Stop Recording
  const stopAllReplyRecording = () => {
    if (replyStartTimerRef.current !== null) {
      window.clearTimeout(replyStartTimerRef.current);
      replyStartTimerRef.current = null;
    }
    if (replySilenceTimerRef.current !== null) {
      window.clearTimeout(replySilenceTimerRef.current);
      replySilenceTimerRef.current = null;
    }
    if (replyNoSpeechTimerRef.current !== null) {
      window.clearTimeout(replyNoSpeechTimerRef.current);
      replyNoSpeechTimerRef.current = null;
    }
    if (replyRecogRef.current) {
      try {
        replyRecogRef.current.onresult = null;
        replyRecogRef.current.onerror = null;
        replyRecogRef.current.onend = null;
        replyRecogRef.current.abort();
      } catch {
        // ignore
      }
      replyRecogRef.current = null;
    }
    if (confirmRecogRef.current) {
      try {
        confirmRecogRef.current.onresult = null;
        confirmRecogRef.current.onerror = null;
        confirmRecogRef.current.onend = null;
        confirmRecogRef.current.abort();
      } catch {
        // ignore
      }
      confirmRecogRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
      mediaRecorderRef.current = null;
    }
    setIsRecordingReply(false);
  };

  useEffect(() => {
    if (activeTool !== "home" && activeTool !== "voice_notes") {
      voiceFlowTokenRef.current += 1;
      stopAllReplyRecording();
      setVoiceReplyPhase("idle");
      setVoiceReplyStatus(null);
    }
  }, [activeTool]);

  useEffect(() => {
    return () => {
      stopAllReplyRecording();
      stopScamChoiceVoice();
    };
  }, []);

  const updateDraftTranscript = (val: string) => {
    replyTranscriptRef.current = val;
    setReplyTranscript(val);
  };

  const finalizeAndSendReply = (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean) return;
    voiceFlowTokenRef.current += 1;
    stopAllReplyRecording();
    onSendParentReply(clean, recordedAudioUrlRef.current);
    updateDraftTranscript("");
    recordedAudioUrlRef.current = undefined;
    setRecordedAudioUrl(undefined);
    setVoiceReplyPhase("sent");
    setReplySentBanner(true);
    setVoiceReplyStatus(`Reply sent to ${caregiverName} — recording stopped.`);
    onSpeakAndShow(`Your reply has been sent to ${caregiverName}, and I've stopped recording.`);
  };

  const cancelVoiceReplyFlow = () => {
    voiceFlowTokenRef.current += 1;
    stopAllReplyRecording();
    setVoiceReplyPhase("idle");
    setVoiceReplyStatus("Recording stopped.");
    onSpeakAndShow("Okay, I stopped recording.");
  };

  const startListeningForConfirm = (token: number, candidateText: string) => {
    if (token !== voiceFlowTokenRef.current || !consentVoiceRef.current) {
      setVoiceReplyPhase("idle");
      return;
    }

    const SpeechRec = getSpeechRecognitionConstructor();
    if (!SpeechRec) {
      setVoiceReplyPhase("idle");
      setVoiceReplyStatus(`Voice confirmation isn't available here — tap Send Reply to ${caregiverName} below.`);
      return;
    }

    setVoiceReplyPhase("listening_confirm");
    setVoiceReplyStatus(`Listening for "Yes" or "No" — should I send this to ${caregiverName}?`);

    replyStartTimerRef.current = window.setTimeout(() => {
      replyStartTimerRef.current = null;
      if (token !== voiceFlowTokenRef.current) return;

      try {
        const rec = new SpeechRec();
        rec.continuous = false;
        rec.interimResults = true;
        rec.lang = "en-US";
        let resolved = false;

        const handleConfirmDecision = (heardRaw: string, isFinal: boolean): boolean => {
          const lower = heardRaw.toLowerCase().trim();
          if (!lower) return false;

          if (/\b(cancel|stop|never mind|nevermind|forget it|don'?t send)\b/.test(lower)) {
            resolved = true;
            try {
              rec.stop();
            } catch {
              // ignore
            }
            confirmRecogRef.current = null;
            voiceFlowTokenRef.current += 1;
            stopAllReplyRecording();
            updateDraftTranscript("");
            setVoiceReplyPhase("idle");
            setVoiceReplyStatus("Cancelled and stopped recording.");
            onSpeakAndShow("Okay, I won't send that, and I've stopped recording.");
            return true;
          }

          if (
            /\b(yes|yeah|yep|yup|sure|ok|okay|send it|please send|go ahead|correct|right|sounds good|do it)\b/.test(
              lower
            ) ||
            (isFinal && /\bsend\b/.test(lower) && !/\b(don'?t|not)\b/.test(lower))
          ) {
            resolved = true;
            try {
              rec.stop();
            } catch {
              // ignore
            }
            confirmRecogRef.current = null;
            finalizeAndSendReply(replyTranscriptRef.current.trim() || candidateText);
            return true;
          }

          if (/\b(no|nope|try again|again|re-record|record again|change|wrong)\b/.test(lower)) {
            resolved = true;
            try {
              rec.stop();
            } catch {
              // ignore
            }
            confirmRecogRef.current = null;
            const stripped = heardRaw
              .replace(/^(no|nope|actually|change it to)\b[\s,.:-]*/i, "")
              .trim();
            if (stripped.split(/\s+/).length >= 3) {
              proceedToAudioConfirmation(token, stripped);
            } else {
              updateDraftTranscript("");
              setVoiceReplyPhase("prompting_reply");
              setVoiceReplyStatus("Okay, let's record your reply again...");
              onSpeakAndShow(`Okay, let's try again. Tell me what you want to say to ${caregiverName}.`, () => {
                if (token === voiceFlowTokenRef.current) {
                  startListeningForReply(token);
                }
              });
            }
            return true;
          }

          return false;
        };

        rec.onresult = (ev) => {
          let text = "";
          let isFinal = false;
          for (let i = 0; i < ev.results.length; i++) {
            text += ev.results[i][0]?.transcript ?? "";
            if (ev.results[i].isFinal) isFinal = true;
          }
          const trimmed = text.trim();
          if (!trimmed || resolved) return;

          if (handleConfirmDecision(trimmed, isFinal)) return;

          if (isFinal && !resolved) {
            confirmRecogRef.current = null;
            setVoiceReplyPhase("idle");
            setVoiceReplyStatus(
              `Heard "${trimmed}". Tap Send Reply to ${caregiverName} below, or tap Listen & Reply by Voice to try again.`
            );
          }
        };

        rec.onerror = () => {
          if (resolved) return;
          confirmRecogRef.current = null;
          setVoiceReplyPhase("idle");
          setVoiceReplyStatus(`Tap Send Reply to ${caregiverName} below, or tap Listen & Reply by Voice to try again.`);
        };

        rec.onend = () => {
          if (resolved) return;
          confirmRecogRef.current = null;
          if (token === voiceFlowTokenRef.current) {
            setVoiceReplyPhase("idle");
            setVoiceReplyStatus(`Ready — tap Send Reply to ${caregiverName} below or try voice again.`);
          }
        };

        confirmRecogRef.current = rec;
        rec.start();
      } catch {
        confirmRecogRef.current = null;
        setVoiceReplyPhase("idle");
        setVoiceReplyStatus(`Tap Send Reply to ${caregiverName} below when ready.`);
      }
    }, 240);
  };

  const proceedToAudioConfirmation = (token: number, capturedText: string) => {
    if (token !== voiceFlowTokenRef.current) return;
    const clean = capturedText.trim();
    if (!clean) return;
    stopAllReplyRecording();
    updateDraftTranscript(clean);
    setVoiceReplyPhase("confirming_audio");
    setVoiceReplyStatus(`Confirming: "${clean}" — say Yes to send, or No to try again.`);

    onSpeakAndShow(
      `I heard: ${clean}. Should I send this to ${caregiverName}? Say Yes to send, or No to record again.`,
      () => {
        if (token === voiceFlowTokenRef.current) {
          startListeningForConfirm(token, clean);
        }
      }
    );
  };

  const startListeningForReply = (token: number) => {
    if (token !== voiceFlowTokenRef.current) return;
    if (!consentVoiceRef.current) {
      setVoiceReplyPhase("idle");
      return;
    }

    stopAllReplyRecording();
    updateDraftTranscript("");
    recordedAudioUrlRef.current = undefined;
    setRecordedAudioUrl(undefined);
    setRecordingFallbackNote(null);

    const SpeechRec = getSpeechRecognitionConstructor();
    if (!SpeechRec) {
      setVoiceReplyPhase("idle");
      setRecordingFallbackNote(
        "Voice listening isn't supported in this browser. Type your reply below and tap Send."
      );
      setVoiceReplyStatus(null);
      return;
    }

    setVoiceReplyPhase("listening_reply");
    setIsRecordingReply(true);
    setVoiceReplyStatus(`Listening now — speak your reply to ${caregiverName}...`);

    replyStartTimerRef.current = window.setTimeout(async () => {
      replyStartTimerRef.current = null;
      if (token !== voiceFlowTokenRef.current) return;

      let confirmedStarted = false;

      // Capture audio clip alongside live speech transcript if available
      if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          if (token !== voiceFlowTokenRef.current) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          const recorder = new MediaRecorder(stream);
          const chunks: BlobPart[] = [];
          recorder.ondataavailable = (e) => {
            if (e.data.size > 0) chunks.push(e.data);
          };
          recorder.onstop = () => {
            if (chunks.length > 0) {
              const blob = new Blob(chunks, { type: "audio/webm" });
              const url = URL.createObjectURL(blob);
              recordedAudioUrlRef.current = url;
              setRecordedAudioUrl(url);
            }
            stream.getTracks().forEach((t) => t.stop());
          };
          recorder.start();
          mediaRecorderRef.current = recorder;
        } catch {
          // Audio blob capture is optional if SpeechRecognition still works
        }
      }

      try {
        const rec = new SpeechRec();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = "en-US";

        const triggerConfirmIfReady = () => {
          if (confirmedStarted || token !== voiceFlowTokenRef.current) return;
          const text = replyTranscriptRef.current.trim();
          if (!text) return;
          confirmedStarted = true;
          proceedToAudioConfirmation(token, text);
        };

        replyNoSpeechTimerRef.current = window.setTimeout(() => {
          replyNoSpeechTimerRef.current = null;
          if (token !== voiceFlowTokenRef.current || confirmedStarted) return;
          if (replyTranscriptRef.current.trim()) {
            triggerConfirmIfReady();
          } else {
            voiceFlowTokenRef.current += 1;
            stopAllReplyRecording();
            setVoiceReplyPhase("idle");
            setVoiceReplyStatus("Didn't hear a reply — tap Listen & Reply by Voice or type below.");
            onSpeakAndShow(
              `I didn't hear your reply yet. Tap Listen and Reply by Voice whenever you're ready, or type below.`
            );
          }
        }, 12000);

        rec.onresult = (ev) => {
          if (token !== voiceFlowTokenRef.current || confirmedStarted) return;
          let text = "";
          let hasFinal = false;
          for (let i = 0; i < ev.results.length; i++) {
            text += ev.results[i][0]?.transcript ?? "";
            if (ev.results[i].isFinal) hasFinal = true;
          }
          const trimmed = text.trim();
          if (!trimmed) return;

          if (replyNoSpeechTimerRef.current !== null) {
            window.clearTimeout(replyNoSpeechTimerRef.current);
            replyNoSpeechTimerRef.current = null;
          }

          updateDraftTranscript(trimmed);

          if (replySilenceTimerRef.current !== null) {
            window.clearTimeout(replySilenceTimerRef.current);
          }
          // After Mom pauses ~1.7s following her phrase, move smoothly to audio confirmation
          replySilenceTimerRef.current = window.setTimeout(() => {
            replySilenceTimerRef.current = null;
            triggerConfirmIfReady();
          }, hasFinal ? 1600 : 2600);
        };

        rec.onerror = (ev) => {
          if (confirmedStarted || token !== voiceFlowTokenRef.current) return;
          if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
            voiceFlowTokenRef.current += 1;
            stopAllReplyRecording();
            setVoiceReplyPhase("idle");
            setRecordingFallbackNote(
              "Microphone permission is blocked in this window. You can type your reply below and tap Send."
            );
            setVoiceReplyStatus(null);
          } else if (ev.error === "no-speech") {
            if (replyTranscriptRef.current.trim()) {
              triggerConfirmIfReady();
            } else {
              voiceFlowTokenRef.current += 1;
              stopAllReplyRecording();
              setVoiceReplyPhase("idle");
              setVoiceReplyStatus("Didn't hear anything — tap Listen & Reply by Voice to try again.");
            }
          }
        };

        rec.onend = () => {
          if (confirmedStarted || token !== voiceFlowTokenRef.current) return;
          if (replyTranscriptRef.current.trim()) {
            triggerConfirmIfReady();
          } else {
            stopAllReplyRecording();
            setVoiceReplyPhase("idle");
          }
        };

        replyRecogRef.current = rec;
        rec.start();
      } catch {
        stopAllReplyRecording();
        setVoiceReplyPhase("idle");
        setRecordingFallbackNote(
          "Voice listening couldn't start here — type your reply below and tap Send."
        );
      }
    }, 240);
  };

  const startVoiceLedMayaFlow = (noteOverride?: VoiceNote) => {
    scamFlowTokenRef.current += 1;
    setScamPromptSpeaking(false);
    stopScamChoiceVoice();
    stopAllReplyRecording();

    const token = ++voiceFlowTokenRef.current;
    const noteToRead = noteOverride ?? latestCaregiverNote;
    updateDraftTranscript("");
    recordedAudioUrlRef.current = undefined;
    setRecordedAudioUrl(undefined);
    setRecordingFallbackNote(null);
    setReplySentBanner(false);

    if (noteToRead) {
      setVoiceReplyPhase("playing_maya");
      setVoiceReplyStatus(`Reading ${noteToRead.senderName}'s message aloud...`);
      onSpeakAndShow(`Message from ${noteToRead.senderName}: ${noteToRead.text}`, () => {
        if (token !== voiceFlowTokenRef.current) return;
        if (!consentVoiceRef.current) {
          setVoiceReplyPhase("idle");
          setVoiceReplyStatus(null);
          return;
        }
        setVoiceReplyPhase("prompting_reply");
        setVoiceReplyStatus(`Getting ready to listen for your reply to ${caregiverName}...`);
        onSpeakAndShow(`Go ahead and tell me your reply to ${caregiverName}.`, () => {
          if (token === voiceFlowTokenRef.current) {
            startListeningForReply(token);
          }
        });
      });
    } else {
      setVoiceReplyPhase("prompting_reply");
      setVoiceReplyStatus(`Getting ready to listen for your reply to ${caregiverName}...`);
      onSpeakAndShow(`Go ahead and tell me what you'd like to send to ${caregiverName}.`, () => {
        if (token === voiceFlowTokenRef.current) {
          startListeningForReply(token);
        }
      });
    }
  };

  const handleFinishReplyEarly = () => {
    const token = voiceFlowTokenRef.current;
    const current = replyTranscriptRef.current.trim();
    if (current) {
      proceedToAudioConfirmation(token, current);
    } else {
      cancelVoiceReplyFlow();
    }
  };

  const handleSendReply = () => {
    if (!replyTranscript.trim()) return;
    finalizeAndSendReply(replyTranscript.trim());
  };

  const renderAppIcon = (appId: string) => {
    switch (appId) {
      case "whatsapp":
        return <MessageCircle className="w-8 h-8 text-white" />;
      case "phone":
        return <Phone className="w-8 h-8 text-white" />;
      case "messages":
        return <MessageSquare className="w-8 h-8 text-white" />;
      case "photos":
        return <ImageIcon className="w-8 h-8 text-white" />;
      case "camera":
        return <Camera className="w-8 h-8 text-white" />;
      default:
        return <MessageSquare className="w-8 h-8 text-white" />;
    }
  };

  const isVoiceReplyBusy =
    voiceReplyPhase !== "idle" && voiceReplyPhase !== "sent";

  return (
    <div className="space-y-6">
      {/* Always-available Wake Word Bar */}
      <WakeWordBar
        caregiverName={caregiverName}
        wakeWordListeningEnabled={caregiverSettings.wakeWordListening}
        voiceConsentEnabled={consent.voiceAndScreenHelp}
        voiceMuted={voiceMuted}
        onToggleMute={onToggleMute}
        onSpeakAndShow={onSpeakAndShow}
        onCommandSubmit={onVoiceCommand}
        onCallForHelp={() =>
          void onTriggerEscalation({
            triggerReason: `Parent pressed "Call ${caregiverName}"`,
            issueContext: `${caregiverSettings.parentName} asked to reach ${caregiverName} directly for help.`,
            stepsAttempted: ["Offered calm voice guidance on Senior View"],
            stepsSucceeded: ["Kept parent reassured and connected"],
            stepsFailed: ["Parent requested direct human assistance"],
          })
        }
        isProcessing={isRoutingCommand || isEscalating}
        lastSpokenFeedback={lastSpokenFeedback}
        onUnpromptedTranscript={handleScamAudioTranscript}
        pauseWakeListener={
          scamPromptSpeaking || isListeningScamChoice || isRecordingReply || isVoiceReplyBusy
        }
      />

      {/* Escalation confirmation banner for the parent */}
      {latestEscalationBrief && !latestEscalationBrief.resolvedByCaregiver && (
        <div
          role="status"
          className="rounded-3xl bg-[#F0FDFA] border border-[#99F6E4] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4"
        >
          <img
            src={CAREGIVER_AVATAR}
            alt={caregiverName}
            referrerPolicy="no-referrer"
            className="w-16 h-16 rounded-2xl object-cover shrink-0 border border-[#CCFBF1]"
          />
          <div className="space-y-1 flex-1">
            <p className="text-sm font-semibold text-[#0F766E]">
              Sent to {caregiverName} · {latestEscalationBrief.createdAt}
            </p>
            <p className="text-lg font-display font-bold text-[#134E4A]">
              {latestEscalationBrief.parentReassurance}
            </p>
          </div>
          <button
            type="button"
            onClick={() => speakCalmly(latestEscalationBrief.parentReassurance)}
            className="min-h-[48px] px-4 py-2.5 rounded-xl bg-white border border-[#99F6E4] text-[#0F766E] font-semibold text-base flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Volume2 className="w-5 h-5" />
            <span>Hear Again</span>
          </button>
        </div>
      )}

      {/* Back Bar when inside any sub-tool */}
      {activeTool !== "home" && (
        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => {
              setToolError(null);
              onSelectTool("home");
            }}
            className="min-h-[52px] px-5 py-3 rounded-2xl bg-white border border-[#E5E0D8] hover:bg-[#F2EFE9] text-[#1C1917] font-display font-bold text-lg flex items-center gap-2.5 shadow-sm cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
            <span>Back to Home</span>
          </button>
          <button
            type="button"
            disabled={isEscalating}
            onClick={() =>
              void onTriggerEscalation({
                triggerReason: `Parent asked for ${caregiverName} during ${activeTool.replace("_", " ")}`,
                issueContext: `Parent tapped "Ask ${caregiverName} for Help" while using ${activeTool.replace("_", " ")}.`,
                stepsAttempted: [`Opened ${activeTool.replace("_", " ")} guided screen`],
                stepsSucceeded: ["Kept screen calm and accessible"],
                stepsFailed: ["Parent preferred direct human help from caregiver"],
              })
            }
            className="min-h-[52px] px-5 py-3 rounded-2xl bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] text-[#991B1B] font-semibold text-base flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <HeartHandshake className="w-5 h-5" />
            <span>{isEscalating ? `Notifying ${caregiverName}...` : `Ask ${caregiverName} for Help`}</span>
          </button>
        </div>
      )}

      {toolError && (
        <div role="alert" className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] p-4 text-[#991B1B] text-base font-medium">
          {toolError}
        </div>
      )}

      {/* HOME DASHBOARD — Aligned to calm 2-column launch screen */}
      {activeTool === "home" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Hello Greeting & Apps Row + Need Help With Something + Privacy Controls */}
          <div className="lg:col-span-7 space-y-6">
            {/* Hello + 1-Tap App Row */}
            <section className="rounded-3xl bg-white border border-[#E5E0D8] p-5 sm:p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1C1917]">
                    Hello {caregiverSettings.parentName}
                  </h2>
                  <p className="text-base text-[#57534E]">
                    Tap any app once to open, or speak “{caregiverName}” above.
                  </p>
                </div>
                <img
                  src={PARENT_AVATAR}
                  alt={caregiverSettings.parentName}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-2xl object-cover border border-[#E5E0D8] shrink-0"
                />
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
                {visibleApps.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => onOpenFavoriteApp(app)}
                    className="min-h-[104px] p-3 rounded-2xl border border-[#DCE4E0] bg-[#FAF8F5] hover:bg-[#F2F6F4] flex flex-col items-center justify-center gap-2 text-center transition-colors cursor-pointer"
                  >
                    <div
                      className="w-12 h-12 rounded-2xl flex items-center justify-center shadow-sm"
                      style={{ backgroundColor: app.color }}
                    >
                      {renderAppIcon(app.id)}
                    </div>
                    <span className="font-display font-bold text-sm text-[#14211E]">{app.name}</span>
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => {
                    onSelectTool("find_app");
                    startMissingAppScan(missingApps[0]?.id ?? "whatsapp");
                  }}
                  className={`min-h-[104px] p-3 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-2 text-center transition-colors cursor-pointer ${
                    missingApps.length > 0
                      ? "border-[#F59E0B] bg-[#FEF3C7]/45 hover:bg-[#FEF3C7]/75 text-[#92400E]"
                      : "border-[#D6D3CD] bg-[#FAF8F5] hover:bg-[#F2EFE9] text-[#57534E]"
                  }`}
                >
                  <div className="w-12 h-12 rounded-2xl bg-white border border-[#E5E0D8] flex items-center justify-center">
                    <Plus className="w-6 h-6 text-[#57534E]" />
                  </div>
                  <span className="font-display font-bold text-sm">
                    {missingApps.length > 0 ? "Find Missing" : "Missing App"}
                  </span>
                </button>
              </div>
            </section>

            {/* Need Help With Something? */}
            <section className="rounded-3xl bg-white border border-[#E5E0D8] p-5 sm:p-6 shadow-sm space-y-4">
              <h2 className="font-display text-2xl font-bold text-[#1C1917]">
                Need Help With Something?
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={() => {
                    onSelectTool("find_app");
                    startMissingAppScan(missingApps[0]?.id ?? "whatsapp");
                  }}
                  className="min-h-[132px] p-4 rounded-2xl bg-[#FAF8F5] hover:bg-[#F0FDFA]/60 border border-[#E5E0D8] hover:border-[#0F766E] text-left flex flex-col justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="w-11 h-11 rounded-xl bg-[#CCFBF1] text-[#0F766E] flex items-center justify-center">
                    <FolderSearch className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#1C1917]">
                      Can&apos;t Find an App
                    </h3>
                    <p className="text-sm text-[#57534E]">
                      I&apos;ll find &amp; restore it automatically
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCurrentStep(null);
                    setTroubleshootResolved(false);
                    setTroubleshootStepsTried([]);
                    onSelectTool("troubleshoot");
                    onSpeakAndShow("Tell me what seems wrong, and we'll take it one gentle step at a time.");
                  }}
                  className="min-h-[132px] p-4 rounded-2xl bg-[#FAF8F5] hover:bg-[#F0FDFA]/60 border border-[#E5E0D8] hover:border-[#0F766E] text-left flex flex-col justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="w-11 h-11 rounded-xl bg-[#E0F2FE] text-[#0369A1] flex items-center justify-center">
                    <HelpCircle className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#1C1917]">
                      Something Is Wrong
                    </h3>
                    <p className="text-sm text-[#57534E]">
                      No sound, small text, or screen trouble
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    suppressLiveCamRef.current = false;
                    setCapturedSnapshotUrl(null);
                    setMedicineSavedResult(null);
                    onSetMedicineBlurred(false);
                    onSelectTool("medicine");
                    onSpeakAndShow("Hold your medicine bottle steady in front of the camera. I'll take the photo for you.");
                  }}
                  className="min-h-[132px] p-4 rounded-2xl bg-[#FAF8F5] hover:bg-[#F0FDFA]/60 border border-[#E5E0D8] hover:border-[#0F766E] text-left flex flex-col justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="w-11 h-11 rounded-xl bg-[#D1FAE5] text-[#047857] flex items-center justify-center">
                    <Pill className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#1C1917]">
                      Show My Medicine
                    </h3>
                    <p className="text-sm text-[#57534E]">
                      Check label clarity &amp; save for {caregiverName}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onSelectTool("scam_check");
                    activeToolRef.current = "scam_check";
                    startScamPromptAndAutoListen();
                  }}
                  className="min-h-[132px] p-4 rounded-2xl bg-[#FAF8F5] hover:bg-[#F0FDFA]/60 border border-[#E5E0D8] hover:border-[#0F766E] text-left flex flex-col justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="w-11 h-11 rounded-xl bg-[#FEF3C7] text-[#B45309] flex items-center justify-center">
                    <ShieldAlert className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#1C1917]">
                      Check a Text or Pop-Up
                    </h3>
                    <p className="text-sm text-[#57534E]">
                      Point to your latest SMS or WhatsApp
                    </p>
                  </div>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  onSelectTool("voice_notes");
                  activeToolRef.current = "voice_notes";
                  startVoiceLedMayaFlow();
                }}
                className="w-full min-h-[54px] px-4 py-3 rounded-2xl bg-[#FAF8F5] hover:bg-[#F0FDFA]/60 border border-[#E5E0D8] hover:border-[#0F766E] flex items-center justify-between gap-3 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#E0F2FE] text-[#0369A1] flex items-center justify-center shrink-0">
                    <Volume2 className="w-5 h-5" />
                  </div>
                  <span className="font-display font-bold text-base text-[#1C1917]">
                    Listen &amp; Reply to {caregiverName} by Voice
                  </span>
                </div>
                <ChevronRight className="w-5 h-5 text-[#78716C]" />
              </button>
            </section>

            {/* Plain-Language Privacy Controls */}
            <section
              aria-label="Your Privacy Controls"
              className="rounded-3xl bg-white border border-[#E5E0D8] p-5 sm:p-6 shadow-sm"
            >
              <h3 className="font-display text-xl font-bold text-[#1C1917] mb-1">
                Your Privacy Controls
              </h3>
              <p className="text-sm text-[#57534E] mb-4">
                You are always in charge. Switch any helper off anytime.
              </p>

              <div className="divide-y divide-[#EFECE6]">
                {[
                  {
                    key: "cameraHelp" as const,
                    title: "Camera Check",
                    desc: "Used only when you tap Show My Medicine",
                  },
                  {
                    key: "voiceAndScreenHelp" as const,
                    title: "Voice & Screen Help",
                    desc: `Listens for "${caregiverName}", "Novaen", or "Help Me" and reads messages aloud`,
                  },
                  {
                    key: "caregiverSharing" as const,
                    title: "Caregiver Sharing",
                    desc: `Shares medicine photos & escalations with ${caregiverName}`,
                  },
                ].map((item) => {
                  const checked = consent[item.key];
                  return (
                    <div key={item.key} className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-display font-semibold text-base text-[#1C1917]">{item.title}</p>
                        <p className="text-sm text-[#57534E]">{item.desc}</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={checked}
                        onClick={() => onToggleConsent(item.key)}
                        className={`min-h-[44px] min-w-[78px] px-4 py-2 rounded-xl font-display font-bold text-sm transition-colors shrink-0 cursor-pointer ${
                          checked
                            ? "bg-[#0F766E] text-white"
                            : "bg-[#E7E5E4] text-[#44403C]"
                        }`}
                      >
                        {checked ? "On" : "Off"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Right Column: Caregiver's Voice Notes right on the Launch Screen */}
          <div className="lg:col-span-5">
            <section className="rounded-3xl bg-white border border-[#E5E0D8] p-5 sm:p-6 shadow-sm space-y-5">
              <div>
                <h2 className="font-display text-2xl font-bold text-[#1C1917]">
                  {caregiverName}&apos;s Voice Notes
                </h2>
                <p className="text-sm text-[#57534E]">
                  Listen in {caregiverName}&apos;s warm voice and reply anytime
                </p>
              </div>

              {latestCaregiverNote && (
                <div className="rounded-2xl bg-[#FAF8F5] border border-[#E5E0D8] p-4 space-y-3.5">
                  <div className="flex items-center gap-3">
                    <img
                      src={CAREGIVER_AVATAR}
                      alt={caregiverName}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-xl object-cover border border-[#E5E0D8] shrink-0"
                    />
                    <div>
                      <p className="font-display font-bold text-base text-[#1C1917]">
                        Message from {latestCaregiverNote.senderName}
                      </p>
                      <p className="text-xs text-[#78716C] tabular-nums">
                        Today · {latestCaregiverNote.createdAt}
                      </p>
                    </div>
                  </div>

                  <p className="text-lg leading-relaxed text-[#1C1917] font-medium">
                    “{latestCaregiverNote.text}”
                  </p>

                  {/* Single voice-led Listen & Reply action — no green record button */}
                  <button
                    type="button"
                    onClick={() => startVoiceLedMayaFlow(latestCaregiverNote)}
                    className="w-full min-h-[50px] px-5 py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white font-display font-bold text-base flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Volume2 className="w-5 h-5" />
                    <span>
                      {isVoiceReplyBusy
                        ? "Voice Assistant Active..."
                        : `Listen & Reply to ${caregiverName} by Voice`}
                    </span>
                  </button>
                </div>
              )}

              {/* Voice-led Reply Status & Optional Edit Fallback */}
              <div className="pt-2 border-t border-[#EFECE6] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-bold text-[#1C1917]">
                    Reply to {caregiverName}
                  </h3>
                  {isVoiceReplyBusy && (
                    <button
                      type="button"
                      onClick={cancelVoiceReplyFlow}
                      className="text-xs font-semibold text-[#B91C1C] hover:underline cursor-pointer"
                    >
                      Stop &amp; Cancel
                    </button>
                  )}
                </div>

                {voiceReplyStatus && (
                  <div className="rounded-xl bg-[#F0FDFA] border border-[#99F6E4] p-3 text-sm font-medium text-[#134E4A] flex items-center gap-2.5">
                    <Mic className="w-4 h-4 text-[#0F766E] shrink-0" />
                    <span>{voiceReplyStatus}</span>
                  </div>
                )}

                {voiceReplyPhase === "listening_reply" && (
                  <button
                    type="button"
                    onClick={handleFinishReplyEarly}
                    className="w-full min-h-[48px] px-5 py-2.5 rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white font-display font-bold text-base flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Square className="w-4 h-4" />
                    <span>Done Speaking</span>
                  </button>
                )}

                {recordingFallbackNote && (
                  <p className="text-xs text-[#78716C]">{recordingFallbackNote}</p>
                )}

                <div className="space-y-2">
                  <label htmlFor="home-reply-transcript" className="block text-xs font-medium text-[#57534E]">
                    Your reply (captured by voice, or type below):
                  </label>
                  <textarea
                    id="home-reply-transcript"
                    rows={3}
                    value={replyTranscript}
                    onChange={(e) => updateDraftTranscript(e.target.value)}
                    placeholder="Just tap Listen & Reply above — your spoken words appear here..."
                    className="w-full p-3.5 rounded-2xl bg-[#FAF8F5] border border-[#D6D3CD] text-base text-[#1C1917]"
                  />
                  {recordedAudioUrl && (
                    <audio controls src={recordedAudioUrl} className="w-full" />
                  )}
                  {replyTranscript.trim() && (
                    <button
                      type="button"
                      onClick={handleSendReply}
                      className="w-full min-h-[48px] px-5 py-2.5 rounded-2xl bg-[#1C1917] hover:bg-[#292524] text-white font-display font-bold text-base flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                      <span>Send Reply to {caregiverName}</span>
                    </button>
                  )}
                  {replySentBanner && (
                    <div className="rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] p-3 flex items-center gap-2.5 text-[#065F46] font-semibold text-sm">
                      <CheckCircle2 className="w-5 h-5 shrink-0" />
                      <span>Sent to {caregiverName}! Recording stopped.</span>
                    </div>
                  )}
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Modal Quick-Launch App View */}
      <AppLauncherModal
        app={selectedAppToOpen}
        caregiverName={caregiverName}
        parentName={caregiverSettings.parentName}
        onClose={onCloseFavoriteApp}
        onQuickActionFeedback={onQuickActionFeedback}
      />

      {/* TOOL: AUTOMATIC MISSING APP FINDER */}
      {activeTool === "find_app" && (() => {
        const scannedApp =
          favoriteApps.find((a) => a.id === targetMissingAppId) ??
          favoriteApps.find((a) => a.id === "whatsapp");
        const scannedAppName = scannedApp?.name ?? "WhatsApp";
        return (
          <div className="rounded-3xl bg-white border border-[#E5E0D8] p-6 sm:p-8 shadow-sm space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h2 className="font-display text-3xl font-bold text-[#1C1917]">Find a Missing App</h2>
                <p className="text-lg text-[#57534E]">
                  NovaenAI checks your Home Screen, folders, and app list automatically. Only alerts {caregiverName} if automatic repair fails.
                </p>
              </div>
              <label className="flex items-center gap-2.5 text-sm text-[#57534E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={simulateInstallFailure}
                  onChange={(e) => setSimulateInstallFailure(e.target.checked)}
                  className="w-5 h-5 accent-[#0F766E]"
                />
                <span>Simulate unfixable app error (triggers Antigravity report)</span>
              </label>
            </div>

            {scanStage === "scanning" && (
              <div className="rounded-2xl bg-[#F0FDFA] border border-[#99F6E4] p-6 flex items-center gap-4">
                <RefreshCw className="w-8 h-8 text-[#0F766E] animate-spin shrink-0" />
                <div>
                  <p className="font-display text-xl font-bold text-[#134E4A]">
                    Looking for {scannedAppName} across your phone...
                  </p>
                  <p className="text-base text-[#0F766E]">
                    Checking Home Screen pages, app folders, and installed apps.
                  </p>
                </div>
              </div>
            )}

            {scanStage === "attempting_restore" && (
              <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-6 flex items-center gap-4">
                <RefreshCw className="w-8 h-8 text-[#B45309] animate-spin shrink-0" />
                <div>
                  <p className="font-display text-xl font-bold text-[#92400E]">
                    Trying to restore {scannedAppName} automatically...
                  </p>
                  <p className="text-base text-[#78350F]">
                    {scannedAppName} was removed from this phone. Checking if NovaenAI can reinstall it directly.
                  </p>
                </div>
              </div>
            )}

            {(scanStage === "found_hidden" || scanStage === "restored") && (
              <div className="rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] p-6 space-y-4">
                <div className="flex items-start gap-3.5">
                  <CheckCircle2 className="w-8 h-8 text-[#059669] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-display text-2xl font-bold text-[#065F46]">
                      {scannedAppName} is back on your Home Screen
                    </h3>
                    <p className="mt-1 text-lg text-[#047857]">
                      {scanStage === "found_hidden"
                        ? "It had slipped inside a folder. I moved it right back to your favorite apps without bothering anyone."
                        : `I restored ${scannedAppName} and pinned it right where you can see it.`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (scannedApp) onOpenFavoriteApp(scannedApp);
                  }}
                  className="w-full sm:w-auto min-h-[60px] px-8 py-4 rounded-2xl bg-[#059669] hover:bg-[#047857] text-white font-display font-bold text-xl cursor-pointer"
                >
                  Open {scannedAppName} Now
                </button>
              </div>
            )}

            {scanStage === "uninstalled" && (
              <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-6 space-y-4">
                <h3 className="font-display text-2xl font-bold text-[#92400E]">
                  {scannedAppName} was removed from this phone
                </h3>
                <p className="text-lg text-[#78350F]">
                  Tap the button below and NovaenAI will try to put {scannedAppName} right back for you.
                </p>
                <button
                  type="button"
                  onClick={() => void handleOneTapReinstall(scannedApp?.id)}
                  className="w-full sm:w-auto min-h-[60px] px-8 py-4 rounded-2xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-display font-bold text-xl cursor-pointer"
                >
                  Restore {scannedAppName} in One Tap
                </button>
              </div>
            )}

            {scanStage === "failed" && (
              <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] p-6 space-y-3">
                <h3 className="font-display text-2xl font-bold text-[#991B1B]">
                  NovaenAI couldn&apos;t finish restoring {scannedAppName}
                </h3>
                <p className="text-lg text-[#7F1D1D]">
                  {isEscalating
                    ? `Preparing a short report for ${caregiverName}...`
                    : `Don't worry — I sent a short report to ${caregiverName} so she can finish this for you.`}
                </p>
              </div>
            )}

            <div className="pt-2 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => startMissingAppScan(scannedApp?.id ?? "whatsapp", simulateInstallFailure)}
                className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[#F2EFE9] hover:bg-[#E7E2D8] text-[#1C1917] font-semibold text-base cursor-pointer"
              >
                Scan Again
              </button>
            </div>
          </div>
        );
      })()}

      {/* TOOL: SOMETHING IS WRONG (ONE STEP AT A TIME) */}
      {activeTool === "troubleshoot" && (
        <div className="rounded-3xl bg-white border border-[#E5E0D8] p-6 sm:p-8 shadow-sm space-y-6">
          <div>
            <h2 className="font-display text-3xl font-bold text-[#1C1917]">Something Is Wrong</h2>
            <p className="text-lg text-[#57534E]">
              Pick what is bothering you, and we will try one calm step at a time.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              "I can't hear any sound on calls or videos",
              "A strange pop-up won't go away on my screen",
              "My screen looks too dim or hard to read",
              "The phone feels stuck and won't tap",
            ].map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={troubleshootLoading}
                onClick={() => void handleStartTroubleshoot(preset)}
                className="min-h-[60px] p-4 rounded-2xl bg-[#FAF8F5] hover:bg-[#F0ECE4] border border-[#E5E0D8] text-left font-medium text-lg text-[#1C1917] cursor-pointer"
              >
                {preset}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleStartTroubleshoot(issueInput);
            }}
            className="flex flex-col sm:flex-row gap-3"
          >
            <input
              type="text"
              value={issueInput}
              onChange={(e) => setIssueInput(e.target.value)}
              placeholder="Or describe what happened in your own words..."
              className="flex-1 min-h-[54px] px-4 py-3 rounded-2xl bg-[#FAF8F5] border border-[#D6D3CD] text-lg text-[#1C1917]"
            />
            <button
              type="submit"
              disabled={troubleshootLoading || !issueInput.trim()}
              className="min-h-[54px] px-6 py-3 rounded-2xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-40 text-white font-display font-bold text-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              {troubleshootLoading ? "Checking..." : "Help Me Fix It"}
            </button>
          </form>

          {currentStep && !troubleshootResolved && (
            <div className="rounded-2xl bg-[#F0FDFA] border border-[#99F6E4] p-6 space-y-5">
              <div className="space-y-2">
                <p className="text-sm font-semibold text-[#0F766E]">
                  Step {troubleshootStepsTried.length + 1} · One calm thing to try
                </p>
                <h3 className="font-display text-2xl font-bold text-[#134E4A]">
                  {currentStep.stepTitle}
                </h3>
                <p className="text-xl leading-relaxed text-[#1C1917]">{currentStep.instruction}</p>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleStepFixedIt}
                  className="min-h-[56px] px-6 py-3 rounded-2xl bg-[#059669] hover:bg-[#047857] text-white font-display font-bold text-lg cursor-pointer"
                >
                  That Fixed It!
                </button>
                <button
                  type="button"
                  disabled={troubleshootLoading || isEscalating}
                  onClick={() => void handleStepStillNotWorking()}
                  className="min-h-[56px] px-6 py-3 rounded-2xl bg-white border border-[#D6D3CD] hover:bg-[#FAF8F5] text-[#1C1917] font-display font-bold text-lg cursor-pointer"
                >
                  {troubleshootLoading ? "Finding next step..." : "Still Not Working"}
                </button>
                <button
                  type="button"
                  onClick={() => speakCalmly(currentStep.spokenCue)}
                  className="min-h-[56px] px-5 py-3 rounded-2xl bg-white border border-[#99F6E4] text-[#0F766E] font-semibold text-base flex items-center gap-2 cursor-pointer"
                >
                  <Volume2 className="w-5 h-5" />
                  <span>Read Step Aloud</span>
                </button>
              </div>
            </div>
          )}

          {troubleshootResolved && (
            <div className="rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] p-6 flex items-center gap-3.5">
              <CheckCircle2 className="w-8 h-8 text-[#059669] shrink-0" />
              <div>
                <h3 className="font-display text-2xl font-bold text-[#065F46]">All Fixed!</h3>
                <p className="text-lg text-[#047857]">
                  I recorded that everything is working again for {caregiverName}.
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TOOL: SHOW MY MEDICINE CAMERA CHECK */}
      {activeTool === "medicine" && (
        <div className="rounded-3xl bg-white border border-[#E5E0D8] p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="font-display text-3xl font-bold text-[#1C1917]">Show My Medicine</h2>
              <p className="text-lg text-[#57534E]">
                Holds steady for a moment, snaps a crisp photo, stops the camera, and tells you what it is.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (cameraStatus === "live") {
                    stopCamera();
                    suppressLiveCamRef.current = true;
                    setCameraStatus("fallback");
                  } else {
                    void startLiveCamera();
                  }
                }}
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-semibold text-sm flex items-center gap-2 cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>
                  {cameraStatus === "live"
                    ? "Use Sample Bottle"
                    : cameraStatus === "captured"
                      ? "Check Another Bottle"
                      : "Open Camera Preview"}
                </span>
              </button>
              {medicineScanning && (
                <button
                  type="button"
                  onClick={() => void captureAndAnalyzeMedicine()}
                  className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white font-semibold text-sm cursor-pointer"
                >
                  Take Photo Now
                </button>
              )}
            </div>
          </div>

          {/* Camera Preview — closes completely as soon as picture is taken */}
          {cameraStatus !== "captured" ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 relative rounded-2xl overflow-hidden bg-[#1C1917] aspect-[4/3] border border-[#E5E0D8]">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${
                    cameraStatus === "live" ? "block" : "hidden"
                  }`}
                />
                {cameraStatus !== "live" && (
                  <img
                    src={MEDICINE_BOTTLE_PHOTO}
                    alt="Medicine bottle preview"
                    referrerPolicy="no-referrer"
                    className={`w-full h-full object-cover transition-all duration-300 ${
                      cameraStatus === "fallback" && medicineBlurred ? "blur-[4px] scale-105" : ""
                    }`}
                  />
                )}
                <canvas ref={canvasRef} className="hidden" />

                {/* Measured scrim cue overlay */}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent p-5">
                  <p className="text-sm text-white/80 font-medium">
                    {cameraStatus === "live"
                      ? "Live camera preview active (closes automatically once photo is taken)"
                      : "Sample medicine bottle check"}
                  </p>
                  <p className="font-display text-2xl sm:text-3xl font-bold text-white mt-0.5">
                    {medicineCue}
                  </p>
                </div>
              </div>

              <div className="lg:col-span-5 space-y-4">
                <div className="rounded-2xl bg-[#FAF8F5] border border-[#E5E0D8] p-5 space-y-3">
                  <h3 className="font-display text-xl font-bold text-[#1C1917]">
                    {medicineBlurred ? "Move slightly closer..." : "Hold steady for a second..."}
                  </h3>
                  <p className="text-base text-[#57534E]">
                    NovaenAI will automatically snap the photo after a couple of steady checks and close the camera preview.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isEscalating}
                  onClick={() => {
                    stopCamera();
                    setMedicineScanning(false);
                    setCameraStatus("captured");
                    void onTriggerEscalation({
                      triggerReason: "Parent needs help reading medicine label",
                      issueContext: "Parent asked caregiver to double-check their medicine bottle.",
                      stepsAttempted: [
                        "Started medicine camera framing check",
                        "Spoke guidance cues ('Move closer' / 'Hold steady')",
                      ],
                      stepsSucceeded: ["Stopped camera safely without tiring parent"],
                      stepsFailed: ["Parent requested caregiver confirmation of medicine label"],
                    });
                  }}
                  className="w-full min-h-[54px] px-5 py-3 rounded-2xl bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] text-[#991B1B] font-display font-bold text-base cursor-pointer"
                >
                  Still Hard to Read — Ask {caregiverName}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] p-6 flex flex-col sm:flex-row sm:items-center gap-5">
                {capturedSnapshotUrl && (
                  <img
                    src={capturedSnapshotUrl}
                    alt="Captured medicine bottle snapshot"
                    referrerPolicy="no-referrer"
                    className="w-28 h-24 rounded-2xl object-cover border border-[#A7F3D0] shrink-0"
                  />
                )}
                <div className="space-y-1.5 flex-1">
                  <div className="flex items-center gap-2 text-[#059669] font-display font-bold text-lg">
                    <CheckCircle2 className="w-6 h-6 shrink-0" />
                    <span>Camera closed · You can rest your hand now</span>
                  </div>
                  {medicineSavedResult ? (
                    <>
                      <p className="font-display text-2xl sm:text-3xl font-bold text-[#1C1917]">
                        {medicineSavedResult.medicationName}
                      </p>
                      <p className="text-lg font-semibold text-[#065F46]">
                        {medicineSavedResult.dosageInstructions}
                      </p>
                      <p className="text-base text-[#047857]">
                        {medicineSavedResult.plainGuidance}
                      </p>
                    </>
                  ) : (
                    <p className="text-lg text-[#065F46]">
                      Photo taken! Reading the label for you and {caregiverName}...
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void startLiveCamera()}
                  className="min-h-[52px] px-5 py-3 rounded-2xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-display font-bold text-base flex items-center gap-2 cursor-pointer"
                >
                  <Camera className="w-5 h-5" />
                  <span>Check Another Medicine</span>
                </button>
                <button
                  type="button"
                  disabled={isEscalating}
                  onClick={() =>
                    void onTriggerEscalation({
                      triggerReason: "Parent asked caregiver to confirm medicine",
                      issueContext: "Parent requested caregiver confirmation after photo capture.",
                      stepsAttempted: ["Captured medicine photo and stopped camera"],
                      stepsSucceeded: ["Saved medicine snapshot cleanly"],
                      stepsFailed: ["Parent requested direct caregiver verification"],
                    })
                  }
                  className="min-h-[52px] px-5 py-3 rounded-2xl bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] text-[#991B1B] font-display font-bold text-base cursor-pointer"
                >
                  Ask {caregiverName} to Double-Check
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TOOL: POINT-TO-LATEST-MESSAGE SCAM CHECK */}
      {activeTool === "scam_check" && (
        <div className="rounded-3xl bg-white border border-[#E5E0D8] p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div>
              <h2 className="font-display text-3xl font-bold text-[#1C1917]">Check a Message</h2>
              <p className="text-lg text-[#57534E]">
                Say which one out loud (<strong>Latest SMS</strong>, <strong>Latest WhatsApp</strong>, or <strong>Pop-Up</strong>), tap a card below, or provide a screen photo.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {isListeningScamChoice && (
                <div className="min-h-[52px] px-4 py-3 rounded-2xl bg-[#F0FDFA] border border-[#99F6E4] text-[#0F766E] font-display font-bold text-base flex items-center gap-2.5">
                  <Mic className="w-5 h-5 animate-pulse" />
                  <span>Listening Automatically...</span>
                </div>
              )}

              <button
                type="button"
                disabled={scamLoading}
                onClick={() => scamPhotoInputRef.current?.click()}
                className="min-h-[52px] px-5 py-3 rounded-2xl bg-[#FAF8F5] hover:bg-[#EFECE6] border border-[#D6D3CD] text-[#1C1917] font-display font-bold text-base flex items-center gap-2.5 cursor-pointer"
              >
                <ImageIcon className="w-5 h-5 text-[#0F766E]" />
                <span>Provide Screen Photo</span>
              </button>
              <input
                ref={scamPhotoInputRef}
                type="file"
                accept="image/*"
                onChange={handleScreenPhotoUpload}
                className="hidden"
              />
            </div>
          </div>

          {scamVoiceStatus && (
            <div className="rounded-2xl bg-[#F0FDFA] border border-[#99F6E4] px-4 py-3 text-base text-[#134E4A] font-medium flex flex-wrap items-center justify-between gap-2">
              <span>{scamVoiceStatus}</span>
              {!isListeningScamChoice && !scamPromptSpeaking && !scamLoading && (
                <button
                  type="button"
                  onClick={() => startScamChoiceVoice(true)}
                  className="text-sm font-bold text-[#0F766E] underline cursor-pointer"
                >
                  Listen again
                </button>
              )}
            </div>
          )}

          {scamVoiceHeard && (
            <div className="rounded-2xl bg-[#F0FDFA] border border-[#CCFBF1] px-4 py-3 text-base text-[#134E4A]">
              Heard choice: <strong>“{scamVoiceHeard}”</strong>
            </div>
          )}

          {uploadedScreenPhotoUrl && (
            <div className="rounded-2xl bg-[#FAF8F5] border border-[#E5E0D8] p-4 flex items-center gap-4">
              <img
                src={uploadedScreenPhotoUrl}
                alt="Provided screen photo"
                className="w-24 h-20 object-cover rounded-xl border border-[#D6D3CD]"
              />
              <div>
                <p className="font-display font-bold text-lg text-[#1C1917]">Provided Screen Photo</p>
                <p className="text-sm text-[#57534E]">Checked directly from your selected screen image</p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {scamMessages.map((msg) => {
              const isSelected = selectedScamId === msg.id;
              return (
                <button
                  key={msg.id}
                  type="button"
                  disabled={scamLoading}
                  onClick={() => void handleCheckMessage(msg)}
                  className={`p-5 rounded-2xl border text-left flex flex-col justify-between gap-3 transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-[#F0FDFA] border-[#0F766E]"
                      : "bg-[#FAF8F5] hover:bg-[#F2EFE9] border-[#E5E0D8]"
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-bold text-lg text-[#1C1917]">
                        {msg.sourceLabel}
                      </span>
                      <span className="text-xs text-[#78716C] tabular-nums">{msg.receivedAt}</span>
                    </div>
                    <p className="text-sm font-medium text-[#57534E]">From: {msg.sender}</p>
                    {msg.imageUrl && (
                      <img
                        src={msg.imageUrl}
                        alt={msg.sourceLabel}
                        referrerPolicy="no-referrer"
                        className="w-full h-32 object-cover rounded-xl border border-[#E5E0D8] mt-2"
                      />
                    )}
                    <p className="text-base text-[#1C1917] line-clamp-3 pt-1">{msg.previewText}</p>
                  </div>
                  <span className="font-display font-semibold text-base text-[#0F766E]">
                    {scamLoading && isSelected ? "Checking now..." : "Tap to Check This →"}
                  </span>
                </button>
              );
            })}
          </div>

          {scamLoading && (
            <div className="rounded-2xl bg-[#F0FDFA] border border-[#99F6E4] p-5 flex items-center gap-3">
              <RefreshCw className="w-6 h-6 text-[#0F766E] animate-spin" />
              <p className="text-lg font-medium text-[#134E4A]">
                NovaenAI is reading this carefully for you...
              </p>
            </div>
          )}

          {scamResult && !scamLoading && (
            <div
              className={`rounded-2xl p-6 border space-y-4 ${
                scamResult.riskLevel === "High"
                  ? "bg-[#FEF2F2] border-[#FECACA]"
                  : scamResult.riskLevel === "Medium"
                    ? "bg-[#FFFBEB] border-[#FDE68A]"
                    : "bg-[#ECFDF5] border-[#A7F3D0]"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {scamResult.riskLevel === "Low" ? (
                    <ShieldCheck className="w-9 h-9 text-[#059669]" />
                  ) : (
                    <AlertTriangle
                      className={`w-9 h-9 ${
                        scamResult.riskLevel === "High" ? "text-[#B91C1C]" : "text-[#B45309]"
                      }`}
                    />
                  )}
                  <div>
                    <p className="text-sm font-bold uppercase tracking-wide text-[#57534E]">
                      {scamResult.riskLevel} Risk · {scamResult.checkedSource}
                    </p>
                    <h3 className="font-display text-2xl font-bold text-[#1C1917]">
                      {scamResult.headline}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => speakCalmly(scamResult.spokenVerdict)}
                  className="min-h-[48px] px-4 py-2 rounded-xl bg-white border border-[#D6D3CD] text-[#1C1917] font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Volume2 className="w-5 h-5 text-[#0F766E]" />
                  <span>Read Aloud</span>
                </button>
              </div>

              <div className="space-y-2 text-lg text-[#1C1917]">
                <p>
                  <strong>Why:</strong> {scamResult.plainReason}
                </p>
                <p>
                  <strong>What to do safely:</strong> {scamResult.safeNextAction}
                </p>
              </div>

              {scamResult.riskLevel !== "Low" && (
                <div className="pt-2 flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={isEscalating}
                    onClick={() =>
                      void onTriggerEscalation({
                        triggerReason: `${scamResult.riskLevel} Risk message checked by parent`,
                        issueContext: `Parent checked ${scamResult.checkedSource}: ${scamResult.headline}`,
                        stepsAttempted: [
                          `Analyzed ${scamResult.checkedSource} with NovaenAI Scam Check`,
                          `Advised parent: ${scamResult.safeNextAction}`,
                        ],
                        stepsSucceeded: ["Identified risk cleanly before parent tapped any link"],
                        stepsFailed: ["Suspicious message still in inbox; caregiver follow-up requested"],
                      })
                    }
                    className="min-h-[54px] px-6 py-3 rounded-2xl bg-[#B91C1C] hover:bg-[#991B1B] text-white font-display font-bold text-lg cursor-pointer"
                  >
                    Let {caregiverName} Know
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TOOL: VOICE NOTES & REPLIES */}
      {activeTool === "voice_notes" && (
        <div className="rounded-3xl bg-white border border-[#E5E0D8] p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-center gap-4">
            <img
              src={CAREGIVER_AVATAR}
              alt={caregiverName}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-2xl object-cover border border-[#E5E0D8]"
            />
            <div>
              <h2 className="font-display text-3xl font-bold text-[#1C1917]">
                Messages from {caregiverName}
              </h2>
              <p className="text-lg text-[#57534E]">
                Tap to listen or send a quick voice reply back.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {voiceNotes
              .filter((n) => n.from === "caregiver")
              .slice(0, 3)
              .map((note) => (
                <div
                  key={note.id}
                  className="rounded-2xl bg-[#FAF8F5] border border-[#E5E0D8] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-[#78716C] tabular-nums">
                      From {note.senderName} · {note.createdAt}
                    </p>
                    <p className="text-xl text-[#1C1917] font-medium">“{note.text}”</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => startVoiceLedMayaFlow(note)}
                    className="min-h-[52px] px-5 py-3 rounded-2xl bg-[#0284C7] hover:bg-[#0369A1] text-white font-display font-bold text-base flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Volume2 className="w-5 h-5" />
                    <span>Listen &amp; Reply</span>
                  </button>
                </div>
              ))}
          </div>

          {/* Voice-led Reply (automatic listen -> audio confirm -> auto-send -> stop recording) */}
          <div className="pt-4 border-t border-[#EFECE6] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display text-2xl font-bold text-[#1C1917]">
                Reply to {caregiverName} by Voice
              </h3>
              {isVoiceReplyBusy && (
                <button
                  type="button"
                  onClick={cancelVoiceReplyFlow}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] font-semibold text-sm cursor-pointer"
                >
                  Stop &amp; Cancel
                </button>
              )}
            </div>

            {voiceReplyStatus && (
              <div className="rounded-2xl bg-[#F0FDFA] border border-[#99F6E4] px-4 py-3.5 text-base font-medium text-[#134E4A] flex items-center gap-3">
                <Mic className="w-5 h-5 text-[#0F766E] shrink-0" />
                <span>{voiceReplyStatus}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              {voiceReplyPhase === "listening_reply" ? (
                <button
                  type="button"
                  onClick={handleFinishReplyEarly}
                  className="min-h-[56px] px-7 py-3.5 rounded-2xl bg-[#B91C1C] hover:bg-[#991B1B] text-white font-display font-bold text-lg flex items-center gap-2.5 cursor-pointer"
                >
                  <Square className="w-5 h-5" />
                  <span>Done Speaking</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => startVoiceLedMayaFlow()}
                  className="min-h-[56px] px-7 py-3.5 rounded-2xl bg-[#0284C7] hover:bg-[#0369A1] text-white font-display font-bold text-lg flex items-center gap-2.5 shadow-sm cursor-pointer"
                >
                  <Volume2 className="w-5 h-5" />
                  <span>
                    {isVoiceReplyBusy
                      ? "Restart Listen & Reply by Voice"
                      : `Listen & Reply to ${caregiverName} by Voice`}
                  </span>
                </button>
              )}
            </div>

            {recordingFallbackNote && (
              <p className="text-sm text-[#78716C]">{recordingFallbackNote}</p>
            )}

            <div className="space-y-3">
              <label htmlFor="reply-transcript" className="block text-base font-semibold text-[#1C1917]">
                Your reply (captured automatically by voice, or edit below):
              </label>
              <textarea
                id="reply-transcript"
                rows={3}
                value={replyTranscript}
                onChange={(e) => updateDraftTranscript(e.target.value)}
                placeholder={`Speak naturally after ${caregiverName}'s message — or type here...`}
                className="w-full p-4 rounded-2xl bg-[#FAF8F5] border border-[#D6D3CD] text-lg text-[#1C1917]"
              />
              {recordedAudioUrl && (
                <audio controls src={recordedAudioUrl} className="w-full max-w-md" />
              )}
              {replyTranscript.trim() && (
                <button
                  type="button"
                  onClick={handleSendReply}
                  className="min-h-[56px] px-7 py-3 rounded-2xl bg-[#1C1917] hover:bg-[#292524] text-white font-display font-bold text-lg flex items-center gap-2.5 cursor-pointer"
                >
                  <Send className="w-5 h-5" />
                  <span>Send Reply to {caregiverName}</span>
                </button>
              )}
            </div>

            {replySentBanner && (
              <div className="rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] p-4 flex items-center gap-3 text-[#065F46] font-semibold text-lg">
                <CheckCircle2 className="w-6 h-6 shrink-0" />
                <span>Sent! {caregiverName} can play and read your reply, and recording is stopped.</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
