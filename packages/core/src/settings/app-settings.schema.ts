import { z } from "zod";
import { defineContract, empty, json } from "../contract";

export const upsertAppSettingSchema = z.object({
  value: z.custom<z.JSONType>(),
  metadata: z
    .object({
      description: z.string().optional(),
    })
    .optional(),
});

export type UpsertAppSettingDTO = Omit<z.infer<typeof upsertAppSettingSchema>, "value"> & {
  value: unknown;
};

export const createAppSettingSchema = upsertAppSettingSchema.extend({
  key: z.string().trim().min(1, "Key is required"),
});

export type CreateAppSettingDTO = UpsertAppSettingDTO & { key: string };

const appSettingMetadataSchema = z.object({
  description: z.string().optional(),
  updatedAt: z.string(),
});

export type AppSettingMetadata = z.infer<typeof appSettingMetadataSchema>;

export const appSettingSchema = z.object({
  key: z.string(),
  value: z.unknown().default(undefined),
  metadata: appSettingMetadataSchema.optional(),
});

export interface AppSetting<T = unknown> extends Omit<z.infer<typeof appSettingSchema>, "value"> {
  value: T;
}

export const appSettingsContract = defineContract("/settings", {
  list: { route: "GET /", returns: json(z.array(appSettingSchema)) },
  create: { route: "POST /", body: createAppSettingSchema, returns: json(appSettingSchema, 201) },
  get: { route: "GET /:key", returns: json(appSettingSchema) },
  upsert: { route: "PUT /:key", body: upsertAppSettingSchema, returns: json(appSettingSchema) },
  remove: { route: "DELETE /:key", returns: empty },
});
