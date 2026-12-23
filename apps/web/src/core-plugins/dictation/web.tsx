import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { ComposerControls } from "../../client/lib/web-slots";
import { DictationControl } from "./web/DictationButton";

export const dictationWeb = defineWebPlugin({
  id: "dictation",
  give: [ComposerControls.give({ card: DictationControl })],
});
