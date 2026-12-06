import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchSubtitleCues } from "../lib/subtitle-loader";
import { luckynimeProxyUrl } from "../lib/luckynime-api";

const VTT = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHalo dunia\n";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("subtitle loading", () => {
  it("retries an empty response and renders only validated cues", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, text: async () => "WEBVTT\n\n" })
      .mockResolvedValueOnce({ ok: true, text: async () => VTT });
    vi.stubGlobal("fetch", fetchMock);

    const pending = fetchSubtitleCues("https://cdn.example/sub.vtt", new AbortController().signal);
    await vi.advanceTimersByTimeAsync(600);
    await expect(pending).resolves.toMatchObject([{ text: "Halo dunia", startTime: 1 }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("recovers from a temporary proxy error without changing subtitle tracks", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, text: async () => VTT });
    vi.stubGlobal("fetch", fetchMock);

    const pending = fetchSubtitleCues("https://cdn.example/sub.vtt", new AbortController().signal);
    await vi.advanceTimersByTimeAsync(600);
    await expect(pending).resolves.toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not mistake an untranslated SRT for Indonesian auto subtitles", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: async () => "1\n00:00:01,000 --> 00:00:03,000\nEnglish line" });
    vi.stubGlobal("fetch", fetchMock);

    const pending = fetchSubtitleCues("https://cdn.example/en.vtt", new AbortController().signal, true);
    const assertion = expect(pending).rejects.toThrow("Subtitle Indonesia tidak tersedia");
    await vi.advanceTimersByTimeAsync(2200);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("cancels a stale request without retrying after an episode switch", async () => {
    const fetchMock = vi.fn((_url, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new Error("Aborted")), { once: true });
    }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const pending = fetchSubtitleCues("https://cdn.example/sub.vtt", controller.signal);
    controller.abort();
    await expect(pending).rejects.toThrow("Aborted");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not wrap the API's subtitle alias in a second proxy request", () => {
    const proxied = luckynimeProxyUrl("/api/v1/subtitle.vtt?url=https%3A%2F%2Fcdn.example%2Fsub.vtt&translate=id");
    expect(proxied).toContain("/api/v1/subtitle.vtt?");
    expect(proxied).not.toContain("/api/v1/proxy?");
  });
});
