import { TestBed } from "@angular/core/testing";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { DefaultLoginUsernameService } from "./default-login-username.service";

const FAMILY = "family";

function login(username: string | undefined, values: Partial<CipherView> = {}): CipherView {
  const cipher = new CipherView();
  cipher.type = CipherType.Login;
  cipher.revisionDate = new Date("2026-01-01");
  cipher.login.username = username;
  return Object.assign(cipher, values);
}

describe("DefaultLoginUsernameService", () => {
  let service: DefaultLoginUsernameService;
  let ciphers: CipherView[];
  let chosen: Record<string, string>;

  beforeEach(() => {
    ciphers = [];
    chosen = {};
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AccountService,
          useValue: { activeAccount$: of({ id: "user-id", email: "account@example.com" }) },
        },
        { provide: CipherService, useValue: { cipherViews$: () => of(ciphers) } },
        {
          provide: VaultSettingsService,
          useValue: {
            defaultLoginUsername$: (id: string | null) => of(chosen[id ?? "own"] ?? null),
          },
        },
      ],
    });
    service = TestBed.inject(DefaultLoginUsernameService);
  });

  it("uses each vault's own most common username, ignoring case", async () => {
    ciphers = [
      login("me@example.com"),
      login("Me@example.com "),
      login("old@example.com"),
      login("family@example.com", { organizationId: FAMILY }),
      login("family@example.com", { organizationId: FAMILY }),
      login("me@example.com", { organizationId: FAMILY }),
    ];

    expect(await service.getDefaultLoginUsername(null)).toBe("me@example.com");
    expect(await service.getDefaultLoginUsername(FAMILY)).toBe("family@example.com");
  });

  it("uses the login changed last when usernames are as common", async () => {
    ciphers = [
      login("old@example.com", { revisionDate: new Date("2025-01-01") }),
      login("new@example.com", { revisionDate: new Date("2026-01-01") }),
      login("older@example.com", { revisionDate: new Date("2024-01-01") }),
    ];

    expect(await service.getDefaultLoginUsername(null)).toBe("new@example.com");
  });

  it("ignores the trash, the archive and logins without a username", async () => {
    ciphers = [
      login(undefined),
      login(" "),
      login("deleted@example.com", { deletedDate: new Date() }),
      login("deleted@example.com", { deletedDate: new Date() }),
      login("archived@example.com", { archivedDate: new Date() }),
      login("archived@example.com", { archivedDate: new Date() }),
      login("me@example.com"),
    ];

    expect(await service.getDefaultLoginUsername(null)).toBe("me@example.com");
  });

  it("prefers the username chosen in the settings", async () => {
    chosen = { [FAMILY]: "chosen@example.com" };
    ciphers = [login("me@example.com"), login("family@example.com", { organizationId: FAMILY })];

    expect(await service.getDefaultLoginUsername(FAMILY)).toBe("chosen@example.com");
    expect(await service.getDefaultLoginUsername(null)).toBe("me@example.com");
  });

  it("falls back to the account's email address only in the user's own vault", async () => {
    expect(await service.getDefaultLoginUsername(null)).toBe("account@example.com");
    expect(await service.getDefaultLoginUsername(FAMILY)).toBe("");
  });
});
