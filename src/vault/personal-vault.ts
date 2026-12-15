import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { SecretVault } from '../connections/secret-vault.js';
import { ensureGituHome } from '../workspace/home.js';

export type PersonalVaultCategory = 'login' | 'card' | 'identity' | 'note';

export interface PersonalVaultCustomField {
  key: string;
  label: string;
  value: string;
  secret: boolean;
}

export interface PersonalVaultFields {
  // Login
  username?: string;
  email?: string;
  password?: string;
  // Card
  cardholderName?: string;
  cardNumber?: string;
  expMonth?: string;
  expYear?: string;
  cvv?: string;
  billingZip?: string;
  billingAddress?: string;
  // Identity
  fullName?: string;
  phone?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  company?: string;
  // Shared / Note
  notes?: string;
  customFields?: PersonalVaultCustomField[];
}

export interface PersonalVaultItem {
  id: string;
  category: PersonalVaultCategory;
  label: string;
  sites: string[];
  fields: PersonalVaultFields;
  createdAt: string;
  updatedAt: string;
}

export interface PersonalVaultFieldSummary {
  field: string;
  label: string;
  secret: boolean;
  preview?: string;
  hasValue: boolean;
}

export interface PersonalVaultItemMeta {
  id: string;
  category: PersonalVaultCategory;
  label: string;
  sites: string[];
  summary: string;
  cardBrand?: string;
  cardLast4?: string;
  fields: PersonalVaultFieldSummary[];
  createdAt: string;
  updatedAt: string;
}

export interface PersonalVaultPolicy {
  agentAccessEnabled: boolean;
  enforceSiteMatch: boolean;
  blockInsecureHttp: boolean;
}

export interface ResolvedVaultField {
  itemId: string;
  itemLabel: string;
  category: PersonalVaultCategory;
  sites: string[];
  field: string;
  label: string;
  value: string;
  secret: boolean;
}

const VALID_CATEGORIES = new Set<PersonalVaultCategory>(['login', 'card', 'identity', 'note']);

const SECRET_STRING_KEYS = new Set<keyof PersonalVaultFields>([
  'password',
  'cardNumber',
  'cvv',
]);

const DEFAULT_POLICY: PersonalVaultPolicy = {
  agentAccessEnabled: true,
  enforceSiteMatch: false,
  blockInsecureHttp: true,
};

function digitsOnly(raw: string): string {
  return String(raw ?? '').replace(/\D+/g, '');
}

export function detectCardBrand(digits: string): string {
  const clean = digitsOnly(digits);
  if (!clean) return 'Card';
  if (/^4/.test(clean)) return 'Visa';
  if (/^(5[1-5]|2(2[2-9]|[3-6]\d|7[01]|720))/.test(clean)) return 'Mastercard';
  if (/^3[47]/.test(clean)) return 'Amex';
  if (/^(6011|65|64[4-9])/.test(clean)) return 'Discover';
  if (/^35(2[89]|[3-8]\d)/.test(clean)) return 'JCB';
  if (/^3(0[0-5]|[68])/.test(clean)) return 'Diners';
  return 'Card';
}

export function cardLast4(digits: string): string {
  const clean = digitsOnly(digits);
  return clean.length >= 4 ? clean.slice(-4) : '';
}

export function normalizeSiteHost(raw: string): string {
  const trimmed = String(raw ?? '').trim().toLowerCase();
  if (!trimmed) return '';
  let host = trimmed;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(host)) {
    try {
      host = new URL(host).hostname.toLowerCase();
    } catch {
      return '';
    }
  } else {
    host = host.split('/')[0] ?? '';
    // Strip optional port (avoid stripping IPv6 brackets unless bracketed)
    if (host.startsWith('[')) {
      const end = host.indexOf(']');
      host = end > 0 ? host.slice(1, end) : host;
    } else {
      host = host.split(':')[0] ?? '';
    }
  }
  host = host.replace(/^www\./, '').replace(/\.+$/, '');
  return host;
}

