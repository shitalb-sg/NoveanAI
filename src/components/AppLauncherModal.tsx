import React from "react";
import {
  Camera,
  CheckCircle2,
  Image as ImageIcon,
  MessageCircle,
  MessageSquare,
  Phone,
  PlaySquare,
  X,
} from "lucide-react";
import type { FavoriteApp } from "../types";
import { speakCalmly } from "../utils/voice";

const CAREGIVER_AVATAR = "/src/assets/images/avatar_caregiver_maya_1796439928243.jpg";
const PARENT_AVATAR = "/src/assets/images/avatar_senior_parent_1796439928161.jpg";

interface AppLauncherModalProps {
  app: FavoriteApp | null;
  caregiverName: string;
  parentName: string;
  onClose: () => void;
  onQuickActionFeedback: (message: string) => void;
}

export const AppLauncherModal: React.FC<AppLauncherModalProps> = ({
  app,
  caregiverName,
  parentName,
  onClose,
  onQuickActionFeedback,
}) => {
  if (!app) return null;

  const renderAppIcon = (id: string) => {
    switch (id) {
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
        return <PlaySquare className="w-8 h-8 text-white" />;
    }
  };

  const handleOneTapAction = (spoken: string, logMsg: string) => {
    speakCalmly(spoken);
    onQuickActionFeedback(logMsg);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${app.name} quick launch`}
      className="fixed inset-0 z-50 bg-[#14211E]/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border border-[#DCE4E0] shadow-xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div
              className="w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 shadow-sm"
              style={{ backgroundColor: app.color }}
            >
              {renderAppIcon(app.id)}
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold text-[#14211E]">{app.name}</h2>
              <p className="text-sm text-[#0F766E] font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" /> Opened in one tap
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close app view"
            className="min-h-[44px] min-w-[44px] rounded-xl bg-[#F6F8F7] hover:bg-[#E8ECEA] border border-[#DCE4E0] flex items-center justify-center text-[#14211E] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Calm contextual 1-click actions inside the opened app */}
        {app.id === "whatsapp" && (
          <div className="space-y-3">
            <div className="rounded-2xl bg-[#F2F6F4] border border-[#DCE4E0] p-4 flex items-center gap-3.5">
              <img
                src={CAREGIVER_AVATAR}
                alt={caregiverName}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-2xl object-cover border border-[#DCE4E0] shrink-0"
              />
              <div>
                <p className="text-base font-bold text-[#14211E]">{caregiverName} (Family)</p>
                <p className="text-sm text-[#4B5E58]">Ready for chat or video call</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                handleOneTapAction(
                  `Opening your WhatsApp chat with ${caregiverName} now.`,
                  `Opened WhatsApp chat with ${caregiverName}.`
                )
              }
              className="w-full min-h-[56px] px-5 py-3 rounded-2xl bg-[#15803D] hover:bg-[#166534] text-white font-display font-bold text-lg cursor-pointer"
            >
              Send Message to {caregiverName}
            </button>
            <button
              type="button"
              onClick={() =>
                handleOneTapAction(
                  `Starting a calm WhatsApp video call with ${caregiverName}.`,
                  `Started WhatsApp video call with ${caregiverName}.`
                )
              }
              className="w-full min-h-[56px] px-5 py-3 rounded-2xl bg-[#0F766E] hover:bg-[#0D635D] text-white font-display font-bold text-lg cursor-pointer"
            >
              Video Call {caregiverName}
            </button>
          </div>
        )}

        {app.id === "phone" && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() =>
                handleOneTapAction(
                  `Calling ${caregiverName} now. Hold the phone comfortably to your ear.`,
                  `Called ${caregiverName} via Phone app.`
                )
              }
              className="w-full min-h-[58px] px-5 py-3 rounded-2xl bg-[#0F766E] hover:bg-[#0D635D] text-white font-display font-bold text-lg cursor-pointer"
            >
              Call {caregiverName} Now
            </button>
            <button
              type="button"
              onClick={() =>
                handleOneTapAction(
                  "Calling Dr. Patel’s office.",
                  "Dialed Dr. Patel’s clinic."
                )
              }
              className="w-full min-h-[54px] px-5 py-3 rounded-2xl bg-[#F6F8F7] hover:bg-[#EFF4F2] border border-[#DCE4E0] text-[#14211E] font-display font-bold text-base cursor-pointer"
            >
              Call Dr. Patel’s Office
            </button>
          </div>
        )}

        {app.id === "messages" && (
          <div className="space-y-3">
            <div className="rounded-2xl bg-[#F2F6F4] border border-[#DCE4E0] p-4 space-y-1">
              <p className="text-sm font-bold text-[#14211E]">{caregiverName} · Today</p>
              <p className="text-base text-[#14211E]">
                “Love you {parentName}! Call you right after my afternoon meeting.”
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                handleOneTapAction(
                  `Replying to ${caregiverName}: Sounds good, love you!`,
                  `Sent quick reply to ${caregiverName} in Messages.`
                )
              }
              className="w-full min-h-[56px] px-5 py-3 rounded-2xl bg-[#0284C7] hover:bg-[#0369A1] text-white font-display font-bold text-lg cursor-pointer"
            >
              Send “Love you!” to {caregiverName}
            </button>
          </div>
        )}

        {app.id === "photos" && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <img
                src={CAREGIVER_AVATAR}
                alt={`${caregiverName} smiling`}
                referrerPolicy="no-referrer"
                className="w-full h-32 object-cover rounded-2xl border border-[#DCE4E0]"
              />
              <img
                src={PARENT_AVATAR}
                alt={`${parentName} smiling`}
                referrerPolicy="no-referrer"
                className="w-full h-32 object-cover rounded-2xl border border-[#DCE4E0]"
              />
            </div>
            <p className="text-sm text-[#4B5E58]">
              Recent family album · 2 new photos from {caregiverName}
            </p>
          </div>
        )}

        {app.id !== "whatsapp" && app.id !== "phone" && app.id !== "messages" && app.id !== "photos" && (
          <div className="rounded-2xl bg-[#F2F6F4] border border-[#DCE4E0] p-4 space-y-2">
            <p className="text-base font-medium text-[#14211E]">
              {app.name} is open and ready to use.
            </p>
            <p className="text-sm text-[#4B5E58]">
              Whenever you are finished, tap Return to NovaenAI Home below.
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[52px] px-5 py-3 rounded-2xl bg-[#F6F8F7] hover:bg-[#E8ECEA] border border-[#DCE4E0] text-[#14211E] font-display font-bold text-base cursor-pointer"
        >
          Return to NovaenAI Home
        </button>
      </div>
    </div>
  );
};
