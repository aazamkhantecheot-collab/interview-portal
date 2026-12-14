/**
 * Speech-to-text with Deepgram (handles English, Hindi and mixed Hinglish).
 * Returns the transcript plus simple voice measurements used for the
 * "Confidence" grade: speaking speed, filler words and long pauses.
 */
export type VoiceMetrics = {
  durationSec: number;
  words: number;
  wordsPerMinute: number;
  fillerWords: number;
  fillerList: string[];
  longPauses: number; // gaps over 2 seconds between words
  longestPauseSec: number;
  secondsBeforeFirstWord: number;
};

export type Word = { word: string; start: number; end: number; punctuated_word?: string };
export type Transcript = { text: string; metrics: VoiceMetrics; words: Word[] };

export function transcriberConfigured() {
  return Boolean(process.env.DEEPGRAM_API_KEY);
}

const FILLERS = new Set(["um", "umm", "uh", "uhh", "uhm", "hmm", "er", "erm", "ah", "matlab", "basically"]);

type DGWord = Word;

export async function transcribe(data: Buffer, mime: string): Promise<Transcript> {
  const params = new URLSearchParams({
    model: process.env.DEEPGRAM_MODEL || "nova-3",
    language: process.env.DEEPGRAM_LANGUAGE || "multi",
    smart_format: "true",
    punctuate: "true",
    filler_words: "true",
  });
  const res = await fetch(`https://api.deepgram.com/v1/listen?${params}`, {
    method: "POST",
    headers: { Authorization: `Token ${process.env.DEEPGRAM_API_KEY}`, "Content-Type": mime || "video/webm" },
    body: new Uint8Array(data),
  });
  if (!res.ok) throw new Error(`Transcription failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const json = await res.json();
  const alt = json?.results?.channels?.[0]?.alternatives?.[0];
  const words: DGWord[] = alt?.words ?? [];
  const text: string = alt?.transcript ?? "";
  const durationSec: number = json?.metadata?.duration ?? (words.length ? words[words.length - 1].end : 0);
  return { text, metrics: measure(words, durationSec), words };
}

/**
 * The part of a longer recording between `from` and `to` seconds (one video question inside the
 * continuous test recording), with its own text and voice measurements.
 */
export function segment(words: Word[], from: number, to: number): Transcript {
  const inside = words.filter((w) => w.start >= from - 0.3 && w.start < to + 0.5);
  const shifted = inside.map((w) => ({ ...w, start: Math.max(0, w.start - from), end: Math.max(0, w.end - from) }));
  const text = inside.map((w) => w.punctuated_word ?? w.word).join(" ");
  return { text, metrics: measure(shifted, Math.max(0, to - from)), words: inside };
}

function measure(words: DGWord[], durationSec: number): VoiceMetrics {
  const fillerList: string[] = [];
  let longPauses = 0;
  let longestPauseSec = 0;
  words.forEach((w, i) => {
    const bare = w.word.toLowerCase().replace(/[^\p{L}]/gu, "");
    if (FILLERS.has(bare)) fillerList.push(bare);
    if (i > 0) {
      const gap = w.start - words[i - 1].end;
      if (gap > 2) longPauses++;
      longestPauseSec = Math.max(longestPauseSec, gap);
    }
  });
  const speakingMin = words.length ? Math.max((words[words.length - 1].end - words[0].start) / 60, 1 / 60) : 0;
  return {
    durationSec: round(durationSec),
    words: words.length,
    wordsPerMinute: speakingMin ? Math.round(words.length / speakingMin) : 0,
    fillerWords: fillerList.length,
    fillerList,
    longPauses,
    longestPauseSec: round(longestPauseSec),
    secondsBeforeFirstWord: round(words[0]?.start ?? durationSec),
  };
}

const round = (n: number) => Math.round(n * 10) / 10;
