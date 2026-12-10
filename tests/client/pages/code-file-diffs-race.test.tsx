import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import { useFileDiffs } from "@/pages/code/use-file-diffs";
import type { WorkspaceFile } from "@/pages/code/workspace-file";
import type { ReviewFileDiff } from "../../../apps/web/src/shared/api/code";

const ONE = "5626abf0f72e58d7a153368ba57db4c673c0e171";
const TWO = "814f4a422927b82f5f8a43f8fab6d3839e3983f2";

const file = (hash: string, additions: number): WorkspaceFile => ({
  path: "NOTES.md",
  status: "added",
  additions,
  deletions: 0,
  isGenerated: false,
  hash,
});

describe("useFileDiffs", () => {
  it("never files a read under a list hash its content does not match", async () => {
    let onDisk = { content: "one\n", hash: ONE };
    const read = async (path: string): Promise<ReviewFileDiff> => ({
      path,
      oldContent: "",
      newContent: onDisk.content,
      hash: onDisk.hash,
    });
    const { result, rerender } = renderHook(
      ({ files }) => useFileDiffs("thread", files, () => false, read),
      { initialProps: { files: [file(TWO, 2)] } },
    );
    await waitFor(() => expect(result.current.get("NOTES.md")?.newContent).toBe("one\n"));

    rerender({ files: [file(ONE, 1)] });
    await waitFor(() => expect(result.current.get("NOTES.md")?.newContent).toBe("one\n"));

    onDisk = { content: "one\ntwo\n", hash: TWO };
    rerender({ files: [file(TWO, 2)] });
    await waitFor(() => expect(result.current.get("NOTES.md")?.newContent).toBe("one\ntwo\n"));
  });
});
