"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { useRouter } from "next/navigation";
import { createClient } from "../../lib/supabase";
import {
  DEFAULT_TIME_ZONE,
  dateTimeLocalInZoneToISO,
  extractSmartDeadlines,
  isoToDateTimeLocalInZone,
  normalizeTimeZone,
  type DeadlineType,
  type ExtractedDeadline,
} from "../../lib/ai-analysis";
import { buildDeadlineReminderSchedule } from "../../lib/deadline-reminders.js";
import styles from "./capture.module.css";

type CaptureType = "image" | "pdf" | "link" | "text" | "voice";

type Memory = {
  id: string;
  title: string | null;
  summary: string | null;
  content: string | null;
  category: string | null;
  source_type: string | null;
  source_url: string | null;
  created_at: string | null;
  deadline: string | null;
  is_favorite: boolean | null;
};

type CaptureOption = {
  type: CaptureType;
  icon: string;
  title: string;
  description: string;
  accept?: string;
};

const captureOptions: CaptureOption[] = [
  {
    type: "image",
    icon: "▧",
    title: "Screenshot",
    description: "Capture anything on screen",
    accept: "image/png,image/jpeg,image/webp",
  },
  {
    type: "pdf",
    icon: "▤",
    title: "PDF document",
    description: "Documents, reports and files",
    accept: "application/pdf",
  },
  {
    type: "link",
    icon: "↗",
    title: "Web link",
    description: "Websites, articles and posts",
  },
  {
    type: "text",
    icon: "T",
    title: "Text note",
    description: "Messages, ideas and notes",
  },
  {
    type: "voice",
    icon: "◉",
    title: "Voice note",
    description: "Record or upload audio",
  },
];

const categories = [
  "Tech",
  "Hackathons",
  "Jobs",
  "Courses",
  "Events",
  "Articles",
  "Scholarships",
  "Messages",
  "Other",
];

function formatRecordingTime(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;

  return `${String(minutes).padStart(2, "0")}:${String(
    remainingSeconds
  ).padStart(2, "0")}`;
}

function getFileExtension(file: File) {
  const nameExtension = file.name.split(".").pop();

  if (nameExtension && nameExtension !== file.name) {
    return nameExtension.toLowerCase();
  }

  const mime = file.type.toLowerCase();

  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mpeg")) return "mp3";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("mp4")) return "m4a";

  return "webm";
}

