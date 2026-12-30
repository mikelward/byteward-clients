import { FlightRecorderEvent } from "@bitwarden/logging";

import { buildBugReport } from "./bug-report";

describe("buildBugReport", () => {
  const details = {
    version: "2026.11.0",
    sdkVersion: "main (abc)",
    browser: "Firefox/140.0",
    server: "vault.example.com 2026.11.1",
  };
  const event: FlightRecorderEvent = {
    timestamp: 0,
    level: "INFO",
    target: "typescript",
    message: "Sync finished",
    fields: {},
    process: "browser-background",
  };

  it("describes what is running, then lists the log oldest first", () => {
    const report = buildBugReport(details, [
      event,
      { ...event, timestamp: 1000, message: "Locked", fields: { reason: "Timeout" } },
    ]);

    expect(report).toBe(
      [
        "Byteward extension 2026.11.0",
        "Bitwarden SDK: main (abc)",
        "Browser: Firefox/140.0",
        "Server: vault.example.com 2026.11.1",
        "",
        "=== Log ===",
        "1970-01-01T00:00:00.000Z INFO browser-background typescript: Sync finished",
        "1970-01-01T00:00:01.000Z INFO browser-background typescript: Locked reason=Timeout",
      ].join("\n"),
    );
  });

  it("masks secrets in messages and fields", () => {
    const report = buildBugReport(details, [
      { ...event, message: 'Failed {"password":"hunter2"}', fields: { token: "abc123" } },
    ]);

    expect(report).toContain('Failed {"password":"•••"} token=•••');
  });

  it("says what couldn't be read", () => {
    const report = buildBugReport(
      { version: undefined, sdkVersion: undefined, browser: "Firefox/140.0", server: "" },
      undefined,
    );

    expect(report).toContain("Byteward extension unknown");
    expect(report).toContain("Bitwarden SDK: unknown");
    expect(report).toContain("Server: unknown");
    expect(report).toContain("The log couldn't be read.");
  });

  it("keeps a line whose time isn't valid", () => {
    const report = buildBugReport(details, [{ ...event, timestamp: NaN }]);

    expect(report).toContain("unknown-time INFO browser-background typescript: Sync finished");
  });

  it("cuts the newest line short when it is too long by itself", () => {
    const report = buildBugReport(details, [
      event,
      { ...event, message: `Newest ${"x".repeat(600_000)}` },
    ]);

    expect(report).toContain("typescript: Newest xxx");
    expect(report.length).toBeLessThan(510_000);
  });

  it("drops the oldest lines of a very long log", () => {
    const events = Array.from({ length: 1000 }, (_, index) => ({
      ...event,
      message: `Line ${index} ${"x".repeat(1000)}`,
    }));

    const report = buildBugReport(details, events);

    expect(report).toContain("Line 999 ");
    expect(report).not.toContain("Line 0 ");
    expect(report.length).toBeLessThan(510_000);
  });
});
