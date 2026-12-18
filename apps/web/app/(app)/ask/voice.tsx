"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AudioLines, Download, Mic, Square, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { control } from "@/lib/ui/control";
import { cn } from "@/lib/utils";

// Local recognition is still missing from some browsers' DOM definitions.
type Pack = { langs: string[]; processLocally: true };
type Recognition = {
  processLocally: boolean;
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: (event: { results: SpeechRecognitionResultList }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  start(): void;
  abort(): void;
};
type Engine = {
  new (): Recognition;
  available?(options: Pack): Promise<string>;
  install?(options: Pack): Promise<boolean>;
};
function engine() {
  const browser = window as Window & {
    SpeechRecognition?: Engine;
    webkitSpeechRecognition?: Engine;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

const languages = {
  "en-US": "English (US)",
  "en-GB": "English (UK)",
  "de-DE": "Deutsch",
  "fr-FR": "Français",
  "es-ES": "Español",
  "it-IT": "Italiano",
  "nl-NL": "Nederlands",
  "pt-BR": "Português",
  "pl-PL": "Polski",
  "ja-JP": "日本語",
};
const unsupported =
  "On-device speech is unavailable here. Try a supported language in Chrome on localhost or HTTPS, or type your question.";
const microphone =
  "Microphone unavailable. Allow microphone access in browser and device settings, then try again.";
const noSpeech = "No speech detected. Check your microphone and try again.";

export function spokenText(content: string) {
  return content
    .replace(/\[doc:[^\]]+\]/gi, "")
    .replace(/\*\*|`/g, "")
    .replace(/^\s*\|[\s:|-]+\|\s*$/gm, "")
    .replace(/\|/g, " ")
    .replace(/\s+([.,!?])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

type Phase =
  "idle" | "checking" | "download" | "installing" | "listening" | "speaking";

export function useVoice() {
  const [opened, setOpened] = useState(false);
  const [language, setLanguage] = useState("en-US");
  const [phase, setPhase] = useState<Phase>("idle");
  const [notice, setNotice] = useState("");
  const active = useRef<Recognition | null>(null);
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  const generation = useRef(0);
  const timer = useRef<number | undefined>(undefined);

  // Invalidate queued browser callbacks before abort(), including late results
  // after Escape, closing the panel or switching away from this conversation.
  const cancel = useCallback(() => {
    generation.current++;
    window.clearTimeout(timer.current);
    const previous = active.current;
    active.current = null;
    previous?.abort();
    if (utterance.current) {
      utterance.current = null;
      window.speechSynthesis.cancel();
    }
    setPhase("idle");
    setNotice("");
  }, []);

  useEffect(() => {
    const hide = () => {
      if (document.hidden) cancel();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel();
    };
    document.addEventListener("visibilitychange", hide);
    document.addEventListener("keydown", escape);
    window.addEventListener("pagehide", cancel);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("pagehide", cancel);
      cancel();
    };
  }, [cancel]);

  function finish(message: string) {
    cancel();
    setNotice(message);
  }

  function speak(content: string) {
    cancel();
    setOpened(true);
    const synth = window.speechSynthesis;
    const voices = synth?.getVoices().filter((v) => v.localService) ?? [];
    const voice =
      voices.find((v) => v.lang === language) ??
      voices.find((v) => v.lang.split(/[-_]/)[0] === language.split("-")[0]);
    if (!voice || !window.SpeechSynthesisUtterance) {
      finish(
        "No local voice found for this language. Install a system voice or choose another language, then select Read aloud.",
      );
      return;
    }
    const text = spokenText(content);
    if (!text) return;
    const turn = generation.current;
    const chunks = text.match(/.{1,180}(?:\s|$)|.{1,180}/gu) ?? [];
    function next() {
      if (turn !== generation.current) return;
      const chunk = chunks.shift();
      if (!chunk) {
        finish("");
        return;
      }
      const line = new SpeechSynthesisUtterance(chunk);
      line.voice = voice!;
      line.lang = voice!.lang;
      utterance.current = line;
      line.onend = next;
      line.onerror = () => {
        if (turn === generation.current)
          finish(
            "Playback stopped. Check your audio settings and try Read aloud again.",
          );
      };
      synth.speak(line);
    }
    setPhase("speaking");
    next();
  }

  async function listen(
    result: (text: string, reply: (answer: string) => void) => void,
    install = false,
  ) {
    cancel();
    const turn = generation.current;
    const Ctor = engine();
    if (!window.isSecureContext || !Ctor?.available) {
      finish(unsupported);
      return;
    }
    const options: Pack = { langs: [language], processLocally: true };
    try {
      const mic = new Ctor();
      if (!("processLocally" in mic)) {
        finish(unsupported);
        return;
      }
      mic.processLocally = true;
      if (!mic.processLocally) {
        finish(unsupported);
        return;
      }
      if (install && Ctor.install) {
        setPhase("installing");
        const ok = await Ctor.install(options);
        if (turn === generation.current)
          finish(
            ok
              ? "Language ready. Choose Talk or Dictate."
              : "Download failed. Check your connection and try again.",
          );
        return;
      }
      setPhase("checking");
      const status = await Ctor.available(options);
      if (turn !== generation.current) return;
      if (status !== "available") {
        if (
          (status === "downloadable" || status === "downloading") &&
          Ctor.install
        ) {
          setPhase("download");
          setNotice(
            "Download the browser’s speech pack once to use this language on your device.",
          );
        } else finish(unsupported);
        return;
      }
      mic.lang = language;
      mic.continuous = false;
      mic.interimResults = true;
      active.current = mic;
      mic.onerror = ({ error }) => {
        if (active.current !== mic) return;
        finish(
          error === "no-speech"
            ? noSpeech
            : error === "language-not-supported"
              ? unsupported
              : microphone,
        );
      };
      mic.onend = () => {
        if (active.current === mic) finish(noSpeech);
      };
      mic.onresult = ({ results }) => {
        if (active.current !== mic || document.hidden) return;
        const parts = Array.from(results);
        const text = parts
          .map((p) => p[0]?.transcript ?? "")
          .join(" ")
          .trim();
        if (!text || !parts.every((p) => p.isFinal)) {
          setNotice(text);
          return;
        }
        cancel();
        const replyTurn = generation.current;
        result(text, (answer) => {
          if (generation.current === replyTurn && !document.hidden)
            speak(answer);
        });
      };
      setPhase("listening");
      timer.current = window.setTimeout(
        () => finish("Listening timed out. Try a shorter question."),
        45000,
      );
      mic.start();
    } catch {
      if (generation.current === turn)
        finish(
          install
            ? "Language download failed. Check the browser settings and try again."
            : microphone,
        );
    }
  }

  const listening = phase === "listening" || phase === "checking";
  function toggle() {
    cancel();
    if (!opened) window.speechSynthesis?.getVoices();
    setOpened(!opened);
  }
  return {
    opened,
    phase,
    notice,
    language,
    listening,
    cancel,
    toggle,
    speak,
    listen,
    changeLanguage(value: string) {
      cancel();
      setLanguage(value);
    },
  };
}

export function VoicePanel({
  voice,
  busy,
  hasDraft,
  dictate,
  talk,
}: {
  voice: ReturnType<typeof useVoice>;
  busy: boolean;
  hasDraft: boolean;
  dictate(text: string): void;
  talk(text: string, reply: (answer: string) => void): void;
}) {
  const {
    phase,
    notice,
    language,
    listening,
    changeLanguage,
    cancel,
    toggle,
    listen,
  } = voice;
  if (!voice.opened) return null;
  const status = {
    checking: "Checking language…",
    installing: "Installing speech pack…",
    listening: "Listening…",
    speaking: "Reading aloud…",
    download: "",
    idle: "",
  }[phase];
  return (
    <section
      aria-label="Voice chat"
      className="mb-2 space-y-2 rounded-card border border-border bg-surface p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Speech language"
          className={cn(control, "!w-auto max-md:!h-control-lg")}
          value={language}
          onChange={(e) => changeLanguage(e.target.value)}
          disabled={listening || phase === "installing" || busy}
        >
          {Object.entries(languages).map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
        {listening || phase === "speaking" || phase === "installing" ? (
          <Button
            type="button"
            variant="secondary"
            onClick={cancel}
            className="max-md:!h-control-lg"
          >
            <Square aria-hidden />
            {phase === "speaking" ? "Stop reading" : "Cancel"}
          </Button>
        ) : phase === "download" ? (
          <Button type="button" onClick={() => listen(dictate, true)}>
            <Download aria-hidden />
            Download language
          </Button>
        ) : (
          <>
            <Button
              type="button"
              onClick={() => listen(talk)}
              disabled={busy || hasDraft}
              className="max-md:!h-control-lg"
            >
              <AudioLines aria-hidden />
              Talk
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => listen(dictate)}
              disabled={busy}
              className="max-md:!h-control-lg"
            >
              <Mic aria-hidden />
              Dictate
            </Button>
          </>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="ml-auto"
          aria-label="Close voice"
          onClick={toggle}
        >
          <X aria-hidden />
        </Button>
      </div>
      <p className="text-sm text-text-muted">
        {hasDraft
          ? "Dictate adds to your draft. Send or clear it before using Talk."
          : "Talk sends one spoken question and reads the reply aloud. Dictate lets you edit first."}{" "}
        Audio stays on this device. Sent text uses your Ask settings.
      </p>
      <p
        role="status"
        className="max-h-20 overflow-auto break-words text-sm font-medium empty:hidden"
      >
        {status}
        {status && notice ? " " : ""}
        {notice}
      </p>
    </section>
  );
}
