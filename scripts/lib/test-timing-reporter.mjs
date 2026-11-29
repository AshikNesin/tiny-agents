import { writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";

export default class TestTimingReporter {
  #tests = [];

  onTestCaseResult(testCase) {
    const diagnostic = testCase.diagnostic();
    if (!diagnostic || testCase.result().state !== "passed") return;
    this.#tests.push({
      file: path.relative(process.cwd(), testCase.module.moduleId).split(path.sep).join("/"),
      name: testCase.fullName,
      ms: Math.round(diagnostic.duration),
      timeoutMs: testCase.options.timeout ?? 0,
    });
  }

  onTestRunEnd() {
    const out = process.env.TEST_TIMING_FILE;
    if (out) writeFileSync(out, JSON.stringify(this.#tests));
  }
}
