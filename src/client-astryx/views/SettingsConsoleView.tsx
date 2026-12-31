import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {ClickableCard} from '@astryxdesign/core/ClickableCard';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {IconButton} from '@astryxdesign/core/IconButton';
import {
  HStack,
  Layout,
  LayoutContent,
  LayoutHeader,
  LayoutPanel,
  StackItem,
  VStack,
} from '@astryxdesign/core/Layout';
import {List, ListItem} from '@astryxdesign/core/List';
import {Selector} from '@astryxdesign/core/Selector';
import {Switch} from '@astryxdesign/core/Switch';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {getDesktopCloudBridge, getDesktopDockBridge, getHostBridge, type DesktopDockStatus} from '../bridge';
import {
  AppIcon,
  Cloud,
  Layers,
  Moon,
  RefreshCw,
  SETTING_ICONS,
  Settings,
  Sun,
  X,
} from '../components/AppIcons';
import {SurfaceTopBar} from '../components/SurfaceTopBar';
import {LocalLinkSection} from './LocalLinkSection';
import {ScheduleCalendarSection} from './ScheduleCalendarSection';
import {UsageSection} from './UsageSection';
import {VaultSection} from './VaultSection';

const NATIVE_SECTIONS = new Set([
  'overview',
  'general',
  'usage',
  'local-link',
  'cron',
  'permissions',
  'vault',
  'cowork',
  'workspace',
  'developer',
]);

function sectionFallbackLabel(id: string): string {
  return id
    .split('-')
    .map(part => (part ? part[0]!.toUpperCase() + part.slice(1) : part))
    .join(' ');
}

