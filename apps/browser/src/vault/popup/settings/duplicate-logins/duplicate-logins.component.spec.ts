import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherRepromptType } from "@bitwarden/common/vault/enums";
import { CipherResponse } from "@bitwarden/common/vault/models/response/cipher.response";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { ToastService } from "@bitwarden/components";
import { PasswordRepromptService } from "@bitwarden/vault";

import { PopOutComponent } from "../../../../platform/popup/components/pop-out.component";
import { PopupHeaderComponent } from "../../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../../platform/popup/layout/popup-page.component";
import { PopupRouterCacheService } from "../../../../platform/popup/view-cache/popup-router-cache.service";

import { DuplicateLoginsComponent } from "./duplicate-logins.component";

@Component({
  selector: "popup-page",
  template: `<ng-content></ng-content>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockPopupPageComponent {
  readonly loading = input(false);
}

@Component({
  selector: "popup-header",
  template: `<button type="button" id="back" (click)="backAction()()">Back</button>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockPopupHeaderComponent {
  readonly pageTitle = input("");
  readonly showBackButton = input<unknown>();
  readonly backAction = input<() => unknown>(() => undefined);
}

@Component({
  selector: "app-pop-out",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockPopOutComponent {}

function login(id: string, password: string, day: number, totp?: string): CipherView {
  const cipher = new CipherView();
  cipher.id = id;
  cipher.name = `Login ${id}`;
  cipher.revisionDate = new Date(2026, 0, day);
  cipher.login.username = "bob@example.com";
  cipher.login.password = password;
  cipher.login.totp = totp;
  const uri = new LoginUriView();
  uri.uri = "https://example.com/";
  cipher.login.uris = [uri];
  return cipher;
}

function onServer(cipher: CipherView, change: object = {}): CipherResponse {
  return new CipherResponse({
    id: cipher.id,
    revisionDate: cipher.revisionDate.toISOString(),
    ...change,
  });
}

describe("DuplicateLoginsComponent", () => {
  const userId = "user-id" as UserId;
  const apiService = mock<ApiService>();
  const cipherService = mock<CipherService>();
  const passwordRepromptService = mock<PasswordRepromptService>();
  const routerCache = mock<PopupRouterCacheService>();
  const syncService = mock<SyncService>();
  const toastService = mock<ToastService>();
  let ciphers$: BehaviorSubject<CipherView[]>;
  let fixture: ComponentFixture<DuplicateLoginsComponent>;

  const setUp = async (ciphers: CipherView[]) => {
    ciphers$ = new BehaviorSubject(ciphers);
    cipherService.cipherViews$.mockReturnValue(ciphers$);
    apiService.getCipher.mockImplementation(async (id) =>
      onServer(ciphers$.value.find((c) => c.id === id)!),
    );
    await TestBed.configureTestingModule({
      imports: [DuplicateLoginsComponent],
      providers: [
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: ApiService, useValue: apiService },
        { provide: CipherService, useValue: cipherService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: PasswordRepromptService, useValue: passwordRepromptService },
        { provide: PopupRouterCacheService, useValue: routerCache },
        { provide: SyncService, useValue: syncService },
        { provide: ToastService, useValue: toastService },
      ],
    })
      .overrideComponent(DuplicateLoginsComponent, {
        remove: { imports: [PopOutComponent, PopupHeaderComponent, PopupPageComponent] },
        add: { imports: [MockPopOutComponent, MockPopupHeaderComponent, MockPopupPageComponent] },
      })
      .compileComponents();
    fixture = TestBed.createComponent(DuplicateLoginsComponent);
    fixture.detectChanges();
  };

  beforeEach(() => {
    jest.resetAllMocks();
  });

  const text = () => fixture.nativeElement.textContent as string;
  const button = (label: string) =>
    fixture.debugElement
      .queryAll(By.css("button"))
      .find((b) => b.nativeElement.textContent.includes(label))!.nativeElement as HTMLButtonElement;
  const inputs = (type: "checkbox" | "radio") =>
    fixture.debugElement
      .queryAll(By.css(`input[type=${type}]`))
      .map((i) => i.nativeElement as HTMLInputElement);
  const click = async (element: HTMLElement) => {
    element.click();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const isDisabled = (element: HTMLButtonElement) =>
    element.disabled || element.getAttribute("aria-disabled") === "true";

  it("says when there are no duplicates", async () => {
    await setUp([login("a", "1", 1)]);

    expect(text()).toContain("noDuplicateLogins");
  });

  it("merges logins with the same password once the user confirms", async () => {
    await setUp([login("a", "same", 1), login("b", "same", 2, "KEY")]);
    await click(button("example.com"));

    expect(inputs("radio")).toHaveLength(0);
    expect(cipherService.updateWithServer).not.toHaveBeenCalled();
    await click(button("merge"));

    expect(cipherService.updateWithServer).toHaveBeenCalledWith(
      expect.objectContaining({ id: "b" }),
      userId,
    );
    expect(cipherService.softDeleteManyWithServer).toHaveBeenCalledWith(["a"], userId);
    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "success",
      message: "loginsMerged",
    });
    expect(text()).toContain("numberOfLogins");
  });

  it("asks which password to keep, and hides them until asked", async () => {
    await setUp([login("a", "older-password", 1), login("b", "newer-password", 2)]);
    await click(button("example.com"));

    expect(text()).toContain("passwordToKeep");
    expect(fixture.nativeElement.innerHTML).not.toContain("older-password");
    expect(isDisabled(button("merge"))).toBe(true);

    await click(inputs("radio")[1]);
    await click(button("merge"));

    const [keep] = cipherService.updateWithServer.mock.calls[0];
    expect(keep.id).toBe("a");
    expect(keep.login.password).toBe("older-password");
    expect(cipherService.softDeleteManyWithServer).toHaveBeenCalledWith(["b"], userId);
  });

  it("merges only the logins that are chosen", async () => {
    await setUp([login("a", "1", 1), login("b", "1", 2), login("c", "2", 3)]);
    await click(button("example.com"));
    await click(inputs("checkbox")[0]);

    expect(inputs("radio")).toHaveLength(0);
    await click(button("merge"));

    expect(cipherService.softDeleteManyWithServer).toHaveBeenCalledWith(["a"], userId);
  });

  it("keeps the chosen password when the login that named it is left out", async () => {
    await setUp([login("a", "1", 1), login("b", "1", 2), login("c", "2", 3)]);
    await click(button("example.com"));
    await click(inputs("radio")[1]);
    await click(inputs("checkbox")[1]);

    expect(inputs("radio").map((r) => r.checked)).toEqual([false, true]);
    await click(button("merge"));

    expect(cipherService.updateWithServer.mock.calls[0][0].id).toBe("a");
  });

  it("needs at least two logins", async () => {
    await setUp([login("a", "1", 1), login("b", "1", 2)]);
    await click(button("example.com"));
    await click(inputs("checkbox")[0]);

    expect(isDisabled(button("merge"))).toBe(true);
  });

  it("changes nothing when a login has changed since it was opened", async () => {
    await setUp([login("a", "1", 1), login("b", "1", 2)]);
    await click(button("example.com"));
    ciphers$.next([login("a", "1", 9), login("b", "1", 2)]);
    await click(button("merge"));

    expect(cipherService.updateWithServer).not.toHaveBeenCalled();
    expect(cipherService.softDeleteManyWithServer).not.toHaveBeenCalled();
    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "error",
      message: "theseLoginsHaveChanged",
    });
  });

  it("changes nothing when a login must now be left alone", async () => {
    await setUp([login("a", "1", 1), login("b", "1", 2)]);
    await click(button("example.com"));
    const shared = login("a", "1", 1);
    shared.organizationId = "org";
    ciphers$.next([shared, login("b", "1", 2)]);
    await click(button("merge"));

    expect(cipherService.updateWithServer).not.toHaveBeenCalled();
    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "error",
      message: "theseLoginsHaveChanged",
    });
  });

  it.each([
    ["edited", { revisionDate: "2026-02-01T00:00:00.0000000Z" }],
    ["shared", { organizationId: "org" }],
    ["archived", { archivedDate: "2026-02-01T00:00:00Z" }],
    ["moved to the trash", { deletedDate: "2026-02-01T00:00:00Z" }],
    ["given a file", { attachments: [{ id: "file" }] }],
  ])("changes nothing when another device has %s a login", async (_, change) => {
    const logins = [login("a", "1", 1), login("b", "1", 2)];
    await setUp(logins);
    apiService.getCipher.mockImplementation(async (id) =>
      id === "a" ? onServer(logins[0], change) : onServer(logins[1]),
    );
    await click(button("example.com"));
    await click(button("merge"));

    expect(cipherService.updateWithServer).not.toHaveBeenCalled();
    expect(cipherService.softDeleteManyWithServer).not.toHaveBeenCalled();
    expect(syncService.fullSync).toHaveBeenCalled();
    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "error",
      message: "theseLoginsHaveChanged",
    });
  });

  it("shows one error when logins have changed and the sync fails", async () => {
    const logins = [login("a", "1", 1), login("b", "1", 2)];
    await setUp(logins);
    apiService.getCipher.mockImplementation(async (id) =>
      onServer(
        logins.find((c) => c.id === id)!,
        { organizationId: "org" },
      ),
    );
    syncService.fullSync.mockRejectedValue(new Error("offline"));
    await click(button("example.com"));
    await click(button("merge"));

    expect(toastService.showToast).toHaveBeenCalledTimes(1);
    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "error",
      message: "theseLoginsHaveChanged",
    });
  });

  it("changes nothing when the server can't be reached", async () => {
    await setUp([login("a", "1", 1), login("b", "1", 2)]);
    apiService.getCipher.mockRejectedValue(new Error("offline"));
    await click(button("example.com"));
    await click(button("merge"));

    expect(cipherService.updateWithServer).not.toHaveBeenCalled();
    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "error",
      message: "couldNotMergeTheLogins",
    });
  });

  it("starts nothing else while merging", async () => {
    let finish: () => void = () => {};
    cipherService.updateWithServer.mockReturnValue(
      new Promise((resolve) => (finish = () => resolve(new CipherView()))),
    );
    await setUp([login("a", "1", 1), login("b", "1", 2)]);
    await click(button("example.com"));
    await click(button("merge"));
    await click(button("merge"));
    await click(button("Back"));
    await click(button("cancel"));

    expect(text()).toContain("loginsToMerge");
    finish();
    await fixture.whenStable();
    expect(cipherService.updateWithServer).toHaveBeenCalledTimes(1);
    expect(cipherService.softDeleteManyWithServer).toHaveBeenCalledTimes(1);
  });

  it("asks for the master password once, however often a group is clicked", async () => {
    const locked = login("a", "1", 1);
    locked.reprompt = CipherRepromptType.Password;
    passwordRepromptService.showPasswordPrompt.mockReturnValue(new Promise(() => {}));
    await setUp([locked, login("b", "1", 2)]);
    await click(button("example.com"));
    await click(button("example.com"));

    expect(passwordRepromptService.showPasswordPrompt).toHaveBeenCalledTimes(1);
  });

  it("opens no other group while asking for the master password", async () => {
    const locked = login("a", "1", 1);
    locked.reprompt = CipherRepromptType.Password;
    const others = [login("c", "1", 3), login("d", "1", 4)];
    others.forEach((c) => (c.login.uris[0].uri = "https://example.org/"));
    passwordRepromptService.showPasswordPrompt.mockReturnValue(new Promise(() => {}));
    await setUp([locked, login("b", "1", 2), ...others]);
    await click(button("example.com"));
    await click(button("example.org"));

    expect(passwordRepromptService.showPasswordPrompt).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain("loginsToMerge");
  });

  it("leaves the extra copies alone when the merged login can't be saved", async () => {
    cipherService.updateWithServer.mockRejectedValue(new Error("offline"));
    await setUp([login("a", "1", 1), login("b", "1", 2)]);
    await click(button("example.com"));
    await click(button("merge"));

    expect(cipherService.softDeleteManyWithServer).not.toHaveBeenCalled();
    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "error",
      message: "couldNotMergeTheLogins",
    });
    expect(text()).toContain("loginsToMerge");
  });

  it("says when an extra copy couldn't be moved to the trash", async () => {
    cipherService.softDeleteManyWithServer.mockRejectedValue(new Error("offline"));
    await setUp([login("a", "1", 1), login("b", "1", 2)]);
    await click(button("example.com"));
    await click(button("merge"));

    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "error",
      message: "extraCopiesAreNotInTheTrash",
    });
  });

  it("asks for the master password when a login needs it", async () => {
    const locked = login("a", "1", 1);
    locked.reprompt = CipherRepromptType.Password;
    passwordRepromptService.showPasswordPrompt.mockResolvedValueOnce(false);
    passwordRepromptService.showPasswordPrompt.mockResolvedValueOnce(true);
    await setUp([locked, login("b", "1", 2)]);

    await click(button("example.com"));
    expect(text()).not.toContain("loginsToMerge");

    await click(button("example.com"));
    expect(text()).toContain("loginsToMerge");
  });

  it("goes back to the list, then to the previous page", async () => {
    await setUp([login("a", "1", 1), login("b", "1", 2)]);
    await click(button("example.com"));
    await click(button("Back"));

    expect(text()).not.toContain("loginsToMerge");
    expect(routerCache.back).not.toHaveBeenCalled();

    await click(button("Back"));
    expect(routerCache.back).toHaveBeenCalled();
  });
});
