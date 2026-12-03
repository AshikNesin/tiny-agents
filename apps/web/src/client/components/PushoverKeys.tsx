import { useQueryClient } from "@tanstack/react-query";
import { OptionFields } from "./OptionFields";

export function PushoverKeys() {
  const queryClient = useQueryClient();
  return (
    <OptionFields
      keys={["pushoverApiToken", "pushoverUserKey"]}
      onSaved={() => void queryClient.invalidateQueries({ queryKey: ["notifications"] })}
    />
  );
}
