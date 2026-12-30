import { ComponentFixture, TestBed } from "@angular/core/testing";
import { BehaviorSubject, of } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { OrganizationUserStatusType } from "@bitwarden/common/admin-console/enums";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";

import { DefaultLoginUsernamesComponent } from "./default-login-usernames.component";

const organization = (id: string, name: string, values: Partial<Organization> = {}) =>
  ({
    id,
    name,
    isMember: true,
    enabled: true,
    status: OrganizationUserStatusType.Confirmed,
    ...values,
  }) as Organization;

describe("DefaultLoginUsernamesComponent", () => {
  let fixture: ComponentFixture<DefaultLoginUsernamesComponent>;
  const setDefaultLoginUsername = jest.fn();

  const open = (organizations: Organization[]) => {
    TestBed.configureTestingModule({
      imports: [DefaultLoginUsernamesComponent],
      providers: [
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-id" }) } },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: OrganizationService, useValue: { organizations$: () => of(organizations) } },
        {
          provide: VaultSettingsService,
          useValue: {
            defaultLoginUsername$: (id: string | null) =>
              new BehaviorSubject(id == null ? "me@example.com" : null),
            setDefaultLoginUsername,
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DefaultLoginUsernamesComponent);
    fixture.detectChanges();
  };

  const inputs = () =>
    Array.from<HTMLInputElement>(fixture.nativeElement.querySelectorAll("input"));
  const labels = () =>
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll("bit-label")).map((label) =>
      label.textContent?.trim(),
    );

  beforeEach(() => setDefaultLoginUsername.mockReset());

  it("shows a field for each vault that new logins can go in", () => {
    open([
      organization("work", "Work"),
      organization("family", "Family"),
      organization("old", "Old", { enabled: false }),
    ]);

    expect(labels()).toEqual(["myVault", "Family", "Work"]);
    expect(inputs().map((input) => input.value)).toEqual(["me@example.com", "", ""]);
  });

  it("saves the username of the vault the user edits", () => {
    open([organization("family", "Family")]);

    inputs()[1].value = "family@example.com";
    inputs()[1].dispatchEvent(new Event("input"));

    expect(setDefaultLoginUsername.mock.calls).toEqual([["family", "family@example.com"]]);
  });

  it("doesn't name the user's vault when it's the only one", () => {
    open([]);

    expect(labels()).toEqual(["defaultLoginUsername"]);
  });
});
