import express from "express";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL = "gemini-4-hydrogen";

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in environment secrets.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

let cachedTtsAi: GoogleGenAI | null = null;
function getTtsAiClient(): GoogleGenAI {
  if (cachedTtsAi) return cachedTtsAi;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in environment secrets.");
  }
  cachedTtsAi = new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
  return cachedTtsAi;
}

function getErrorMessage(err: unknown): { status: number; message: string } {
  if (err instanceof Error) {
    const msg = err.message || "Unexpected AI service error.";
    if (msg.includes("GEMINI_API_KEY")) {
      return { status: 500, message: "AI service key is missing. Check Settings > Secrets." };
    }
    if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")) {
      return { status: 429, message: "AI rate limit reached. Please wait a moment and try again." };
    }
    if (msg.includes("403") || msg.includes("PERMISSION_DENIED") || msg.includes("API_KEY_INVALID")) {
      return { status: 403, message: "API key permission error. Please check Settings > Secrets." };
    }
    return { status: 502, message: msg };
  }
  return { status: 500, message: "Unexpected server error." };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "12mb" }));

  // 1. Route spoken or typed wake-word command
  app.post("/api/ai/route-command", async (req, res) => {
    try {
      const { transcript, caregiverName = "Maya", missingApps = [] } = req.body as {
        transcript?: string;
        caregiverName?: string;
        missingApps?: string[];
      };
      if (!transcript || !transcript.trim()) {
        res.status(400).json({ error: "No spoken or typed command provided." });
        return;
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: `You are NovaenAI, a calm, reassuring phone helper for an older adult. Their trusted family caregiver's name is "${caregiverName}".
Currently missing apps on the parent's home screen: ${missingApps.length > 0 ? missingApps.join(", ") : "none"}.
The parent just said: "${transcript}"

CRITICAL ROUTING RULES:
1. Saying "${caregiverName}", "NovaenAI", "Novaen", or "CareBridge" at the start of a sentence is just a wake word — it does NOT mean they want to call ${caregiverName}.
2. If the parent says they cannot find an app, lost an app, or asks where an app is (e.g., "I can't find WhatsApp", "I cannot find Messages", "Where is WhatsApp?"), ALWAYS classify intent as "find_app" (NEVER "call_for_help"). In spokenReply, do NOT say you are calling or informing ${caregiverName} — just reassure them you are looking for the app on their phone.
3. Only classify as "call_for_help" if they explicitly ask to call/contact ${caregiverName}, ask for human help, or say "call for help" / "help me" without naming an app or tool.

Classify their intent into one of these exact actions:
- "find_app": looking for a missing app (e.g., WhatsApp, Phone, Messages, Photos, Camera)
- "scam_check": asking about a suspicious text, message, link, or pop-up ("what is this message?")
- "medicine_check": wanting to show or check a medicine bottle ("show my medicine")
- "troubleshoot": reporting something wrong with their phone/screen/sound
- "voice_notes": wanting to hear or reply to messages from ${caregiverName}
- "call_for_help": explicitly asking to call ${caregiverName}, human help, or saying "call for help" urgently
- "general_help": general reassurance or question

Speak warmly in 1-2 short, plain-language sentences with zero tech jargon.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              intent: {
                type: Type.STRING,
                description: "One of: find_app, scam_check, medicine_check, troubleshoot, voice_notes, call_for_help, general_help",
              },
              targetApp: {
                type: Type.STRING,
                description: "Name of app if intent is find_app (e.g., WhatsApp), otherwise empty string.",
              },
              spokenReply: {
                type: Type.STRING,
                description: "Warm, calm, zero-jargon 1-2 sentence reply to read aloud in a soft caregiver voice.",
              },
              summaryTitle: {
                type: Type.STRING,
                description: "Short 3-5 word title for the action.",
              },
            },
            required: ["intent", "targetApp", "spokenReply", "summaryTitle"],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? "{}").trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = getErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 2. Step-by-step calm troubleshooting
  app.post("/api/ai/troubleshoot", async (req, res) => {
    try {
      const {
        issue,
        stepsTried = [],
        caregiverName = "Maya",
        imageBase64,
        mimeType = "image/jpeg",
      } = req.body as {
        issue?: string;
        stepsTried?: string[];
        caregiverName?: string;
        imageBase64?: string;
        mimeType?: string;
      };

      if (!issue || !issue.trim()) {
        res.status(400).json({ error: "Please describe what seems wrong." });
        return;
      }

      const ai = getAiClient();
      const promptText = `You are CareBridge AI helping an older adult fix a phone problem ONE calm step at a time.
Trusted caregiver name: ${caregiverName}.
Issue reported: "${issue}"
Steps already tried that did NOT fix it: ${stepsTried.length > 0 ? stepsTried.join(" -> ") : "None yet"}.

Give ONLY ONE next gentle, crystal-clear step with zero jargon (avoid words like cache, reboot, DNS, permissions, OS).
If 2 or more steps have already been tried and failed, OR the issue needs human eyes (e.g., hardware damage, locked account, billing), set shouldEscalate to true and explain calmly that you are notifying ${caregiverName}.`;

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (imageBase64) {
        parts.push({
          inlineData: {
            mimeType,
            data: imageBase64,
          },
        });
      }
      parts.push({ text: promptText });

      const response = await ai.models.generateContent({
        model: MODEL,
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              stepTitle: { type: Type.STRING, description: "Short, reassuring step heading." },
              instruction: { type: Type.STRING, description: "One plain-language action for the parent to try right now." },
              spokenCue: { type: Type.STRING, description: "Warm spoken version to read aloud softly." },
              shouldEscalate: { type: Type.BOOLEAN, description: "True if AI cannot safely resolve or 2+ steps failed." },
              failureReason: { type: Type.STRING, description: "Brief reason if shouldEscalate is true, else empty." },
            },
            required: ["stepTitle", "instruction", "spokenCue", "shouldEscalate", "failureReason"],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? "{}").trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = getErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 3. Point-to-Latest-Message Scam Check (text or image)
  app.post("/api/ai/scam-check", async (req, res) => {
    try {
      const {
        sourceLabel,
        sender,
        messageText,
        imageBase64,
        mimeType = "image/jpeg",
        caregiverName = "Maya",
      } = req.body as {
        sourceLabel?: string;
        sender?: string;
        messageText?: string;
        imageBase64?: string;
        mimeType?: string;
        caregiverName?: string;
      };

      const ai = getAiClient();
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      if (imageBase64) {
        parts.push({
          inlineData: {
            mimeType,
            data: imageBase64,
          },
        });
      }

      parts.push({
        text: `You are CareBridge AI checking a message or screen pop-up for an older adult whose caregiver is ${caregiverName}.
Source: ${sourceLabel || "Message"}
Sender: ${sender || "Unknown"}
Message content: ${messageText || "(See attached screen image)"}

Evaluate scam/phishing risk calmly without scary technical jargon (never say phishing, URL spoofing, malware, Trojan).
Return:
- riskLevel: "Low", "Medium", or "High"
- headline: Calm 4-7 word summary
- plainReason: 1-2 simple sentences explaining why it is safe or risky
- safeNextAction: 1 clear, safe instruction (e.g., "Do not tap the link. Delete this message or send it to ${caregiverName}.")
- spokenVerdict: Warm spoken summary for the soft female voice.`,
      });

      const response = await ai.models.generateContent({
        model: MODEL,
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              riskLevel: { type: Type.STRING, description: "Exact value: Low, Medium, or High" },
              headline: { type: Type.STRING },
              plainReason: { type: Type.STRING },
              safeNextAction: { type: Type.STRING },
              spokenVerdict: { type: Type.STRING },
            },
            required: ["riskLevel", "headline", "plainReason", "safeNextAction", "spokenVerdict"],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? "{}").trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = getErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 4. Medicine Bottle Clarity & Label Check
  app.post("/api/ai/analyze-medicine", async (req, res) => {
    try {
      const { imageBase64, mimeType = "image/jpeg", simulatedBlur = false } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        simulatedBlur?: boolean;
      };

      const ai = getAiClient();
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      if (imageBase64) {
        parts.push({
          inlineData: {
            mimeType,
            data: imageBase64,
          },
        });
      }

      parts.push({
        text: `You are CareBridge AI evaluating a photo of a prescription medicine bottle taken by an older adult.
${simulatedBlur ? "Note: The camera feed currently indicates slight blur / distance instability." : ""}
Check whether the medicine bottle label is clearly readable.
If blurry, too far, or unreadable: set isClear=false and cue="Move closer" or "Hold steady".
If readable: set isClear=true, cue="Clear — saved for family", and extract medicationName and dosageInstructions in plain, friendly words.`,
      });

      const response = await ai.models.generateContent({
        model: MODEL,
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              isClear: { type: Type.BOOLEAN },
              cue: { type: Type.STRING, description: "Short cue: 'Move closer', 'Hold steady', or 'Clear — saved for family'" },
              medicationName: { type: Type.STRING },
              dosageInstructions: { type: Type.STRING },
              plainGuidance: { type: Type.STRING },
            },
            required: ["isClear", "cue", "medicationName", "dosageInstructions", "plainGuidance"],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? "{}").trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = getErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 5. AI Auto-Escalation 6-Part Caregiver Brief (Antigravity Agent)
  app.post("/api/ai/escalation-brief", async (req, res) => {
    try {
      const {
        caregiverName = "Maya",
        parentName = "Mom",
        triggerReason,
        issueContext,
        stepsAttempted = [],
        stepsSucceeded = [],
        stepsFailed = [],
        recentActivity = [],
      } = req.body as {
        caregiverName?: string;
        parentName?: string;
        triggerReason?: string;
        issueContext?: string;
        stepsAttempted?: string[];
        stepsSucceeded?: string[];
        stepsFailed?: string[];
        recentActivity?: Array<{ title: string; status: string; detail: string; time: string }>;
      };

      const ai = getTtsAiClient();
      const interaction = await ai.interactions.create(
        {
          agent: "antigravity-preview-09-2026",
          environment: "remote",
          agent_config: {
            type: "antigravity",
            model: "gemini-4-hydrogen",
            max_total_tokens: "120000",
          },
          input: `You are NovaenAI's Escalation Brief Agent.
Write an ULTRA-CONCISE 6-part Caregiver Brief for ${caregiverName} regarding ${parentName}. Keep every field short and scannable (max 12-15 words per field).

Trigger reason: ${triggerReason || "Parent requested human assistance"}
Issue context: ${issueContext || "Assistance needed"}
Steps AI tried: ${stepsAttempted.length > 0 ? stepsAttempted.join("; ") : "Initial automated check"}
What succeeded: ${stepsSucceeded.length > 0 ? stepsSucceeded.join("; ") : "Parent stayed connected and safe"}
What failed: ${stepsFailed.length > 0 ? stepsFailed.join("; ") : "Automated resolution did not complete the request"}
Recent session activity: ${JSON.stringify(recentActivity.slice(0, 4))}

Return ONLY a valid JSON object inside a \`\`\`json code block with these exact short string fields:
{
  "summary": "1 brief sentence (<=14 words).",
  "whatHappened": "1 crisp line (<=12 words).",
  "whatAiTried": "1 crisp line (<=12 words).",
  "whatSucceeded": "1 crisp line (<=12 words).",
  "whatFailed": "1 crisp line (<=12 words).",
  "recommendedNextAction": "1 clear action (<=14 words).",
  "parentReassurance": "1 short calming sentence for the parent."
}`,
        },
        { timeout: 300000 }
      );

      let fullOutput = "";
      const agentSteps: string[] = [];

      for (const step of interaction.steps ?? []) {
        if (step.type === "thought") {
          const thoughtText = Array.isArray(step.summary)
            ? step.summary
                .map((c) => ("text" in c && typeof c.text === "string" ? c.text : ""))
                .join("")
                .trim()
            : "";
          if (thoughtText) {
            agentSteps.push(thoughtText);
          }
        } else if (step.type === "model_output") {
          const textContent = step.content?.find((c) => c.type === "text");
          if (textContent && "text" in textContent && typeof textContent.text === "string") {
            fullOutput += textContent.text;
          }
        }
      }

      if (!fullOutput && interaction.output_text) {
        fullOutput = interaction.output_text;
      }

      const jsonMatch =
        fullOutput.match(/```json\s*([\s\S]*?)\s*```/) ||
        fullOutput.match(/(\{[\s\S]*\})/);

      if (!jsonMatch) {
        res.status(502).json({
          error: "Antigravity returned an unreadable Caregiver Brief format. Please try again.",
        });
        return;
      }

      const parsed = JSON.parse(jsonMatch[1].trim());
      res.json({
        ...parsed,
        interactionId: interaction.id,
        agentModel: "antigravity-preview-09-2026",
        agentSteps,
      });
    } catch (err) {
      const { status, message } = getErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 6. One-Click Copyable Caregiver Daily Summary
  app.post("/api/ai/caregiver-summary", async (req, res) => {
    try {
      const {
        caregiverName = "Maya",
        parentName = "Mom",
        activityLog = [],
        medicineSnapshots = [],
        parentNotes = [],
      } = req.body as {
        caregiverName?: string;
        parentName?: string;
        activityLog?: Array<{ title: string; status: string; detail: string; time: string }>;
        medicineSnapshots?: Array<{ medicationName: string; dosageInstructions: string; time: string; isClear: boolean }>;
        parentNotes?: Array<{ text: string; time: string }>;
      };

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: `Write a clean, concise, ready-to-share Family Caregiver Summary for ${caregiverName} checking on ${parentName}.
Activity Log: ${JSON.stringify(activityLog)}
Medicine Snapshots: ${JSON.stringify(medicineSnapshots)}
Parent Voice Replies: ${JSON.stringify(parentNotes)}

Keep it warm, factual, scannable with short bullet points (Resolved, Escalated / Needs Attention, Medicines, Voice Replies), and suitable for copying into a family group chat or care log.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      res.json({ summaryText: (response.text ?? "").trim() });
    } catch (err) {
      const { status, message } = getErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 7. Maya's Soft Warm Natural Caregiver Voice (Gemini 3.8 Flash Lite TTS)
  app.post("/api/ai/speak", async (req, res) => {
    try {
      const { text, caregiverName = "Maya" } = req.body as {
        text?: string;
        caregiverName?: string;
      };
      if (!text || !text.trim()) {
        res.status(400).json({ error: "No text provided to speak." });
        return;
      }

      const ttsAi = getTtsAiClient();
      const response = await ttsAi.models.generateContent({
        model: "gemini-3.8-flash-lite-tts",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: text.trim(),
                speechMetadata: {
                  style: `Soft, warm, calm, caring adult daughter named ${caregiverName} speaking gently at a natural normal conversational pace to her mother`,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: "Kore" },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: "No audio generated." });
        return;
      }
      res.json({ audioBase64: base64Audio, mimeType: "audio/wav" });
    } catch (err) {
      const { status, message } = getErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 8. Streaming low-latency TTS endpoint (24kHz mono 16-bit LE raw PCM)
  app.post("/api/ai/speak-stream", async (req, res) => {
    try {
      const { text, caregiverName = "Maya" } = req.body as {
        text?: string;
        caregiverName?: string;
      };
      if (!text || !text.trim()) {
        res.status(400).json({ error: "No text provided to speak." });
        return;
      }

      const ttsAi = getTtsAiClient();
      const responseStream = await ttsAi.models.generateContentStream({
        model: "gemini-3.8-flash-lite-tts",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: text.trim(),
                speechMetadata: {
                  style: `Soft, warm, calm, caring adult daughter named ${caregiverName} speaking gently at a natural normal conversational pace to her mother`,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: "Kore" },
            },
          },
        },
      });

      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Cache-Control", "no-cache");

      for await (const chunk of responseStream) {
        const data = chunk.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (data) {
          res.write(Buffer.from(data, "base64"));
        }
      }
      res.end();
    } catch (err) {
      if (!res.headersSent) {
        const { status, message } = getErrorMessage(err);
        res.status(status).json({ error: message });
      } else {
        res.end();
      }
    }
  });

  // Vite middleware in dev, static serving in production
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`CareBridge AI server running on http://localhost:${PORT}`);
  });
}

startServer();
