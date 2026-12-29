const ZERO_CROSSINGS = 12;

export interface PcmResampler {
  push(pcm: Uint8Array): Buffer;
}

function greatestCommonDivisor(a: number, b: number): number {
  return b === 0 ? a : greatestCommonDivisor(b, a % b);
}

function sinc(x: number): number {
  return x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
}

function phaseKernels(up: number, down: number): { half: number; kernels: Float32Array[] } {
  const cutoff = Math.min(1, up / down);
  const half = Math.ceil(ZERO_CROSSINGS / cutoff);
  const kernels = Array.from({ length: up }, (_, phase) => {
    const kernel = new Float32Array(half * 2);
    let total = 0;
    for (let tap = 0; tap < kernel.length; tap++) {
      const distance = tap - (half - 1) - phase / up;
      const window = Math.max(0, 0.5 + 0.5 * Math.cos((Math.PI * distance) / half));
      kernel[tap] = sinc(distance * cutoff) * window;
      total += kernel[tap]!;
    }
    return kernel.map((weight) => weight / total);
  });
  return { half, kernels };
}

export function createPcmResampler(fromRate: number, toRate: number): PcmResampler {
  if (fromRate === toRate) return { push: (pcm) => Buffer.from(pcm) };
  const divisor = greatestCommonDivisor(fromRate, toRate);
  const up = toRate / divisor;
  const down = fromRate / divisor;
  const { half, kernels } = phaseKernels(up, down);
  let held = new Float32Array(half - 1);
  let index = 0;
  let phase = 0;

  return {
    push(pcm) {
      const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
      const count = pcm.byteLength >> 1;
      const samples = new Float32Array(held.length + count);
      samples.set(held);
      for (let i = 0; i < count; i++) samples[held.length + i] = view.getInt16(i * 2, true);

      const out: number[] = [];
      while (index + half * 2 <= samples.length) {
        const kernel = kernels[phase]!;
        let sum = 0;
        for (let tap = 0; tap < kernel.length; tap++) sum += samples[index + tap]! * kernel[tap]!;
        out.push(Math.max(-32_768, Math.min(32_767, Math.round(sum))));
        phase += down;
        index += Math.floor(phase / up);
        phase %= up;
      }
      const consumed = Math.min(index, samples.length);
      held = samples.slice(consumed);
      index -= consumed;

      const bytes = Buffer.alloc(out.length * 2);
      for (let i = 0; i < out.length; i++) bytes.writeInt16LE(out[i]!, i * 2);
      return bytes;
    },
  };
}