export function siteMatchesUrl(sites: string[], targetUrl: string): boolean {
  const normalizedSites = (sites ?? []).map(normalizeSiteHost).filter(Boolean);
  if (normalizedSites.length === 0) return true;
  const targetHost = normalizeSiteHost(targetUrl);
  if (!targetHost) return false;
  return normalizedSites.some((site) => targetHost === site || targetHost.endsWith(`.${site}`));
}

export function isSafeFillUrl(
  targetUrl: string,
  blockInsecureHttp: boolean,
): { ok: boolean; reason?: string; origin?: string } {
  const raw = String(targetUrl ?? '').trim();
  if (!raw) {
    return { ok: false, reason: 'Open a website in the browser before filling vault data.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, reason: 'The active browser page does not have a valid HTTP(S) URL.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: `Unsupported protocol "${parsed.protocol}". Open an HTTPS website first.` };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Refused to fill on a URL containing embedded credentials.' };
  }
  if (blockInsecureHttp && parsed.protocol === 'http:') {
    const host = parsed.hostname.toLowerCase();
    const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
    if (!isLoopback) {
      return {
        ok: false,
        reason: `Refused to paste secrets on insecure http://${parsed.host}. Navigate to https:// or disable "Require HTTPS for secrets" in Settings -> Vault.`,
      };
    }
  }
  return { ok: true, origin: parsed.origin };
}

