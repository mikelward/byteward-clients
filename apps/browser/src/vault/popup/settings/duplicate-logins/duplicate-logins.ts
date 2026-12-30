import { UriMatchStrategy } from "@bitwarden/common/models/domain/domain-service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { CipherRepromptType, CipherType, FieldType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";

/** Logins with the same website and username. */
export interface DuplicateLoginGroup {
  /** The website most of the logins are for. */
  site: string;
  /** The username, or an empty string when there is none. */
  username: string;
  /** The logins, last changed first. */
  logins: CipherView[];
}

/** The result of merging logins: the one to save, and the ones to move to the trash. */
export interface MergedLogins {
  keep: CipherView;
  extras: CipherView[];
}

interface Candidate {
  cipher: CipherView;
  sites: Set<string>;
}

/**
 * Groups the logins with the same username that share a website, directly or through another
 * login. Logins without a username are grouped only when their passwords are the same.
 *
 * The Android app has the same rules, in `DuplicateLogins.kt`.
 */
export function findDuplicateLogins(ciphers: CipherView[]): DuplicateLoginGroup[] {
  const byAccount = new Map<string, Candidate[]>();
  for (const cipher of ciphers.filter(canMerge)) {
    const sites = new Set(cipher.login.uris.map(siteKey).filter((site) => site != null));
    const account = accountKey(cipher);
    if (sites.size > 0 && account != null) {
      byAccount.set(account, [...(byAccount.get(account) ?? []), { cipher, sites }]);
    }
  }

  return [...byAccount.values()]
    .flatMap(linkBySite)
    .flatMap(withOneAttachmentHolder)
    .filter((candidates) => candidates.length > 1)
    .map((candidates) => ({
      site: mostCommonSite(candidates),
      username: username(candidates[0].cipher),
      logins: candidates.map(({ cipher }) => cipher),
    }))
    .sort((a, b) => a.site.localeCompare(b.site) || a.username.localeCompare(b.username));
}

/**
 * Whether these logins can still be merged, by the same rules as when they were grouped. They may
 * have been shared, given a passkey or files, archived or moved to the trash since.
 */
export function canStillBeMerged(ciphers: CipherView[]): boolean {
  return ciphers.every(canMerge) && ciphers.filter((c) => c.hasAttachments).length <= 1;
}

/**
 * Merges logins into one. Files can't be moved between logins, so a login with files is the one to
 * keep. Otherwise it's the one the chosen password and authenticator key came from, so that a copy
 * in the trash still has whatever wasn't chosen. When that can't be so, its own authenticator key
 * is saved in a hidden field with the name given here. Its password goes into its history.
 */
export function mergeLogins(
  logins: CipherView[],
  password: string | undefined,
  totp: string | undefined,
  oldTotpName: string,
): MergedLogins {
  const hasPassword = (cipher: CipherView) => (cipher.login.password || "") === (password || "");
  const hasTotp = (cipher: CipherView) => (cipher.login.totp || "") === (totp || "");
  const [first, ...extras] = [...logins].sort(
    (a, b) =>
      Number(b.hasAttachments) - Number(a.hasAttachments) ||
      Number(hasPassword(b)) - Number(hasPassword(a)) ||
      Number(hasTotp(b)) - Number(hasTotp(a)) ||
      newestFirst(a, b),
  );
  const all = [first, ...extras];

  const login = Object.assign(new LoginView(), first.login);
  login.password = password;
  login.passwordRevisionDate = all.find(hasPassword)?.login.passwordRevisionDate;
  login.totp = totp;
  login.uris = distinctBy(
    all.flatMap((cipher) => cipher.login.uris),
    (uri) => JSON.stringify([uri.uri, uri.match]),
  );

  const keep = Object.assign(new CipherView(), first);
  keep.login = login;
  keep.folderId = all.find((cipher) => cipher.folderId)?.folderId;
  keep.favorite = all.some((cipher) => cipher.favorite);
  keep.reprompt = all.some((cipher) => cipher.reprompt === CipherRepromptType.Password)
    ? CipherRepromptType.Password
    : first.reprompt;
  keep.notes = mergeNotes(all);
  keep.fields = distinctBy(
    all.flatMap((cipher) => cipher.fields ?? []),
    (field: FieldView) => JSON.stringify([field.name, field.value, field.type, field.linkedId]),
  );
  if (first.login.totp && !hasTotp(first)) {
    const oldTotp = new FieldView();
    oldTotp.name = oldTotpName;
    oldTotp.value = first.login.totp;
    oldTotp.type = FieldType.Hidden;
    keep.fields.push(oldTotp);
  }
  return { keep, extras };
}

