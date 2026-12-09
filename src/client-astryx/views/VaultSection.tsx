import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Divider} from '@astryxdesign/core/Divider';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {IconButton} from '@astryxdesign/core/IconButton';
import {
  HStack,
  Layout,
  LayoutContent,
  LayoutFooter,
  StackItem,
  VStack,
} from '@astryxdesign/core/Layout';
import {List, ListItem} from '@astryxdesign/core/List';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@astryxdesign/core/SegmentedControl';
import {Switch} from '@astryxdesign/core/Switch';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {getHostBridge} from '../bridge';
import {
  AppIcon,
  CreditCard,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  User,
} from '../components/AppIcons';

type VaultCategory = 'login' | 'card' | 'identity' | 'note';

interface VaultPolicy {
  agentAccessEnabled: boolean;
  enforceSiteMatch: boolean;
  blockInsecureHttp: boolean;
}

interface VaultFieldSummary {
  field: string;
  label: string;
  secret: boolean;
  preview?: string;
  hasValue: boolean;
}

interface VaultItemMeta {
  id: string;
  category: VaultCategory;
  label: string;
  sites: string[];
  summary: string;
  cardBrand?: string;
  cardLast4?: string;
  fields: VaultFieldSummary[];
  createdAt: string;
  updatedAt: string;
}

interface VaultCustomField {
  key: string;
  label: string;
  value: string;
  secret: boolean;
}

interface VaultItemFields {
  username?: string;
  email?: string;
  password?: string;
  cardholderName?: string;
  cardNumber?: string;
  expMonth?: string;
  expYear?: string;
  cvv?: string;
  billingZip?: string;
  billingAddress?: string;
  fullName?: string;
  phone?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  company?: string;
  notes?: string;
  customFields?: VaultCustomField[];
}

interface VaultItemFull {
  id: string;
  category: VaultCategory;
  label: string;
  sites: string[];
  fields: VaultItemFields;
  createdAt: string;
  updatedAt: string;
}

function categoryIcon(category: VaultCategory) {
  switch (category) {
    case 'login':
      return KeyRound;
    case 'card':
      return CreditCard;
    case 'identity':
      return User;
    case 'note':
      return FileText;
  }
}

function categoryLabel(category: VaultCategory): string {
  switch (category) {
    case 'login':
      return 'Login';
    case 'card':
      return 'Card';
    case 'identity':
      return 'Identity';
    case 'note':
      return 'Secure Note';
  }
}

