import { Platform } from "react-native";

function resolveBaseUrl(): string {
  // Allow explicit override
  const override = process.env.EXPO_PUBLIC_API_URL;
  if (override && override.length > 0) return override.replace(/\/+$/, "");

  // On web inside the Replit preview iframe, the api-server is reachable at
  // the same origin under /api.
  if (Platform.OS === "web") return "/api";

  // For native runtimes, use the public Replit dev domain when available.
  const domain = process.env.EXPO_PUBLIC_DOMAIN;
  if (domain && domain.length > 0) return `https://${domain}/api`;

  // Last-ditch fallback for local development.
  return "http://localhost:8080/api";
}

const BASE_URL = resolveBaseUrl();

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type RequestOpts = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  token?: string | null;
  signal?: AbortSignal;
};

export async function apiFetch<T>(
  path: string,
  opts: RequestOpts = {},
): Promise<T> {
  const headers: Record<string, string> = {
    accept: "application/json",
  };
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.token) headers["authorization"] = `Bearer ${opts.token}`;

  const res = await fetch(`${BASE_URL}${path}`, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    signal: opts.signal,
  });

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      // ignore
    }
  }

  if (!res.ok) {
    const errCode =
      json && typeof json === "object" && "error" in json
        ? String((json as { error: unknown }).error)
        : undefined;
    throw new ApiError(
      res.status,
      errCode ?? `HTTP ${res.status}`,
      errCode,
    );
  }

  return json as T;
}

// ----- Endpoint helpers -----

export type InviteSummary = {
  sent: number;
  failed: number;
  configured: boolean;
};

export type AuthResponse = {
  token: string;
  householdId: string;
  memberId: string;
  inviteCode: string;
  version: number;
  invites?: InviteSummary;
};

export type ResendInviteResponse = {
  sentAt: string;
  version: number;
};

export type SignupMemberInput = {
  name: string;
  age: number;
  role: "co_admin" | "adult" | "teen" | "child";
  invitePreference: "now" | "later";
  email?: string;
};

export type SignupInput = {
  householdName: string;
  creatorName: string;
  inviteOthers: boolean;
  members: SignupMemberInput[];
};

export type HouseholdResponse = {
  id: string;
  code: string;
  data: unknown;
  version: number;
  updatedAt: string;
};

export type VersionResponse = {
  version: number;
  updatedAt: string;
};

export type PutHouseholdResponse = {
  version: number;
  updatedAt: string;
  // The server returns the post-merge document so the client can rebase
  // local state when another device's edits were merged in.
  data?: unknown;
};

export const api = {
  signup: (input: SignupInput) =>
    apiFetch<AuthResponse>("/household-auth/signup", {
      method: "POST",
      body: input,
    }),
  login: (input: { code: string; memberName: string }) =>
    apiFetch<AuthResponse>("/household-auth/login", {
      method: "POST",
      body: input,
    }),
  logout: (token: string) =>
    apiFetch<void>("/household-auth/logout", { method: "POST", token }),
  getHousehold: (id: string, token: string, signal?: AbortSignal) =>
    apiFetch<HouseholdResponse>(`/households/${id}`, { token, signal }),
  getVersion: (id: string, token: string, signal?: AbortSignal) =>
    apiFetch<VersionResponse>(`/households/${id}/version`, { token, signal }),
  waitForVersion: (
    id: string,
    token: string,
    since: number,
    waitSeconds: number,
    signal?: AbortSignal,
  ) =>
    apiFetch<VersionResponse>(
      `/households/${id}/version?since=${since}&wait=${waitSeconds}`,
      { token, signal },
    ),
  putHousehold: (
    id: string,
    token: string,
    data: unknown,
    base?: unknown,
  ) =>
    apiFetch<PutHouseholdResponse>(`/households/${id}`, {
      method: "PUT",
      token,
      body: base !== undefined ? { data, base } : { data },
    }),
  resendInvite: (
    householdId: string,
    memberId: string,
    token: string,
  ) =>
    apiFetch<ResendInviteResponse>(
      `/households/${householdId}/invites/${memberId}/resend`,
      { method: "POST", token },
    ),
};

export const apiBaseUrl = BASE_URL;
