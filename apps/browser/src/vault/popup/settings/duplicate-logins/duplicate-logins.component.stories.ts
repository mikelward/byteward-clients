import { importProvidersFrom } from "@angular/core";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { applicationConfig, componentWrapperDecorator, Meta, StoryObj } from "@storybook/angular";
import { of } from "rxjs";
import { findByRole, userEvent } from "storybook/test";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { DialogModule } from "@bitwarden/components";
import { STORY_NOW } from "@bitwarden/storybook";
import { PasswordRepromptService } from "@bitwarden/vault";

import { PopupRouterCacheService } from "../../../../platform/popup/view-cache/popup-router-cache.service";

import { DuplicateLoginsComponent } from "./duplicate-logins.component";

const DAY = 24 * 60 * 60 * 1000;

function login(
  name: string,
  username: string,
  password: string,
  uris: string[],
  daysAgo: number,
): CipherView {
  const cipher = new CipherView();
  cipher.id = `${name}-${username}`;
  cipher.name = name;
  cipher.revisionDate = new Date(STORY_NOW.getTime() - daysAgo * DAY);
  cipher.login.username = username;
  cipher.login.password = password;
  cipher.login.uris = uris.map((uri) => Object.assign(new LoginUriView(), { uri }));
  return cipher;
}

const logins = [
  login("Example", "jane@example.com", "correct-horse", ["https://www.example.com/"], 3),
  login(
    "example.com",
    "jane@example.com",
    "battery-staple",
    ["https://accounts.example.com/login", "https://example.com/"],
    300,
  ),
  login(
    "Example app",
    "jane@example.com",
    "correct-horse",
    ["androidapp://com.example.app", "https://example.com/"],
    700,
  ),
  login("Shop", "jane", "tr0ub4dor", ["https://shop.example.net/"], 20),
  login("shop.example.net", "jane", "tr0ub4dor", ["https://shop.example.net/"], 90),
];

const withLogins = (ciphers: CipherView[]) =>
  applicationConfig({
    providers: [
      provideNoopAnimations(),
      importProvidersFrom(DialogModule),
      { provide: AccountService, useValue: { activeAccount$: of({ id: "user-id" }) } },
      { provide: ApiService, useValue: {} },
      { provide: CipherService, useValue: { cipherViews$: () => of(ciphers) } },
      { provide: LogService, useValue: { error: () => {} } },
      { provide: PasswordRepromptService, useValue: { showPasswordPrompt: async () => true } },
      { provide: PlatformUtilsService, useValue: { isFirefox: () => false } },
      { provide: PopupRouterCacheService, useValue: { back: async () => {} } },
      { provide: SyncService, useValue: {} },
    ],
  });

export default {
  title: "Browser/Vault/Duplicate Logins",
  component: DuplicateLoginsComponent,
  decorators: [
    componentWrapperDecorator((story) => `<div class="tw-h-[600px] tw-w-[380px]">${story}</div>`),
  ],
} as Meta<DuplicateLoginsComponent>;

type Story = StoryObj<DuplicateLoginsComponent>;

/** The logins with the same website and username, one row for each group. */
export const Duplicates: Story = { decorators: [withLogins(logins)] };

/** A group whose passwords differ, so the user chooses one before merging. */
export const Review: Story = {
  decorators: [withLogins(logins)],
  play: async ({ canvasElement }) => {
    await userEvent.click(await findByRole(canvasElement, "button", { name: /jane@example\.com/ }));
  },
};

/** Nothing to merge. */
export const NoDuplicates: Story = { decorators: [withLogins([])] };
