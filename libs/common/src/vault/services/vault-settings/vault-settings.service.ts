import { Observable, combineLatest, map } from "rxjs";

import { ActiveUserState, GlobalState, StateProvider } from "../../../platform/state";
import { VaultSettingsService as VaultSettingsServiceAbstraction } from "../../abstractions/vault-settings/vault-settings.service";
import { CipherType } from "../../enums";
import {
  SHOW_CARDS_CURRENT_TAB,
  SHOW_IDENTITIES_CURRENT_TAB,
  USER_ENABLE_PASSKEYS,
  SHOW_AT_RISK_PASSWORD_NOTIFICATIONS,
  DEFAULT_LOGIN_USERNAME,
  ORGANIZATION_DEFAULT_LOGIN_USERNAMES,
} from "../key-state/vault-settings.state";
import { RestrictedItemTypesService } from "../restricted-item-types.service";

/**
 * {@link VaultSettingsServiceAbstraction}
 */
export class VaultSettingsService implements VaultSettingsServiceAbstraction {
  private enablePasskeysState: GlobalState<boolean> =
    this.stateProvider.getGlobal(USER_ENABLE_PASSKEYS);
  /**
   * {@link VaultSettingsServiceAbstraction.enablePasskeys$}
   */
  readonly enablePasskeys$: Observable<boolean> = this.enablePasskeysState.state$.pipe(
    map((x) => x ?? true),
  );

  private showCardsCurrentTabState: ActiveUserState<boolean> =
    this.stateProvider.getActive(SHOW_CARDS_CURRENT_TAB);
  /**
   * {@link VaultSettingsServiceAbstraction.showCardsCurrentTab$}
   */
  readonly showCardsCurrentTab$: Observable<boolean> = combineLatest([
    this.showCardsCurrentTabState.state$.pipe(map((x) => x ?? true)),
    this.restrictedItemTypesService.restricted$,
  ]).pipe(
    map(
      ([enabled, restrictions]) =>
        // If enabled, show cards tab unless card type is restricted
        enabled && !restrictions.some((r) => r.cipherType === CipherType.Card),
    ),
  );

  private showIdentitiesCurrentTabState: ActiveUserState<boolean> = this.stateProvider.getActive(
    SHOW_IDENTITIES_CURRENT_TAB,
  );
  /**
   * {@link VaultSettingsServiceAbstraction.showIdentitiesCurrentTab$}
   */
  readonly showIdentitiesCurrentTab$: Observable<boolean> =
    this.showIdentitiesCurrentTabState.state$.pipe(map((x) => x ?? true));

  private showAtRiskPasswordNotificationsState: ActiveUserState<boolean> =
    this.stateProvider.getActive(SHOW_AT_RISK_PASSWORD_NOTIFICATIONS);
  /**
   * {@link VaultSettingsServiceAbstraction.showAtRiskPasswordNotifications$}
   */
  readonly showAtRiskPasswordNotifications$: Observable<boolean> =
    this.showAtRiskPasswordNotificationsState.state$.pipe(map((x) => x ?? true));

  private defaultLoginUsernameState: ActiveUserState<string> =
    this.stateProvider.getActive(DEFAULT_LOGIN_USERNAME);
  private organizationDefaultLoginUsernamesState: ActiveUserState<Record<string, string>> =
    this.stateProvider.getActive(ORGANIZATION_DEFAULT_LOGIN_USERNAMES);
  /**
   * {@link VaultSettingsServiceAbstraction.defaultLoginUsername$}
   */
  defaultLoginUsername$(organizationId: string | null): Observable<string | null> {
    return organizationId == null
      ? this.defaultLoginUsernameState.state$.pipe(map((x) => x || null))
      : this.organizationDefaultLoginUsernamesState.state$.pipe(
          map((x) => x?.[organizationId] || null),
        );
  }

  constructor(
    private stateProvider: StateProvider,
    private restrictedItemTypesService: RestrictedItemTypesService,
  ) {}

  /**
   * {@link VaultSettingsServiceAbstraction.setShowCardsCurrentTab}
   */
  async setShowCardsCurrentTab(value: boolean): Promise<void> {
    await this.showCardsCurrentTabState.update(() => value);
  }

  /**
   * {@link VaultSettingsServiceAbstraction.setShowIdentitiesCurrentTab}
   */
  async setShowIdentitiesCurrentTab(value: boolean): Promise<void> {
    await this.showIdentitiesCurrentTabState.update(() => value);
  }

  /**
   * {@link VaultSettingsServiceAbstraction.setEnablePasskeys}
   */
  async setEnablePasskeys(value: boolean): Promise<void> {
    await this.enablePasskeysState.update(() => value);
  }

  /**
   * {@link VaultSettingsServiceAbstraction.setShowAtRiskPasswordNotifications}
   */
  async setShowAtRiskPasswordNotifications(value: boolean): Promise<void> {
    await this.showAtRiskPasswordNotificationsState.update(() => value);
  }

  /**
   * {@link VaultSettingsServiceAbstraction.setDefaultLoginUsername}
   */
  async setDefaultLoginUsername(
    organizationId: string | null,
    value: string | null,
  ): Promise<void> {
    const trimmed = value?.trim();
    if (organizationId == null) {
      await this.defaultLoginUsernameState.update(() => (trimmed ? trimmed : null));
      return;
    }
    await this.organizationDefaultLoginUsernamesState.update((usernames) => {
      const updated = { ...usernames };
      if (trimmed) {
        updated[organizationId] = trimmed;
      } else {
        delete updated[organizationId];
      }
      return updated;
    });
  }
}
