import { VAULT_SETTINGS_DISK, KeyDefinition, UserKeyDefinition } from "../../../platform/state";

export const USER_ENABLE_PASSKEYS = new KeyDefinition<boolean>(
  VAULT_SETTINGS_DISK,
  "enablePasskeys",
  {
    deserializer: (obj) => obj,
  },
);

export const SHOW_CARDS_CURRENT_TAB = new UserKeyDefinition<boolean>(
  VAULT_SETTINGS_DISK,
  "showCardsCurrentTab",
  {
    deserializer: (obj) => obj,
    clearOn: [], // do not clear user settings
  },
);

export const SHOW_IDENTITIES_CURRENT_TAB = new UserKeyDefinition<boolean>(
  VAULT_SETTINGS_DISK,
  "showIdentitiesCurrentTab",
  {
    deserializer: (obj) => obj,
    clearOn: [], // do not clear user settings
  },
);

export const SHOW_AT_RISK_PASSWORD_NOTIFICATIONS = new UserKeyDefinition<boolean>(
  VAULT_SETTINGS_DISK,
  "showAtRiskPasswordNotifications",
  {
    deserializer: (obj) => obj,
    clearOn: [], // do not clear user settings
  },
);

/** The default username for new logins in each organization's vault, by organization ID. */
export const ORGANIZATION_DEFAULT_LOGIN_USERNAMES = UserKeyDefinition.record<string>(
  VAULT_SETTINGS_DISK,
  "organizationDefaultLoginUsernames",
  {
    deserializer: (obj) => obj,
    clearOn: [], // do not clear user settings
  },
);

export const DEFAULT_LOGIN_USERNAME = new UserKeyDefinition<string>(
  VAULT_SETTINGS_DISK,
  "defaultLoginUsername",
  {
    deserializer: (obj) => obj,
    clearOn: [], // do not clear user settings
  },
);
