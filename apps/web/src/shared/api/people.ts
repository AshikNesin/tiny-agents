import type { Jsonified } from "../json";
import { endpoint } from "./endpoint";

export interface PeopleMe {
  guest: boolean;
}

export interface GuestData {
  id: number;
  email: string;
  name: string | null;
  createdAt: Date;
  botIds: string[];
}

export type Guest = Jsonified<GuestData>;

interface GuestListData {
  guests: GuestData[];
}

export type GuestList = Jsonified<GuestListData>;

export interface GuestCreateBody {
  email: string;
  password: string;
  name?: string;
}

export interface GuestRemoved {
  removed: true;
}

export const peopleEndpoints = {
  me: endpoint<PeopleMe>()("get", "/people/me"),
  list: endpoint<GuestList>()("get", "/people"),
  add: endpoint<Guest, GuestCreateBody>()("post", "/people"),
  remove: endpoint<GuestRemoved>()("delete", "/people/:userId"),
};