export function SettingsConsoleView({
  isOpen,
  section,
  themeMode,
  onSelectSection,
  onClose,
}: {
  isOpen: boolean;
  section: string;
  themeMode: 'light' | 'dark';
  onSelectSection: (sec: string) => void;
  onClose: () => void;
}) {
  const host = getHostBridge();
  const isMobile = useMediaQuery('(max-width: 760px)');
  const legacyHostRef = useRef<HTMLDivElement | null>(null);

  const [overviewQuery, setOverviewQuery] = useState('');
  const [devMode, setDevMode] = useState(false);
  const [effort, setEffort] = useState('medium');
  const [startMode, setStartMode] = useState<'cowork' | 'coding'>('cowork');
  const [persistent, setPersistent] = useState(true);
  const [spendCeiling, setSpendCeiling] = useState('');
  const [codingAccess, setCodingAccess] = useState<'ask' | 'full'>('ask');
  const [learnMode, setLearnMode] = useState<'reactive' | 'proactive' | 'off'>(
    'reactive',
  );
  const [consolidate, setConsolidate] = useState(true);
  const [skillApproval, setSkillApproval] = useState(false);
  const [projectsPath, setProjectsPath] = useState('');
  const [projectInfo, setProjectInfo] = useState<{
    name?: string;
    repoRoot?: string;
  }>({});
  const [savingAction, setSavingAction] = useState(false);
  const [hostDesktop, setHostDesktop] = useState<{
    supported: boolean;
    enabled: boolean;
    autoOpenLiveBar: boolean;
    mouseYield: boolean;
    loaded: boolean;
  }>({
    supported: true,
    enabled: true,
    autoOpenLiveBar: true,
    mouseYield: true,
    loaded: false,
  });
  const [savingHostDesktop, setSavingHostDesktop] = useState(false);
  const desktopDockBridge = getDesktopDockBridge();
  const [dockStatus, setDockStatus] = useState<DesktopDockStatus | null>(null);

  useEffect(() => {
    if (!isOpen || !desktopDockBridge) return;
    void desktopDockBridge.status().then(setDockStatus).catch(() => {});
  }, [isOpen, desktopDockBridge]);

  const settingItems = useMemo(() => {
    return host?.getWorkspaceSettingItems() ?? [];
  }, [host, isOpen]);

  const resolveSection = useCallback(
    (id: string) => {
      const raw = String(id || '').trim().toLowerCase();
      if (!raw) return 'overview';
      const match = settingItems.find(
        item => item.id === raw || (item.aliases || []).includes(raw),
      );
      return match?.id || raw;
    },
    [settingItems],
  );

  const onSelect = useCallback(
    (sec: string) => {
      setOverviewQuery('');
      onSelectSection(resolveSection(sec));
    },
    [onSelectSection, resolveSection],
  );

  const activeSection = resolveSection(section);
  const isLegacySection = !NATIVE_SECTIONS.has(activeSection);

  const loadNativeData = useCallback(async () => {
    if (!host) return;
    const state = host.getState();
    setDevMode(Boolean(state.settings?.devMode));
    setEffort(state.sel?.effort || 'medium');
    setStartMode(state.settings?.startMode === 'coding' ? 'coding' : 'cowork');
    setPersistent(state.sel?.persistent !== false);
    setSpendCeiling(
      state.sel?.spendCeilingUsd === undefined
        ? ''
        : String(state.sel.spendCeilingUsd),
    );

    try {
      const [homeRes, permRes, learnRes, projRes, onbRes, hostDesktopRes] =
        await Promise.allSettled([
          host.api<{
            projectsPath?: string;
            autonomy?: {persistent?: boolean; maxCostUsd?: number};
          }>('/api/home'),
          host.api<{access?: string}>('/api/coding-permissions'),
          host.api<{
            mode?: string;
            consolidate?: boolean;
            skillApproval?: boolean;
          }>('/api/cowork/learning'),
          host.api<{name?: string; repoRoot?: string}>('/api/project'),
          host.api<{mode?: string}>('/api/onboarding'),
          host.api<{
            supported?: boolean;
            enabled?: boolean;
            autoOpenLiveBar?: boolean;
            mouseYield?: boolean;
          }>('/api/host-desktop/settings'),
        ]);

      if (homeRes.status === 'fulfilled') {
        if (typeof homeRes.value.projectsPath === 'string') {
          setProjectsPath(homeRes.value.projectsPath);
        }
        if (homeRes.value.autonomy) {
          setPersistent(homeRes.value.autonomy.persistent !== false);
          setSpendCeiling(
            homeRes.value.autonomy.maxCostUsd === undefined
              ? ''
              : String(homeRes.value.autonomy.maxCostUsd),
          );
        }
      }
      if (permRes.status === 'fulfilled') {
        setCodingAccess(permRes.value.access === 'full' ? 'full' : 'ask');
      }
      if (learnRes.status === 'fulfilled') {
        const m = learnRes.value.mode;
        setLearnMode(
          m === 'proactive' || m === 'off' ? m : 'reactive',
        );
        setConsolidate(learnRes.value.consolidate !== false);
        setSkillApproval(learnRes.value.skillApproval === true);
      }
      if (projRes.status === 'fulfilled') {
        setProjectInfo(projRes.value);
      }
      if (onbRes.status === 'fulfilled') {
        setStartMode(onbRes.value.mode === 'coding' ? 'coding' : 'cowork');
      }
      if (hostDesktopRes.status === 'fulfilled') {
        setHostDesktop({
          supported: hostDesktopRes.value.supported !== false,
          enabled: hostDesktopRes.value.enabled !== false,
          autoOpenLiveBar: hostDesktopRes.value.autoOpenLiveBar !== false,
          mouseYield: hostDesktopRes.value.mouseYield !== false,
          loaded: true,
        });
      }
    } catch {
      // Partial settings panels stay usable from host state.
    }
  }, [host]);

  useEffect(() => {
    if (!isOpen) return;
    void loadNativeData();
  }, [isOpen, loadNativeData]);

  useEffect(() => {
    if (!isOpen || !host || !isLegacySection) return;
    const container = legacyHostRef.current;
    if (!container) return;
    host.setSettingSection(activeSection);
    host.renderLegacySettingsSection(activeSection, container);
  }, [isOpen, activeSection, isLegacySection, host]);

  const visibleSettingItems = useMemo(
    () => settingItems.filter(it => !it.hidden),
    [settingItems],
  );

  const navGroups = useMemo(() => {
    const groups = ['Console', 'AI & Integrations', 'Workspace & Safety'] as const;
    return groups
      .map(title => ({
        title,
        items: visibleSettingItems.filter(it => (it.group || 'More') === title).map(it => it.id),
      }))
      .filter(group => group.items.length > 0);
  }, [visibleSettingItems]);

  const filteredOverviewItems = useMemo(() => {
    const q = overviewQuery.trim().toLowerCase();
    if (!q) return visibleSettingItems;
    return settingItems.filter(it =>
      `${it.title} ${it.detail} ${it.keywords || ''} ${it.id}`
        .toLowerCase()
        .includes(q),
    );
  }, [settingItems, visibleSettingItems, overviewQuery]);

  if (!isOpen) return null;

  const state = host?.getState();
  const cowork = host?.ensureCowork();
  const projectPath = host?.effectiveProjectPath() || projectsPath || '';
  const projectLabel =
    (projectPath && host?.basename(projectPath)) ||
    projectInfo.name ||
    'Default workspace';

  const saveAutonomy = async (nextPersistent: boolean, nextCeiling: string) => {
    if (!host) return;
    const raw = nextCeiling.trim();
    try {
      const saved = await host.api<{
        persistent?: boolean;
        maxCostUsd?: number;
      }>('/api/autonomy', {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify({
          persistent: nextPersistent,
          maxCostUsd: raw === '' ? null : raw,
        }),
      });
      const st = host.getState();
      st.sel.persistent = saved.persistent !== false;
      st.sel.spendCeilingUsd =
        saved.maxCostUsd === undefined ? '' : String(saved.maxCostUsd);
      host.persist();
      setPersistent(st.sel.persistent);
      setSpendCeiling(String(st.sel.spendCeilingUsd));
      host.toast(
        `Autonomy: ${st.sel.persistent ? 'keeps going until done' : 'fail fast'}`,
      );
    } catch (err) {
      host.toast(
        err instanceof Error ? err.message : 'Could not save autonomy.',
        true,
      );
    }
  };

  const saveStartMode = async (mode: 'cowork' | 'coding') => {
    setStartMode(mode);
    if (!host) return;
    const st = host.getState();
    st.settings.startMode = mode;
    host.persist();
    try {
      await host.api('/api/onboarding', {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify({
          theme: st.settings.theme,
          mode,
          model: st.sel.model || '',
        }),
      });
      host.toast(
        `Primary workspace set to ${mode === 'cowork' ? 'Cowork' : 'Coding'}`,
      );
    } catch (err) {
      host.toast(
        err instanceof Error ? err.message : 'Could not update workspace mode.',
        true,
      );
    }
  };

  const saveCodingPermission = async (access: 'ask' | 'full') => {
    if (!host) return;
    setSavingAction(true);
    try {
      await host.api('/api/coding-permissions', {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify({access}),
      });
      setCodingAccess(access);
      await host.syncCodingPermissions?.();
      host.toast(
        access === 'full'
          ? 'Coding access: Full workspace automation'
          : 'Coding access: Ask before shell & edits',
      );
    } catch (err) {
      host.toast(
        err instanceof Error ? err.message : 'Could not update permissions.',
        true,
      );
    } finally {
      setSavingAction(false);
    }
  };

  const saveCoworkLearning = async (patch: {
    mode?: 'reactive' | 'proactive' | 'off';
    consolidate?: boolean;
    skillApproval?: boolean;
  }) => {
    if (!host) return;
    try {
      const saved = await host.api<{
        mode?: string;
        consolidate?: boolean;
      }>('/api/cowork/learning', {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify(patch),
      });
      if (saved.mode === 'proactive' || saved.mode === 'off' || saved.mode === 'reactive') {
        setLearnMode(saved.mode);
      }
      if (typeof saved.consolidate === 'boolean') {
        setConsolidate(saved.consolidate);
      }
      if (typeof patch.skillApproval === 'boolean') {
        setSkillApproval(patch.skillApproval);
      }
      host.toast('Cowork learning settings saved');
    } catch (err) {
      host.toast(
        err instanceof Error ? err.message : 'Could not update Cowork settings.',
        true,
      );
    }
  };

  const saveHostDesktop = async (patch: {
    enabled?: boolean;
    autoOpenLiveBar?: boolean;
    mouseYield?: boolean;
  }) => {
    if (!host || savingHostDesktop) return;
    setSavingHostDesktop(true);
    try {
      const saved = await host.api<{
        supported?: boolean;
        enabled?: boolean;
        autoOpenLiveBar?: boolean;
        mouseYield?: boolean;
      }>('/api/host-desktop/settings', {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify(patch),
      });
      setHostDesktop({
        supported: saved.supported !== false,
        enabled: saved.enabled !== false,
        autoOpenLiveBar: saved.autoOpenLiveBar !== false,
        mouseYield: saved.mouseYield !== false,
        loaded: true,
      });
      host.toast(
        typeof patch.enabled === 'boolean'
          ? patch.enabled
            ? 'Computer control enabled'
            : 'Computer control turned off'
          : 'Computer control settings saved',
      );
    } catch (err) {
      host.toast(
        err instanceof Error
          ? err.message
          : 'Could not update computer control settings.',
        true,
      );
    } finally {
      setSavingHostDesktop(false);
    }
  };

  const computerControlCard = (
    <Card padding={4}>
      <VStack gap={3}>
        <Heading level={4}>Computer Control</Heading>
        <Text color="secondary">
          Allow agents to view your screen, move the cursor, click, and type on
          your computer without Docker.
        </Text>
        <Switch
          label="Allow agents to control my computer"
          description="Agents can operate apps on your laptop automatically when asked"
          labelPosition="start"
          labelSpacing="spread"
          width="100%"
          value={hostDesktop.enabled}
          isDisabled={!hostDesktop.supported || savingHostDesktop}
          disabledMessage={
            hostDesktop.supported
              ? undefined
              : 'Native laptop screen and cursor control is available on Windows desktop.'
          }
          onChange={val => void saveHostDesktop({enabled: val})}
        />
        <Switch
          label="Show live controls in Agent Dock"
          description="Show Pause, Resume, Stop, Voice, and Typing controls in the Floating Agent Dock during laptop tasks"
          labelPosition="start"
          labelSpacing="spread"
          width="100%"
          value={hostDesktop.autoOpenLiveBar}
          isDisabled={
            !hostDesktop.supported || !hostDesktop.enabled || savingHostDesktop
          }
          disabledMessage={
            !hostDesktop.supported
              ? 'Native laptop screen and cursor control is available on Windows desktop.'
              : !hostDesktop.enabled
                ? 'Turn on Computer control above to enable the Live Bar.'
                : undefined
          }
          onChange={val => void saveHostDesktop({autoOpenLiveBar: val})}
        />
        <Switch
          label="Yield while I move the mouse"
          description="Wait politely while you use the cursor and automatically continue when you finish"
          labelPosition="start"
          labelSpacing="spread"
          width="100%"
          value={hostDesktop.mouseYield}
          isDisabled={
            !hostDesktop.supported || !hostDesktop.enabled || savingHostDesktop
          }
          disabledMessage={
            !hostDesktop.supported
              ? 'Native laptop screen and cursor control is available on Windows desktop.'
              : !hostDesktop.enabled
                ? 'Turn on Computer control above to enable mouse yielding.'
                : undefined
          }
          onChange={val => void saveHostDesktop({mouseYield: val})}
        />
        {hostDesktop.loaded && !hostDesktop.supported ? (
          <Text type="supporting" color="secondary">
            Native screen and cursor control is currently available on Windows
            desktop installations.
          </Text>
        ) : null}
      </VStack>
    </Card>
  );

  const signOutWorkspace = async (forgetDevice = false) => {
    if (
      forgetDevice &&
      !window.confirm(
        'Log out completely from this laptop? This signs out all sessions and removes your saved Pikpam credentials and Local Link pairing from this computer. Your local project files stay untouched.',
      )
    ) {
      return;
    }
    try {
      try {
        localStorage.removeItem('auth_token');
      } catch {
        // Storage may be unavailable; the server session still ends below.
      }
      await host?.api('/api/auth/logout', {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify(forgetDevice ? {forgetDevice: true} : {}),
      });
    } finally {
      window.location.replace('/auth');
    }
  };

  const saveWorkspaceFolder = async (nextPath: string) => {
    if (!host) return;
    setSavingAction(true);
    try {
      const res = await host.api<{projectsPath?: string}>(
        '/api/home/workspace',
        {
          method: 'POST',
          headers: {'content-type': 'application/json'},
          body: JSON.stringify({projectsPath: nextPath}),
        },
      );
      setProjectsPath(res.projectsPath || '');
      host.updateProjChip();
      host.renderSidebar();
      host.toast('Workspace folder updated');
    } catch (err) {
      host.toast(
        err instanceof Error ? err.message : 'Could not update folder.',
        true,
      );
    } finally {
      setSavingAction(false);
    }
  };

  const sidebarNav = (
    <VStack gap={3} padding={3} height="100%">
      <StackItem size="fill">
        <VStack gap={3}>
          {navGroups.map(group => (
            <VStack key={group.title} gap={1}>
              <Text
                type="supporting"
                color="secondary"
                className="gitu-settings-eyebrow">
                {group.title}
              </Text>
              <List density="compact" hasDividers={false} edge="flush">
                {group.items.map(id => {
                  const IconComp = SETTING_ICONS[id] || Settings;
                  const item = settingItems.find(entry => entry.id === id);
                  return (
                    <ListItem
                      key={id}
                      label={item?.title || sectionFallbackLabel(id)}
                      startContent={<AppIcon icon={IconComp} size="sm" />}
                      isSelected={activeSection === id}
                      onClick={() => onSelect(id)}
                    />
                  );
                })}
              </List>
            </VStack>
          ))}
        </VStack>
      </StackItem>
      <Card variant="muted" padding={3} className="gitu-settings-account">
        <VStack gap={1}>
          <Heading level={6}>Pikpam Console</Heading>
          <Text type="supporting" color="secondary">
            Pikpam Design · {themeMode === 'dark' ? 'Dark' : 'Light'}
          </Text>
          <Button
            label="Credits & billing"
            variant="ghost"
            size="sm"
            onClick={() => host?.openTopup()}
          />
        </VStack>
      </Card>
    </VStack>
  );

  return (
    <VStack
      className="gitu-astryx-overlay gitu-settings-console gitu-surface-shell"
      width="100%"
      height="100%"
      padding={0}
      aria-label="Console settings">
      <VStack className="gitu-surface-canvas" width="100%" height="100%" padding={0}>
      <Layout
        height="fill"
        header={
          <LayoutHeader padding={isMobile ? 3 : 4}>
            <VStack gap={3} width="100%">
              <SurfaceTopBar
                active="cowork"
                right={
                  <>
                    <IconButton
                      className="gitu-surface-circle-btn"
                      label={
                        themeMode === 'dark'
                          ? 'Switch to light theme'
                          : 'Switch to dark theme'
                      }
                      tooltip={themeMode === 'dark' ? 'Light theme' : 'Dark theme'}
                      variant="ghost"
                      size="sm"
                      icon={
                        <AppIcon
                          icon={themeMode === 'dark' ? Sun : Moon}
                          size="sm"
                        />
                      }
                      onClick={() => host?.toggleThemeMode()}
                    />
                    <IconButton
                      className="gitu-surface-circle-btn"
                      label="Back to Cowork"
                      tooltip="Back to Cowork"
                      variant="ghost"
                      size="sm"
                      icon={<AppIcon icon={X} size="sm" />}
                      onClick={onClose}
                    />
                  </>
                }
                onCowork={onClose}
                onCode={() => {
                  onClose();
                  getHostBridge()?.openHome?.();
                }}
                onInbox={() => {
                  onClose();
                  window.__gituAstryx?.openInbox();
                }}
              />

              {/* The desktop rail already marks the section; the crumbs only
                  fit on mobile, where the rail is hidden. */}
              {isMobile ? (
                <HStack gap={2} vAlign="center" className="gitu-settings-crumbs">
                  <AppIcon icon={Layers} size="sm" color="accent" />
                  <Text color="secondary">Console</Text>
                  <Text color="secondary">/</Text>
                  <Heading level={5}>
                    {settingItems.find(item => item.id === activeSection)?.title ||
                      sectionFallbackLabel(activeSection)}
                  </Heading>
                </HStack>
              ) : null}
            </VStack>
          </LayoutHeader>
        }
        start={
          isMobile ? undefined : (
            <LayoutPanel
              width={264}
              role="navigation"
              label="Settings"
              className="gitu-settings-rail">
              {sidebarNav}
            </LayoutPanel>
          )
        }
        content={
          <LayoutContent padding={isMobile ? 3 : 5}>
            <VStack width="100%" maxWidth={1080} gap={4}>
              {isMobile ? (
                <Selector
                  label="Section"
                  value={activeSection}
                  onChange={onSelect}
                  options={visibleSettingItems.map(item => ({
                    value: item.id,
                    label: item.title,
                  }))}
                  width="100%"
                />
              ) : null}

              {activeSection === 'overview' ? (
                <VStack gap={4}>
                  <Grid columns={isMobile ? 2 : 3} gap={3}>
                    <Card padding={4} className="gitu-settings-stat">
                      <VStack gap={1}>
                        <Text color="secondary">Active workspace</Text>
                        <Heading level={4} maxLines={1}>
                          {projectLabel}
                        </Heading>
                        <Text type="supporting" color="secondary" maxLines={1}>
                          {projectPath || 'Local home workspace'}
                        </Text>
                      </VStack>
                    </Card>
                    <Card padding={4} className="gitu-settings-stat">
                      <VStack gap={1}>
                        <Text color="secondary">Default model</Text>
                        <Heading level={4} maxLines={1}>
                          {state?.sel?.model?.split('::').pop() || 'PikRouter'}
                        </Heading>
                        <Text type="supporting" color="secondary">
                          Effort: {state?.sel?.effort || 'auto'}
                        </Text>
                      </VStack>
                    </Card>
                    <Card padding={4} className="gitu-settings-stat">
                      <VStack gap={1}>
                        <Text color="secondary">Agent team</Text>
                        <Heading level={4}>
                          {cowork?.agents?.length ?? 0} teammates
                        </Heading>
                        <Text type="supporting" color="secondary">
                          {startMode === 'cowork'
                            ? 'Cowork launch mode'
                            : 'Coding launch mode'}
                        </Text>
                      </VStack>
                    </Card>
                  </Grid>

                  <TextInput
                    label="Filter settings"
                    isLabelHidden
                    enterKeyHint="search"
                    startIcon="search"
                    hasClear
                    placeholder="Find settings, providers, apps, permissions…"
                    value={overviewQuery}
                    onChange={setOverviewQuery}
                    width="100%"
                  />

                  <Grid
                    columns={isMobile ? 2 : {minWidth: 210, max: 3}}
                    gap={3}>
                    {filteredOverviewItems.map(item => {
                      const ItemIcon = SETTING_ICONS[item.id] || Settings;
                      return (
                        <ClickableCard
                          key={item.id}
                          label={item.title}
                          padding={4}
                          className="gitu-settings-tile"
                          onClick={() => onSelectSection(item.id)}>
                          <VStack gap={2}>
                            <HStack gap={2} vAlign="center">
                              <AppIcon
                                icon={ItemIcon}
                                size="md"
                                color="accent"
                              />
                              <Heading level={5} maxLines={1}>
                                {item.title}
                              </Heading>
                            </HStack>
                            <Text
                              type="supporting"
                              color="secondary"
                              maxLines={2}>
                              {item.detail}
                            </Text>
                          </VStack>
                        </ClickableCard>
                      );
                    })}
                  </Grid>
                </VStack>
              ) : null}

              {activeSection === 'general' ? (
                <Grid columns={isMobile ? 1 : 2} gap={4}>
                  <VStack gap={4}>
                    <Card padding={4}>
                    <VStack gap={3}>
                      <Heading level={4}>Appearance &amp; Defaults</Heading>
                      <Switch
                        label="Light theme"
                        description="Switch between clean light and low-glare dark surfaces"
                        labelPosition="start"
                        labelSpacing="spread"
                        width="100%"
                        value={themeMode === 'light'}
                        onChange={() => host?.toggleThemeMode()}
                      />
                      <Selector
                        label="Primary workspace"
                        value={startMode}
                        onChange={v =>
                          void saveStartMode(v === 'coding' ? 'coding' : 'cowork')
                        }
                        options={[
                          {value: 'cowork', label: 'Cowork (Recommended)'},
                          {value: 'coding', label: 'Coding'},
                        ]}
                        width="100%"
                      />
                      <Selector
                        label="Reasoning effort"
                        value={effort}
                        onChange={v => {
                          setEffort(v);
                          const st = host?.getState();
                          if (st) {
                            st.sel.effort = v;
                            host?.persist();
                          }
                        }}
                        options={[
                          {value: 'low', label: 'Low (fastest)'},
                          {value: 'medium', label: 'Medium'},
                          {value: 'high', label: 'High'},
                          {value: 'max', label: 'Max reasoning'},
                        ]}
                        width="100%"
                      />
                      <Switch
                        label="Developer diagnostics"
                        description="Show protocol repair details and checkpoint telemetry"
                        labelPosition="start"
                        labelSpacing="spread"
                        width="100%"
                        value={devMode}
                        onChange={val => {
                          setDevMode(val);
                          const st = host?.getState();
                          if (st) {
                            st.settings.devMode = val;
                            host?.persist();
                          }
                        }}
                      />
                    </VStack>
                  </Card>

                  {desktopDockBridge ? (
                    <Card padding={4}>
                      <VStack gap={3}>
                        <Heading level={4}>Floating Agent Dock</Heading>
                        <Text color="secondary">
                          Keep agent shortcuts floating on your desktop so you can open a quick chat box while using any other app (Ctrl+Shift+G).
                        </Text>
                        <Switch
                          label="Show Agent Dock on desktop"
                          description="Pin teammates to an always-on-top dock with one-click quick chat"
                          labelPosition="start"
                          labelSpacing="spread"
                          width="100%"
                          value={dockStatus?.enabled !== false}
                          onChange={val => {
                            void desktopDockBridge
                              .setEnabled(val)
                              .then(setDockStatus)
                              .catch(() => {});
                          }}
                        />
                        <Selector
                          label="Dock position"
                          value={dockStatus?.edge || 'right'}
                          onChange={val => {
                            const edge =
                              val === 'left' || val === 'bottom' ? val : 'right';
                            void desktopDockBridge
                              .setEdge(edge)
                              .then(setDockStatus)
                              .catch(() => {});
                          }}
                          options={[
                            {value: 'right', label: 'Right edge'},
                            {value: 'bottom', label: 'Bottom edge'},
                            {value: 'left', label: 'Left edge'},
                          ]}
                          width="100%"
                        />
                        <HStack gap={2} wrap="wrap">
                          <Button
                            label="Add or manage shortcuts"
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              void desktopDockBridge
                                .openChat({mode: 'manage'})
                                .then(setDockStatus)
                                .catch(() => {});
                            }}
                          />
                        </HStack>
                      </VStack>
                    </Card>
                  ) : null}

                    {computerControlCard}
                  </VStack>

                  <VStack gap={4}>
                    <Card padding={4}>
                      <VStack gap={3}>
                        <Heading level={4}>Autonomy &amp; Limits</Heading>
                        <Switch
                          label="Keep going until done"
                          description="Automatically recover from transient empty replies or protocol noise"
                          labelPosition="start"
                          labelSpacing="spread"
                          width="100%"
                          value={persistent}
                          onChange={next => void saveAutonomy(next, spendCeiling)}
                        />
                        <TextInput
                          label="Spend ceiling (USD per run)"
                          placeholder="No automatic limit"
                          value={spendCeiling}
                          onChange={setSpendCeiling}
                          width="100%"
                        />
                        <HStack hAlign="end">
                          <Button
                            label="Save ceiling"
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              void saveAutonomy(persistent, spendCeiling)
                            }
                          />
                        </HStack>
                      </VStack>
                    </Card>

                    <Card padding={4}>
                      <VStack gap={3}>
                        <HStack hAlign="between" vAlign="center">
                          <Heading level={4}>Pikpam account</Heading>
                          <Badge variant="success" label="Active auth" />
                        </HStack>
                        <Text color="secondary">
                          Routes AI requests and unlocks cloud models across all teammates. Providers only chooses the default model; account actions live here.
                        </Text>
                        <HStack gap={2} wrap="wrap">
                          <Button
                            label="Top up credits"
                            variant="primary"
                            size="sm"
                            onClick={() => host?.openTopup()}
                          />
                          <Button
                            label="Switch Pikpam account"
                            variant="secondary"
                            size="sm"
                            onClick={() => host?.startOAuth()}
                          />
                          <Button
                            label="Setup wizard"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              onClose();
                              host?.openSetupWizard?.();
                            }}
                          />
                          <Button
                            label="Sign out of workspace"
                            variant="ghost"
                            size="sm"
                            onClick={() => void signOutWorkspace(false)}
                          />
                          <Button
                            label="Log out from this laptop"
                            variant="destructive"
                            size="sm"
                            onClick={() => void signOutWorkspace(true)}
                          />
                        </HStack>
                      </VStack>
                    </Card>

                    {getDesktopCloudBridge() ? (
                      <Card padding={4}>
                        <VStack gap={3}>
                          <HStack hAlign="between" vAlign="center">
                            <HStack gap={1.5} vAlign="center">
                              <AppIcon icon={Cloud} size="sm" color="accent" />
                              <Heading level={4}>Desktop Agent Mode</Heading>
                            </HStack>
                          </HStack>
                          <Text color="secondary">
                            Switch between your Local Agent and your Pikpam Cloud Agent, or buy a new Cloud VPS using your connected Pikpam account.
                          </Text>
                          <HStack gap={2} wrap="wrap">
                            <Button
                              label="Switch or buy Cloud Agent"
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                onClose();
                                window.__gituAstryx?.openCloudAgents?.();
                              }}
                            />
                          </HStack>
                        </VStack>
                      </Card>
                    ) : null}
                  </VStack>
                </Grid>
              ) : null}

              {activeSection === 'permissions' ? (
                <VStack gap={4}>
                  <VStack gap={1}>
                    <Heading level={4}>Workspace Execution Permissions</Heading>
                    <Text color="secondary">
                      Control whether coding runs ask before running shell commands and file writes.
                    </Text>
                  </VStack>

                  <Grid columns={isMobile ? 1 : 2} gap={4}>
                    <ClickableCard
                      label="Ask before commands and edits"
                      padding={4}
                      variant={codingAccess === 'ask' ? 'muted' : 'default'}
                      isDisabled={savingAction}
                      onClick={() => void saveCodingPermission('ask')}>
                      <VStack gap={2}>
                        <HStack hAlign="between" vAlign="center">
                          <Heading level={5}>Ask before acting</Heading>
                          {codingAccess === 'ask' ? (
                            <Badge variant="info" label="Active" />
                          ) : null}
                        </HStack>
                        <Text color="secondary">
                          Approve shell commands and code modifications step-by-step.
                        </Text>
                      </VStack>
                    </ClickableCard>

                    <ClickableCard
                      label="Full autonomous coding access"
                      padding={4}
                      variant={codingAccess === 'full' ? 'muted' : 'default'}
                      isDisabled={savingAction}
                      onClick={() => void saveCodingPermission('full')}>
                      <VStack gap={2}>
                        <HStack hAlign="between" vAlign="center">
                          <Heading level={5}>Full automation</Heading>
                          {codingAccess === 'full' ? (
                            <Badge variant="info" label="Active" />
                          ) : null}
                        </HStack>
                        <Text color="secondary">
                          Run tests, edits, and build commands inside your project without prompts.
                        </Text>
                      </VStack>
                    </ClickableCard>
                  </Grid>

                  {computerControlCard}
                </VStack>
              ) : null}

              {activeSection === 'cowork' ? (
                <Grid columns={isMobile ? 1 : 2} gap={4}>
                  <Card padding={4}>
                    <VStack gap={3}>
                      <Heading level={4}>Team Learning Loop</Heading>
                      <Selector
                        label="Learning mode"
                        value={learnMode}
                        onChange={v => {
                          const mode =
                            v === 'proactive' || v === 'off' ? v : 'reactive';
                          void saveCoworkLearning({mode});
                        }}
                        options={[
                          {
                            value: 'reactive',
                            label: 'Reactive (Default)',
                            description: 'Consolidate daily without unsolicited wakes',
                          },
                          {
                            value: 'proactive',
                            label: 'Proactive reflections',
                            description: 'Periodic team reflection sweeps',
                          },
                          {
                            value: 'off',
                            label: 'Off',
                            description: 'Disable scheduled memory sweeps',
                          },
                        ]}
                        width="100%"
                      />
                      <Switch
                        label="Consolidate shared memory"
                        description="Deduplicate and supersede stale facts nightly"
                        labelPosition="start"
                        labelSpacing="spread"
                        width="100%"
                        value={consolidate}
                        onChange={val => void saveCoworkLearning({consolidate: val})}
                      />
                      <Switch
                        label="Require approval for agent skills"
                        description="Queue agent-authored skill writes before saving"
                        labelPosition="start"
                        labelSpacing="spread"
                        width="100%"
                        value={skillApproval}
                        onChange={val =>
                          void saveCoworkLearning({skillApproval: val})
                        }
                      />
                    </VStack>
                  </Card>

                  <Card padding={4}>
                    <VStack gap={3}>
                      <Heading level={4}>Team Workspace</Heading>
                      <HStack gap={2} wrap="wrap">
                        <Button
                          label="Open Agent Switcher"
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            onClose();
                            const w = window as unknown as {
                              __gituAstryx?: {openSwitcher: () => void};
                            };
                            w.__gituAstryx?.openSwitcher();
                          }}
                        />
                      </HStack>
                    </VStack>
                  </Card>
                </Grid>
              ) : null}

              {activeSection === 'workspace' ? (
                <Grid columns={isMobile ? 1 : 2} gap={4}>
                  <Card padding={4}>
                    <VStack gap={3}>
                      <Heading level={4}>Projects Directory</Heading>
                      <TextInput
                        label="Workspace root path"
                        value={projectsPath}
                        onChange={setProjectsPath}
                        placeholder="e.g. C:\Users\Name\Documents"
                        width="100%"
                      />
                      <HStack gap={2} wrap="wrap">
                        <Button
                          label="Save path"
                          variant="primary"
                          size="sm"
                          isDisabled={savingAction}
                          onClick={() => void saveWorkspaceFolder(projectsPath)}
                        />
                        <Button
                          label="Browse folder"
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            onClose();
                            host?.openFolderBrowser();
                          }}
                        />
                        <Button
                          label="Reset default"
                          variant="ghost"
                          size="sm"
                          onClick={() => void saveWorkspaceFolder('')}
                        />
                      </HStack>
                    </VStack>
                  </Card>

                  <Card padding={4}>
                    <VStack gap={2}>
                      <Heading level={4}>Active Project Guard</Heading>
                      <Heading level={5}>
                        {projectInfo.name || projectLabel}
                      </Heading>
                      <Text color="secondary">
                        {projectInfo.repoRoot || projectPath || 'No project selected'}
                      </Text>
                    </VStack>
                  </Card>
                </Grid>
              ) : null}

              {activeSection === 'local-link' ? <LocalLinkSection /> : null}

              {activeSection === 'usage' ? <UsageSection /> : null}

              {activeSection === 'vault' ? <VaultSection /> : null}

              {activeSection === 'cron' ? (
                <ScheduleCalendarSection
                  onJumpToConversation={convId => {
                    onClose();
                    host?.openCowork?.();
                    const w = window as unknown as {
                      cwOpenConv?: (id: string) => void;
                    };
                    if (typeof w.cwOpenConv === 'function') {
                      w.cwOpenConv(convId);
                    }
                  }}
                />
              ) : null}

              {activeSection === 'developer' ? (
                <Grid columns={isMobile ? 1 : 2} gap={4}>
                  <Card padding={4}>
                    <VStack gap={3}>
                      <Heading level={4}>Developer Tools</Heading>
                      <Switch
                        label="Developer diagnostics"
                        description="Display telemetry checkpoints and protocol repair events"
                        labelPosition="start"
                        labelSpacing="spread"
                        width="100%"
                        value={devMode}
                        onChange={val => {
                          setDevMode(val);
                          const st = host?.getState();
                          if (st) {
                            st.settings.devMode = val;
                            host?.persist();
                          }
                        }}
                      />
                      <HStack gap={2} wrap="wrap">
                        <Button
                          label="Reload model catalog"
                          variant="secondary"
                          size="sm"
                          icon={<AppIcon icon={RefreshCw} />}
                          onClick={() => void host?.loadModelCatalog(true)}
                        />
                        <Button
                          label="Refresh Cowork roster"
                          variant="secondary"
                          size="sm"
                          onClick={() => host?.refreshCowork(true)}
                        />
                      </HStack>
                    </VStack>
                  </Card>

                  <Card padding={4}>
                    <VStack gap={2}>
                      <Heading level={4}>Legacy System Panels</Heading>
                      <Text color="secondary">
                        Inspect storage transfers, project locks, and raw MCP tools.
                      </Text>
                      <HStack gap={2} wrap="wrap">
                        <Button
                          label="Files & storage"
                          variant="secondary"
                          size="sm"
                          onClick={() => onSelectSection('files')}
                        />
                        <Button
                          label="MCP servers"
                          variant="secondary"
                          size="sm"
                          onClick={() => onSelectSection('mcp')}
                        />
                      </HStack>
                    </VStack>
                  </Card>
                </Grid>
              ) : null}

              {isLegacySection ? (
                <VStack
                  ref={legacyHostRef}
                  className="gitu-astryx-legacy-host"
                  width="100%"
                  gap={3}
                />
              ) : null}
            </VStack>
          </LayoutContent>
        }
      />
      </VStack>
    </VStack>
  );
}