/**
 * Shared logins, logins with passkeys, and anything archived, in the trash or not fully readable
 * are left alone.
 */
function canMerge(cipher: CipherView): boolean {
  return (
    cipher.type === CipherType.Login &&
    !cipher.organizationId &&
    !cipher.isDeleted &&
    !cipher.isArchived &&
    !cipher.partial &&
    !cipher.decryptionFailure &&
    !cipher.login.hasFido2Credentials
  );
}

/**
 * The website or app an address is for, or undefined when there isn't one to compare. Addresses on
 * the same registrable domain are the same website. IP addresses and local names are the same only
 * with the same port, since each port is often a different server.
 */
function siteKey(uri: LoginUriView): string | undefined {
  const address = uri.uri?.trim().toLowerCase();
  if (!address || uri.match === UriMatchStrategy.RegularExpression) {
    return undefined;
  }
  const isWeb = !address.includes("://") || /^https?:\/\//.test(address);
  const host = isWeb ? Utils.getHost(address) : null;
  if (!host) {
    return address;
  }
  const domain = Utils.getDomain(address);
  return domain && isDomainName(domain) ? domain : host;
}

/** Whether this is a name such as `example.com`, and not an IP address or a local name. */
function isDomainName(domain: string): boolean {
  return domain.includes(".") && !/^\d+$/.test(domain.slice(domain.lastIndexOf(".") + 1));
}

function username(cipher: CipherView): string {
  return cipher.login.username?.trim() ?? "";
}

function accountKey(cipher: CipherView): string | undefined {
  const name = username(cipher).toLowerCase();
  if (name) {
    return JSON.stringify([name]);
  }
  return cipher.login.password ? JSON.stringify(["", cipher.login.password]) : undefined;
}

function linkBySite(candidates: Candidate[]): Candidate[][] {
  let groups: Candidate[][] = [];
  for (const candidate of [...candidates].sort((a, b) => newestFirst(a.cipher, b.cipher))) {
    const isLinked = (group: Candidate[]) =>
      group.some(({ sites }) => [...sites].some((site) => candidate.sites.has(site)));
    groups = [
      ...groups.filter((group) => !isLinked(group)),
      [...groups.filter(isLinked).flat(), candidate],
    ];
  }
  return groups;
}

/**
 * Two logins that both have files can't become one, so only the one changed last stays. The logins
 * left may have been linked only through one that was taken out, so there can be several groups.
 */
function withOneAttachmentHolder(candidates: Candidate[]): Candidate[][] {
  const sorted = [...candidates].sort((a, b) => newestFirst(a.cipher, b.cipher));
  const holder = sorted.find(({ cipher }) => cipher.hasAttachments);
  const remaining = sorted.filter((c) => !c.cipher.hasAttachments || c === holder);
  return linkBySite(remaining).map((group) =>
    group.sort((a, b) => newestFirst(a.cipher, b.cipher)),
  );
}

function mostCommonSite(candidates: Candidate[]): string {
  const counts = new Map<string, number>();
  for (const site of candidates.flatMap(({ sites }) => [...sites])) {
    counts.set(site, (counts.get(site) ?? 0) + 1);
  }
  const [[site]] = [...counts].sort(
    ([a, aCount], [b, bCount]) =>
      bCount - aCount ||
      // A web address reads better than an app's ID.
      Number(a.includes("://")) - Number(b.includes("://")) ||
      a.localeCompare(b),
  );
  return site;
}

function mergeNotes(ciphers: CipherView[]): string | undefined {
  const all = distinctBy(
    ciphers.map(({ notes }) => notes ?? "").filter((notes) => notes.trim()),
    (notes) => notes.trim(),
  );
  const isInAnother = (notes: string) =>
    all.some((other) => other !== notes && other.includes(notes.trim()));
  return all.filter((notes) => !isInAnother(notes)).join("\n\n") || undefined;
}

function newestFirst(a: CipherView, b: CipherView): number {
  return b.revisionDate.getTime() - a.revisionDate.getTime();
}

/** The items without repeats, keeping the first of each. */
function distinctBy<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(key(item)) && seen.add(key(item)));
}
