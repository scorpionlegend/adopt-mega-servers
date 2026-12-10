export type Role = "ADMIN" | "HOST" | "USER";

export type ChanKind = "TEXT" | "ANNOUNCEMENT" | "FORUM";

export type ThreadKind = "channel" | "dm";

export type ServerStatus = "ONLINE" | "OFFLINE" | string;

export interface ServerHost {
  name?: string | null;
  id?: string | null;
}

export interface Server {
  id: string;
  serverNumber: number;
  robloxLink?: string | null;
  description?: string | null;
  status: ServerStatus;
  host?: ServerHost | null;
  badges?: string[];
}

export interface ServersPayload {
  servers?: Server[];
  fetchedAt?: string;
}

export interface Message {
  id: string;
  author: string;
  userId?: string;
  avatarVersion?: string | null;
  role?: Role;
  announcement?: boolean;
  command?: string;
  mine: boolean;
  text: string;
  title?: string;
  tags?: string[];
  replies?: number;
  ts: number;
}

export interface Thread {
  id: string;
  remoteId?: string;
  userId?: string;
  avatarVersion?: string | null;
  kind: ThreadKind;
  chanKind?: ChanKind;
  categoryId?: string;
  name: string;
  sub: string;
  role?: Role;
  unread: number;
  messages: Message[];
}

export interface Category {
  id: string;
  name: string;
}

export interface Auth {
  token: string;
  email: string;
}

export interface Account {
  id: string;
  name: string;
  email: string;
  role: Role;
  avatarVersion?: string | null;
}

export const SERVER_BADGES = [
  { id: "24/7", label: "24/7", description: "A server available around the clock." },
  { id: "XMAS", label: "Xmas", description: "A Christmas-themed server." },
  { id: "HALLOWEEN", label: "Halloween", description: "A Halloween-themed server." },
] as const;

export type ServerBadge = (typeof SERVER_BADGES)[number]["id"];

export interface Prefs {
  open: boolean;
  close: boolean;
  refresh: boolean;
  dm: boolean;
}

export type PrefKey = keyof Prefs;

export interface PostReply {
  id: string;
  author: string;
  text: string;
  ts: number;
}

export interface PostDetail {
  id: string;
  title: string;
  body: string;
  tags: string[];
  author: string;
  ts: number;
  replies: PostReply[];
}
