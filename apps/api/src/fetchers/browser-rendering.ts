import { z } from "zod";

type BrowserSnapshotFormat = "content" | "markdown" | "links";

type BrowserBlockedResourceType = "image" | "media" | "font";

/**
 * Self-contained subset of Cloudflare Browser Rendering's `snapshot` options.
 * Structurally compatible with `BrowserRunSnapshotOptions` without leaking
 * `@cloudflare/workers-types` globals into `apps/web` via Hono RPC `AppType`.
 */
export interface BrowserSnapshotOptions {
  readonly url: string;
  readonly formats: BrowserSnapshotFormat[];
  readonly gotoOptions?: {
    readonly timeout?: number;
    readonly waitUntil?: "load" | "domcontentloaded" | "networkidle0" | "networkidle2";
  };
  readonly waitForTimeout?: number;
  readonly setExtraHTTPHeaders?: Record<string, string>;
  readonly rejectResourceTypes?: BrowserBlockedResourceType[];
}

/**
 * Minimal subset of Cloudflare's `BrowserRun` binding used by our scraper.
 * Matches `env.BROWSER` directly while staying trivially injectable in tests.
 */
export interface BrowserRunLike {
  quickAction(action: "snapshot", options: BrowserSnapshotOptions): Promise<Response>;
}

const firecrawlFormatSchema = z.enum(["markdown", "html", "links"]);
type FirecrawlFormat = z.infer<typeof firecrawlFormatSchema>;

export const firecrawlScrapeRequestSchema = z.object({
  url: z.url(),
  formats: z.array(firecrawlFormatSchema).min(1).default(["markdown"]),
  headers: z.record(z.string(), z.string()).optional(),
  timeout: z.number().int().min(1_000).max(60_000).optional(),
  waitFor: z.number().int().min(0).max(15_000).optional(),
  blockHeavyAssets: z.boolean().default(true),
});

export type FirecrawlScrapeRequest = z.infer<typeof firecrawlScrapeRequestSchema>;

interface FirecrawlScrapeData {
  readonly markdown?: string;
  readonly html?: string;
  readonly links?: readonly string[];
  readonly metadata: {
    readonly title?: string;
    readonly sourceURL: string;
    readonly finalURL?: string;
    readonly statusCode: number;
  };
}

export interface FirecrawlScrapeSuccess {
  readonly success: true;
  readonly data: FirecrawlScrapeData;
}

const PRIVATE_IPV4_RE = /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[0-1])\.)/;
const PRIVATE_IPV6_RE =
  /^(::1|fc[0-9a-f]{2}:|fd[0-9a-f]{2}:|fe[89ab][0-9a-f]:|::ffff:(127\.|10\.|192\.168\.|169\.254\.|7f|0a|c0a8|a9fe))/;

/**
 * Basic SSRF guard: only allow public http(s) targets.
 */
function validatePublicScrapeUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ScrapeValidationError("Invalid URL");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ScrapeValidationError("Only http:// and https:// URLs are allowed");
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    PRIVATE_IPV4_RE.test(host) ||
    PRIVATE_IPV6_RE.test(host)
  ) {
    throw new ScrapeValidationError("Private or loopback hosts are not allowed");
  }

  return parsed;
}

export class ScrapeValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScrapeValidationError";
  }
}

export class BrowserRenderingUpstreamError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "BrowserRenderingUpstreamError";
    this.status = status;
  }
}

function mapFormatsToSnapshot(
  formats: readonly FirecrawlFormat[],
): Array<"content" | "markdown" | "links"> {
  const mapped = new Set<"content" | "markdown" | "links">();
  for (const fmt of formats) {
    if (fmt === "html") {
      mapped.add("content");
    } else if (fmt === "markdown") {
      mapped.add("markdown");
    } else if (fmt === "links") {
      mapped.add("links");
    }
  }
  return [...mapped];
}

interface SnapshotPayloadSuccess {
  readonly success: true;
  readonly result: {
    readonly content?: string;
    readonly markdown?: string;
    readonly links?: string[];
  };
  readonly meta?: {
    readonly status?: number;
    readonly title?: string;
    readonly finalUrl?: string;
  };
}

interface SnapshotPayloadError {
  readonly success: false;
  readonly errors?: ReadonlyArray<{ readonly message?: string }>;
}

type SnapshotPayload = SnapshotPayloadSuccess | SnapshotPayloadError;

/**
 * Execute a single Cloudflare Browser Rendering `snapshot` quick action and
 * return a Firecrawl `/v1/scrape`-compatible response payload.
 */
export async function scrapeWithBrowserRendering(
  browser: BrowserRunLike,
  rawInput: FirecrawlScrapeRequest,
): Promise<FirecrawlScrapeSuccess> {
  const url = validatePublicScrapeUrl(rawInput.url);
  const formats = mapFormatsToSnapshot(rawInput.formats);

  const options: BrowserSnapshotOptions = {
    url: url.toString(),
    formats,
    gotoOptions: {
      timeout: rawInput.timeout ?? 30_000,
      waitUntil: "networkidle2",
    },
    ...(rawInput.waitFor !== undefined ? { waitForTimeout: rawInput.waitFor } : {}),
    ...(rawInput.headers ? { setExtraHTTPHeaders: rawInput.headers } : {}),
    ...(rawInput.blockHeavyAssets
      ? { rejectResourceTypes: ["image", "media", "font"] as BrowserBlockedResourceType[] }
      : {}),
  };

  const response = await browser.quickAction("snapshot", options);
  const payload = (await response.json()) as SnapshotPayload;

  if (!response.ok || !payload.success) {
    const errorMsg =
      !payload.success && payload.errors?.length
        ? payload.errors.map((e) => e.message ?? "Unknown browser error").join("; ")
        : `Browser Rendering failed with HTTP ${response.status}`;
    throw new BrowserRenderingUpstreamError(errorMsg, response.status || 502);
  }

  return {
    success: true,
    data: {
      ...(payload.result.markdown !== undefined ? { markdown: payload.result.markdown } : {}),
      ...(payload.result.content !== undefined ? { html: payload.result.content } : {}),
      ...(payload.result.links !== undefined ? { links: payload.result.links } : {}),
      metadata: {
        ...(payload.meta?.title ? { title: payload.meta.title } : {}),
        sourceURL: url.toString(),
        ...(payload.meta?.finalUrl ? { finalURL: payload.meta.finalUrl } : {}),
        statusCode: payload.meta?.status ?? 200,
      },
    },
  };
}
