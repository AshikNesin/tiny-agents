declare module "sherpa-onnx-node" {
  interface OfflineTts {
    generateAsync(request: {
      text: string;
      enableExternalBuffer: boolean;
      generationConfig: {
        sid: number;
        speed: number;
        numSteps: number;
        extra: Record<string, string | number>;
      };
    }): Promise<{ samples: Float32Array; sampleRate: number }>;
  }
  const sherpa: {
    OfflineTts: {
      createAsync(config: {
        model: { supertonic: Record<string, string>; numThreads: number; provider: "cpu" };
        maxNumSentences: number;
      }): Promise<OfflineTts>;
    };
  };
  export default sherpa;
}