export default function CapturePage() {
  const router = useRouter();

  const [supabase] = useState(() => createClient());

  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingTimerRef =
    useRef<ReturnType<typeof setInterval> | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioUrlRef = useRef<string | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);
  const retryTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const [captureType, setCaptureType] =
    useState<CaptureType>("image");

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Other");
  const [link, setLink] = useState("");
  const [text, setText] = useState("");
  const [summary, setSummary] = useState("");
  const [deadline, setDeadline] = useState("");
  const [aiTags, setAiTags] = useState<string[]>([]);
  const [aiActionItems, setAiActionItems] = useState<string[]>([]);
  const [aiIsOpportunity, setAiIsOpportunity] = useState(false);
  const [aiOpportunityOrganization, setAiOpportunityOrganization] = useState<string | null>(null);
  const [aiOpportunityEligibility, setAiOpportunityEligibility] = useState<string | null>(null);
  const [aiOpportunityUrl, setAiOpportunityUrl] = useState<string | null>(null);
  const [aiIsAchievement, setAiIsAchievement] = useState(false);
  const [aiAchievementOrganization, setAiAchievementOrganization] = useState<string | null>(null);
  const [aiAchievedAt, setAiAchievedAt] = useState<string | null>(null);
  const [aiAchievementCategory, setAiAchievementCategory] = useState<string | null>(null);
  const [isImportant, setIsImportant] = useState(false);

  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);

  const [userTimeZone, setUserTimeZone] = useState<string>(DEFAULT_TIME_ZONE);
  const [deadlineRemindersEnabled, setDeadlineRemindersEnabled] = useState<boolean>(true);
  const [manualDeadlineEdited, setManualDeadlineEdited] = useState(false);
  const [deadlineSource, setDeadlineSource] = useState<"none" | "ai" | "manual">("none");
  const [detectedDeadlines, setDetectedDeadlines] = useState<ExtractedDeadline[]>([]);
  const [selectedDeadlineId, setSelectedDeadlineId] = useState<string | null>(null);
  const [deadlineScanState, setDeadlineScanState] = useState<
    "idle" | "scanning" | "detected" | "needs_confirmation" | "none" | "error"
  >("idle");
  const [deadlineScanError, setDeadlineScanError] = useState("");
  const scanAbortRef = useRef<AbortController | null>(null);
  const lastScanSignatureRef = useRef<string>("");

  const [status, setStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [recording, setRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  const [sessionChecked, setSessionChecked] = useState(false);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  const activeOption =
    captureOptions.find((option) => option.type === captureType) ??
    captureOptions[0];

  const resetStatus = useCallback(() => {
    setStatus(null);
  }, []);

  const stopRecordingTimer = useCallback(() => {
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  }, []);

  const stopMicrophoneTracks = useCallback(() => {
    recordingStreamRef.current?.getTracks().forEach((track) => {
      track.stop();
    });

    recordingStreamRef.current = null;
  }, []);

  const clearAudioUrl = useCallback(() => {
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }

    setAudioUrl(null);
  }, []);

  const clearRecording = useCallback(() => {
    stopRecordingTimer();

    const recorder = mediaRecorderRef.current;

    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.onstop = null;
        recorder.ondataavailable = null;
        recorder.onerror = null;
        recorder.stop();
      } catch {
        // The recorder may already have stopped.
      }
    }

    mediaRecorderRef.current = null;
    audioChunksRef.current = [];

    stopMicrophoneTracks();
    clearAudioUrl();

    if (audioInputRef.current) {
      audioInputRef.current.value = "";
    }

    setRecording(false);
    setRecordingTime(0);
    setAudioBlob(null);
  }, [clearAudioUrl, stopMicrophoneTracks, stopRecordingTimer]);

  useEffect(() => {
    mountedRef.current = true;

    let active = true;

    async function checkSession() {
      try {
        const {
          data: { session },
          error,
        } = await supabase.auth.getSession();

        if (!active) return;

        if (error) {
          console.error("Capture session error:", error.message);
          setSignedIn(false);
        } else {
          setSignedIn(Boolean(session?.user));
        }
      } catch (error) {
        console.error("Could not check capture session:", error);

        if (active) {
          setSignedIn(false);
        }
      } finally {
        if (active) {
          setSessionChecked(true);
        }
      }
    }

    void checkSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;

      if (event === "SIGNED_OUT") {
        setSignedIn(false);
      } else if (session?.user) {
        setSignedIn(true);
      }
    });

    return () => {
      active = false;
      mountedRef.current = false;

      subscription.unsubscribe();
      stopRecordingTimer();
      stopMicrophoneTracks();

      if (scanAbortRef.current) {
        scanAbortRef.current.abort();
        scanAbortRef.current = null;
      }

      if (retryTimeoutRef.current) {
        clearTimeout(retryTimeoutRef.current);
        retryTimeoutRef.current = null;
      }

      const recorder = mediaRecorderRef.current;

      if (recorder && recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // Already stopped.
        }
      }

      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = null;
      }
    };
  }, [supabase, stopMicrophoneTracks, stopRecordingTimer]);

  useEffect(() => {
    if (!signedIn) return;
    let active = true;

    async function loadNotificationPreferences() {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user || !active) return;

        const { data: preferences } = await supabase
          .from("notification_preferences")
          .select("deadline_reminders, timezone")
          .eq("user_id", user.id)
          .maybeSingle();

        if (!active || !preferences) return;
        setUserTimeZone(normalizeTimeZone(preferences.timezone));
        setDeadlineRemindersEnabled(preferences.deadline_reminders !== false);
      } catch {
        // Default to Asia/Kolkata and reminders enabled if preferences could not be fetched.
      }
    }

    void loadNotificationPreferences();

    return () => {
      active = false;
    };
  }, [signedIn, supabase]);

  function resetDeadlineDetection() {
    if (scanAbortRef.current) {
      scanAbortRef.current.abort();
      scanAbortRef.current = null;
    }
    lastScanSignatureRef.current = "";
    setManualDeadlineEdited(false);
    setDeadlineSource("none");
    setDetectedDeadlines([]);
    setSelectedDeadlineId(null);
    setDeadlineScanState("idle");
    setDeadlineScanError("");
  }

  function changeType(type: CaptureType) {
    if (recording) {
      stopRecording();
    }

    clearRecording();
    resetDeadlineDetection();

    setCaptureType(type);
    setFile(null);
    setLink("");
    setText("");
    setSummary("");
    setDeadline("");
    setAiTags([]);
    setAiActionItems([]);
    setAiIsOpportunity(false);
    setAiOpportunityOrganization(null);
    setAiOpportunityEligibility(null);
    setAiOpportunityUrl(null);
    setAiIsAchievement(false);
    setAiAchievementOrganization(null);
    setAiAchievedAt(null);
    setAiAchievementCategory(null);
    setIsImportant(false);
    resetStatus();

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function selectFile(selected: File | null) {
    if (!selected) return;

    const validImage = selected.type.startsWith("image/");
    const validPdf = selected.type === "application/pdf";

    if (
      (captureType === "image" && !validImage) ||
      (captureType === "pdf" && !validPdf)
    ) {
      setStatus({
        type: "error",
        text:
          captureType === "pdf"
            ? "Choose a valid PDF document."
            : "Choose a PNG, JPEG or WebP image.",
      });

      return;
    }

    setFile(selected);
    resetStatus();

    if (!title.trim()) {
      setTitle(selected.name.replace(/\.[^/.]+$/, ""));
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    selectFile(event.target.files?.[0] ?? null);
  }

  function handleAudioFileChange(
    event: ChangeEvent<HTMLInputElement>
  ) {
    const selected = event.target.files?.[0] ?? null;

    if (!selected) return;

    const validAudio =
      selected.type.startsWith("audio/") ||
      /\.(mp3|wav|m4a|aac|ogg|webm|mp4)$/i.test(selected.name);

    if (!validAudio) {
      setStatus({
        type: "error",
        text: "Choose an MP3, WAV, M4A, AAC, OGG or WebM audio file.",
      });

      return;
    }

    const objectUrl = URL.createObjectURL(selected);

    clearAudioUrl();

    audioUrlRef.current = objectUrl;

    setAudioBlob(selected);
    setAudioUrl(objectUrl);
    setRecording(false);
    stopRecordingTimer();
    stopMicrophoneTracks();
    resetStatus();

    if (!title.trim()) {
      setTitle(selected.name.replace(/\.[^/.]+$/, ""));
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);

    const dropped = event.dataTransfer.files?.[0];

    if (dropped) {
      selectFile(dropped);
    }
  }

  async function startRecording() {
    resetStatus();

    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setStatus({
        type: "error",
        text: "Voice recording requires a supported browser and a secure connection. Try localhost or HTTPS.",
      });

      return;
    }

    if (typeof MediaRecorder === "undefined") {
      setStatus({
        type: "error",
        text: "Your browser does not support voice recording.",
      });

      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });

      recordingStreamRef.current = stream;

      let mimeType = "";

      const preferredTypes = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ];

      for (const candidate of preferredTypes) {
        if (MediaRecorder.isTypeSupported(candidate)) {
          mimeType = candidate;
          break;
        }
      }

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });

        stopMicrophoneTracks();
        stopRecordingTimer();

        if (blob.size === 0) {
          setStatus({
            type: "error",
            text: "The recording is empty. Please record again.",
          });

          setRecording(false);
          mediaRecorderRef.current = null;

          return;
        }

        clearAudioUrl();

        const objectUrl = URL.createObjectURL(blob);

        audioUrlRef.current = objectUrl;

        setAudioBlob(blob);
        setAudioUrl(objectUrl);
        setRecording(false);
        mediaRecorderRef.current = null;

        if (!title.trim()) {
          setTitle(`Voice note ${new Date().toLocaleDateString()}`);
        }
      };

      recorder.onerror = () => {
        stopMicrophoneTracks();
        stopRecordingTimer();

        setRecording(false);

        setStatus({
          type: "error",
          text: "Recording failed. Please check your microphone and try again.",
        });
      };

      recorder.start();

      mediaRecorderRef.current = recorder;

      setRecording(true);
      setRecordingTime(0);

      recordingTimerRef.current = setInterval(() => {
        setRecordingTime((previous) => previous + 1);
      }, 1000);
    } catch (error) {
      const err = error as DOMException;

      let message = "Could not access your microphone.";

      if (err?.name === "NotAllowedError") {
        message =
          "Microphone permission was denied. Allow microphone access in your browser settings.";
      } else if (err?.name === "NotFoundError") {
        message = "No microphone was found on this device.";
      } else if (err?.name === "NotReadableError") {
        message =
          "Your microphone may be in use by another application.";
      } else if (error instanceof Error && error.message) {
        message = error.message;
      }

      stopMicrophoneTracks();
      stopRecordingTimer();

      setStatus({
        type: "error",
        text: message,
      });
    }
  }

  function stopRecording() {
    const recorder = mediaRecorderRef.current;

    stopRecordingTimer();

    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        setRecording(false);
        stopMicrophoneTracks();
      }
    } else {
      setRecording(false);
      stopMicrophoneTracks();
    }
  }

  async function getAuthenticatedUser() {
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error) {
      throw new Error(
        `Could not verify your login session: ${error.message}`
      );
    }

    if (!user) {
      throw new Error(
        "Your TraceMind session has expired. Please sign in again."
      );
    }

    return user;
  }

  function createSourceFile(): File | null {
    if (file) return file;
    if (!audioBlob) return null;

    if (audioBlob instanceof File) {
      return audioBlob;
    }

    return new File(
      [audioBlob],
      `voice-${Date.now()}.${audioBlob.type.includes("mp4") ? "m4a" : "webm"}`,
      {
        type: audioBlob.type || "audio/webm",
      }
    );
  }

  async function readSourceFileAsBase64(sourceFile: File) {
    const mimeType = (sourceFile.type || "application/octet-stream")
      .split(";")[0]
      .trim();

    const fileBase64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = () => {
        const result = String(reader.result ?? "");

        resolve(
          result.includes(",")
            ? result.slice(result.indexOf(",") + 1)
            : result
        );
      };

      reader.onerror = () => {
        reject(new Error("Could not read the selected file."));
      };

      reader.readAsDataURL(sourceFile);
    });

    return { fileBase64, mimeType };
  }

  const applyDetectedDeadlines = useCallback(
    (
      candidates: ExtractedDeadline[],
      statusFromApi: "detected" | "needs_confirmation" | "none",
      responseTimeZone?: string
    ) => {
      const tz = normalizeTimeZone(responseTimeZone || userTimeZone);
      if (responseTimeZone) {
        setUserTimeZone(tz);
      }

      setDetectedDeadlines(candidates);

      if (candidates.length === 0) {
        setSelectedDeadlineId(null);
        setDeadlineScanState("none");
        if (!manualDeadlineEdited && deadlineSource === "ai") {
          setDeadline("");
          setDeadlineSource("none");
        }
        return;
      }

      const primaryConfirmed =
        candidates.find((item) => item.isConfirmed) ?? null;

      if (primaryConfirmed) {
        setSelectedDeadlineId(primaryConfirmed.id);
        setDeadlineScanState("detected");
        if (!manualDeadlineEdited) {
          const localValue = isoToDateTimeLocalInZone(
            primaryConfirmed.deadlineISO,
            tz
          );
          if (localValue) {
            setDeadline(localValue);
            setDeadlineSource("ai");
          }
        }
        return;
      }

      // Ambiguous or year-inferred date: present for user confirmation without assuming confirmed.
      setSelectedDeadlineId(candidates[0].id);
      setDeadlineScanState(
        statusFromApi === "none" ? "none" : "needs_confirmation"
      );
      if (!manualDeadlineEdited && deadlineSource === "ai") {
        setDeadline("");
        setDeadlineSource("none");
      }
    },
    [deadlineSource, manualDeadlineEdited, userTimeZone]
  );

  function selectDetectedDeadline(candidate: ExtractedDeadline) {
    const tz = normalizeTimeZone(candidate.timeZone || userTimeZone);
    const localValue = isoToDateTimeLocalInZone(candidate.deadlineISO, tz);
    if (!localValue) return;

    setDeadline(localValue);
    setSelectedDeadlineId(candidate.id);
    setDeadlineSource("ai");
    setManualDeadlineEdited(false);
    setDeadlineScanState("detected");
    setDeadlineScanError("");
  }

  function formatDeadlinePreview(isoString: string, tz: string) {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat(undefined, {
      timeZone: normalizeTimeZone(tz),
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(date);
  }

  // Automatic background deadline scanning across all capture types.
  useEffect(() => {
    if (!signedIn || loading || aiLoading || recording) return;

    const trimmedText = text.trim();
    const trimmedLink = link.trim();
    const sourceFile = createSourceFile();

    const hasLink =
      captureType === "link" && /^https?:\/\/\S+\.\S+/i.test(trimmedLink);
    const hasText = captureType === "text" && trimmedText.length >= 6;
    const hasFile =
      (captureType === "image" ||
        captureType === "pdf" ||
        captureType === "voice") &&
      Boolean(sourceFile);

    if (!hasLink && !hasText && !hasFile) {
      return;
    }

    if (sourceFile && sourceFile.size > 8 * 1024 * 1024) {
      return;
    }

    const signature = [
      captureType,
      sourceFile ? `${sourceFile.name}:${sourceFile.size}:${sourceFile.lastModified}` : "",
      trimmedLink,
      trimmedText,
      userTimeZone,
    ].join("|");

    if (signature === lastScanSignatureRef.current) {
      return;
    }

    // For typed text, provide immediate deterministic smart date preview while typing.
    if (hasText && !manualDeadlineEdited) {
      const quickMatches = extractSmartDeadlines(trimmedText, {
        timeZone: userTimeZone,
        fallbackTitle: title.trim() || "Text note",
      });
      if (quickMatches.length > 0) {
        const quickStatus = quickMatches.some((item) => item.isConfirmed)
          ? "detected"
          : "needs_confirmation";
        applyDetectedDeadlines(quickMatches, quickStatus, userTimeZone);
      }
    }

    const delayMs = hasFile ? 350 : 850;
    const timer = window.setTimeout(async () => {
      if (!mountedRef.current) return;

      if (scanAbortRef.current) {
        scanAbortRef.current.abort();
      }
      const controller = new AbortController();
      scanAbortRef.current = controller;

      lastScanSignatureRef.current = signature;
      setDeadlineScanState("scanning");
      setDeadlineScanError("");

      try {
        let fileBase64 = "";
        let mimeType = "";

        if (sourceFile) {
          const encoded = await readSourceFileAsBase64(sourceFile);
          fileBase64 = encoded.fileBase64;
          mimeType = encoded.mimeType;
        }

        const response = await fetch("/api/ai/analyze", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          signal: controller.signal,
          body: JSON.stringify({
            captureType,
            text: trimmedText,
            link: hasLink ? trimmedLink : "",
            fileBase64,
            mimeType,
            timeZone: userTimeZone,
            scanOnly: true,
          }),
        });

        const result = await response.json().catch(() => ({}));
        if (controller.signal.aborted || !mountedRef.current) return;

        if (!response.ok) {
          throw new Error(
            result?.error || "Automatic deadline scan is currently unavailable."
          );
        }

        const deadlines = Array.isArray(result.deadlines)
          ? (result.deadlines as ExtractedDeadline[])
          : [];
        const statusFromApi =
          result.deadlineDetectionStatus === "detected" ||
          result.deadlineDetectionStatus === "needs_confirmation"
            ? result.deadlineDetectionStatus
            : "none";

        applyDetectedDeadlines(deadlines, statusFromApi, result.timeZone);
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        setDeadlineScanState("error");
        setDeadlineScanError(
          err instanceof Error
            ? err.message
            : "Could not scan automatically. Click Analyze with AI or enter a deadline manually."
        );
      }
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    signedIn,
    loading,
    aiLoading,
    recording,
    captureType,
    file,
    audioBlob,
    link,
    text,
    title,
    userTimeZone,
    manualDeadlineEdited,
    applyDetectedDeadlines,
  ]);

  async function syncMemoryReminders(
    uid: string,
    memoryId: string,
    memoryTitle: string,
    deadlineIso: string
  ) {
    const deadlineTime = new Date(deadlineIso).getTime();
    if (!Number.isFinite(deadlineTime) || deadlineTime <= Date.now()) {
      return;
    }

    try {
      const { data: prefs } = await supabase
        .from("notification_preferences")
        .select("deadline_reminders")
        .eq("user_id", uid)
        .maybeSingle();

      if (prefs?.deadline_reminders === false) {
        return;
      }

      const schedule = buildDeadlineReminderSchedule(deadlineIso);
      if (schedule.length === 0) return;

      const { data: existingRows } = await supabase
        .from("reminders")
        .select("reminder_kind")
        .eq("user_id", uid)
        .eq("memory_id", memoryId);

      const existingKinds = new Set(
        (existingRows ?? [])
          .map((row: { reminder_kind?: string | null }) => row.reminder_kind)
          .filter(Boolean)
      );

      for (const windowItem of schedule) {
        if (existingKinds.has(windowItem.kind)) {
          continue;
        }

        const { error: insertError } = await supabase.from("reminders").insert({
          user_id: uid,
          memory_id: memoryId,
          title: `${memoryTitle} · ${windowItem.label}`,
          reminder_at: windowItem.reminderAt,
          completed: false,
          reminder_kind: windowItem.kind,
        });

        // Ignore duplicate constraint errors if DB trigger inserted concurrently.
        if (
          insertError &&
          insertError.code !== "23505" &&
          !/duplicate/i.test(insertError.message)
        ) {
          console.error(
            "Could not schedule reminder interval:",
            insertError.message
          );
        }
      }
    } catch (err) {
      console.error("Reminder integration error:", err);
    }
  }

  /* =========================
     AUTOMATIC WORKSPACE ORGANIZATION
     Pushes an analyzed memory into Calendar, Action Items, Opportunities and
     Achievements based on genuine AI-detected signals.
     ========================= */

  const EVENT_CATEGORY_BY_DEADLINE_TYPE: Record<
    DeadlineType,
    "Personal" | "Education" | "Career" | "Hackathons" | "Events" | "Deadlines"
  > = {
    registration: "Education",
    application: "Career",
    submission: "Education",
    examination: "Education",
    interview: "Career",
    payment: "Personal",
    renewal: "Personal",
    event: "Events",
    other: "Personal",
  };

  const ACTION_ITEM_CATEGORY_BY_DEADLINE_TYPE: Record<
    DeadlineType,
    string
  > = {
    registration: "Registration",
    application: "Application",
    submission: "Submission",
    examination: "Examination",
    interview: "Interview",
    payment: "Payment",
    renewal: "Renewal",
    event: "Event",
    other: "Task",
  };

  const OPPORTUNITY_CATEGORY_BY_MEMORY_CATEGORY: Record<
    string,
    | "Scholarships"
    | "Internships"
    | "Jobs"
    | "Hackathons"
    | "Competitions"
    | "Courses"
    | "Events"
  > = {
    Tech: "Jobs",
    Hackathons: "Hackathons",
    Jobs: "Jobs",
    Courses: "Courses",
    Events: "Events",
    Articles: "Events",
    Scholarships: "Scholarships",
  };

  function isFutureDeadline(deadlineISO: string): boolean {
    const time = new Date(deadlineISO).getTime();
    return Number.isFinite(time) && time > Date.now();
  }

  async function existingRecordCount(
    table: "calendar_events" | "action_items" | "opportunities" | "achievements",
    memoryId: string
  ): Promise<number> {
    const { count, error } = await supabase
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq("memory_id", memoryId);

    if (error) {
      console.error(`Duplicate check failed for ${table}:`, error.message);
      return 0;
    }
    return count ?? 0;
  }

  async function safeInsert(
    errors: string[],
    label: string,
    fn: () => unknown
  ): Promise<boolean> {
    try {
      const result = await fn();
      const { error } = result as { error: unknown };
      if (error) {
        errors.push(
          `${label}: ${error instanceof Error ? error.message : String(error)}`
        );
        return false;
      }
      return true;
    } catch (err) {
      errors.push(
        `${label}: ${err instanceof Error ? err.message : String(err)}`
      );
      return false;
    }
  }

  async function autoOrganizeMemory(
    uid: string,
    memoryId: string,
    analysis: {
      title: string;
      category: string;
      summary: string | null;
      actionItems: string[];
      deadlines: ExtractedDeadline[];
      isImportant: boolean;
      sourceType: string;
      sourceUrl: string | null;
      isOpportunity: boolean;
      opportunityOrganization: string | null;
      opportunityEligibility: string | null;
      opportunityUrl: string | null;
      isAchievement: boolean;
      achievementOrganization: string | null;
      achievedAt: string | null;
      achievementCategory: string | null;
    }
  ): Promise<{ created: string[]; errors: string[] }> {
    const {
      title,
      category,
      summary,
      actionItems,
      deadlines,
      isImportant,
      sourceType,
      sourceUrl,
      isOpportunity,
      opportunityOrganization,
      opportunityEligibility,
      opportunityUrl,
      isAchievement,
      achievementOrganization,
      achievedAt,
      achievementCategory,
    } = analysis;
    const created: string[] = [];
    const errors: string[] = [];
    const summaryText = summary && summary.trim() ? summary.trim() : null;
    const safeTitle = title.trim().slice(0, 180);

    const createdCalendarKeys = new Set<string>();
    const createdActionKeys = new Set<string>();
    const createdOpportunity = false;
    const createdAchievement = false;

    // Separate deadlines by type.
    const eventDeadlines = deadlines.filter((d) => d.deadlineType === "event" && d.isConfirmed);
    const applicationDeadlines = deadlines.filter((d) => d.deadlineType === "application" && d.isConfirmed);
    const taskDeadlines = deadlines.filter(
      (d) =>
        d.deadlineType !== "event" &&
        d.deadlineType !== "application" &&
        d.isConfirmed
    );

    // 1. Calendar events: ONLY actual events (deadlineType === "event").
    for (const deadline of eventDeadlines) {
      if (!isFutureDeadline(deadline.deadlineISO)) continue;

      const calendarKey = `calendar:${deadline.deadlineISO}:${deadline.eventName}`;
      if (createdCalendarKeys.has(calendarKey)) continue;

      const inserted = await safeInsert(
        errors,
        "calendar_event",
        () =>
          supabase.from("calendar_events").insert({
            user_id: uid,
            memory_id: memoryId,
            title: deadline.eventName.trim().slice(0, 160) || safeTitle,
            description: summaryText,
            starts_at: deadline.deadlineISO,
            ends_at: null,
            category: EVENT_CATEGORY_BY_DEADLINE_TYPE[deadline.deadlineType] ?? "Personal",
            all_day: !deadline.hasExplicitTime,
            reminder_minutes: 60,
          })
      );

      if (inserted) {
        created.push("calendar_event");
        createdCalendarKeys.add(calendarKey);
      }
    }

    // 2. Action items from AI-detected action items.
    // Assign the primary task deadline as due_at when available.
    const primaryTaskDeadline =
      taskDeadlines.length > 0 ? taskDeadlines[0] : null;

    for (const actionItem of actionItems) {
      if (!actionItem.trim()) continue;

      const actionKey = `action:ai:${actionItem.trim()}`;
      if (createdActionKeys.has(actionKey)) continue;

      const inserted = await safeInsert(
        errors,
        "action_item",
        () =>
          supabase.from("action_items").insert({
            user_id: uid,
            memory_id: memoryId,
            title: actionItem.trim().slice(0, 160),
            description: summaryText,
            status: "Pending",
            priority: isImportant ? "High" : "Medium",
            category: category === "Other" ? "General" : category,
            due_at: primaryTaskDeadline?.deadlineISO ?? null,
          })
      );

      if (inserted) {
        created.push("action_item");
        createdActionKeys.add(actionKey);
      }
    }

    // 3. Application tasks: application deadlines become action items (reminders already handled by syncMemoryReminders).
    for (const deadline of applicationDeadlines) {
      const actionKey = `action:app:${deadline.deadlineISO}`;
      if (createdActionKeys.has(actionKey)) continue;

      const inserted = await safeInsert(
        errors,
        "application_task",
        () =>
          supabase.from("action_items").insert({
            user_id: uid,
            memory_id: memoryId,
            title: (deadline.eventName || "Application deadline").trim().slice(0, 160),
            description: summaryText,
            status: "Pending",
            priority: isImportant ? "High" : "Medium",
            category: ACTION_ITEM_CATEGORY_BY_DEADLINE_TYPE[deadline.deadlineType],
            due_at: deadline.deadlineISO,
          })
      );

      if (inserted) {
        created.push("action_item");
        createdActionKeys.add(actionKey);
      }
    }

    // 4. Task deadlines: submission, examination, interview, registration, payment, renewal, other.
    for (const deadline of taskDeadlines) {
      const actionKey = `action:task:${deadline.deadlineISO}`;
      if (createdActionKeys.has(actionKey)) continue;

      const inserted = await safeInsert(
        errors,
        "task_deadline",
        () =>
          supabase.from("action_items").insert({
            user_id: uid,
            memory_id: memoryId,
            title: deadline.eventName.trim().slice(0, 160) || safeTitle,
            description: summaryText,
            status: "Pending",
            priority: isImportant ? "High" : "Medium",
            category: ACTION_ITEM_CATEGORY_BY_DEADLINE_TYPE[deadline.deadlineType],
            due_at: deadline.deadlineISO,
          })
      );

      if (inserted) {
        created.push("action_item");
        createdActionKeys.add(actionKey);
      }
    }

    // 5. Opportunities: ONLY when AI confirms isOpportunity.
    if (isOpportunity && !createdOpportunity) {
      const opportunityCategory =
        OPPORTUNITY_CATEGORY_BY_MEMORY_CATEGORY[category] ?? "Events";

      const inserted = await safeInsert(
        errors,
        "opportunity",
        () =>
          supabase.from("opportunities").insert({
            user_id: uid,
            memory_id: memoryId,
            title: safeTitle,
            organization: opportunityOrganization ?? null,
            description: summaryText,
            source_url:
              opportunityUrl ?? (sourceType === "link" ? sourceUrl : null),
            category: opportunityCategory,
            status: "Interested",
            priority: isImportant ? "High" : "Medium",
            deadline:
              applicationDeadlines[0]?.deadlineISO ??
              taskDeadlines[0]?.deadlineISO ??
              null,
            personal_notes: opportunityEligibility ?? null,
            is_favorite: isImportant,
          })
      );

      if (inserted) {
        created.push("opportunity");
      }
    }

    // 6. Achievements: ONLY when AI confirms isAchievement with a past achieved_at date.
    if (isAchievement && achievedAt && !createdAchievement) {
      const achievedDate = new Date(achievedAt);
      if (!Number.isNaN(achievedDate.getTime()) && achievedDate <= new Date()) {
        const inserted = await safeInsert(
          errors,
          "achievement",
          () =>
            supabase.from("achievements").insert({
              user_id: uid,
              memory_id: memoryId,
              title: safeTitle,
              description: summaryText,
              organization: achievementOrganization ?? null,
              achieved_at: achievedAt,
              category: achievementCategory,
              attachment_url: null,
            })
        );

        if (inserted) {
          created.push("achievement");
        }
      }
    }

    return { created, errors };
  }

  async function analyzeWithAI() {
    if (aiLoading || loading) return;

    resetStatus();

    if (scanAbortRef.current) {
      scanAbortRef.current.abort();
      scanAbortRef.current = null;
    }

    const originalText = text;
    const originalLink = link;

    if (
      !file &&
      !originalText.trim() &&
      !originalLink.trim() &&
      !audioBlob
    ) {
      setStatus({
        type: "error",
        text: "Add text, a link, an image, a PDF or a voice note before using AI analysis.",
      });

      return;
    }

    const sourceFile = createSourceFile();

    if (sourceFile && sourceFile.size > 8 * 1024 * 1024) {
      setStatus({
        type: "error",
        text: "For AI analysis, choose a file smaller than 8 MB. You can still save it without AI analysis.",
      });

      return;
    }

    setAiLoading(true);
    setDeadlineScanState("scanning");
    setDeadlineScanError("");

    try {
      let fileBase64 = "";
      let mimeType = "";

      if (sourceFile) {
        const encoded = await readSourceFileAsBase64(sourceFile);
        fileBase64 = encoded.fileBase64;
        mimeType = encoded.mimeType;
      }

      const response = await fetch("/api/ai/analyze", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          captureType,
          text: originalText,
          link: originalLink,
          fileBase64,
          mimeType,
          timeZone: userTimeZone,
        }),
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          result?.error ||
            `AI analysis failed with status ${response.status}.`
        );
      }

      if (result.title) setTitle(result.title);
      if (result.category) {
        const matchingCategory = categories.find(
          (item) =>
            item.toLowerCase() ===
            String(result.category).toLowerCase()
        );

        setCategory(matchingCategory ?? "Other");
      }

      if (result.summary) setSummary(result.summary);

      if (Array.isArray(result.tags)) {
        setAiTags(
          result.tags.filter(
            (tag: unknown): tag is string =>
              typeof tag === "string"
          )
        );
      }

      if (Array.isArray(result.actionItems)) {
        setAiActionItems(
          result.actionItems
            .filter(
              (item: unknown): item is string =>
                typeof item === "string" && item.trim().length > 0
            )
            .map((item: string) => item.trim().slice(0, 500))
            .slice(0, 15)
        );
      }

      if (typeof result.isImportant === "boolean") {
        setIsImportant(result.isImportant);
      }

      if (typeof result.isOpportunity === "boolean") {
        setAiIsOpportunity(result.isOpportunity);
      }
      if (typeof result.opportunityOrganization === "string") {
        setAiOpportunityOrganization(result.opportunityOrganization.trim().slice(0, 200) || null);
      }
      if (typeof result.opportunityEligibility === "string") {
        setAiOpportunityEligibility(result.opportunityEligibility.trim().slice(0, 1000) || null);
      }
      if (
        typeof result.opportunityUrl === "string" &&
        /^https?:\/\/\S+$/i.test(result.opportunityUrl.trim())
      ) {
        setAiOpportunityUrl(result.opportunityUrl.trim());
      }

      if (typeof result.isAchievement === "boolean") {
        setAiIsAchievement(result.isAchievement);
      }
      if (typeof result.achievementOrganization === "string") {
        setAiAchievementOrganization(result.achievementOrganization.trim().slice(0, 200) || null);
      }
      if (typeof result.achievedAt === "string") {
        const achievedDate = new Date(result.achievedAt.trim());
        setAiAchievedAt(!Number.isNaN(achievedDate.getTime()) ? result.achievedAt.trim() : null);
      }
      if (
        typeof result.achievementCategory === "string" &&
        ["Certificate", "Course", "Project", "Hackathon", "Award", "Recognition", "Personal Milestone"].includes(result.achievementCategory)
      ) {
        setAiAchievementCategory(result.achievementCategory);
      }

      const deadlinesList = Array.isArray(result.deadlines)
        ? (result.deadlines as ExtractedDeadline[])
        : [];
      const detectionStatus =
        result.deadlineDetectionStatus === "detected" ||
        result.deadlineDetectionStatus === "needs_confirmation"
          ? result.deadlineDetectionStatus
          : deadlinesList.length > 0
          ? "detected"
          : "none";

      applyDetectedDeadlines(deadlinesList, detectionStatus, result.timeZone);

      if (
        !originalText.trim() &&
        captureType !== "text" &&
        typeof result.extractedText === "string" &&
        result.extractedText.trim()
      ) {
        setText(result.extractedText);
      }

      setStatus({
        type: "success",
        text: "AI analysis is complete. Review the suggestions before saving your memory.",
      });
    } catch (error) {
      console.error("TraceMind AI analysis error:", error);
      setDeadlineScanState("error");
      setDeadlineScanError(
        error instanceof Error
          ? error.message
          : "Deadline scanning failed."
      );

      setStatus({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "AI analysis failed. Please try again.",
      });
    } finally {
      setAiLoading(false);
    }
  }

  async function saveMemory() {
    if (loading || aiLoading) return;

    resetStatus();

    if (!title.trim()) {
      setStatus({
        type: "error",
        text: "Give this memory a title before saving.",
      });

      return;
    }

    if (
      (captureType === "image" || captureType === "pdf") &&
      !file
    ) {
      setStatus({
        type: "error",
        text: "Choose a file before saving.",
      });

      return;
    }

    if (
      captureType === "link" &&
      !link.trim()
    ) {
      setStatus({
        type: "error",
        text: "Paste the link you want TraceMind to remember.",
      });

      return;
    }

    if (
      captureType === "link" &&
      !/^https?:\/\/\S+/i.test(link.trim())
    ) {
      setStatus({
        type: "error",
        text: "Enter a valid website URL beginning with http:// or https://.",
      });

      return;
    }

    if (captureType === "text" && !text.trim()) {
      setStatus({
        type: "error",
        text: "Add some text before saving.",
      });

      return;
    }

    if (captureType === "voice" && !audioBlob) {
      setStatus({
        type: "error",
        text: "Record a voice note or upload an audio file before saving.",
      });

      return;
    }

    let deadlineIso: string | null = null;
    if (deadline.trim()) {
      deadlineIso = dateTimeLocalInZoneToISO(deadline.trim(), userTimeZone);
      if (!deadlineIso || !Number.isFinite(new Date(deadlineIso).getTime())) {
        setStatus({
          type: "error",
          text: "Enter a valid deadline date and time.",
        });
        return;
      }
    }

    setLoading(true);

    let createdMemoryId: string | null = null;
    let uploadedStoragePath: string | null = null;

    try {
      const user = await getAuthenticatedUser();
      const activeDetection =
        detectedDeadlines.find((item) => item.id === selectedDeadlineId) ??
        null;

      const baseMetadata = {
        capture_type: captureType,
        processing_status: summary.trim()
          ? "ai_analyzed"
          : captureType === "text"
            ? "saved_without_ai"
            : "pending_analysis",
        ai_tags: aiTags,
        is_important: isImportant,
        deadline_detection: deadlineIso
          ? {
              source: deadlineSource,
              time_zone: userTimeZone,
              event_name: activeDetection?.eventName ?? title.trim(),
              deadline_type: activeDetection?.deadlineType ?? "other",
              original_text: activeDetection?.originalText ?? null,
              confidence: activeDetection?.confidence ?? null,
            }
          : null,
      };

      const { data: memory, error: memoryError } = await supabase
        .from("memories")
        .insert({
          user_id: user.id,
          title: title.trim(),
          category,
          source_type: captureType,
          source_url: captureType === "link" ? link.trim() : null,
          content: text.trim() || null,
          summary: summary.trim() || null,
          deadline: deadlineIso,
          is_favorite: isImportant,
          metadata: baseMetadata,
        })
        .select("id")
        .single();

      if (memoryError) {
        throw new Error(
          `Could not save the memory: ${memoryError.message}`
        );
      }

      if (!memory) {
        throw new Error("TraceMind could not create the memory record.");
      }

      createdMemoryId = memory.id;

      const uploadFile = createSourceFile();

      if (uploadFile) {
        const cleanName = uploadFile.name
          .replace(/[^a-zA-Z0-9._-]/g, "-")
          .slice(0, 150);

        const storagePath =
          `${user.id}/${Date.now()}-${cleanName}`;

        const { error: uploadError } = await supabase.storage
          .from("memory-assets")
          .upload(storagePath, uploadFile, {
            contentType:
              uploadFile.type || "application/octet-stream",
            upsert: false,
          });

        if (uploadError) {
          throw new Error(
            `Memory created, but the file upload failed: ${uploadError.message}`
          );
        }

        uploadedStoragePath = storagePath;

        const { error: assetError } = await supabase
          .from("memory_assets")
          .insert({
            memory_id: memory.id,
            user_id: user.id,
            storage_path: storagePath,
            file_name: uploadFile.name,
            mime_type: uploadFile.type,
            file_size: uploadFile.size,
          });

        if (assetError) {
          throw new Error(
            `The file uploaded, but its database record failed: ${assetError.message}`
          );
        }
      }

      if (deadlineIso) {
        await syncMemoryReminders(
          user.id,
          memory.id,
          title.trim(),
          deadlineIso
        );
      }

      // Automatically organize the analyzed memory across workspaces.
      let organization = { created: [] as string[], errors: [] as string[] };
      try {
        organization = await autoOrganizeMemory(user.id, memory.id, {
          title: title.trim(),
          category,
          summary: summary.trim() || null,
          actionItems: aiActionItems,
          deadlines: detectedDeadlines,
          isImportant: isImportant,
          sourceType: captureType,
          sourceUrl: captureType === "link" ? link.trim() : null,
          isOpportunity: aiIsOpportunity,
          opportunityOrganization: aiOpportunityOrganization,
          opportunityEligibility: aiOpportunityEligibility,
          opportunityUrl: aiOpportunityUrl,
          isAchievement: aiIsAchievement,
          achievementOrganization: aiAchievementOrganization,
          achievedAt: aiAchievedAt,
          achievementCategory: aiAchievementCategory,
        });
      } catch (organizeError) {
        console.error("Workspace organization error:", organizeError);
      }

      await supabase
        .from("memories")
        .update({
          metadata: {
            ...baseMetadata,
            workspace_organization: {
              created: organization.created,
              errors: organization.errors,
              organized_at: new Date().toISOString(),
            },
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", memory.id);

      const orgSummary =
        organization.created.length > 0
          ? ` Organized into ${organization.created.join(", ")}.`
          : organization.errors.length > 0
            ? ` Organization recorded with ${organization.errors.length} issue(s).`
            : "";

      setStatus({
        type: "success",
        text: deadlineIso
          ? `Your memory and deadline reminders have been saved successfully.${orgSummary}`
          : `Your memory has been saved successfully.${orgSummary}`,
      });

      setTitle("");
      setCategory("Other");
      setLink("");
      setText("");
      setSummary("");
      setDeadline("");
      setAiTags([]);
      setAiActionItems([]);
      setAiIsOpportunity(false);
      setAiOpportunityOrganization(null);
      setAiOpportunityEligibility(null);
      setAiOpportunityUrl(null);
      setAiIsAchievement(false);
      setAiAchievementOrganization(null);
      setAiAchievedAt(null);
      setAiAchievementCategory(null);
      setIsImportant(false);
      setFile(null);
      clearRecording();
      resetDeadlineDetection();

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      if (audioInputRef.current) {
        audioInputRef.current.value = "";
      }
    } catch (error) {
      console.error("TraceMind save error:", error);

      // Attempt cleanup if a file upload or asset record failed.
      if (createdMemoryId) {
        if (uploadedStoragePath) {
          const { error: removeError } = await supabase.storage
            .from("memory-assets")
            .remove([uploadedStoragePath]);

          if (removeError) {
            console.error(
              "Could not remove the uploaded file:",
              removeError.message
            );
          }
        }

        const { error: deleteError } = await supabase
          .from("memories")
          .delete()
          .eq("id", createdMemoryId);

        if (deleteError) {
          console.error(
            "Could not roll back the memory:",
            deleteError.message
          );
        }
      }

      setStatus({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Something went wrong while saving your memory.",
      });
    } finally {
      setLoading(false);
    }
  }

  function downloadRecording() {
    if (!audioBlob || !audioUrl) return;

    const safeTitle = (title.trim() || "TraceMind-Recording")
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "");

    const date = new Date().toISOString().slice(0, 10);
    const extension = getFileExtension(
      audioBlob instanceof File
        ? audioBlob
        : new File([audioBlob], "recording.webm", {
            type: audioBlob.type,
          })
    );

    const downloadUrl = URL.createObjectURL(audioBlob);
    const anchor = document.createElement("a");

    anchor.href = downloadUrl;
    anchor.download = `${safeTitle}-${date}.${extension}`;

    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();

    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
  }

  const canAnalyze =
    Boolean(
      file ||
        text.trim() ||
        link.trim() ||
        audioBlob
    ) &&
    !aiLoading &&
    !loading &&
    !recording;

  const canSave = !loading && !aiLoading && !recording;

  if (!sessionChecked) {
    return (
      <main className={styles.page}>
        <div className={styles.loadingState}>
          <div className={styles.loadingSpinner} />
          <h2>Preparing your workspace</h2>
          <p>Checking your TraceMind session…</p>
        </div>
      </main>
    );
  }
if (!signedIn) {
  return (
    <main className="capture-auth-page">
      <div className="auth-background">
        <div className="auth-orb auth-orb-one" />
        <div className="auth-orb auth-orb-two" />
        <div className="auth-grid" />
      </div>

      <div className="auth-content">
        <header className="auth-header">
          <div className="auth-brand">
          </div>
          <div className="auth-secure-badge">
            <span className="auth-live-dot" />
            Your personal memory space
          </div>
        </header>

        <section className="auth-hero">
          <div className="auth-copy">
            <div className="auth-eyebrow">
              <span className="auth-sparkle">✳</span>
              YOUR MIND, WITHOUT THE CLUTTER
            </div>

            <h1>
              Everything worth
              <br />
              remembering,
              <br />
              <span className="auth-gradient-text">
                all in one place.
              </span>
            </h1>

            <p className="auth-description">
              That screenshot you saved. That link you loved.
              That idea you almost forgot.
              <br className="desktop-break" />
              Give every little thing a place to live.
            </p>

            <div className="auth-actions">
              <button
                type="button"
                className="auth-primary-button"
                onClick={() => router.push("/login?next=/capture")}
              >
                <span>Continue to login</span>
                <span className="auth-button-arrow">→</span>
              </button>

              <div className="auth-no-setup">
                <span>✦</span>
                Your memories, organized in one space
              </div>
            </div>

            <div className="auth-trust-row">
              <div className="auth-trust-icon">◈</div>

              <div>
                <strong>Your space. Your memories.</strong>
                <span>
                  Sign in to save and revisit your personal collection.
                </span>
              </div>
            </div>
          </div>

          <div className="auth-visual">
            <div className="auth-visual-glow" />

            <div className="auth-visual-label">
              <span className="auth-visual-label-dot" />
              YOUR MEMORY UNIVERSE
            </div>

            <div className="memory-orbit orbit-outer" />
            <div className="memory-orbit orbit-inner" />

            <div className="memory-center">
            </div>

            <div className="memory-float memory-note">
              <div className="memory-icon note-icon">T</div>
              <div className="memory-float-copy">
                <strong>Quick notes</strong>
                <span>Ideas worth keeping</span>
              </div>
              <span className="memory-status">↗</span>
            </div>

            <div className="memory-float memory-image">
              <div className="memory-icon image-icon">▧</div>
              <div className="memory-float-copy">
                <strong>Screenshots</strong>
                <span>Found when needed</span>
              </div>
            </div>

            <div className="memory-float memory-pdf">
              <div className="memory-icon pdf-icon">▤</div>
              <div className="memory-float-copy">
                <strong>Documents</strong>
                <span>All the useful details</span>
              </div>
            </div>

            <div className="memory-float memory-voice">
              <div className="memory-icon voice-icon">♫</div>
              <div className="memory-float-copy">
                <strong>Voice notes</strong>
                <span>Capture it your way</span>
              </div>
            </div>

            <div className="auth-visual-caption">
              <span className="caption-sparkle">✦</span>
              One place for all the things that matter.
            </div>
          </div>
        </section>

        <section className="auth-features">
          <div className="auth-feature">
            <div className="auth-feature-icon">↗</div>
            <div>
              <strong>Capture anything</strong>
              <span>Notes, links, files and audio</span>
            </div>
          </div>

          <div className="auth-feature-divider" />

          <div className="auth-feature">
            <div className="auth-feature-icon">✳</div>
            <div>
              <strong>Make sense of it</strong>
              <span>Use AI to organize information</span>
            </div>
          </div>

          <div className="auth-feature-divider" />

          <div className="auth-feature">
            <div className="auth-feature-icon">⌕</div>
            <div>
              <strong>Find it again</strong>
              <span>Return to what you remember</span>
            </div>
          </div>
        </section>

        <footer className="auth-footer">
          <span>© TraceMind</span>
          <span className="auth-footer-message">
            Capture today. Remember tomorrow.
          </span>
          <span className="auth-footer-status">
            <span className="auth-live-dot" />
            YOUR PERSONAL KNOWLEDGE SPACE
          </span>
        </footer>
      </div>

      <style jsx>{`
        .capture-auth-page {
          --auth-purple: #7258f5;
          --auth-purple-dark: #5941d8;
          --auth-ink: #20203b;
          --auth-muted: #85869d;

          position: relative;
          display: flex;
          min-height: 100vh;
          flex-direction: column;
          overflow: hidden;
          padding: 0 6%;
          background: #f8f8fd;
          color: var(--auth-ink);
          font-family:
            Inter, ui-sans-serif, system-ui, -apple-system,
            BlinkMacSystemFont, "Segoe UI", sans-serif;
          -webkit-font-smoothing: antialiased;
          isolation: isolate;
        }

        .capture-auth-page *,
        .capture-auth-page *::before,
        .capture-auth-page *::after {
          box-sizing: border-box;
        }

        .auth-background {
          position: absolute;
          z-index: -1;
          inset: 0;
          overflow: hidden;
          pointer-events: none;
        }

        .auth-grid {
          position: absolute;
          inset: 0;
          opacity: 0.3;
          background-image: radial-gradient(
            #c7c1ed 0.7px,
            transparent 0.7px
          );
          background-size: 24px 24px;
          mask-image: linear-gradient(
            to bottom,
            transparent,
            black 20%,
            black 75%,
            transparent
          );
        }

        .auth-orb {
          position: absolute;
          width: 420px;
          height: 420px;
          border-radius: 50%;
          filter: blur(100px);
          animation: auth-drift 12s ease-in-out infinite alternate;
        }

        .auth-orb-one {
          top: 10%;
          left: -240px;
          background: rgba(140, 117, 255, 0.15);
        }

        .auth-orb-two {
          right: -200px;
          bottom: 0;
          background: rgba(167, 139, 250, 0.18);
          animation-delay: -5s;
        }

        .auth-content {
          width: 100%;
          max-width: 1320px;
          margin: 0 auto;
        }

        .auth-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 20px;
          padding: 27px 0;
          border-bottom: 1px solid rgba(222, 220, 239, 0.8);
          animation: auth-enter 0.7s ease both;
        }

        .auth-secure-badge {
          display: flex;
          align-items: center;
          gap: 9px;
          padding: 10px 14px;
          border: 1px solid #e8e6f5;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.75);
          color: #77748f;
          font-size: 11px;
          font-weight: 650;
        }

        .auth-live-dot,
        .auth-visual-label-dot {
          width: 7px;
          height: 7px;
          flex-shrink: 0;
          border-radius: 50%;
          background: #43c69a;
          box-shadow: 0 0 0 4px rgba(67, 198, 154, 0.12);
        }

        .auth-hero {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
          align-items: center;
          gap: 36px;
          padding: 56px 0 42px;
        }

        .auth-copy {
          position: relative;
          z-index: 2;
          animation: auth-enter 0.8s 0.1s ease both;
        }

        .auth-eyebrow {
          display: inline-flex;
          align-items: center;
          gap: 9px;
          margin-bottom: 24px;
          padding: 9px 12px;
          border: 1px solid #e7e1ff;
          border-radius: 8px;
          background: rgba(243, 240, 255, 0.8);
          color: #6c56dd;
          font-size: 9px;
          font-weight: 850;
          letter-spacing: 1.4px;
        }

        .auth-sparkle {
          font-size: 14px;
        }

        .auth-copy h1 {
          margin: 0;
          font-size: clamp(39px, 4.6vw, 64px);
          font-weight: 850;
          letter-spacing: -3.6px;
          line-height: 1.08;
        }

        .auth-gradient-text {
          color: #7056eb;
          background: linear-gradient(
            100deg,
            #6348e5,
            #9675ff 65%,
            #b17cf5
          );
          -webkit-background-clip: text;
          background-clip: text;
          -webkit-text-fill-color: transparent;
        }

        .auth-description {
          max-width: 485px;
          margin: 24px 0 0;
          color: #85869c;
          font-size: 14px;
          line-height: 1.95;
        }

        .auth-actions {
          display: flex;
          align-items: flex-start;
          flex-direction: column;
          gap: 17px;
          margin-top: 29px;
        }

        .auth-primary-button {
          position: relative;
          display: inline-flex;
          min-height: 54px;
          align-items: center;
          justify-content: center;
          gap: 25px;
          overflow: hidden;
          padding: 0 22px;
          border: 1px solid rgba(255, 255, 255, 0.3);
          border-radius: 13px;
          background: linear-gradient(120deg, #7860f5, #6248e2);
          color: white;
          font-family: inherit;
          font-size: 13px;
          font-weight: 800;
          cursor: pointer;
          box-shadow: 0 9px 24px rgba(108, 83, 230, 0.22);
          transition:
            transform 0.25s ease,
            box-shadow 0.25s ease;
        }

        .auth-primary-button::before {
          position: absolute;
          inset: 0;
          background: linear-gradient(
            110deg,
            transparent 20%,
            rgba(255, 255, 255, 0.2) 50%,
            transparent 80%
          );
          content: "";
          transform: translateX(-120%);
          transition: transform 0.65s ease;
        }

        .auth-primary-button:hover {
          transform: translateY(-3px);
          box-shadow: 0 14px 30px rgba(108, 83, 230, 0.3);
        }

        .auth-primary-button:hover::before {
          transform: translateX(120%);
        }

        .auth-button-arrow {
          position: relative;
          font-size: 19px;
          transition: transform 0.25s ease;
        }

        .auth-primary-button:hover .auth-button-arrow {
          transform: translateX(4px);
        }

        .auth-primary-button:focus-visible {
          outline: 3px solid rgba(112, 86, 235, 0.4);
          outline-offset: 4px;
        }

        .auth-no-setup {
          display: flex;
          align-items: center;
          gap: 8px;
          color: #85859a;
          font-size: 11px;
        }

        .auth-no-setup > span {
          color: #8067ed;
        }

        .auth-trust-row {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-top: 35px;
          padding-top: 24px;
          border-top: 1px solid #e8e7f1;
        }

        .auth-trust-icon {
          display: grid;
          width: 39px;
          height: 39px;
          flex-shrink: 0;
          place-items: center;
          border: 1px solid #e5e0ff;
          border-radius: 12px;
          background: #f0edff;
          color: #7159e8;
          font-size: 20px;
        }

        .auth-trust-row > div:last-child {
          display: grid;
          gap: 5px;
        }

        .auth-trust-row strong {
          font-size: 11px;
          font-weight: 800;
        }

        .auth-trust-row span {
          color: #8b8ca0;
          font-size: 10px;
          line-height: 1.6;
        }

        .auth-visual {
          position: relative;
          display: flex;
          min-width: 0;
          min-height: 420px;
          align-items: center;
          justify-content: center;
          overflow: hidden;
          border: 1px solid rgba(225, 221, 250, 0.9);
          border-radius: 28px;
          background:
            radial-gradient(
              ellipse at 50% 48%,
              rgba(137, 113, 255, 0.12),
              transparent 48%
            ),
            rgba(255, 255, 255, 0.63);
          box-shadow:
            0 25px 70px rgba(71, 54, 140, 0.055),
            inset 0 1px rgba(255, 255, 255, 0.9);
          animation: auth-enter 0.9s 0.2s ease both;
        }

        .auth-visual-glow {
          position: absolute;
          top: 50%;
          left: 50%;
          width: 220px;
          height: 220px;
          border-radius: 50%;
          background: rgba(125, 100, 255, 0.13);
          filter: blur(55px);
          transform: translate(-50%, -50%);
          animation: auth-glow 5s ease-in-out infinite alternate;
        }

        .auth-visual-label {
          position: absolute;
          top: 23px;
          left: 24px;
          display: flex;
          align-items: center;
          gap: 10px;
          color: #9290ab;
          font-size: 9px;
          font-weight: 850;
          letter-spacing: 1.5px;
        }

        .auth-visual-label-dot {
          width: 6px;
          height: 6px;
        }

        .memory-orbit {
          position: absolute;
          top: 50%;
          left: 50%;
          border: 1px dashed rgba(126, 105, 225, 0.22);
          border-radius: 50%;
          transform: translate(-50%, -50%);
          pointer-events: none;
        }

        .orbit-outer {
          width: 330px;
          height: 330px;
          animation: orbit-rotate 70s linear infinite;
        }

        .orbit-inner {
          width: 225px;
          height: 225px;
          border-style: solid;
          border-color: rgba(126, 105, 225, 0.13);
        }

        .memory-center {
          position: relative;
          z-index: 1;
          display: flex;
          align-items: center;
          flex-direction: column;
          gap: 10px;
          animation: memory-float 5s ease-in-out infinite;
        }

        .memory-center-logo {
          width: 65px;
          height: 65px;
          border-radius: 21px;
          font-size: 34px;
          box-shadow:
            0 12px 30px rgba(107, 82, 231, 0.24),
            0 0 0 10px rgba(126, 105, 225, 0.07);
        }

        .memory-center > span {
          margin-top: 4px;
          font-size: 18px;
          font-weight: 850;
          letter-spacing: -0.7px;
        }

        .memory-center > small {
          color: #9692b3;
          font-size: 8px;
          font-weight: 850;
          letter-spacing: 2px;
        }

        .memory-float {
          position: absolute;
          z-index: 2;
          display: flex;
          min-width: 180px;
          align-items: center;
          gap: 11px;
          padding: 13px;
          border: 1px solid rgba(228, 225, 244, 0.95);
          border-radius: 15px;
          background: rgba(255, 255, 255, 0.91);
          box-shadow: 0 12px 30px rgba(52, 45, 107, 0.07);
          backdrop-filter: blur(15px);
          animation: memory-float 5s ease-in-out infinite;
          transition:
            border-color 0.25s ease,
            box-shadow 0.25s ease;
        }

        .memory-float:hover {
          border-color: #c4b8ff;
          box-shadow: 0 16px 35px rgba(91, 68, 199, 0.12);
        }

        .memory-icon {
          display: grid;
          width: 38px;
          height: 38px;
          flex-shrink: 0;
          place-items: center;
          border-radius: 11px;
          font-size: 18px;
          font-weight: 850;
        }

        .note-icon {
          background: #f0edff;
          color: #7258eb;
        }

        .image-icon {
          background: #e8f7f0;
          color: #329b74;
        }

        .pdf-icon {
          background: #fff0eb;
          color: #e77b59;
        }

        .voice-icon {
          background: #eaf0ff;
          color: #5576e8;
        }

        .memory-float-copy {
          display: grid;
          min-width: 0;
          gap: 5px;
        }

        .memory-float-copy strong {
          color: #33334b;
          font-size: 11px;
          font-weight: 850;
          white-space: nowrap;
        }

        .memory-float-copy span {
          color: #9493a7;
          font-size: 9px;
          white-space: nowrap;
        }

        .memory-status {
          margin-left: auto;
          color: #9c91ed;
        }

        .memory-note {
          top: 18%;
          right: 7%;
          animation-delay: -1s;
        }

        .memory-image {
          top: 38%;
          left: 4%;
          animation-delay: -2.5s;
        }

        .memory-pdf {
          right: 4%;
          bottom: 24%;
          animation-delay: -3.5s;
        }

        .memory-voice {
          bottom: 11%;
          left: 9%;
          animation-delay: -1.8s;
        }

        .auth-visual-caption {
          position: absolute;
          right: 15px;
          bottom: 17px;
          left: 15px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          color: #9692ad;
          font-size: 10px;
          text-align: center;
        }

        .caption-sparkle {
          color: #8068eb;
        }

        .auth-features {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          align-items: center;
          gap: 20px;
          padding: 22px 25px;
          border: 1px solid #e8e6f3;
          border-radius: 17px;
          background: rgba(255, 255, 255, 0.7);
          animation: auth-enter 0.9s 0.35s ease both;
        }

        .auth-feature {
          display: flex;
          align-items: center;
          gap: 12px;
          min-width: 0;
        }

        .auth-feature-icon {
          display: grid;
          width: 40px;
          height: 40px;
          flex-shrink: 0;
          place-items: center;
          border: 1px solid #e8e2ff;
          border-radius: 12px;
          background: #f3f0ff;
          color: #735be7;
          font-size: 18px;
          font-weight: 800;
        }

        .auth-feature > div:last-child {
          display: grid;
          gap: 5px;
          min-width: 0;
        }

        .auth-feature strong {
          color: #393950;
          font-size: 11px;
          font-weight: 850;
        }

        .auth-feature span {
          color: #9695a8;
          font-size: 10px;
          line-height: 1.6;
        }

        .auth-feature-divider {
          display: none;
        }

        .auth-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 18px;
          padding: 23px 0;
          color: #9694aa;
          font-size: 10px;
        }

        .auth-footer > span:first-child {
          color: #65627e;
          font-weight: 850;
        }

        .auth-footer-status {
          display: flex;
          align-items: center;
          gap: 9px;
          font-size: 8px;
          font-weight: 800;
          letter-spacing: 1px;
        }

        @keyframes auth-enter {
          from {
            opacity: 0;
            transform: translateY(18px);
          }

          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @keyframes auth-drift {
          from {
            transform: translate3d(0, 0, 0);
          }

          to {
            transform: translate3d(30px, -25px, 0);
          }
        }

        @keyframes auth-glow {
          from {
            opacity: 0.55;
            scale: 0.85;
          }

          to {
            opacity: 1;
            scale: 1.2;
          }
        }

        @keyframes memory-float {
          0%,
          100% {
            translate: 0 0;
          }

          50% {
            translate: 0 -8px;
          }
        }

        @keyframes orbit-rotate {
          to {
            rotate: 360deg;
          }
        }

        @media (min-width: 1100px) and (min-height: 900px) {
          .auth-hero {
            padding-top: 70px;
            padding-bottom: 55px;
          }

          .auth-visual {
            min-height: 460px;
          }
        }

        @media (max-width: 950px) {
          .capture-auth-page {
            padding-right: 4%;
            padding-left: 4%;
          }

          .auth-hero {
            grid-template-columns: minmax(0, 1fr) minmax(0, 0.9fr);
            gap: 20px;
            padding-top: 45px;
          }

          .auth-copy h1 {
            font-size: clamp(35px, 5vw, 49px);
            letter-spacing: -2.4px;
          }

          .auth-visual {
            min-height: 370px;
          }

          .memory-float {
            min-width: 158px;
            padding: 10px;
            gap: 8px;
          }

          .memory-icon {
            width: 33px;
            height: 33px;
          }

          .memory-note {
            right: 3%;
          }

          .memory-image {
            left: 2%;
          }

          .memory-pdf {
            right: 2%;
          }

          .memory-voice {
            left: 4%;
          }

          .orbit-outer {
            width: 280px;
            height: 280px;
          }

          .orbit-inner {
            width: 200px;
            height: 200px;
          }
        }

        @media (max-width: 700px) {
          .capture-auth-page {
            padding: 0 20px;
          }

          .auth-header {
            padding: 20px 0;
          }

          .auth-secure-badge {
            padding: 9px;
            font-size: 0;
          }

          .auth-secure-badge .auth-live-dot {
            width: 7px;
            height: 7px;
          }

          .auth-hero {
            grid-template-columns: minmax(0, 1fr);
            gap: 34px;
            padding: 43px 0 30px;
          }

          .auth-copy h1 {
            font-size: clamp(38px, 9vw, 55px);
            letter-spacing: -2.8px;
          }

          .auth-description {
            font-size: 13px;
          }

          .desktop-break {
            display: none;
          }

          .auth-visual {
            min-height: 400px;
          }

          .auth-features {
            grid-template-columns: minmax(0, 1fr);
            gap: 18px;
            padding: 20px;
          }

          .auth-feature-divider {
            display: block;
            height: 1px;
            background: #efedf7;
          }

          .auth-feature strong {
            font-size: 12px;
          }

          .auth-feature span {
            font-size: 10px;
          }

          .auth-footer {
            flex-wrap: wrap;
            padding: 20px 0;
          }

          .auth-footer-message {
            display: none;
          }
        }

        @media (max-width: 390px) {
          .capture-auth-page {
            padding-right: 14px;
            padding-left: 14px;
          }

          .auth-brand-copy strong {
            font-size: 16px;
          }

          .auth-copy h1 {
            font-size: 37px;
            letter-spacing: -2px;
          }

          .auth-visual {
            min-height: 360px;
          }

          .memory-float {
            min-width: 145px;
          }

          .memory-float-copy strong {
            font-size: 10px;
          }

          .memory-float-copy span {
            font-size: 8px;
          }

          .orbit-outer {
            width: 250px;
            height: 250px;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .capture-auth-page *,
          .capture-auth-page *::before,
          .capture-auth-page *::after {
            animation-duration: 0.01ms !important;
            animation-iteration-count: 1 !important;
            scroll-behavior: auto !important;
            transition-duration: 0.01ms !important;
          }
        }

        html[data-theme="dark"] .capture-auth-page {
          --auth-ink: #f1f5f9;
          --auth-muted: #94a3b8;
          background: #0b1120;
          color: var(--auth-ink);
        }
        html[data-theme="dark"] .capture-auth-page .auth-header { border-bottom-color: rgba(255,255,255,.1); }
        html[data-theme="dark"] .capture-auth-page .auth-secure-badge { border-color: rgba(255,255,255,.12); background: rgba(21,31,50,.7); color: #94a3b8; }
        html[data-theme="dark"] .capture-auth-page .auth-eyebrow { border-color: rgba(124,117,248,.28); background: rgba(124,117,248,.12); color: #c4b5fd; }
        html[data-theme="dark"] .capture-auth-page .auth-description { color: #94a3b8; }
        html[data-theme="dark"] .capture-auth-page .auth-no-setup { color: #94a3b8; }
        html[data-theme="dark"] .capture-auth-page .auth-trust-row { border-top-color: rgba(255,255,255,.1); }
        html[data-theme="dark"] .capture-auth-page .auth-trust-icon { border-color: rgba(124,117,248,.28); background: rgba(124,117,248,.14); color: #c4b5fd; }
        html[data-theme="dark"] .capture-auth-page .auth-trust-row span { color: #94a3b8; }
        html[data-theme="dark"] .capture-auth-page .auth-visual { border-color: rgba(255,255,255,.1); background: radial-gradient(ellipse at 50% 48%, rgba(124,117,248,.16), transparent 50%), rgba(21,31,50,.6); box-shadow: 0 25px 70px rgba(0,0,0,.35), inset 0 1px rgba(255,255,255,.06); }
        html[data-theme="dark"] .capture-auth-page .auth-visual-label { color: #94a3b8; }
        html[data-theme="dark"] .capture-auth-page .memory-float { border-color: rgba(255,255,255,.1); background: rgba(21,31,50,.85); }
        html[data-theme="dark"] .capture-auth-page .memory-float-copy strong { color: #f1f5f9; }
        html[data-theme="dark"] .capture-auth-page .memory-float-copy span { color: #94a3b8; }
        html[data-theme="dark"] .capture-auth-page .note-icon { background: rgba(124,117,248,.16); color: #c4b5fd; }
        html[data-theme="dark"] .capture-auth-page .image-icon { background: rgba(34,154,113,.16); color: #4ade80; }
        html[data-theme="dark"] .capture-auth-page .pdf-icon { background: rgba(231,123,89,.16); color: #fca5a5; }
        html[data-theme="dark"] .capture-auth-page .voice-icon { background: rgba(85,118,232,.18); color: #93c5fd; }
        html[data-theme="dark"] .capture-auth-page .auth-visual-caption { color: #94a3b8; }
        html[data-theme="dark"] .capture-auth-page .auth-features { border-color: rgba(255,255,255,.1); background: rgba(21,31,50,.7); }
        html[data-theme="dark"] .capture-auth-page .auth-feature-icon { border-color: rgba(124,117,248,.28); background: rgba(124,117,248,.14); color: #c4b5fd; }
        html[data-theme="dark"] .capture-auth-page .auth-feature strong { color: #e7edf7; }
        html[data-theme="dark"] .capture-auth-page .auth-feature span { color: #94a3b8; }
        html[data-theme="dark"] .capture-auth-page .auth-footer { color: #94a3b8; }
        html[data-theme="dark"] .capture-auth-page .auth-footer > span:first-child { color: #cbd5e1; }
      `}</style>
    </main>
  );
}

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div className={styles.eyebrowRow}>
          <p className={styles.eyebrow}>CAPTURE</p>
          <div className={styles.privateBadge}>
            <span className={styles.liveDot} />
            Private workspace
          </div>
        </div>

        <h1 className={styles.title}>
          Capture a thought.{" "}
          <span className={styles.titleAccent}>Keep it forever.</span>
        </h1>

        <p className={styles.subtitle}>
          Save the things that matter today, so you can find them exactly when
          you need them.
        </p>

        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.ghostButton}
            onClick={() => router.push("/memories")}
          >
            View memories <span aria-hidden="true">↗</span>
          </button>
        </div>
      </header>

      <section className={styles.section} aria-label="Choose your source">
        <div className={styles.sectionHead}>
          <span className={styles.stepNumber}>01</span>
          <h2 className={styles.sectionTitle}>Choose your source</h2>
          <span className={styles.sectionHint}>START HERE</span>
        </div>

        <div className={styles.optionsGrid}>
          {captureOptions.map((option) => {
            const active = captureType === option.type;

            return (
              <button
                key={option.type}
                type="button"
                className={`${styles.optionCard} ${
                  active ? styles.optionCardActive : ""
                }`}
                onClick={() => changeType(option.type)}
                aria-pressed={active}
              >
                <span className={styles.optionIcon}>{option.icon}</span>

                <span className={styles.optionText}>
                  <strong>{option.title}</strong>
                  <small>{option.description}</small>
                </span>

                <span className={styles.optionCheck}>
                  {active ? "✓" : "↗"}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className={styles.workspace} aria-label="Capture workspace">
        <div className={styles.sectionHead}>
          <span className={styles.stepNumber}>02</span>
          <h2 className={styles.sectionTitle}>Add the details</h2>
          <span className={styles.sectionHint}>MAKE IT SEARCHABLE</span>
        </div>

        <div className={styles.formGrid}>
          <label className={`${styles.field} ${styles.fieldFull}`}>
            <span>
              Memory title <b>*</b>
            </span>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="e.g. React interview preparation"
              maxLength={200}
            />
          </label>

          <label className={styles.field}>
            <span>Category</span>
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              {categories.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <div className={styles.field}>
            <span>Source format</span>
            <div className={styles.formatPill}>
              <span className={styles.formatIcon}>{activeOption.icon}</span>
              {activeOption.title}
              <span className={styles.formatReady}>Selected</span>
            </div>
          </div>
        </div>

        {(captureType === "image" || captureType === "pdf") && (
          <div
            className={`${styles.dropzone} ${dragging ? styles.dragging : ""} ${
              file ? styles.hasFile : ""
            }`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            aria-label="Choose a file or drop it here"
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                fileInputRef.current?.click();
              }
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              hidden
              accept={activeOption.accept}
              onChange={handleFileChange}
            />

            {file ? (
              <>
                <div className={`${styles.uploadIcon} ${styles.fileSelected}`}>
                  ✓
                </div>
                <strong className={styles.uploadedName}>{file.name}</strong>
                <small>
                  {(file.size / 1024 / 1024).toFixed(2)} MB · Ready to save
                </small>
                <button
                  type="button"
                  className={styles.fileChange}
                  onClick={(event) => {
                    event.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                >
                  Choose another file
                </button>
              </>
            ) : (
              <>
                <div className={styles.uploadIcon}>↑</div>
                <strong>
                  Drop your {captureType === "pdf" ? "PDF" : "image"} here
                </strong>
                <small>or browse files from your device</small>
                <span className={styles.fileLimits}>
                  {captureType === "pdf"
                    ? "PDF documents"
                    : "PNG, JPEG or WebP images"}
                </span>
              </>
            )}
          </div>
        )}

        {captureType === "link" && (
          <label className={`${styles.field} ${styles.blockField}`}>
            <span>
              Website or post URL <b>*</b>
            </span>
            <div className={styles.linkInput}>
              <span>↗</span>
              <input
                type="url"
                value={link}
                onChange={(event) => setLink(event.target.value)}
                placeholder="https://example.com/article"
              />
            </div>
            <small className={styles.fieldHelp}>
              Save the original address so you can return to it later.
            </small>
          </label>
        )}

        {captureType === "text" && (
          <label className={`${styles.field} ${styles.blockField}`}>
            <span>
              Content <b>*</b>
            </span>
            <textarea
              rows={8}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="Paste a message, a useful quote, meeting notes, an idea or anything worth remembering..."
            />
            <small className={styles.fieldHelp}>
              Include the details you might search for in the future.
            </small>
          </label>
        )}

        {captureType === "voice" && (
          <div className={styles.voiceCard}>
            <div
              className={`${styles.voiceOrb} ${recording ? styles.recording : ""}`}
            >
              {recording ? "●" : "♫"}
            </div>

            <div className={styles.voiceTime}>
              {formatRecordingTime(recordingTime)}
            </div>

            <h3>
              {recording
                ? "Recording in progress"
                : audioUrl
                  ? "Your recording is ready"
                  : "Capture it in your own words"}
            </h3>

            <p>
              {recording
                ? "Speak naturally. Stop when you've finished."
                : audioUrl
                  ? "Listen to your audio before saving it."
                  : "Record a new note or upload an existing audio file."}
            </p>

            {recording ? (
              <button
                type="button"
                className={`${styles.recordButton} ${styles.stopRecording}`}
                onClick={stopRecording}
              >
                <span>■</span> Stop recording
              </button>
            ) : !audioUrl ? (
              <button
                type="button"
                className={styles.recordButton}
                onClick={() => void startRecording()}
              >
                <span>●</span> Start recording
              </button>
            ) : (
              <>
                <audio
                  className={styles.voicePlayer}
                  controls
                  controlsList="nodownload"
                  preload="metadata"
                  src={audioUrl}
                />

                <div className={styles.voiceActions}>
                  <button
                    type="button"
                    className={styles.voiceSecondary}
                    onClick={downloadRecording}
                  >
                    ↓ Download
                  </button>

                  <button
                    type="button"
                    className={styles.voiceSecondary}
                    onClick={clearRecording}
                  >
                    ↻ Record again
                  </button>
                </div>
              </>
            )}

            {!recording && (
              <>
                <div className={styles.voiceOr}>OR</div>

                <input
                  ref={audioInputRef}
                  type="file"
                  hidden
                  accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.webm,.mp4"
                  onChange={handleAudioFileChange}
                />

                <button
                  type="button"
                  className={styles.uploadAudioButton}
                  onClick={() => audioInputRef.current?.click()}
                >
                  ↑ Upload an audio file
                </button>
              </>
            )}
          </div>
        )}

        <div className={styles.divider} />

        <div className={styles.sectionHead}>
          <span className={styles.stepNumber}>03</span>
          <h2 className={styles.sectionTitle}>Make it easier to find</h2>
          <span className={styles.optionalLabel}>OPTIONAL</span>
        </div>

        <label className={`${styles.field} ${styles.blockField}`}>
          <span>Summary</span>
          <textarea
            rows={3}
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            placeholder="Add a short summary or generate one with AI..."
          />
        </label>

        <div className={`${styles.field} ${styles.deadlineField}`}>
          <div className={styles.deadlineLabelRow}>
            <span>Deadline or reminder date</span>

            {deadlineScanState === "scanning" ? (
              <span className={`${styles.deadlinePill} ${styles.scanning}`} role="status">
                <span className={styles.miniSpinner} aria-hidden="true" />
                AI scanning for deadlines…
              </span>
            ) : deadline && deadlineSource === "ai" ? (
              <span className={`${styles.deadlinePill} ${styles.detected}`}>
                ✦ AI detected
              </span>
            ) : deadline && deadlineSource === "manual" ? (
              <span className={`${styles.deadlinePill} ${styles.manual}`}>
                Manual entry
              </span>
            ) : deadlineScanState === "needs_confirmation" ? (
              <span className={`${styles.deadlinePill} ${styles.review}`}>
                Needs confirmation
              </span>
            ) : deadlineScanState === "none" ? (
              <span className={`${styles.deadlinePill} ${styles.none}`}>
                No deadline detected
              </span>
            ) : null}
          </div>

          <div className={styles.deadlineInputRow}>
            <input
              type="datetime-local"
              aria-label="Deadline or reminder date"
              value={deadline}
              onChange={(event) => {
                const nextVal = event.target.value;
                setDeadline(nextVal);
                if (nextVal) {
                  setManualDeadlineEdited(true);
                  setDeadlineSource("manual");
                } else {
                  setManualDeadlineEdited(false);
                  setDeadlineSource("none");
                  setSelectedDeadlineId(null);
                }
              }}
            />

            {deadline && (
              <button
                type="button"
                className={styles.deadlineClearButton}
                onClick={() => {
                  setDeadline("");
                  setManualDeadlineEdited(true);
                  setDeadlineSource("none");
                  setSelectedDeadlineId(null);
                }}
              >
                Clear
              </button>
            )}
          </div>

          {deadline && (() => {
            const iso = dateTimeLocalInZoneToISO(deadline, userTimeZone);
            if (!iso) return null;
            const activeMatch =
              detectedDeadlines.find((item) => item.id === selectedDeadlineId) ?? null;

            return (
              <div className={styles.deadlineConfirmedCard}>
                <div className={styles.deadlineConfirmedTop}>
                  <strong>
                    {deadlineSource === "ai"
                      ? "Deadline detected & ready"
                      : "Deadline scheduled"}
                  </strong>
                  <span className={styles.deadlineTzTag}>{userTimeZone}</span>
                </div>

                <div className={styles.deadlinePreviewDatetime}>
                  {formatDeadlinePreview(iso, userTimeZone)}
                </div>

                {activeMatch && deadlineSource === "ai" && (
                  <div className={styles.deadlineMetaGrid}>
                    <span>
                      <strong>Event:</strong> {activeMatch.eventName}
                    </span>
                    <span className={styles.deadlineTypeChip}>
                      {activeMatch.deadlineType}
                    </span>
                    <span className={styles.deadlineConfidenceChip}>
                      {Math.round(activeMatch.confidence * 100)}% confidence
                    </span>
                  </div>
                )}

                {activeMatch && deadlineSource === "ai" && (
                  <small className={styles.deadlineQuote}>
                    Matched: &ldquo;{activeMatch.originalText}&rdquo;
                    {!activeMatch.hasExplicitTime
                      ? " · Time not specified (defaulted to 11:59 PM)"
                      : ""}
                  </small>
                )}

                <small className={styles.deadlineReminderNote}>
                  {deadlineRemindersEnabled
                    ? `Reminders will be scheduled automatically (${userTimeZone}).`
                    : "Automatic deadline reminders are paused in Settings."}
                </small>
              </div>
            );
          })()}

          {detectedDeadlines.length > 0 &&
            (deadlineScanState === "needs_confirmation" ||
              manualDeadlineEdited ||
              detectedDeadlines.length > 1) && (
              <div className={styles.deadlineCandidatesBox}>
                <div className={styles.deadlineCandidatesHead}>
                  <strong>
                    {detectedDeadlines.length > 1
                      ? "Multiple deadlines detected — select one"
                      : manualDeadlineEdited
                        ? "AI also detected a deadline"
                        : "Suggested deadline (please confirm)"}
                  </strong>
                </div>

                <div className={styles.deadlineCandidatesList}>
                  {detectedDeadlines.map((candidate) => {
                    const isSelected =
                      deadlineSource === "ai" &&
                      selectedDeadlineId === candidate.id;

                    return (
                      <button
                        key={candidate.id}
                        type="button"
                        className={`${styles.deadlineCandidateCard} ${
                          isSelected ? styles.selected : ""
                        }`}
                        onClick={() => selectDetectedDeadline(candidate)}
                      >
                        <div className={styles.candidateTop}>
                          <strong>{candidate.eventName}</strong>
                          <span className={styles.candidateBadges}>
                            <span className={styles.deadlineTypeChip}>
                              {candidate.deadlineType}
                            </span>
                            <span className={styles.deadlineConfidenceChip}>
                              {Math.round(candidate.confidence * 100)}%
                            </span>
                          </span>
                        </div>

                        <div className={styles.candidateDate}>
                          {formatDeadlinePreview(
                            candidate.deadlineISO,
                            candidate.timeZone || userTimeZone
                          )}
                        </div>

                        <div className={styles.candidateQuote}>
                          &ldquo;{candidate.originalText}&rdquo;
                          {!candidate.isConfirmed && candidate.reason
                            ? ` · ${candidate.reason}`
                            : ""}
                        </div>

                        <span className={styles.candidateAction}>
                          {isSelected
                            ? "✓ Selected"
                            : candidate.isConfirmed
                              ? "Use this deadline"
                              : "Confirm & use deadline"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

          {deadlineScanState === "none" && !deadline && (
            <div className={styles.deadlineEmptyNotice}>
              No deadline was found in this content. You can still set one
              manually above if needed.
            </div>
          )}

          {deadlineScanState === "error" && deadlineScanError && !deadline && (
            <div className={`${styles.deadlineEmptyNotice} ${styles.error}`}>
              {deadlineScanError}
            </div>
          )}

          <small className={styles.fieldHelp}>
            AI automatically scans screenshots, PDFs, links, voice notes and
            text for deadlines in {userTimeZone}. Edit anytime without
            overwriting your manual entries.
          </small>
        </div>

        {aiTags.length > 0 && (
          <div className={`${styles.field} ${styles.tagsField}`}>
            <span>AI-suggested tags</span>
            <div className={styles.tagsList}>
              {aiTags.map((tag, index) => (
                <span className={styles.tagChip} key={`${tag}-${index}`}>
                  #{tag}
                </span>
              ))}
            </div>
          </div>
        )}

        <label className={styles.importantToggle}>
          <input
            type="checkbox"
            checked={isImportant}
            onChange={(event) => setIsImportant(event.target.checked)}
          />

          <span className={styles.importantCheckbox}>★</span>

          <span className={styles.importantCopy}>
            <strong>Mark as important</strong>
            <small>Keep this memory easy to spot later.</small>
          </span>
        </label>

        {status && (
          <div
            className={`${styles.statusMessage} ${
              status.type === "success" ? styles.success : styles.error
            }`}
            role={status.type === "error" ? "alert" : "status"}
          >
            <span className={styles.statusIcon}>
              {status.type === "success" ? "✓" : "!"}
            </span>
            <span>{status.text}</span>
          </div>
        )}

        <div className={styles.saveActions}>
          <div className={styles.saveNote}>
            <span>◈</span>
            <span>
              <strong>Your memory, your space.</strong>
              <small>Saved to your TraceMind account.</small>
            </span>
          </div>

          <div className={styles.saveButtons}>
            <button
              type="button"
              className={styles.aiButton}
              onClick={() => void analyzeWithAI()}
              disabled={!canAnalyze}
            >
              {aiLoading ? (
                <>
                  <span className={styles.buttonSpinner} />
                  Analyzing…
                </>
              ) : (
                <>
                  <span className={styles.aiSparkle}>✳</span>
                  Analyze with AI
                </>
              )}
            </button>

            <button
              type="button"
              className={styles.saveButton}
              onClick={() => void saveMemory()}
              disabled={!canSave}
            >
              {loading ? (
                <>
                  <span className={styles.buttonSpinner} />
                  Saving…
                </>
              ) : (
                <>
                  Save memory
                  <span>→</span>
                </>
              )}
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}