import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { of, throwError } from "rxjs";

import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { FileDownloadService } from "@bitwarden/common/platform/abstractions/file-download/file-download.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { DialogRef, ToastService } from "@bitwarden/components";
import { FlightRecorderService } from "@bitwarden/logging-angular";

import { BugReportDialogComponent } from "./bug-report-dialog.component";

describe("BugReportDialogComponent", () => {
  const dialogRef = mock<DialogRef>();
  const fileDownloadService = mock<FileDownloadService>();
  const flightRecorder = mock<FlightRecorderService>();
  const logService = mock<LogService>();
  const sdkService = { version$: of("main (abc)") };
  const platformUtilsService = mock<PlatformUtilsService>();
  const environment = { getHostname: () => "vault.example.com" };
  let fixture: ComponentFixture<BugReportDialogComponent>;

  beforeEach(async () => {
    jest.clearAllMocks();
    sdkService.version$ = of("main (abc)");
    platformUtilsService.getApplicationVersion.mockResolvedValue("2026.11.0");
    flightRecorder.read.mockResolvedValue([
      {
        timestamp: 0,
        level: "ERROR",
        target: "typescript",
        message: "Sync failed token=abc123",
        fields: {},
      },
    ]);

    await TestBed.configureTestingModule({
      imports: [BugReportDialogComponent],
      providers: [
        { provide: ConfigService, useValue: { serverConfig$: of({ version: "2026.11.1" }) } },
        { provide: DialogRef, useValue: dialogRef },
        { provide: EnvironmentService, useValue: { environment$: of(environment) } },
        { provide: FileDownloadService, useValue: fileDownloadService },
        { provide: FlightRecorderService, useValue: flightRecorder },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: LogService, useValue: logService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: SdkService, useValue: sdkService },
        { provide: ToastService, useValue: mock<ToastService>() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(BugReportDialogComponent);
    await fixture.componentInstance.ngOnInit();
    fixture.detectChanges();
  });

  const shownReport = () => fixture.debugElement.query(By.css("pre")).nativeElement.textContent;

  const click = async (label: string) => {
    const buttons = fixture.debugElement.queryAll(By.css("button"));
    buttons.find((b) => b.nativeElement.textContent.trim() === label)!.nativeElement.click();
    await fixture.whenStable();
  };

  it("shows the report, with secrets masked", () => {
    expect(shownReport()).toContain("Server: vault.example.com 2026.11.1");
    expect(shownReport()).toContain("Sync failed token=•••");
  });

  it("shows the rest of the report when some of it can't be read", async () => {
    sdkService.version$ = throwError(() => new Error("SDK failed to load"));
    flightRecorder.read.mockRejectedValue(new Error("No answer"));

    await fixture.componentInstance.ngOnInit();
    fixture.detectChanges();

    expect(shownReport()).toContain("Byteward extension 2026.11.0");
    expect(shownReport()).toContain("Bitwarden SDK: unknown");
    expect(shownReport()).toContain("The log couldn't be read.");
    expect(logService.error).toHaveBeenCalledTimes(2);
  });

  it("downloads the report that is shown", async () => {
    await click("download");

    expect(fileDownloadService.download).toHaveBeenCalledWith(
      expect.objectContaining({
        fileName: expect.stringMatching(/^Byteward-bug-report-\d{4}-\d\d-\d\d\.txt$/),
        blobData: shownReport(),
      }),
    );
    expect(dialogRef.close).toHaveBeenCalled();
  });

  it("copies the report that is shown", async () => {
    await click("copy");

    expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith(shownReport());
    expect(dialogRef.close).toHaveBeenCalled();
  });
});
