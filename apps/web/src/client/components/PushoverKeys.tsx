import { useQueryClient } from "@tanstack/react-query";
import { OptionFields } from "./OptionFields";

export function PushoverKeys() {
  const queryClient = useQueryClient();
  return (
    <OptionFields
      feature="notifications"
      onSaved={() => void queryClient.invalidateQueries({ queryKey: ["notifications"] })}
    />
  );
}
