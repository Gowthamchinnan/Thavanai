export type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
};

export type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
};

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export interface SpeechEnvironmentInfo {
  hasSpeechRecognition: boolean;
  isSecureContext: boolean;
  isIOS: boolean;
  isSafari: boolean;
  isPWA: boolean;
  isBrave: boolean;
  isFirefox: boolean;
}

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function detectSpeechEnvironment(braveConfirmed = false): SpeechEnvironmentInfo {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      hasSpeechRecognition: false,
      isSecureContext: false,
      isIOS: false,
      isSafari: false,
      isPWA: false,
      isBrave: braveConfirmed,
      isFirefox: false,
    };
  }

  const ua = navigator.userAgent || "";
  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && (navigator.maxTouchPoints ?? 0) > 1);
  const isFirefox = /Firefox|FxiOS/i.test(ua);
  const isSafari =
    /Safari/i.test(ua) && !/Chrome|CriOS|Chromium|Edg|EdgiOS|EdgA|FxiOS|Firefox|OPR|Brave/i.test(ua);
  const isPWA = Boolean(
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone,
  );
  const isBrave =
    braveConfirmed || Boolean((navigator as Navigator & { brave?: unknown }).brave) || /Brave/i.test(ua);

  const hostname = window.location?.hostname ?? "";
  const isLocalhost = hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
  const isSecureContext = Boolean(window.isSecureContext || isLocalhost);

  return {
    hasSpeechRecognition: Boolean(getSpeechRecognitionCtor()),
    isSecureContext,
    isIOS,
    isSafari,
    isPWA,
    isBrave,
    isFirefox,
  };
}

/**
 * Human-readable, actionable SpeechRecognition error message tailored to the
 * browser/platform while retaining the raw error code for debugging.
 */
export function formatSpeechErrorMessage(
  code: string | undefined,
  env: SpeechEnvironmentInfo,
): string {
  const detail = code ? ` (error: ${code})` : "";

  switch (code) {
    case "insecure-context":
      return "Voice input requires a secure HTTPS connection (or localhost). Type the entry below instead.";
    case "not-allowed":
      return `Microphone permission was denied. Allow Microphone access in your browser or site settings and try again, or type the entry below${detail}.`;
    case "service-not-allowed": {
      if (!env.isSecureContext) {
        return `Voice input requires a secure HTTPS connection (or localhost). Type the entry below instead${detail}.`;
      }
      if (env.isIOS && env.isPWA) {
        return `Speech recognition is blocked in iOS Home Screen web apps (PWA) or when Dictation is off. Open this app in Safari/Chrome, or turn on Settings → General → Keyboard → Enable Dictation and allow Microphone access. Type the entry below instead${detail}.`;
      }
      if (env.isIOS || env.isSafari) {
        return `Speech recognition is disabled in Safari/iOS. Turn on Dictation (Settings → General → Keyboard → Enable Dictation), Siri & Microphone permissions, or use Chrome or Edge. Type the entry below instead${detail}.`;
      }
      if (env.isBrave) {
        return `Brave blocks browser speech-to-text services by default for privacy. Enable Google services for speech in Brave settings, use Chrome/Edge, or type the entry below${detail}.`;
      }
      if (env.isFirefox) {
        return `Firefox disables browser speech recognition services by default. Use Chrome, Edge, or Safari, or type the entry below${detail}.`;
      }
      return `Speech recognition service is blocked by browser or system settings (such as OS speech/dictation privacy or site policy). Enable speech services or use Chrome/Edge, or type the entry below${detail}.`;
    }
    case "audio-capture":
      return `No microphone was found, or it is busy in another app. Check your device or type the entry below${detail}.`;
    case "network":
      return `Speech recognition needs an internet connection. Check your connection or type the entry below${detail}.`;
    case "no-speech":
      return `No speech was detected. Try again and speak closer to the microphone, or type the entry below${detail}.`;
    case "language-not-supported":
      return `Selected voice language isn't supported on this device. Switch language or type the entry below${detail}.`;
    default:
      return `Voice input could not start. You can type the entry below instead${detail}.`;
  }
}
