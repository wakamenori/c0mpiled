import type { AppType } from "@c0mpiled/api/app";
import { hc } from "hono/client";

const API_BASE_URL =
  (import.meta.env["VITE_API_BASE_URL"] as string | undefined) ?? "http://127.0.0.1:8787";

/**
 * End-to-end type-safe Hono RPC client (Layer B boundary).
 * UI components in `apps/web/src/ui/` must call the backend through this client.
 */
export const apiClient = hc<AppType>(API_BASE_URL);
