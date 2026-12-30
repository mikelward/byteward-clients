import { inject, Injectable } from "@angular/core";
import { filter, firstValueFrom, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

/** Works out the username a new login starts with, which depends on the vault it goes in. */
@Injectable({ providedIn: "root" })
export class DefaultLoginUsernameService {
  private readonly accountService = inject(AccountService);
  private readonly cipherService = inject(CipherService);
  private readonly vaultSettingsService = inject(VaultSettingsService);

  /**
   * The username chosen for the vault in the settings, or else its most common one. The user's own
   * vault falls back to the account's email address. An organization's vault falls back to nothing,
   * so a personal address is never put there.
   * @param organizationId The organization that owns the vault, or `null` for the user's own vault.
   */
  async getDefaultLoginUsername(organizationId: string | null): Promise<string> {
    const chosen = await firstValueFrom(
      this.vaultSettingsService.defaultLoginUsername$(organizationId),
    );
    if (chosen) {
      return chosen;
    }

    const ciphers = await firstValueFrom(
      this.accountService.activeAccount$.pipe(
        getUserId,
        switchMap((userId) => this.cipherService.cipherViews$(userId)),
        filter((ciphers) => ciphers != null),
      ),
    );
    const mostCommon = mostCommonUsername(ciphers, organizationId);
    if (mostCommon || organizationId != null) {
      return mostCommon ?? "";
    }

    const account = await firstValueFrom(this.accountService.activeAccount$);
    return account?.email ?? "";
  }
}

/**
 * The most common username of the logins in one vault, ignoring case and anything in the trash or
 * the archive. When several are as common, the one on the login changed last wins.
 */
function mostCommonUsername(
  ciphers: CipherView[],
  organizationId: string | null,
): string | undefined {
  const usernames = ciphers
    .filter(
      (cipher) =>
        cipher.type === CipherType.Login &&
        (cipher.organizationId ?? null) === organizationId &&
        !cipher.isDeleted &&
        !cipher.isArchived,
    )
    .sort((a, b) => b.revisionDate.getTime() - a.revisionDate.getTime())
    .map((cipher) => cipher.login.username?.trim())
    .filter((username) => !!username) as string[];

  const counts = new Map<string, { username: string; count: number }>();
  for (const username of usernames) {
    const key = username.toLowerCase();
    const entry = counts.get(key) ?? { username, count: 0 };
    entry.count++;
    counts.set(key, entry);
  }

  let best: { username: string; count: number } | undefined;
  for (const entry of counts.values()) {
    if (best == null || entry.count > best.count) {
      best = entry;
    }
  }
  return best?.username;
}
