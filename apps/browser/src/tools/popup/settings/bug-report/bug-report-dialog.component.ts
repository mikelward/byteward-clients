import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from "@angular/core";
import { defer, firstValueFrom, ObservableInput, timeout } from "rxjs";

import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { FileDownloadService } from "@bitwarden/common/platform/abstractions/file-download/file-download.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import {
  ButtonModule,
  CenterPositionStrategy,
  DialogModule,
  DialogRef,
  DialogService,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { FlightRecorderService } from "@bitwarden/logging-angular";
import { I18nPipe } from "@bitwarden/ui-common";

import { buildBugReport } from "./bug-report";

/** How long to wait for one part of the report before leaving it out. */
const READ_TIMEOUT_MS = 5000;

/**
 * Shows a bug report, and lets the user save or copy it to send it themselves. Nothing is sent
 * from here.
 */
@Component({
  templateUrl: "bug-report-dialog.component.html",
  imports: [ButtonModule, DialogModule, I18nPipe, TypographyModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BugReportDialogComponent implements OnInit {
  private readonly configService = inject(ConfigService);
  private readonly dialogRef = inject(DialogRef);
  private readonly environmentService = inject(EnvironmentService);
  private readonly fileDownloadService = inject(FileDownloadService);
  private readonly flightRecorder = inject(FlightRecorderService);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly sdkService = inject(SdkService);
  private readonly toastService = inject(ToastService);

  protected readonly report = signal<string | undefined>(undefined);

  async ngOnInit() {
    const [version, sdkVersion, environment, serverConfig, events] = await Promise.all([
      this.readOrUndefined("version", () => this.platformUtilsService.getApplicationVersion()),
      this.readOrUndefined("SDK version", () => this.sdkService.version$),
      this.readOrUndefined("environment", () => this.environmentService.environment$),
      this.readOrUndefined("server config", () => this.configService.serverConfig$),
      this.readOrUndefined("log", () => this.flightRecorder.read()),
    ]);
    const details = {
      version,
      sdkVersion,
      browser: navigator.userAgent,
      server: [environment?.getHostname(), serverConfig?.server?.name, serverConfig?.version]
        .filter((part) => part)
        .join(" "),
    };
    this.report.set(buildBugReport(details, events));
  }

  /**
   * Reads one part of the report. A bug report is most needed when something is broken, so a part
   * that fails or never answers is left out instead of holding up the rest.
   */
  private async readOrUndefined<T>(
    name: string,
    read: () => ObservableInput<T>,
  ): Promise<T | undefined> {
    try {
      return await firstValueFrom(defer(read).pipe(timeout({ first: READ_TIMEOUT_MS })));
    } catch (e) {
      this.logService.error(`[BugReport] Couldn't read the ${name}`, e);
      return undefined;
    }
  }

  protected async download() {
    const date = new Date().toISOString().slice(0, 10);
    this.fileDownloadService.download({
      fileName: `Byteward-bug-report-${date}.txt`,
      blobData: this.report() ?? "",
      blobOptions: { type: "text/plain" },
    });
    await this.dialogRef.close();
  }

  protected async copy() {
    this.platformUtilsService.copyToClipboard(this.report() ?? "");
    this.toastService.showToast({
      message: this.i18nService.t("copySuccessful"),
      variant: "success",
    });
    await this.dialogRef.close();
  }

  static open(dialogService: DialogService) {
    return dialogService.open(BugReportDialogComponent, {
      positionStrategy: new CenterPositionStrategy(),
    });
  }
}