export function VaultSection() {
  const host = getHostBridge();
  const isCompact = useMediaQuery('(max-width: 720px)');

  const [items, setItems] = useState<VaultItemMeta[]>([]);
  const [policy, setPolicy] = useState<VaultPolicy>({
    agentAccessEnabled: true,
    enforceSiteMatch: false,
    blockInsecureHttp: true,
  });
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Add / Edit dialog state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingMeta, setEditingMeta] = useState<VaultItemMeta | null>(null);
  const [revealedLoaded, setRevealedLoaded] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [showSecrets, setShowSecrets] = useState(false);

  const [category, setCategory] = useState<VaultCategory>('login');
  const [label, setLabel] = useState('');
  const [sitesInput, setSitesInput] = useState('');

  // Login fields
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Card fields
  const [cardholderName, setCardholderName] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [expMonth, setExpMonth] = useState('');
  const [expYear, setExpYear] = useState('');
  const [cvv, setCvv] = useState('');
  const [billingZip, setBillingZip] = useState('');
  const [billingAddress, setBillingAddress] = useState('');

  // Identity fields
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [addressLine2, setAddressLine2] = useState('');
  const [city, setCity] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [country, setCountry] = useState('');
  const [company, setCompany] = useState('');

  // Shared / Notes / Custom
  const [notes, setNotes] = useState('');
  const [customFields, setCustomFields] = useState<VaultCustomField[]>([]);

  // Delete confirmation dialog
  const [deletingItem, setDeletingItem] = useState<VaultItemMeta | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const loadVault = useCallback(
    async (quiet = false) => {
      if (!host) return;
      if (!quiet) setLoading(true);
      try {
        const res = await host.api<{items: VaultItemMeta[]; policy: VaultPolicy}>(
          '/api/vault/items',
        );
        setItems(Array.isArray(res.items) ? res.items : []);
        if (res.policy) setPolicy(res.policy);
        setErrorMsg('');
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Could not load Personal Vault.',
        );
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [host],
  );

  useEffect(() => {
    void loadVault(false);
  }, [loadVault]);

  const updatePolicy = async (patch: Partial<VaultPolicy>) => {
    if (!host) return;
    const optimistic = {...policy, ...patch};
    setPolicy(optimistic);
    try {
      const res = await host.api<{ok: boolean; policy: VaultPolicy}>(
        '/api/vault/policy',
        {
          method: 'POST',
          headers: {'content-type': 'application/json'},
          body: JSON.stringify(patch),
        },
      );
      if (res.policy) setPolicy(res.policy);
      host.toast('Vault autofill settings saved');
    } catch (err) {
      void loadVault(true);
      host.toast(
        err instanceof Error ? err.message : 'Could not save Vault policy.',
        true,
      );
    }
  };

  const resetForm = (nextCategory: VaultCategory = 'login') => {
    setCategory(nextCategory);
    setLabel('');
    setSitesInput('');
    setUsername('');
    setEmail('');
    setPassword('');
    setCardholderName('');
    setCardNumber('');
    setExpMonth('');
    setExpYear('');
    setCvv('');
    setBillingZip('');
    setBillingAddress('');
    setFullName('');
    setPhone('');
    setAddressLine1('');
    setAddressLine2('');
    setCity('');
    setStateRegion('');
    setPostalCode('');
    setCountry('');
    setCompany('');
    setNotes('');
    setCustomFields([]);
    setShowSecrets(false);
    setFormError('');
    setRevealedLoaded(false);
  };

  const openCreate = (initialCategory: VaultCategory = 'login') => {
    setEditingMeta(null);
    resetForm(initialCategory);
    setEditorOpen(true);
  };

  const applyFieldsToForm = (fields: VaultItemFields) => {
    setUsername(fields.username || '');
    setEmail(fields.email || '');
    setPassword(fields.password || '');
    setCardholderName(fields.cardholderName || '');
    setCardNumber(fields.cardNumber || '');
    setExpMonth(fields.expMonth || '');
    setExpYear(fields.expYear || '');
    setCvv(fields.cvv || '');
    setBillingZip(fields.billingZip || '');
    setBillingAddress(fields.billingAddress || '');
    setFullName(fields.fullName || '');
    setPhone(fields.phone || '');
    setAddressLine1(fields.addressLine1 || '');
    setAddressLine2(fields.addressLine2 || '');
    setCity(fields.city || '');
    setStateRegion(fields.state || '');
    setPostalCode(fields.postalCode || '');
    setCountry(fields.country || '');
    setCompany(fields.company || '');
    setNotes(fields.notes || '');
    setCustomFields(Array.isArray(fields.customFields) ? fields.customFields : []);
  };

  const openEdit = (item: VaultItemMeta) => {
    setEditingMeta(item);
    resetForm(item.category);
    setLabel(item.label);
    setSitesInput(item.sites.join(', '));
    const previewMap = new Map(item.fields.map(f => [f.field, f.preview || '']));
    setUsername(previewMap.get('username') || '');
    setEmail(previewMap.get('email') || '');
    setCardholderName(previewMap.get('cardholderName') || '');
    setExpMonth(previewMap.get('expMonth') || '');
    setExpYear(previewMap.get('expYear') || '');
    setBillingZip(previewMap.get('billingZip') || '');
    setBillingAddress(previewMap.get('billingAddress') || '');
    setFullName(previewMap.get('fullName') || '');
    setPhone(previewMap.get('phone') || '');
    setAddressLine1(previewMap.get('addressLine1') || '');
    setAddressLine2(previewMap.get('addressLine2') || '');
    setCity(previewMap.get('city') || '');
    setStateRegion(previewMap.get('state') || '');
    setPostalCode(previewMap.get('postalCode') || '');
    setCountry(previewMap.get('country') || '');
    setCompany(previewMap.get('company') || '');
    if (item.category !== 'note') {
      setNotes(previewMap.get('notes') || '');
    }
    setCustomFields(
      item.fields
        .filter(f => f.field.startsWith('custom:'))
        .map(f => ({
          key: f.field.slice(7),
          label: f.label,
          value: f.secret ? '' : f.preview || '',
          secret: f.secret,
        })),
    );
    setEditorOpen(true);
  };

  const revealEditingItem = async () => {
    if (!host || !editingMeta) return;
    setRevealing(true);
    setFormError('');
    try {
      const res = await host.api<{item: VaultItemFull}>(
        `/api/vault/items/${encodeURIComponent(editingMeta.id)}?reveal=1`,
      );
      if (res.item?.fields) {
        applyFieldsToForm(res.item.fields);
        setRevealedLoaded(true);
        setShowSecrets(true);
      }
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Could not decrypt saved values.',
      );
    } finally {
      setRevealing(false);
    }
  };

  const buildPayloadFields = (storedFields?: VaultItemFields): VaultItemFields => {
    // The list API exposes only an 80-char preview. When editing, values the
    // user did not touch must come from the stored item, otherwise saving a
    // label change would truncate long notes and custom fields to the preview.
    const previews = new Map((editingMeta?.fields ?? []).map(f => [f.field, f.preview ?? '']));
    const merged = (field: string, value: string): string | undefined => {
      if (!editingMeta || value !== (previews.get(field) ?? '')) return value;
      const stored = storedFields?.[field as keyof VaultItemFields];
      return typeof stored === 'string' ? stored : value;
    };

    const cleanCustom = customFields
      .map((cf, idx) => {
        const key =
          (cf.key || cf.label || `field_${idx + 1}`)
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_-]+/g, '_') || `field_${idx + 1}`;
        const stored =
          !cf.secret && editingMeta && cf.value === (previews.get(`custom:${key}`) ?? '')
            ? storedFields?.customFields?.find(f => f.key === key)?.value
            : undefined;
        return {
          key,
          label: cf.label.trim(),
          value: stored ?? cf.value,
          secret: cf.secret,
        };
      })
      .filter(cf => cf.label && (cf.value || (editingMeta && cf.secret)));

    if (category === 'login') {
      return {
        username: merged('username', username),
        email: merged('email', email),
        ...(password ? {password} : {}),
        notes: merged('notes', notes),
        ...(cleanCustom.length > 0 || editingMeta ? {customFields: cleanCustom} : {}),
      };
    }
    if (category === 'card') {
      return {
        cardholderName: merged('cardholderName', cardholderName),
        ...(cardNumber ? {cardNumber} : {}),
        expMonth: merged('expMonth', expMonth),
        expYear: merged('expYear', expYear),
        ...(cvv ? {cvv} : {}),
        billingZip: merged('billingZip', billingZip),
        billingAddress: merged('billingAddress', billingAddress),
        notes: merged('notes', notes),
        ...(cleanCustom.length > 0 || editingMeta ? {customFields: cleanCustom} : {}),
      };
    }
    if (category === 'identity') {
      return {
        fullName: merged('fullName', fullName),
        email: merged('email', email),
        phone: merged('phone', phone),
        addressLine1: merged('addressLine1', addressLine1),
        addressLine2: merged('addressLine2', addressLine2),
        city: merged('city', city),
        state: merged('state', stateRegion),
        postalCode: merged('postalCode', postalCode),
        country: merged('country', country),
        company: merged('company', company),
        notes: merged('notes', notes),
        ...(cleanCustom.length > 0 || editingMeta ? {customFields: cleanCustom} : {}),
      };
    }
    return {
      ...(notes ? {notes} : {}),
      ...(cleanCustom.length > 0 || editingMeta ? {customFields: cleanCustom} : {}),
    };
  };

  const handleSave = async () => {
    if (!host) return;
    if (!label.trim()) {
      setFormError('Item label is required.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const sites = sitesInput
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
      let storedFields: VaultItemFields | undefined;
      if (editingMeta) {
        const full = await host.api<{item: VaultItemFull}>(
          `/api/vault/items/${encodeURIComponent(editingMeta.id)}?reveal=1`,
        );
        if (!full.item?.fields) throw new Error('Could not load the saved Vault item.');
        storedFields = full.item.fields;
      }
      const fields = buildPayloadFields(storedFields);
      if (editingMeta) {
        await host.api(`/api/vault/items/${encodeURIComponent(editingMeta.id)}`, {
          method: 'PUT',
          headers: {'content-type': 'application/json'},
          body: JSON.stringify({label: label.trim(), sites, fields}),
        });
        host.toast('Vault item updated');
      } else {
        await host.api('/api/vault/items', {
          method: 'POST',
          headers: {'content-type': 'application/json'},
          body: JSON.stringify({
            category,
            label: label.trim(),
            sites,
            fields,
          }),
        });
        host.toast('Saved securely in Personal Vault');
      }
      setEditorOpen(false);
      await loadVault(true);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Could not save Vault item.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!host || !deletingItem) return;
    setDeletingBusy(true);
    try {
      await host.api(
        `/api/vault/items/${encodeURIComponent(deletingItem.id)}`,
        {method: 'DELETE'},
      );
      host.toast(`Deleted "${deletingItem.label}"`);
      setDeletingItem(null);
      await loadVault(true);
    } catch (err) {
      host.toast(
        err instanceof Error ? err.message : 'Could not delete Vault item.',
        true,
      );
    } finally {
      setDeletingBusy(false);
    }
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter(it => {
      if (categoryFilter !== 'all' && it.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return `${it.label} ${it.summary} ${it.sites.join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [items, categoryFilter, searchQuery]);

  return (
    <VStack gap={4}>
      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
        <VStack gap={0.5}>
          <HStack gap={2} vAlign="center">
            <AppIcon icon={Lock} size="md" color="accent" />
            <Heading level={3}>Personal Vault</Heading>
            <Badge
              variant={policy.agentAccessEnabled ? 'success' : 'neutral'}
              label={
                policy.agentAccessEnabled
                  ? 'Blind autofill on'
                  : 'Autofill paused'
              }
            />
          </HStack>
          <Text type="supporting" color="secondary">
            Store passwords, credit cards, and personal details encrypted with AES-256-GCM. Agents can paste values directly into websites without ever seeing your secrets.
          </Text>
        </VStack>
        <HStack gap={2} vAlign="center">
          <IconButton
            icon={<AppIcon icon={RefreshCw} />}
            label="Refresh vault"
            variant="ghost"
            size="sm"
            isDisabled={loading}
            onClick={() => void loadVault(false)}
          />
          <Button
            label="Add item"
            variant="primary"
            size="sm"
            icon={<AppIcon icon={Plus} />}
            onClick={() => openCreate('login')}
          />
        </HStack>
      </HStack>

      {errorMsg ? <Banner status="error" title={errorMsg} /> : null}

      <Card padding={4}>
        <VStack gap={3}>
          <HStack gap={2} vAlign="center">
            <AppIcon icon={ShieldCheck} size="sm" color="accent" />
            <Heading level={4}>Blind Agent Autofill Controls</Heading>
          </HStack>
          <Switch
            label="Allow agents to blind-fill from Vault"
            description="Agents see item names and field labels only; secrets are injected directly into browser inputs and redacted from outputs"
            labelPosition="start"
            labelSpacing="spread"
            width="100%"
            value={policy.agentAccessEnabled}
            onChange={val => void updatePolicy({agentAccessEnabled: val})}
          />
          <Divider />
          <Switch
            label="Require HTTPS for secrets"
            description="Block pasting passwords, card numbers, or CVVs on unencrypted http:// pages (localhost remains allowed)"
            labelPosition="start"
            labelSpacing="spread"
            width="100%"
            value={policy.blockInsecureHttp}
            onChange={val => void updatePolicy({blockInsecureHttp: val})}
          />
          <Divider />
          <Switch
            label="Restrict items to saved websites"
            description="When enabled, items with listed websites can only be pasted on matching domains; leave sites empty on an item to allow any site"
            labelPosition="start"
            labelSpacing="spread"
            width="100%"
            value={policy.enforceSiteMatch}
            onChange={val => void updatePolicy({enforceSiteMatch: val})}
          />
        </VStack>
      </Card>

      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
        <SegmentedControl
          label="Vault category filter"
          isLabelHidden
          value={categoryFilter}
          onChange={v => setCategoryFilter(String(v || 'all'))}
          size="sm">
          <SegmentedControlItem value="all" label={`All (${items.length})`} />
          <SegmentedControlItem value="login" label="Logins" />
          <SegmentedControlItem value="card" label="Cards" />
          <SegmentedControlItem value="identity" label="Identity" />
          <SegmentedControlItem value="note" label="Notes" />
        </SegmentedControl>
        <TextInput
          label="Search vault"
          isLabelHidden
          startIcon="search"
          hasClear
          placeholder="Search label, email, or site…"
          value={searchQuery}
          onChange={setSearchQuery}
          width={isCompact ? '100%' : 260}
        />
      </HStack>

      <Card padding={4}>
        {filteredItems.length === 0 ? (
          <EmptyState
            isCompact
            icon={<AppIcon icon={Lock} size="lg" color="secondary" />}
            title={
              items.length === 0
                ? 'Your Personal Vault is empty'
                : 'No matching vault entries'
            }
            description={
              items.length === 0
                ? 'Add a website login, payment card, or billing identity so your agent can paste it securely whenever you ask.'
                : 'Try clearing your search or switching category tabs.'
            }
            actions={
              items.length === 0 ? (
                <HStack gap={2} wrap="wrap">
                  <Button
                    label="Add login"
                    variant="primary"
                    size="sm"
                    onClick={() => openCreate('login')}
                  />
                  <Button
                    label="Add credit card"
                    variant="secondary"
                    size="sm"
                    onClick={() => openCreate('card')}
                  />
                </HStack>
              ) : undefined
            }
          />
        ) : (
          <List>
            {filteredItems.map(item => (
              <ListItem
                key={item.id}
                itemKey={item.id}
                label={item.label}
                description={item.summary || categoryLabel(item.category)}
                startContent={
                  <AppIcon
                    icon={categoryIcon(item.category)}
                    size="sm"
                    color="accent"
                  />
                }
                endContent={
                  <HStack gap={1.5} vAlign="center">
                    <Badge
                      variant="neutral"
                      label={categoryLabel(item.category)}
                    />
                    <IconButton
                      icon={<AppIcon icon={Pencil} size="xsm" />}
                      label={`Edit ${item.label}`}
                      variant="ghost"
                      size="sm"
                      onClick={() => openEdit(item)}
                    />
                    <IconButton
                      icon={<AppIcon icon={Trash2} size="xsm" />}
                      label={`Delete ${item.label}`}
                      variant="ghost"
                      size="sm"
                      onClick={() => setDeletingItem(item)}
                    />
                  </HStack>
                }
                onClick={() => openEdit(item)}
              />
            ))}
          </List>
        )}
      </Card>

      {/* ADD / EDIT VAULT ITEM DIALOG */}
      <Dialog
        isOpen={editorOpen}
        onOpenChange={setEditorOpen}
        width={540}
        purpose="form">
        <Layout
          header={
            <DialogHeader
              title={
                editingMeta
                  ? `Edit ${editingMeta.label}`
                  : 'Add to Personal Vault'
              }
              onOpenChange={setEditorOpen}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={3} padding={4}>
                {formError ? <Banner status="error" title={formError} /> : null}

                {!editingMeta ? (
                  <SegmentedControl
                    label="Item type"
                    layout="fill"
                    size="sm"
                    value={category}
                    onChange={v => {
                      const next = (v || 'login') as VaultCategory;
                      setCategory(next);
                    }}>
                    <SegmentedControlItem value="login" label="Login" />
                    <SegmentedControlItem value="card" label="Card" />
                    <SegmentedControlItem value="identity" label="Identity" />
                    <SegmentedControlItem value="note" label="Note" />
                  </SegmentedControl>
                ) : (
                  <HStack hAlign="between" vAlign="center">
                    <Badge
                      variant="info"
                      label={categoryLabel(editingMeta.category)}
                    />
                    <HStack gap={2}>
                      {!revealedLoaded ? (
                        <Button
                          label={revealing ? 'Decrypting…' : 'Reveal saved values'}
                          variant="secondary"
                          size="sm"
                          icon={<AppIcon icon={Eye} size="xsm" />}
                          isDisabled={revealing}
                          onClick={() => void revealEditingItem()}
                        />
                      ) : (
                        <Button
                          label={showSecrets ? 'Mask secrets' : 'Show secrets'}
                          variant="ghost"
                          size="sm"
                          icon={
                            <AppIcon
                              icon={showSecrets ? EyeOff : Eye}
                              size="xsm"
                            />
                          }
                          onClick={() => setShowSecrets(prev => !prev)}
                        />
                      )}
                    </HStack>
                  </HStack>
                )}

                <TextInput
                  label="Label"
                  isRequired
                  placeholder={
                    category === 'card'
                      ? 'Personal Visa'
                      : category === 'identity'
                        ? 'Home Shipping Address'
                        : category === 'note'
                          ? 'Recovery Codes'
                          : 'GitHub Account'
                  }
                  value={label}
                  onChange={setLabel}
                  width="100%"
                />

                <TextInput
                  label="Websites / domains"
                  isOptional
                  description="Comma-separated. Leave empty so your agent can paste this on any site you ask."
                  placeholder="github.com, stripe.com"
                  value={sitesInput}
                  onChange={setSitesInput}
                  width="100%"
                />

                {category === 'login' ? (
                  <VStack gap={3}>
                    <Grid columns={isCompact ? 1 : 2} gap={3}>
                      <TextInput
                        label="Username"
                        isOptional
                        value={username}
                        onChange={setUsername}
                        autoCapitalize="none"
                        hasAutoCorrect={false}
                        width="100%"
                      />
                      <TextInput
                        label="Email"
                        type="email"
                        isOptional
                        value={email}
                        onChange={setEmail}
                        width="100%"
                      />
                    </Grid>
                    <HStack gap={2} vAlign="end">
                      <StackItem size="fill">
                        <TextInput
                          label="Password"
                          type={showSecrets ? 'text' : 'password'}
                          placeholder={
                            editingMeta && !revealedLoaded
                              ? 'Leave blank to keep saved password'
                              : 'Enter password'
                          }
                          value={password}
                          onChange={setPassword}
                          autoCapitalize="none"
                          hasAutoCorrect={false}
                          width="100%"
                        />
                      </StackItem>
                      <IconButton
                        icon={<AppIcon icon={showSecrets ? EyeOff : Eye} />}
                        label={showSecrets ? 'Hide password' : 'Show password'}
                        variant="secondary"
                        size="md"
                        onClick={() => setShowSecrets(prev => !prev)}
                      />
                    </HStack>
                  </VStack>
                ) : null}

                {category === 'card' ? (
                  <VStack gap={3}>
                    <TextInput
                      label="Cardholder name"
                      value={cardholderName}
                      onChange={setCardholderName}
                      placeholder="Alex Rivera"
                      width="100%"
                    />
                    <HStack gap={2} vAlign="end">
                      <StackItem size="fill">
                        <TextInput
                          label="Card number"
                          type={showSecrets ? 'text' : 'password'}
                          inputMode="numeric"
                          placeholder={
                            editingMeta && !revealedLoaded
                              ? editingMeta.cardLast4
                                ? `Saved •••• ${editingMeta.cardLast4} (leave blank to keep)`
                                : 'Leave blank to keep saved card'
                              : '4111 1111 1111 1111'
                          }
                          value={cardNumber}
                          onChange={setCardNumber}
                          width="100%"
                        />
                      </StackItem>
                      <IconButton
                        icon={<AppIcon icon={showSecrets ? EyeOff : Eye} />}
                        label={showSecrets ? 'Hide card' : 'Show card'}
                        variant="secondary"
                        size="md"
                        onClick={() => setShowSecrets(prev => !prev)}
                      />
                    </HStack>
                    <Grid columns={3} gap={3}>
                      <TextInput
                        label="Exp month"
                        inputMode="numeric"
                        placeholder="MM"
                        value={expMonth}
                        onChange={setExpMonth}
                        width="100%"
                      />
                      <TextInput
                        label="Exp year"
                        inputMode="numeric"
                        placeholder="YYYY"
                        value={expYear}
                        onChange={setExpYear}
                        width="100%"
                      />
                      <TextInput
                        label="CVV"
                        type={showSecrets ? 'text' : 'password'}
                        inputMode="numeric"
                        placeholder={
                          editingMeta && !revealedLoaded ? '•••' : '123'
                        }
                        value={cvv}
                        onChange={setCvv}
                        width="100%"
                      />
                    </Grid>
                    <Grid columns={isCompact ? 1 : 2} gap={3}>
                      <TextInput
                        label="Billing ZIP"
                        isOptional
                        value={billingZip}
                        onChange={setBillingZip}
                        width="100%"
                      />
                      <TextInput
                        label="Billing address"
                        isOptional
                        value={billingAddress}
                        onChange={setBillingAddress}
                        width="100%"
                      />
                    </Grid>
                  </VStack>
                ) : null}

                {category === 'identity' ? (
                  <VStack gap={3}>
                    <Grid columns={isCompact ? 1 : 2} gap={3}>
                      <TextInput
                        label="Full name"
                        value={fullName}
                        onChange={setFullName}
                        width="100%"
                      />
                      <TextInput
                        label="Company"
                        isOptional
                        value={company}
                        onChange={setCompany}
                        width="100%"
                      />
                    </Grid>
                    <Grid columns={isCompact ? 1 : 2} gap={3}>
                      <TextInput
                        label="Email"
                        type="email"
                        value={email}
                        onChange={setEmail}
                        width="100%"
                      />
                      <TextInput
                        label="Phone"
                        type="tel"
                        value={phone}
                        onChange={setPhone}
                        width="100%"
                      />
                    </Grid>
                    <TextInput
                      label="Street address"
                      value={addressLine1}
                      onChange={setAddressLine1}
                      width="100%"
                    />
                    <TextInput
                      label="Address line 2"
                      isOptional
                      value={addressLine2}
                      onChange={setAddressLine2}
                      width="100%"
                    />
                    <Grid columns={isCompact ? 2 : 4} gap={3}>
                      <TextInput
                        label="City"
                        value={city}
                        onChange={setCity}
                        width="100%"
                      />
                      <TextInput
                        label="State"
                        value={stateRegion}
                        onChange={setStateRegion}
                        width="100%"
                      />
                      <TextInput
                        label="Postal code"
                        value={postalCode}
                        onChange={setPostalCode}
                        width="100%"
                      />
                      <TextInput
                        label="Country"
                        value={country}
                        onChange={setCountry}
                        width="100%"
                      />
                    </Grid>
                  </VStack>
                ) : null}

                <TextArea
                  label={category === 'note' ? 'Encrypted note' : 'Notes'}
                  isOptional={category !== 'note'}
                  rows={3}
                  placeholder={
                    category === 'note' && editingMeta && !revealedLoaded
                      ? 'Click "Reveal saved values" above to view or edit the encrypted note'
                      : 'Optional details or backup info'
                  }
                  value={notes}
                  onChange={setNotes}
                  width="100%"
                />

                <Divider />
                <HStack hAlign="between" vAlign="center">
                  <Text type="supporting" color="secondary">
                    Custom fields
                  </Text>
                  <Button
                    label="Add field"
                    variant="ghost"
                    size="sm"
                    icon={<AppIcon icon={Plus} size="xsm" />}
                    onClick={() =>
                      setCustomFields(prev => [
                        ...prev,
                        {
                          key: `field_${prev.length + 1}`,
                          label: '',
                          value: '',
                          secret: true,
                        },
                      ])
                    }
                  />
                </HStack>

                {customFields.map((cf, index) => (
                  <Card key={`${cf.key}-${index}`} variant="muted" padding={3}>
                    <VStack gap={2}>
                      <HStack gap={2} vAlign="end">
                        <StackItem size="fill">
                          <TextInput
                            label="Field name"
                            placeholder="PIN or Account ID"
                            value={cf.label}
                            onChange={val =>
                              setCustomFields(prev =>
                                prev.map((row, idx) =>
                                  idx === index ? {...row, label: val} : row,
                                ),
                              )
                            }
                            width="100%"
                          />
                        </StackItem>
                        <StackItem size="fill">
                          <TextInput
                            label="Value"
                            type={cf.secret && !showSecrets ? 'password' : 'text'}
                            placeholder={
                              editingMeta && cf.secret && !revealedLoaded
                                ? 'Leave blank to keep'
                                : 'Value'
                            }
                            value={cf.value}
                            onChange={val =>
                              setCustomFields(prev =>
                                prev.map((row, idx) =>
                                  idx === index ? {...row, value: val} : row,
                                ),
                              )
                            }
                            width="100%"
                          />
                        </StackItem>
                        <IconButton
                          icon={<AppIcon icon={Trash2} size="xsm" />}
                          label="Remove field"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setCustomFields(prev =>
                              prev.filter((_, idx) => idx !== index),
                            )
                          }
                        />
                      </HStack>
                      <Switch
                        label="Treat as secret (blind-fill & redact)"
                        size="sm"
                        value={cf.secret}
                        onChange={val =>
                          setCustomFields(prev =>
                            prev.map((row, idx) =>
                              idx === index ? {...row, secret: val} : row,
                            ),
                          )
                        }
                      />
                    </VStack>
                  </Card>
                ))}
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack hAlign="end" gap={2} padding={3} width="100%">
                <Button
                  label="Cancel"
                  variant="ghost"
                  size="sm"
                  onClick={() => setEditorOpen(false)}
                />
                <Button
                  label={saving ? 'Saving…' : 'Save to Vault'}
                  variant="primary"
                  size="sm"
                  isDisabled={saving}
                  onClick={() => void handleSave()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      {/* DELETE CONFIRMATION DIALOG */}
      <Dialog
        isOpen={Boolean(deletingItem)}
        onOpenChange={open => {
          if (!open) setDeletingItem(null);
        }}
        width={420}
        purpose="info">
        <Layout
          header={
            <DialogHeader
              title="Delete Vault Item"
              onOpenChange={open => {
                if (!open) setDeletingItem(null);
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={2} padding={4}>
                <Text>
                  Remove "{deletingItem?.label}" permanently from your encrypted Personal Vault?
                </Text>
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack hAlign="end" gap={2} padding={3} width="100%">
                <Button
                  label="Cancel"
                  variant="ghost"
                  size="sm"
                  onClick={() => setDeletingItem(null)}
                />
                <Button
                  label={deletingBusy ? 'Deleting…' : 'Delete'}
                  variant="primary"
                  tone="destructive"
                  size="sm"
                  isDisabled={deletingBusy}
                  onClick={() => void handleDelete()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    </VStack>
  );
}
