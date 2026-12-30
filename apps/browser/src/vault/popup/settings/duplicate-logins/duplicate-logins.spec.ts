import { UriMatchStrategy } from "@bitwarden/common/models/domain/domain-service";
import { CipherRepromptType, CipherType, FieldType } from "@bitwarden/common/vault/enums";
import { AttachmentView } from "@bitwarden/common/vault/models/view/attachment.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { Fido2CredentialView } from "@bitwarden/common/vault/models/view/fido2-credential.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";

import { canStillBeMerged, findDuplicateLogins, mergeLogins } from "./duplicate-logins";

interface TestLogin extends Partial<
  Omit<CipherView, "login" | "initializerKey" | "revisionDate" | "fields">
> {
  id: string;
  username?: string;
  password?: string;
  totp?: string;
  uris?: string[];
  day?: number;
  fields?: string[];
}

function login({ username, password, totp, uris, day, fields, ...rest }: TestLogin): CipherView {
  const cipher = Object.assign(new CipherView(), { type: CipherType.Login, ...rest });
  cipher.revisionDate = new Date(2026, 0, day ?? 1);
  cipher.login.username = username;
  cipher.login.password = password;
  cipher.login.totp = totp;
  cipher.login.uris = (uris ?? ["https://example.com"]).map((uri) => {
    const view = new LoginUriView();
    view.uri = uri;
    return view;
  });
  cipher.fields = (fields ?? []).map((name) =>
    Object.assign(new FieldView(), { name, value: "value", type: FieldType.Text }),
  );
  return cipher;
}

const ids = (ciphers: CipherView[]) => findDuplicateLogins(ciphers).map((g) => g.logins.map(idOf));
const idOf = ({ id }: CipherView) => id;

describe("findDuplicateLogins", () => {
  it("groups logins with the same website and username, newest first", () => {
    const groups = findDuplicateLogins([
      login({ id: "a", username: "Bob ", uris: ["https://www.example.com/login"], day: 1 }),
      login({ id: "b", username: "bob", uris: ["example.com"], day: 3 }),
      login({ id: "c", username: "bob", uris: ["https://other.com"] }),
      login({ id: "d", username: "alice" }),
    ]);

    expect(groups).toEqual([expect.objectContaining({ site: "example.com", username: "bob" })]);
    expect(groups[0].logins.map(idOf)).toEqual(["b", "a"]);
  });

  it("links logins through one that is for both websites", () => {
    expect(
      ids([
        login({ id: "a", username: "bob", uris: ["https://a.com"], day: 3 }),
        login({ id: "b", username: "bob", uris: ["https://b.com"], day: 2 }),
        login({ id: "c", username: "bob", uris: ["https://a.com", "https://b.com"], day: 1 }),
      ]),
    ).toEqual([["a", "b", "c"]]);
  });

  it("groups logins without a username only when their passwords are the same", () => {
    expect(
      ids([
        login({ id: "a", password: "1", day: 2 }),
        login({ id: "b", password: "1" }),
        login({ id: "c", password: "2" }),
        login({ id: "d" }),
        login({ id: "e" }),
      ]),
    ).toEqual([["a", "b"]]);
  });

  it("treats each port of an IP address or local name as a website", () => {
    const at = (id: string, uri: string) => login({ id, username: "bob", uris: [uri] });

    expect(ids([at("a", "http://192.0.2.1:80"), at("b", "http://192.0.2.1:8080")])).toEqual([]);
    expect(ids([at("a", "http://nas:5000"), at("b", "http://nas:5001")])).toEqual([]);
    expect(ids([at("a", "http://nas:5000/a"), at("b", "http://nas:5000/b")])).toHaveLength(1);
  });

  it("compares apps by their whole address", () => {
    const at = (id: string, uri: string) => login({ id, username: "bob", uris: [uri] });

    expect(ids([at("a", "androidapp://com.a"), at("b", "androidapp://com.b")])).toEqual([]);
    expect(ids([at("a", "androidapp://com.a"), at("b", "androidapp://com.a")])).toHaveLength(1);
  });

  it("ignores regular expressions", () => {
    const logins = [login({ id: "a", username: "bob" }), login({ id: "b", username: "bob" })];
    logins[0].login.uris[0].match = UriMatchStrategy.RegularExpression;

    expect(ids(logins)).toEqual([]);
  });

  it.each<[string, Partial<TestLogin>]>([
    ["shared logins", { organizationId: "org" }],
    ["logins in the trash", { deletedDate: new Date() }],
    ["archived logins", { archivedDate: new Date() }],
    ["restricted logins", { partial: true }],
    ["logins that couldn't be decrypted", { decryptionFailure: true }],
    ["other items", { type: CipherType.SecureNote }],
  ])("leaves %s alone", (_, change) => {
    expect(
      ids([login({ id: "a", username: "bob" }), login({ id: "b", username: "bob", ...change })]),
    ).toEqual([]);
  });

  it("leaves logins with passkeys alone", () => {
    const withPasskey = login({ id: "b", username: "bob" });
    withPasskey.login.fido2Credentials = [new Fido2CredentialView()];

    expect(ids([login({ id: "a", username: "bob" }), withPasskey])).toEqual([]);
  });

  it("keeps only the newest login with files in a group", () => {
    const attachments = [new AttachmentView()];

    expect(
      ids([
        login({ id: "a", username: "bob", attachments, day: 1 }),
        login({ id: "b", username: "bob", attachments, day: 2 }),
        login({ id: "c", username: "bob", day: 3 }),
      ]),
    ).toEqual([["c", "b"]]);
  });

  it("keeps every group left when one login is taken out", () => {
    const attachments = [new AttachmentView()];
    const [a, b] = ["https://a.com", "https://b.com"];

    expect(
      ids([
        login({ id: "1", username: "bob", uris: [a], attachments, day: 6 }),
        login({ id: "2", username: "bob", uris: [a], day: 5 }),
        login({ id: "3", username: "bob", uris: [a, b], attachments, day: 4 }),
        login({ id: "4", username: "bob", uris: [b], day: 3 }),
        login({ id: "5", username: "bob", uris: [b], day: 2 }),
      ]),
    ).toEqual([
      ["1", "2"],
      ["4", "5"],
    ]);
  });
});

