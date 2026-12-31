import { parseJson } from "@tiny-agents/std";
import {
  speechEventsSchema,
  speechWordsSchema,
  type SpeechEvent,
  type SpeechWord,
} from "./tinyasr.text";

interface TinyAsrExports {
  readonly memory: WebAssembly.Memory;
  tinyasr_alloc(length: number): number;
  tinyasr_dealloc(pointer: number, length: number): void;
  tinyasr_clock(): number;
  tinyasr_load(
    asr: number,
    asrLength: number,
    vad: number,
    vadLength: number,
    err: number,
    errLength: number,
  ): number;
  tinyasr_lang_count(models: number): number;
  tinyasr_lang(models: number, index: number): number;
  tinyasr_session_new(
    models: number,
    lang: number,
    clock: number,
    beam: number,
    lowCpu: number,
    err: number,
    errLength: number,
  ): number;
  tinyasr_session_push(session: number, pcm: number, samples: number): number;
  tinyasr_session_finish(session: number): number;
  tinyasr_session_free(session: number): void;
  tinyasr_file_new(
    models: number,
    lang: number,
    beam: number,
    err: number,
    errLength: number,
  ): number;
  tinyasr_file_push(file: number, pcm: number, samples: number): void;
  tinyasr_file_finish(file: number): void;
  tinyasr_file_next(file: number): number;
  tinyasr_file_free(file: number): void;
}

const ERROR_BYTES = 512;
const FILE_CHUNK_SAMPLES = 80_000;
const BEAM = 0;

export class TinyAsr {
  readonly #x: TinyAsrExports;

  constructor(wasm: Uint8Array<ArrayBuffer>) {
    const instance = new WebAssembly.Instance(new WebAssembly.Module(wasm), {
      env: { now: () => performance.now() / 1000 },
    });
    this.#x = instance.exports as unknown as TinyAsrExports;
  }

  load(asr: Uint8Array, vad: Uint8Array): number {
    const x = this.#x;
    return this.#withBytes(asr, (asrAt) =>
      this.#withBytes(vad, (vadAt) =>
        this.#withError((err) =>
          x.tinyasr_load(asrAt, asr.length, vadAt, vad.length, err, ERROR_BYTES),
        ),
      ),
    );
  }

  languages(models: number): string[] {
    const count = this.#x.tinyasr_lang_count(models);
    return Array.from({ length: count }, (_, index) =>
      this.#text(this.#x.tinyasr_lang(models, index)),
    );
  }

  openSession(models: number, language: string): number {
    const x = this.#x;
    return this.#withText(language, (lang) =>
      this.#withError((err) =>
        x.tinyasr_session_new(models, lang, x.tinyasr_clock(), BEAM, 0, err, ERROR_BYTES),
      ),
    );
  }

  push(session: number, pcm: Float32Array): SpeechEvent[] {
    return this.#events(
      this.#withPcm(pcm, (at) => this.#x.tinyasr_session_push(session, at, pcm.length)),
    );
  }

  finish(session: number): SpeechEvent[] {
    try {
      return this.#events(this.#x.tinyasr_session_finish(session));
    } finally {
      this.#x.tinyasr_session_free(session);
    }
  }

  freeSession(session: number): void {
    this.#x.tinyasr_session_free(session);
  }

  transcribe(models: number, language: string, pcm: Float32Array): SpeechWord[] {
    const x = this.#x;
    const file = this.#withText(language, (lang) =>
      this.#withError((err) => x.tinyasr_file_new(models, lang, BEAM, err, ERROR_BYTES)),
    );
    const words: SpeechWord[] = [];
    const drain = () => {
      for (let piece = x.tinyasr_file_next(file); piece; piece = x.tinyasr_file_next(file)) {
        words.push(...parseJson("TinyASR words", this.#text(piece), speechWordsSchema));
      }
    };
    try {
      for (let at = 0; at < pcm.length; at += FILE_CHUNK_SAMPLES) {
        const chunk = pcm.subarray(at, at + FILE_CHUNK_SAMPLES);
        this.#withPcm(chunk, (pointer) => x.tinyasr_file_push(file, pointer, chunk.length));
        drain();
      }
      x.tinyasr_file_finish(file);
      drain();
      return words;
    } finally {
      x.tinyasr_file_free(file);
    }
  }

  #events(pointer: number): SpeechEvent[] {
    return pointer ? parseJson("TinyASR events", this.#text(pointer), speechEventsSchema) : [];
  }

  #text(pointer: number): string {
    const bytes = new Uint8Array(this.#x.memory.buffer);
    const end = bytes.indexOf(0, pointer);
    return new TextDecoder().decode(bytes.subarray(pointer, end));
  }

  #withBytes<T>(bytes: Uint8Array, use: (pointer: number) => T): T {
    const pointer = this.#x.tinyasr_alloc(bytes.length);
    try {
      new Uint8Array(this.#x.memory.buffer).set(bytes, pointer);
      return use(pointer);
    } finally {
      this.#x.tinyasr_dealloc(pointer, bytes.length);
    }
  }

  #withText<T>(text: string, use: (pointer: number) => T): T {
    return this.#withBytes(new TextEncoder().encode(`${text}\0`), use);
  }

  #withPcm<T>(pcm: Float32Array, use: (pointer: number) => T): T {
    return this.#withBytes(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), use);
  }

  #withError(make: (err: number) => number): number {
    const x = this.#x;
    const err = x.tinyasr_alloc(ERROR_BYTES);
    try {
      new Uint8Array(x.memory.buffer)[err] = 0;
      const handle = make(err);
      if (!handle) throw new Error(this.#text(err) || "The speech model could not start");
      return handle;
    } finally {
      x.tinyasr_dealloc(err, ERROR_BYTES);
    }
  }
}
