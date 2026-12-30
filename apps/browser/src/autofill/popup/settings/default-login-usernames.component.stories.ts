import { applicationConfig, componentWrapperDecorator, Meta, StoryObj } from "@storybook/angular";
import { of } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { OrganizationUserStatusType } from "@bitwarden/common/admin-console/enums";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";

import { DefaultLoginUsernamesComponent } from "./default-login-usernames.component";

const withOrganizations = (...names: string[]) =>
  applicationConfig({
    providers: [
      { provide: AccountService, useValue: { activeAccount$: of({ id: "user-id" }) } },
      {
        provide: OrganizationService,
        useValue: {
          organizations$: () =>
            of(
              names.map((name) => ({
                id: name,
                name,
                isMember: true,
                enabled: true,
                status: OrganizationUserStatusType.Confirmed,
              })),
            ),
        },
      },
      {
        provide: VaultSettingsService,
        useValue: {
          defaultLoginUsername$: (id: string | null) => of(id == null ? "me@example.com" : null),
          setDefaultLoginUsername: async () => {},
        },
      },
    ],
  });

export default {
  title: "Browser/Autofill/Default Login Usernames",
  component: DefaultLoginUsernamesComponent,
  decorators: [
    componentWrapperDecorator((story) => `<div class="tw-w-[380px] tw-p-4">${story}</div>`),
  ],
} as Meta<DefaultLoginUsernamesComponent>;

type Story = StoryObj<DefaultLoginUsernamesComponent>;

/** One field for each vault. */
export const SeveralVaults: Story = { decorators: [withOrganizations("Family")] };

/** Without organizations there is only the user's own vault, which isn't named. */
export const OneVault: Story = { decorators: [withOrganizations()] };