describe("canStillBeMerged", () => {
  const withFiles = { attachments: [new AttachmentView()] };

  it.each<[string, Partial<TestLogin>, boolean]>([
    ["unchanged logins", {}, true],
    ["a login shared since", { organizationId: "org" }, false],
    ["a login archived since", { archivedDate: new Date() }, false],
    ["a login moved to the trash since", { deletedDate: new Date() }, false],
    ["a second login with files", withFiles, false],
  ])("checks %s", (_, change, expected) => {
    expect(
      canStillBeMerged([login({ id: "a", ...withFiles }), login({ id: "b", ...change })]),
    ).toBe(expected);
  });
});

describe("mergeLogins", () => {
  it("combines everything into the login the password came from", () => {
    const older = login({
      id: "a",
      password: "old",
      totp: "KEY",
      uris: ["https://example.com", "https://a.example.com"],
      notes: "Older note",
      fields: ["PIN", "Hint"],
      folderId: "folder",
      favorite: true,
      reprompt: CipherRepromptType.Password,
      day: 1,
    });
    const newer = login({
      id: "b",
      password: "new",
      uris: ["https://example.com", "https://b.example.com"],
      notes: "Newer note",
      fields: ["PIN"],
      day: 2,
    });

    const { keep, extras } = mergeLogins([older, newer], "new", "KEY", "Old key");

    expect(extras).toEqual([older]);
    expect(keep.id).toBe("b");
    expect(keep.login.password).toBe("new");
    expect(keep.login.totp).toBe("KEY");
    expect(keep.login.uris.map(({ uri }) => uri)).toEqual([
      "https://example.com",
      "https://b.example.com",
      "https://a.example.com",
    ]);
    expect(keep.notes).toBe("Newer note\n\nOlder note");
    expect(keep.fields.map(({ name }) => name)).toEqual(["PIN", "Hint"]);
    expect(keep.folderId).toBe("folder");
    expect(keep.favorite).toBe(true);
    expect(keep.reprompt).toBe(CipherRepromptType.Password);
  });

  it("doesn't change the logins it was given", () => {
    const logins = [
      login({ id: "a", password: "1", day: 1 }),
      login({ id: "b", totp: "KEY", uris: ["https://other.com"], day: 2 }),
    ];
    const before = JSON.stringify(logins);

    mergeLogins(logins, "1", "KEY", "Old key");

    expect(JSON.stringify(logins)).toBe(before);
  });

  it("keeps the login with files, even when the password came from another", () => {
    const withFiles = login({ id: "a", password: "old", attachments: [new AttachmentView()] });
    const other = login({ id: "b", password: "new", day: 2 });

    const { keep, extras } = mergeLogins([withFiles, other], "new", undefined, "Old key");

    expect(keep.id).toBe("a");
    expect(keep.login.password).toBe("new");
    expect(extras).toEqual([other]);
  });

  it.each([
    ["its password was chosen", {}, "old"],
    ["it has files", { attachments: [new AttachmentView()] }, "new"],
  ])("saves the kept login's own authenticator key when %s", (_, change, password) => {
    const one = login({ id: "a", password: "old", totp: "ONE", fields: ["PIN"], ...change });
    const two = login({ id: "b", password: "new", totp: "TWO", day: 2 });

    const { keep, extras } = mergeLogins([one, two], password, "TWO", "Old key");

    expect(keep.id).toBe("a");
    expect(keep.login.totp).toBe("TWO");
    expect(keep.fields.map(({ name }) => name)).toEqual(["PIN", "Old key"]);
    expect(keep.fields[1]).toMatchObject({ value: "ONE", type: FieldType.Hidden });
    expect(extras).toEqual([two]);
  });

  it("doesn't repeat notes that are part of other notes", () => {
    const { keep } = mergeLogins(
      [
        login({ id: "a", notes: "Two and more", day: 1 }),
        login({ id: "b", notes: "Two", day: 2 }),
        login({ id: "c", notes: "Three", day: 3 }),
        login({ id: "d", notes: "Three ", day: 4 }),
        login({ id: "e", notes: "  ", day: 5 }),
      ],
      undefined,
      undefined,
      "Old key",
    );

    expect(keep.notes).toBe("Three \n\nTwo and more");
  });
});
