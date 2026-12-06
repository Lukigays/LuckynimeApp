import { detectSubtitleFormat, detectSubtitleFormatFromContent, parseSubtitle, type SubtitleCue } from "./subtitle-parser";

function waitForRetry(delayMs: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error("Subtitle request cancelled.")); return; }
    const onAbort = () => { clearTimeout(timer); reject(new Error("Subtitle request cancelled.")); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", onAbort); resolve(); }, delayMs);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function fetchSubtitleCues(url: string, signal: AbortSignal, translatedVttExpected = false): Promise<SubtitleCue[]> {
  let lastError: unknown;
  for (const delayMs of [0, 600, 1600]) {
    if (delayMs) await waitForRetry(delayMs, signal);
    if (signal.aborted) throw new Error("Subtitle request cancelled.");

    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) controller.abort();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await fetch(url, {
        headers: { Accept: "text/vtt, text/plain, */*" },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Subtitle HTTP ${response.status}`);
      const text = await response.text();
      if (!text.trim()) throw new Error("Subtitle kosong.");
      if (translatedVttExpected && !/^WEBVTT\b/i.test(text.trimStart().replace(/^\uFEFF/, ""))) {
        throw new Error("Subtitle Indonesia tidak tersedia untuk track ini.");
      }

      const contentFormat = detectSubtitleFormatFromContent(text);
      let cues = parseSubtitle(text, contentFormat).cues;
      const urlFormat = detectSubtitleFormat(url);
      if (!cues.length && urlFormat && urlFormat !== contentFormat) {
        cues = parseSubtitle(text, urlFormat).cues;
      }
      if (!cues.length) throw new Error("Subtitle tidak memuat teks.");
      return cues;
    } catch (cause) {
      if (signal.aborted) throw cause;
      lastError = cause;
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", onAbort);
    }
  }
  throw lastError ?? new Error("Subtitle gagal dimuat.");
}
