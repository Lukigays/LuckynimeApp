import { describe, expect, it } from "vitest";
import {
  collectSubtitleTracks,
  detectSubtitleFormat,
  detectSubtitleFormatFromContent,
  findActiveCues,
  isActualSubtitleTrack,
  matchSubtitleTrack,
  normalizeSubtitleLang,
  parseSubtitle,
  selectPlaybackSubtitleTrack,
} from "../lib/subtitle-parser";

const VTT = `WEBVTT

00:00:01.000 --> 00:00:04.500
Hello <b>world</b> &amp; friends

00:05.200 --> 00:07.000 align:start position:0%
Second cue
`;

const SRT = `1
00:00:01,000 --> 00:00:03,000
First

2
00:00:04,000 --> 00:00:06,000
Second
`;

const ASS = `[Script Info]
Title: Test

[Events]
Format: Layer, Start, End, Style, Text
Dialogue: 0,0:00:01.00,0:00:03.00,Default,Hello\\NWorld
`;

describe("subtitle parser spine", () => {
  it("parses VTT cues with mm:ss timestamps and cleans markup", () => {
    const parsed = parseSubtitle(VTT, "vtt");
    expect(parsed.format).toBe("vtt");
    expect(parsed.cues).toHaveLength(2);
    expect(parsed.cues[0]?.text).toBe("Hello world & friends");
    expect(parsed.cues[0]?.startTime).toBeCloseTo(1, 3);
    expect(parsed.cues[1]?.startTime).toBeCloseTo(5.2, 3);
  });

  it("parses SRT comma timestamps and ASS dialogue lines", () => {
    const srt = parseSubtitle(SRT, "srt");
    expect(srt.cues).toHaveLength(2);
    expect(srt.cues[0]).toMatchObject({ startTime: 1, endTime: 3, text: "First" });
    const ass = parseSubtitle(ASS, "ass");
    expect(ass.cues).toHaveLength(1);
    expect(ass.cues[0]?.text).toBe("Hello\nWorld");
  });

  it("detects format from proxied URLs and content sniffing", () => {
    expect(
      detectSubtitleFormat("https://api.example.com/api/v1/proxy?url=https%3A%2F%2Fcdn.example%2Feng-2.vtt&x=1"),
    ).toBe("vtt");
    expect(detectSubtitleFormat("https://cdn.example/subs.srt")).toBe("srt");
    expect(detectSubtitleFormat("https://cdn.example/subs.ass")).toBe("ass");
    expect(detectSubtitleFormat("https://cdn.example/track")).toBeNull();
    expect(detectSubtitleFormatFromContent("WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi")).toBe("vtt");
    expect(detectSubtitleFormatFromContent(ASS)).toBe("ass");
  });

  it("normalizes language labels and matches the preferred track", () => {
    expect(normalizeSubtitleLang("english")).toBe("en");
    expect(normalizeSubtitleLang("en-US")).toBe("en");
    expect(normalizeSubtitleLang("Bahasa Indonesia")).toBe("id");
    expect(normalizeSubtitleLang("Sub Indo")).toBe("id");
    expect(normalizeSubtitleLang("Bahasa Melayu")).not.toBe("id");
    expect(normalizeSubtitleLang("")).toBe("");
    const tracks = [
      { url: "https://cdn.example/ja.vtt", lang: "ja", label: "Japanese" },
      { url: "https://cdn.example/en.vtt", lang: "en", label: "English" },
    ];
    expect(matchSubtitleTrack(tracks, "en")?.url).toBe("https://cdn.example/en.vtt");
    expect(matchSubtitleTrack(tracks, "english")?.url).toBe("https://cdn.example/en.vtt");
    // Indonesian requested but only English exists: must NOT fall back to English.
    const enOnly = [{ url: "https://cdn.example/en.vtt", lang: "en", label: "English" }];
    expect(matchSubtitleTrack(enOnly, "id")).toBeNull();
    expect(matchSubtitleTrack([{ url: "https://cdn.example/x.vtt", label: "Track 1" }], "id")).toBeNull();
    expect(matchSubtitleTrack([...enOnly, { url: "https://cdn.example/id.vtt", lang: "id" }], "id")?.url).toBe("https://cdn.example/id.vtt");
    expect(matchSubtitleTrack(tracks, null)?.url).toBe("https://cdn.example/ja.vtt");
    expect(matchSubtitleTrack([], "en")).toBeNull();
  });

  it("auto-translates an English VTT when Indonesian is unavailable without rendering English SRT", () => {
    const en = { url: "https://cdn.example/eng.vtt", lang: "en", label: "English" };
    const srt = { url: "https://cdn.example/eng.srt", lang: "en", label: "English SRT" };
    const id = { url: "https://cdn.example/indo.vtt", lang: "id", label: "Indonesia" };
    expect(matchSubtitleTrack([en], "id")).toBeNull();
    expect(selectPlaybackSubtitleTrack([srt, en], "id")).toBe(en);
    expect(selectPlaybackSubtitleTrack([srt], "id")).toBeNull();
    expect(selectPlaybackSubtitleTrack([en, id], "id")).toBe(id);
    expect(selectPlaybackSubtitleTrack([id, srt], "id", srt.url)).toBe(srt);
    const labeledId = { url: "https://cdn.example/id-labeled.vtt", label: "Bahasa Indonesia", lang: "und" };
    expect(matchSubtitleTrack([labeledId], "id")).toBe(labeledId);
  });

  it("keeps unlabeled VTT captions but excludes thumbnails and storyboards", () => {
    expect(isActualSubtitleTrack({ url: "https://cdn.example/episode.vtt" })).toBe(true);
    expect(isActualSubtitleTrack({ url: "https://cdn.example/thumbnails.vtt" })).toBe(false);
    expect(isActualSubtitleTrack({ url: "https://cdn.example/storyboard.vtt" })).toBe(false);
    const id = { url: "https://cdn.example/id.vtt", lang: "id" };
    expect(collectSubtitleTracks(
      [{ url: "https://cdn.example/thumbnails.vtt" }],
      [id],
      [id],
    )).toEqual([id]);
  });

  it("finds active cues at a playback position", () => {
    const parsed = parseSubtitle(VTT, "vtt");
    expect(findActiveCues(parsed.cues, 2).map((cue) => cue.text)).toEqual(["Hello world & friends"]);
    expect(findActiveCues(parsed.cues, 10)).toEqual([]);
  });
});
