import { FlightRecorderEvent } from "@bitwarden/logging";

import { maskSecrets } from "./mask-secrets";

/** Enough for a long session, and small enough to send in an email. */
const MAX_LOG_CHARS = 500_000;

const UNKNOWN = "unknown";

/** What is running. Whatever couldn't be read is `undefined`. */
export interface BugReportDetails {
  version: string | undefined;
  sdkVersion: string | undefined;
  /** The browser's user agent, which names its version and the operating system. */
  browser: string;
  server: string;
}

/**
 * Builds the text of a bug report: what is running, then the newest log lines. Values that are
 * clearly secret are masked. `events` is `undefined` when the log couldn't be read.
 */
export function buildBugReport(
  details: BugReportDetails,
  events: FlightRecorderEvent[] | undefined,
): string {
  const lines: string[] = [];
  let length = 0;
  for (const event of [...(events ?? [])].reverse()) {
    const line = formatEvent(event);
    length += line.length + 1;
    if (length > MAX_LOG_CHARS) {
      if (lines.length === 0) {
        lines.push(line.slice(0, MAX_LOG_CHARS));
      }
      break;
    }
    lines.push(line);
  }

  return maskSecrets(
    [
      `Byteward extension ${details.version ?? UNKNOWN}`,
      `Bitwarden SDK: ${details.sdkVersion ?? UNKNOWN}`,
      `Browser: ${details.browser}`,
      `Server: ${details.server || UNKNOWN}`,
      "",
      "=== Log ===",
      ...(events == null ? ["The log couldn't be read."] : lines.reverse()),
    ].join("\n"),
  );
}

/** A date throws when it formats a time that isn't valid. */
function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? "unknown-time" : date.toISOString();
}

function formatEvent(event: FlightRecorderEvent): string {
  const fields = Object.entries(event.fields ?? {}).map(([name, value]) => `${name}=${value}`);
  return [
    formatTime(event.timestamp),
    event.level,
    event.process,
    `${event.target}:`,
    event.message,
    ...fields,
  ]
    .filter((part) => part != null && part !== "")
    .join(" ");
}
