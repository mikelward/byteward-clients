import { DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { FormControl, ReactiveFormsModule } from "@angular/forms";
import { filter, firstValueFrom, map, switchMap } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherRepromptType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  AsyncActionsModule,
  ButtonModule,
  CardComponent,
  CheckboxModule,
  FormControlModule,
  IconButtonModule,
  IconModule,
  ItemModule,
  RadioButtonModule,
  SectionComponent,
  SectionHeaderComponent,
  StatusLockupComponent,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import { PasswordRepromptService } from "@bitwarden/vault";

import { PopOutComponent } from "../../../../platform/popup/components/pop-out.component";
import { PopupFooterComponent } from "../../../../platform/popup/layout/popup-footer.component";
import { PopupHeaderComponent } from "../../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../../platform/popup/layout/popup-page.component";
import { PopupRouterCacheService } from "../../../../platform/popup/view-cache/popup-router-cache.service";

import {
  canStillBeMerged,
  DuplicateLoginGroup,
  findDuplicateLogins,
  mergeLogins,
} from "./duplicate-logins";

/** A value the user can keep, with the login to name it by. */
interface Option {
  value: string;
  login: CipherView;
}

/**
 * Lists logins with the same website and username, and merges the ones the user confirms.
 * Nothing changes before that.
 */
@Component({
  templateUrl: "duplicate-logins.component.html",
  imports: [
    AsyncActionsModule,
    ButtonModule,
    CardComponent,
    CheckboxModule,
    DatePipe,
    FormControlModule,
    I18nPipe,
    IconButtonModule,
    IconModule,
    ItemModule,
    PopOutComponent,
    PopupFooterComponent,
    PopupHeaderComponent,
    PopupPageComponent,
    RadioButtonModule,
    ReactiveFormsModule,
    SectionComponent,
    SectionHeaderComponent,
    StatusLockupComponent,
    TypographyModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DuplicateLoginsComponent {
  private readonly accountService = inject(AccountService);
  private readonly apiService = inject(ApiService);
  private readonly cipherService = inject(CipherService);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly passwordRepromptService = inject(PasswordRepromptService);
  private readonly popupRouterCacheService = inject(PopupRouterCacheService);
  private readonly syncService = inject(SyncService);
  private readonly toastService = inject(ToastService);

  private readonly userId$ = this.accountService.activeAccount$.pipe(getUserId);
  private readonly ciphers$ = this.userId$.pipe(
    switchMap((userId) => this.cipherService.cipherViews$(userId)),
    filter((ciphers) => ciphers != null),
  );

  /** The duplicates, or undefined while the vault loads. */
  protected readonly groups = toSignal(this.ciphers$.pipe(map(findDuplicateLogins)));

  /** The group the user is looking at, as it was when they opened it. */
  protected readonly review = signal<DuplicateLoginGroup | undefined>(undefined);
  protected readonly isVisible = signal(false);
  /** Whether something is in progress, so nothing else must start. */
  protected readonly isBusy = signal(false);

  protected readonly selectedIds = new FormControl<string[]>([], { nonNullable: true });
  /** The login whose password to keep. */
  private readonly passwordFrom = new FormControl<string | null>(null);
  /** The login whose authenticator key to keep. */
  private readonly totpFrom = new FormControl<string | null>(null);

  private readonly selectedIdsValue = toSignal(this.selectedIds.valueChanges, { initialValue: [] });
  private readonly passwordFromValue = toSignal(this.passwordFrom.valueChanges);
  private readonly totpFromValue = toSignal(this.totpFrom.valueChanges);

  private readonly selected = computed(
    () => this.review()?.logins.filter(({ id }) => this.selectedIdsValue().includes(id)) ?? [],
  );
  private readonly passwords = computed(() =>
    differentValues(this.selected(), ({ login }) => login.password),
  );
  private readonly totps = computed(() =>
    differentValues(this.selected(), ({ login }) => login.totp),
  );

  /** What the user has to choose between: only values that differ. */
  protected readonly choices = computed(() =>
    [
      { label: "passwordToKeep", control: this.passwordFrom, options: this.passwords() },
      { label: "authenticatorKeyToKeep", control: this.totpFrom, options: this.totps() },
    ].filter(({ options }) => options.length > 1),
  );

  private readonly password = computed(() => toKeep(this.passwords(), this.passwordFromValue()));
  private readonly totp = computed(() => toKeep(this.totps(), this.totpFromValue()));

  /** Whether there's something to merge and nothing left to choose. */
  protected readonly canMerge = computed(
    () =>
      this.selected().length > 1 &&
      (this.passwords().length === 0 || this.password() != null) &&
      (this.totps().length === 0 || this.totp() != null),
  );

  constructor() {
    // An option is named by one of the logins that have its value. Leaving that login out names it
    // by another one, so move the choice there too.
    this.selectedIds.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.moveChoice(this.passwordFrom, this.passwords(), ({ login }) => login.password);
      this.moveChoice(this.totpFrom, this.totps(), ({ login }) => login.totp);
    });
  }

  protected readonly back = async () => {
    if (this.isBusy()) {
      return;
    }
    if (this.review()) {
      this.close();
    } else {
      await this.popupRouterCacheService.back();
    }
  };

  protected close() {
    this.review.set(undefined);
  }

  protected async open(group: DuplicateLoginGroup) {
    if (this.isBusy()) {
      return;
    }
    const needsPassword = group.logins.some((l) => l.reprompt === CipherRepromptType.Password);
    if (needsPassword) {
      const isAllowed = await this.whileBusy(() =>
        this.passwordRepromptService.showPasswordPrompt(),
      );
      if (!isAllowed) {
        return;
      }
    }
    this.review.set(group);
    this.isVisible.set(false);
    this.passwordFrom.setValue(null);
    this.totpFrom.setValue(null);
    this.selectedIds.setValue(group.logins.map(({ id }) => id));
  }

  protected readonly merge = () => this.whileBusy(() => this.mergeSelected());

  private async mergeSelected(): Promise<void> {
    if (!this.canMerge()) {
      return;
    }
    const logins = this.selected();
    const { keep, extras } = mergeLogins(
      logins,
      this.password(),
      this.totp(),
      this.i18nService.t("oldAuthenticatorKey"),
    );
    const userId = await firstValueFrom(this.userId$);

    // These may have changed since they were opened, here or on another device.
    const ciphers = new Map((await firstValueFrom(this.ciphers$)).map((c) => [c.id, c]));
    const current = logins.map(({ id }) => ciphers.get(id)).filter((c) => c != null);
    const isUnchanged = logins.every(
      ({ id, revisionDate }) => ciphers.get(id)?.revisionDate.getTime() === revisionDate.getTime(),
    );
    let haveChanged = !isUnchanged || !canStillBeMerged(current);
    try {
      haveChanged ||= !(await this.areUnchangedOnServer(logins));
      if (!haveChanged) {
        await this.cipherService.updateWithServer(keep, userId);
      }
    } catch (e) {
      this.logService.error("Couldn't save the merged login", e);
      this.showToast("error", "couldNotMergeTheLogins");
      return;
    }

    if (haveChanged) {
      this.close();
      this.showToast("error", "theseLoginsHaveChanged");
      await this.syncChanges();
      return;
    }

    // The extra copies go only once everything in them is saved.
    this.close();
    try {
      await this.cipherService.softDeleteManyWithServer(
        extras.map(({ id }) => id),
        userId,
      );
    } catch (e) {
      this.logService.error("Couldn't move the extra logins to the trash", e);
      this.showToast("error", "extraCopiesAreNotInTheTrash");
      return;
    }
    this.showToast("success", "loginsMerged");
  }

  /** Gets the changes, so the list is right. If this fails, the next sync gets them. */
  private async syncChanges(): Promise<void> {
    try {
      await this.syncService.fullSync(true);
    } catch (e) {
      this.logService.error("Couldn't sync the changed logins", e);
    }
  }

  protected websites(cipher: CipherView): string {
    return cipher.login.uris
      .map(({ uri }) => uri?.replace(/^https:\/\//, "").replace(/\/$/, ""))
      .filter((uri) => uri)
      .join(", ");
  }

  /** The request to move a login to the trash doesn't notice changes, so check for them first. */
  private async areUnchangedOnServer(logins: CipherView[]): Promise<boolean> {
    const onServer = await Promise.all(logins.map(({ id }) => this.apiService.getCipher(id)));
    return onServer.every(
      (cipher, i) =>
        new Date(cipher.revisionDate).getTime() === logins[i].revisionDate.getTime() &&
        !cipher.organizationId &&
        !cipher.deletedDate &&
        !cipher.archivedDate &&
        (cipher.attachments?.length ?? 0) === (logins[i].attachments?.length ?? 0),
    );
  }

  /** Runs this, unless something else is in progress. */
  private async whileBusy<T>(action: () => Promise<T>): Promise<T | undefined> {
    if (this.isBusy()) {
      return undefined;
    }
    this.isBusy.set(true);
    try {
      return await action();
    } finally {
      this.isBusy.set(false);
    }
  }

  private moveChoice(
    control: FormControl<string | null>,
    options: Option[],
    valueOf: (cipher: CipherView) => string | undefined,
  ) {
    const chosen = this.review()?.logins.find(({ id }) => id === control.value);
    if (chosen) {
      control.setValue(options.find((o) => o.value === valueOf(chosen))?.login.id ?? null);
    }
  }

  private showToast(variant: "success" | "error", messageKey: string) {
    this.toastService.showToast({ variant, message: this.i18nService.t(messageKey) });
  }
}

/** The different values, each with the first login that has it. */
function differentValues(
  ciphers: CipherView[],
  valueOf: (cipher: CipherView) => string | undefined,
): Option[] {
  const options = new Map<string, Option>();
  for (const login of ciphers) {
    const value = valueOf(login);
    if (value && !options.has(value)) {
      options.set(value, { value, login });
    }
  }
  return [...options.values()];
}

/** The only value there is, or the one the user chose. */
function toKeep(options: Option[], chosenId: string | null | undefined): string | undefined {
  return options.length === 1
    ? options[0].value
    : options.find(({ login }) => login.id === chosenId)?.value;
}
