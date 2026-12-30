import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { combineLatest, map, switchMap, take } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { OrganizationUserStatusType } from "@bitwarden/common/admin-console/enums";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";
import { FormFieldModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

/** One field for each vault, for the username its new logins start with. */
@Component({
  selector: "app-default-login-usernames",
  template: `
    <div role="group" aria-labelledby="defaultLoginUsernames">
      @if (hasSeveralVaults()) {
        <div id="defaultLoginUsernames" class="tw-mb-2 tw-text-sm tw-font-medium">
          {{ "defaultLoginUsername" | i18n }}
        </div>
      }
      @for (vault of vaults(); track vault.organizationId) {
        <bit-form-field>
          <bit-label>{{
            hasSeveralVaults() ? vault.name : ("defaultLoginUsername" | i18n)
          }}</bit-label>
          <input
            #username
            bitInput
            type="text"
            autocomplete="off"
            [spellcheck]="false"
            [value]="vault.username"
            (input)="save(vault.organizationId, username.value)"
          />
          @if ($last) {
            <bit-hint>{{ "defaultLoginUsernameBlankDesc" | i18n }}</bit-hint>
          }
        </bit-form-field>
      }
    </div>
  `,
  imports: [FormFieldModule, I18nPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DefaultLoginUsernamesComponent {
  private readonly accountService = inject(AccountService);
  private readonly i18nService = inject(I18nService);
  private readonly organizationService = inject(OrganizationService);
  private readonly vaultSettingsService = inject(VaultSettingsService);

  /** The user's own vault and then each organization's, with the usernames as they were on opening. */
  protected readonly vaults = toSignal(
    this.accountService.activeAccount$.pipe(
      getUserId,
      switchMap((userId) => this.organizationService.organizations$(userId)),
      map((organizations) => [
        { organizationId: null, name: this.i18nService.t("myVault") },
        ...organizations
          .filter(
            (o) => o.isMember && o.enabled && o.status === OrganizationUserStatusType.Confirmed,
          )
          .map(({ id, name }) => ({ organizationId: id as string, name }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      ]),
      switchMap((vaults) =>
        combineLatest(
          vaults.map((vault) =>
            this.vaultSettingsService.defaultLoginUsername$(vault.organizationId).pipe(
              take(1), // what the user types must not be written back into the field
              map((username) => ({ ...vault, username: username ?? "" })),
            ),
          ),
        ),
      ),
    ),
    { initialValue: [] },
  );

  protected readonly hasSeveralVaults = computed(() => this.vaults().length > 1);

  protected async save(organizationId: string | null, username: string) {
    await this.vaultSettingsService.setDefaultLoginUsername(organizationId, username);
  }
}