function cleanOptionalString(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function sanitizeCustomFields(raw: unknown): PersonalVaultCustomField[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PersonalVaultCustomField[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const label = typeof rec['label'] === 'string' ? rec['label'].trim() : '';
    const keyRaw = typeof rec['key'] === 'string' && rec['key'].trim() ? rec['key'].trim() : label;
    const key = keyRaw
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 64);
    const value = typeof rec['value'] === 'string' ? rec['value'] : '';
    const secret = rec['secret'] !== false;
    if (!label && !key) continue;
    if (!value) continue;
    out.push({
      key: key || `field_${out.length + 1}`,
      label: label || key || `Field ${out.length + 1}`,
      value,
      secret,
    });
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeFields(raw: unknown): PersonalVaultFields {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: PersonalVaultFields = {};
  const stringKeys: Array<keyof Omit<PersonalVaultFields, 'customFields'>> = [
    'username',
    'email',
    'password',
    'cardholderName',
    'cardNumber',
    'expMonth',
    'expYear',
    'cvv',
    'billingZip',
    'billingAddress',
    'fullName',
    'phone',
    'addressLine1',
    'addressLine2',
    'city',
    'state',
    'postalCode',
    'country',
    'company',
    'notes',
  ];
  for (const key of stringKeys) {
    const cleaned = cleanOptionalString(src[key]);
    if (cleaned !== undefined) {
      out[key] = cleaned;
    }
  }
  const custom = sanitizeCustomFields(src['customFields']);
  if (custom) out.customFields = custom;
  return out;
}

function normalizeSites(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const host = normalizeSiteHost(entry);
    if (host && !seen.has(host)) {
      seen.add(host);
      out.push(host);
    }
  }
  return out;
}

function formatExpiry(month?: string, year?: string): string {
  const m = (month ?? '').replace(/\D+/g, '').padStart(2, '0').slice(-2);
  const yRaw = (year ?? '').replace(/\D+/g, '');
  if (!m || !yRaw) return '';
  const y2 = yRaw.length >= 2 ? yRaw.slice(-2) : yRaw.padStart(2, '0');
  return `${m}/${y2}`;
}

function formatExpiryFull(month?: string, year?: string): string {
  const m = (month ?? '').replace(/\D+/g, '').padStart(2, '0').slice(-2);
  const yRaw = (year ?? '').replace(/\D+/g, '');
  if (!m || !yRaw) return '';
  const y4 = yRaw.length === 2 ? `20${yRaw}` : yRaw.slice(-4);
  return `${m}/${y4}`;
}

function summarizeItem(item: PersonalVaultItem): PersonalVaultItemMeta {
  const f = item.fields;
  const fields: PersonalVaultFieldSummary[] = [];
  const add = (field: string, label: string, val: string | undefined, secret: boolean, previewOverride?: string) => {
    if (!val) return;
    fields.push({
      field,
      label,
      secret,
      hasValue: true,
      ...(secret ? {} : { preview: (previewOverride ?? val).slice(0, 80) }),
    });
  };

  let cardBrand: string | undefined;
  let cardLast4Val: string | undefined;

  if (item.category === 'login') {
    add('username', 'Username', f.username, false);
    add('email', 'Email', f.email, false);
    add('password', 'Password', f.password, true);
    add('notes', 'Notes', f.notes, false);
  } else if (item.category === 'card') {
    const digits = digitsOnly(f.cardNumber ?? '');
    cardBrand = digits ? detectCardBrand(digits) : undefined;
    cardLast4Val = digits ? cardLast4(digits) : undefined;
    add('cardholderName', 'Cardholder name', f.cardholderName, false);
    if (f.cardNumber) {
      fields.push({
        field: 'cardNumber',
        label: 'Card number',
        secret: true,
        hasValue: true,
        ...(cardLast4Val ? { preview: `•••• ${cardLast4Val}` } : {}),
      });
    }
    add('expMonth', 'Expiry month', f.expMonth, false);
    add('expYear', 'Expiry year', f.expYear, false);
    const exp = formatExpiry(f.expMonth, f.expYear);
    if (exp) add('expDate', 'Expiry (MM/YY)', exp, false);
    add('cvv', 'Security code (CVV)', f.cvv, true);
    add('billingZip', 'Billing ZIP', f.billingZip, false);
    add('billingAddress', 'Billing address', f.billingAddress, false);
    add('notes', 'Notes', f.notes, false);
  } else if (item.category === 'identity') {
    add('fullName', 'Full name', f.fullName, false);
    add('email', 'Email', f.email, false);
    add('phone', 'Phone', f.phone, false);
    add('addressLine1', 'Street address', f.addressLine1, false);
    add('addressLine2', 'Address line 2', f.addressLine2, false);
    add('city', 'City', f.city, false);
    add('state', 'State / Province', f.state, false);
    add('postalCode', 'Postal code', f.postalCode, false);
    add('country', 'Country', f.country, false);
    add('company', 'Company', f.company, false);
    add('notes', 'Notes', f.notes, false);
  } else {
    add('notes', 'Secure note', f.notes, true);
  }

  for (const cf of f.customFields ?? []) {
    fields.push({
      field: `custom:${cf.key}`,
      label: cf.label,
      secret: cf.secret,
      hasValue: Boolean(cf.value),
      ...(cf.secret ? {} : { preview: cf.value.slice(0, 80) }),
    });
  }

  let summary = '';
  if (item.category === 'login') {
    const account = f.username || f.email || (f.password ? 'Password saved' : 'Login');
    const site = item.sites[0] ? ` · ${item.sites[0]}` : '';
    summary = `${account}${site}`;
  } else if (item.category === 'card') {
    const exp = formatExpiry(f.expMonth, f.expYear);
    const tail = cardLast4Val ? `•••• ${cardLast4Val}` : 'Card saved';
    summary = [cardBrand || 'Card', tail, exp].filter(Boolean).join(' · ');
  } else if (item.category === 'identity') {
    summary = [f.fullName, f.email, f.city].filter(Boolean).join(' · ') || 'Identity';
  } else {
    const customCount = f.customFields?.length ?? 0;
    summary = customCount > 0 ? `Secure note · ${customCount} custom field${customCount === 1 ? '' : 's'}` : 'Encrypted note';
  }

  return {
    id: item.id,
    category: item.category,
    label: item.label,
    sites: item.sites,
    summary,
    ...(cardBrand ? { cardBrand } : {}),
    ...(cardLast4Val ? { cardLast4: cardLast4Val } : {}),
    fields,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

function cardNumberVariants(rawCardNumber: string): string[] {
  const digits = digitsOnly(rawCardNumber);
  const out = new Set<string>();
  if (rawCardNumber.trim().length >= 4) out.add(rawCardNumber.trim());
  if (digits.length >= 8) {
    out.add(digits);
    const groups4 = digits.match(/.{1,4}/g);
    if (groups4 && groups4.length > 1) {
      out.add(groups4.join(' '));
      out.add(groups4.join('-'));
    }
  }
  return [...out];
}

/**
 * Encrypted owner-managed Personal Vault for website logins, payment cards,
 * identities, and secure notes. Kept strictly separate from VaultService / env vars
 * so personal credentials never enter shell environments or agent transcripts.
 */
export class PersonalVaultStore {
  private readonly root: string;
  private readonly vault: SecretVault;
  private readonly policyFile: string;

  constructor(vaultRoot?: string) {
    this.root = vaultRoot ?? path.join(ensureGituHome().settings, 'PersonalVault');
    mkdirSync(this.root, { recursive: true });
    this.vault = new SecretVault(this.root);
    this.policyFile = path.join(this.root, 'policy.json');
  }

  private assertValidId(id: string): string {
    const trimmed = String(id ?? '').trim();
    if (!/^pv-[A-Za-z0-9_-]{3,120}$/.test(trimmed)) {
      throw new Error('Invalid Personal Vault item id.');
    }
    return trimmed;
  }

  getPolicy(): PersonalVaultPolicy {
    try {
      if (!existsSync(this.policyFile)) return { ...DEFAULT_POLICY };
      const raw = JSON.parse(readFileSync(this.policyFile, 'utf8')) as Partial<PersonalVaultPolicy>;
      return {
        agentAccessEnabled: raw.agentAccessEnabled !== false,
        enforceSiteMatch: raw.enforceSiteMatch === true,
        blockInsecureHttp: raw.blockInsecureHttp !== false,
      };
    } catch {
      return { ...DEFAULT_POLICY };
    }
  }

  setPolicy(patch: Partial<PersonalVaultPolicy>): PersonalVaultPolicy {
    const cur = this.getPolicy();
    const next: PersonalVaultPolicy = {
      agentAccessEnabled: typeof patch.agentAccessEnabled === 'boolean' ? patch.agentAccessEnabled : cur.agentAccessEnabled,
      enforceSiteMatch: typeof patch.enforceSiteMatch === 'boolean' ? patch.enforceSiteMatch : cur.enforceSiteMatch,
      blockInsecureHttp: typeof patch.blockInsecureHttp === 'boolean' ? patch.blockInsecureHttp : cur.blockInsecureHttp,
    };
    mkdirSync(this.root, { recursive: true });
    writeFileSync(this.policyFile, JSON.stringify(next, null, 2), { mode: 0o600 });
    return next;
  }

  list(filter?: { category?: PersonalVaultCategory; query?: string; site?: string }): PersonalVaultItemMeta[] {
    const ids = this.vault.list().filter((id) => id.startsWith('pv-'));
    const out: PersonalVaultItemMeta[] = [];
    const q = filter?.query?.trim().toLowerCase() ?? '';
    const siteFilter = filter?.site ? normalizeSiteHost(filter.site) : '';
    for (const id of ids) {
      try {
        const item = this.vault.read<PersonalVaultItem>(id);
        if (!item || !item.id || !VALID_CATEGORIES.has(item.category)) continue;
        if (filter?.category && item.category !== filter.category) continue;
        if (siteFilter && item.sites.length > 0 && !siteMatchesUrl(item.sites, `https://${siteFilter}`)) continue;
        const meta = summarizeItem(item);
        if (q) {
          const hay = [meta.label, meta.category, meta.summary, ...meta.sites, ...meta.fields.map((f) => `${f.label} ${f.preview ?? ''}`)]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) continue;
        }
        out.push(meta);
      } catch {
        // Skip unreadable entry
      }
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.label.localeCompare(b.label));
  }

  getFull(id: string): PersonalVaultItem | undefined {
    const key = this.assertValidId(id);
    const entry = this.vault.read<PersonalVaultItem>(key);
    if (!entry || !VALID_CATEGORIES.has(entry.category)) return undefined;
    return entry;
  }

  getMeta(id: string): PersonalVaultItemMeta | undefined {
    const full = this.getFull(id);
    return full ? summarizeItem(full) : undefined;
  }

  create(input: {
    category: PersonalVaultCategory;
    label: string;
    sites?: string[];
    fields: PersonalVaultFields;
  }): PersonalVaultItemMeta {
    if (!VALID_CATEGORIES.has(input.category)) {
      throw new Error('Category must be login, card, identity, or note.');
    }
    const label = String(input.label ?? '').trim();
    if (!label) throw new Error('Item label is required.');
    const fields = sanitizeFields(input.fields);
    if (Object.keys(fields).length === 0) {
      throw new Error('Enter at least one field value to store in the vault.');
    }
    const now = new Date().toISOString();
    const id = `pv-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
    const item: PersonalVaultItem = {
      id,
      category: input.category,
      label,
      sites: normalizeSites(input.sites),
      fields,
      createdAt: now,
      updatedAt: now,
    };
    this.vault.save(id, item);
    this.secretValuesCache = undefined;
    return summarizeItem(item);
  }

  update(
    id: string,
    input: { label?: string; sites?: string[]; fields?: PersonalVaultFields },
  ): PersonalVaultItemMeta | undefined {
    const key = this.assertValidId(id);
    const existing = this.getFull(key);
    if (!existing) return undefined;

    const label = input.label !== undefined ? String(input.label).trim() : existing.label;
    if (!label) throw new Error('Item label is required.');

    const sites = input.sites !== undefined ? normalizeSites(input.sites) : existing.sites;
    let mergedFields: PersonalVaultFields = { ...existing.fields };

    if (input.fields !== undefined) {
      const raw = input.fields as Record<string, unknown>;
      const next: PersonalVaultFields = { ...existing.fields };
      const allStringKeys: Array<keyof Omit<PersonalVaultFields, 'customFields'>> = [
        'username',
        'email',
        'password',
        'cardholderName',
        'cardNumber',
        'expMonth',
        'expYear',
        'cvv',
        'billingZip',
        'billingAddress',
        'fullName',
        'phone',
        'addressLine1',
        'addressLine2',
        'city',
        'state',
        'postalCode',
        'country',
        'company',
        'notes',
      ];

      for (const fieldKey of allStringKeys) {
        if (!Object.prototype.hasOwnProperty.call(raw, fieldKey)) continue;
        const val = cleanOptionalString(raw[fieldKey]);
        const isSecretKey = SECRET_STRING_KEYS.has(fieldKey) || (existing.category === 'note' && fieldKey === 'notes');
        if (val !== undefined) {
          next[fieldKey] = val;
        } else if (!isSecretKey) {
          delete next[fieldKey];
        }
        // Blank secret strings preserve existing encrypted secret so metadata edits never wipe secrets.
      }

      if (Object.prototype.hasOwnProperty.call(raw, 'customFields')) {
        if (Array.isArray(raw['customFields'])) {
          const prevByKey = new Map((existing.fields.customFields ?? []).map((cf) => [cf.key, cf]));
          const updatedCustom: PersonalVaultCustomField[] = [];
          for (const entry of raw['customFields'] as Array<Record<string, unknown>>) {
            if (!entry || typeof entry !== 'object') continue;
            const cLabel = typeof entry['label'] === 'string' ? entry['label'].trim() : '';
            const cKeyRaw = typeof entry['key'] === 'string' && entry['key'].trim() ? entry['key'].trim() : cLabel;
            const cKey = cKeyRaw.toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64);
            if (!cLabel && !cKey) continue;
            const cSecret = entry['secret'] !== false;
            const cVal = typeof entry['value'] === 'string' ? entry['value'] : '';
            const prev = prevByKey.get(cKey);
            const effectiveVal = cVal || (cSecret && prev ? prev.value : '');
            if (!effectiveVal) continue;
            updatedCustom.push({
              key: cKey || `field_${updatedCustom.length + 1}`,
              label: cLabel || cKey || `Field ${updatedCustom.length + 1}`,
              value: effectiveVal,
              secret: cSecret,
            });
          }
          if (updatedCustom.length > 0) next.customFields = updatedCustom;
          else delete next.customFields;
        } else {
          delete next.customFields;
        }
      }
      mergedFields = next;
    }

    const updated: PersonalVaultItem = {
      ...existing,
      label,
      sites,
      fields: mergedFields,
      updatedAt: new Date().toISOString(),
    };
    this.vault.save(key, updated);
    this.secretValuesCache = undefined;
    return summarizeItem(updated);
  }

  delete(id: string): boolean {
    const key = this.assertValidId(id);
    if (!this.vault.read(key)) return false;
    this.vault.remove(key);
    this.secretValuesCache = undefined;
    return true;
  }

  resolveField(itemId: string, fieldName: string): ResolvedVaultField | undefined {
    const item = this.getFull(itemId);
    if (!item) return undefined;
    const rawName = String(fieldName ?? '').trim();
    if (!rawName) return undefined;
    const norm = rawName.toLowerCase().replace(/[\s_-]+/g, '');
    const f = item.fields;

    const make = (field: string, label: string, value: string | undefined, secret: boolean): ResolvedVaultField | undefined =>
      value
        ? {
            itemId: item.id,
            itemLabel: item.label,
            category: item.category,
            sites: item.sites,
            field,
            label,
            value,
            secret,
          }
        : undefined;

    // Explicit custom field lookup first (`custom:<key>` or matching custom key/label)
    if (rawName.toLowerCase().startsWith('custom:')) {
      const targetKey = rawName.slice(7).trim().toLowerCase();
      const match = (f.customFields ?? []).find(
        (cf) => cf.key.toLowerCase() === targetKey || cf.label.toLowerCase() === targetKey,
      );
      if (match) return make(`custom:${match.key}`, match.label, match.value, match.secret);
    }

    const expDate = formatExpiry(f.expMonth, f.expYear);
    const expDateFull = formatExpiryFull(f.expMonth, f.expYear);

    const aliasMap: Record<string, () => ResolvedVaultField | undefined> = {
      username: () => make('username', 'Username', f.username ?? f.email, false),
      user: () => make('username', 'Username', f.username ?? f.email, false),
      login: () => make('username', 'Username', f.username ?? f.email, false),
      email: () => make('email', 'Email', f.email ?? f.username, false),
      password: () => make('password', 'Password', f.password, true),
      pass: () => make('password', 'Password', f.password, true),
      cardholdername: () => make('cardholderName', 'Cardholder name', f.cardholderName ?? f.fullName, false),
      holder: () => make('cardholderName', 'Cardholder name', f.cardholderName ?? f.fullName, false),
      name: () =>
        item.category === 'card'
          ? make('cardholderName', 'Cardholder name', f.cardholderName ?? f.fullName, false)
          : make('fullName', 'Full name', f.fullName ?? f.cardholderName, false),
      fullname: () => make('fullName', 'Full name', f.fullName, false),
      cardnumber: () => make('cardNumber', 'Card number', f.cardNumber, true),
      number: () => make('cardNumber', 'Card number', f.cardNumber, true),
      card: () => make('cardNumber', 'Card number', f.cardNumber, true),
      expmonth: () => make('expMonth', 'Expiry month', f.expMonth, false),
      month: () => make('expMonth', 'Expiry month', f.expMonth, false),
      expyear: () => make('expYear', 'Expiry year', f.expYear, false),
      year: () => make('expYear', 'Expiry year', f.expYear, false),
      expdate: () => make('expDate', 'Expiry (MM/YY)', expDate || undefined, false),
      expiry: () => make('expDate', 'Expiry (MM/YY)', expDate || undefined, false),
      exp: () => make('expDate', 'Expiry (MM/YY)', expDate || undefined, false),
      expdatefull: () => make('expDateFull', 'Expiry (MM/YYYY)', expDateFull || undefined, false),
      cvv: () => make('cvv', 'Security code (CVV)', f.cvv, true),
      cvc: () => make('cvv', 'Security code (CVV)', f.cvv, true),
      securitycode: () => make('cvv', 'Security code (CVV)', f.cvv, true),
      billingzip: () => make('billingZip', 'Billing ZIP', f.billingZip ?? f.postalCode, false),
      zip: () =>
        item.category === 'card'
          ? make('billingZip', 'Billing ZIP', f.billingZip ?? f.postalCode, false)
          : make('postalCode', 'Postal code', f.postalCode ?? f.billingZip, false),
      postalcode: () => make('postalCode', 'Postal code', f.postalCode ?? f.billingZip, false),
      billingaddress: () => make('billingAddress', 'Billing address', f.billingAddress ?? f.addressLine1, false),
      address: () =>
        item.category === 'card'
          ? make('billingAddress', 'Billing address', f.billingAddress ?? f.addressLine1, false)
          : make('addressLine1', 'Street address', f.addressLine1 ?? f.billingAddress, false),
      addressline1: () => make('addressLine1', 'Street address', f.addressLine1, false),
      addressline2: () => make('addressLine2', 'Address line 2', f.addressLine2, false),
      phone: () => make('phone', 'Phone', f.phone, false),
      city: () => make('city', 'City', f.city, false),
      state: () => make('state', 'State / Province', f.state, false),
      country: () => make('country', 'Country', f.country, false),
      company: () => make('company', 'Company', f.company, false),
      notes: () => make('notes', item.category === 'note' ? 'Secure note' : 'Notes', f.notes, item.category === 'note'),
      note: () => make('notes', item.category === 'note' ? 'Secure note' : 'Notes', f.notes, item.category === 'note'),
    };

    const resolved = aliasMap[norm]?.();
    if (resolved) return resolved;

    const customMatch = (f.customFields ?? []).find(
      (cf) =>
        cf.key.toLowerCase().replace(/[\s_-]+/g, '') === norm ||
        cf.label.toLowerCase().replace(/[\s_-]+/g, '') === norm,
    );
    if (customMatch) {
      return make(`custom:${customMatch.key}`, customMatch.label, customMatch.value, customMatch.secret);
    }
    return undefined;
  }

  private secretValuesCache?: string[];

  collectSecretValues(): string[] {
    if (this.secretValuesCache !== undefined) return this.secretValuesCache;
    const ids = this.vault.list().filter((id) => id.startsWith('pv-'));
    const secrets = new Set<string>();
    for (const id of ids) {
      try {
        const item = this.vault.read<PersonalVaultItem>(id);
        if (!item?.fields) continue;
        const f = item.fields;
        if (f.password && f.password.length >= 4) secrets.add(f.password);
        if (f.cardNumber) {
          for (const variant of cardNumberVariants(f.cardNumber)) {
            if (variant.length >= 4) secrets.add(variant);
          }
        }
        if (f.cvv && f.cvv.length >= 4) secrets.add(f.cvv);
        if (item.category === 'note' && f.notes && f.notes.length >= 4) secrets.add(f.notes);
        for (const cf of f.customFields ?? []) {
          if (cf.secret && cf.value && cf.value.length >= 4) secrets.add(cf.value);
        }
      } catch {
        // Ignore unreadable entry
      }
    }
    const sorted = [...secrets].sort((a, b) => b.length - a.length);
    this.secretValuesCache = sorted;
    return sorted;
  }

  redact(text: string): string {
    if (!text || typeof text !== 'string') return text;
    let out = text;
    for (const secret of this.collectSecretValues()) {
      if (secret && out.includes(secret)) {
        out = out.split(secret).join('[REDACTED_VAULT]');
      }
    }
    return out;
  }
}

let defaultPersonalVault: PersonalVaultStore | undefined;

export function getPersonalVault(): PersonalVaultStore {
  if (!defaultPersonalVault) {
    defaultPersonalVault = new PersonalVaultStore();
  }
  return defaultPersonalVault;
}

export function resetPersonalVaultForTest(): void {
  defaultPersonalVault = undefined;
}
