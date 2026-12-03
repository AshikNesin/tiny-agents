import { useQueryClient } from "@tanstack/react-query";
import type { OptionKey, OptionsData } from "../../shared/api/options";
import { optionsApi } from "../lib/options-api";
import { useResource } from "./resource";

const OPTIONS_KEY = ["options"] as const;

export const useOptions = () =>
  useResource(OPTIONS_KEY, () => optionsApi.list(), "Failed to load settings");

export function useSaveOption() {
  const client = useQueryClient();
  return async (key: OptionKey, value: string) => {
    const saved = await optionsApi.save({ params: { key }, body: { value } });
    client.setQueryData<OptionsData>(OPTIONS_KEY, saved);
  };
}
