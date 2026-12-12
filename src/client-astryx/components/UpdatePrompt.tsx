import {Button} from '@astryxdesign/core/Button';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {
  HStack,
  Layout,
  LayoutContent,
  LayoutFooter,
  VStack,
} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {useCallback, useEffect, useRef, useState} from 'react';
import type {
  UpdateAssetInfo,
  UpdateAssetKind,
  UpdateAssetPlatform,
  UpdateCheckInfo,
} from '../../shared/update-info';
import {getHostBridge} from '../bridge';
import {AppIcon, ExternalLink} from './AppIcons';

/**
 * In-app "new version available" prompt.
 *
 * Polls the server's update endpoint (which caches the GitHub release lookup),
 * shows a dialog when a newer release exists, and links the user to the
 * matching download for their platform. "Later" hides that version for a day.
 */

const SNOOZE_STORAGE_KEY = 'gitu.update.snooze';
const SNOOZE_MS = 24 * 60 * 60 * 1000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const STARTUP_DELAY_MS = 4_000;

type SupportedPlatform = Exclude<UpdateAssetPlatform, 'other'> | 'other';

const PLATFORM_LABELS: Record<SupportedPlatform, string> = {
  windows: 'Windows',
  linux: 'Linux',
  macos: 'macOS',
  other: 'your computer',
};

const ASSET_PREFERENCES: Record<SupportedPlatform, UpdateAssetKind[]> = {
  windows: ['installer', 'portable', 'archive', 'other'],
  linux: ['appimage', 'package', 'archive', 'other'],
  macos: ['installer', 'archive', 'other'],
  other: [],
};

function detectPlatform(): SupportedPlatform {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('windows')) return 'windows';
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'macos';
  if (ua.includes('linux') || ua.includes('x11')) return 'linux';
  return 'other';
}

function pickAsset(
  assets: UpdateAssetInfo[],
  platform: SupportedPlatform,
): UpdateAssetInfo | null {
  if (platform === 'other') return null;
  for (const kind of ASSET_PREFERENCES[platform]) {
    const match = assets.find(
      asset => asset.platform === platform && asset.kind === kind,
    );
    if (match) return match;
  }
  return null;
}

function readSnooze(): {version: string; until: number} | null {
  try {
    const parsed = JSON.parse(
      window.localStorage.getItem(SNOOZE_STORAGE_KEY) || 'null',
    ) as {version?: unknown; until?: unknown} | null;
    if (
      parsed &&
      typeof parsed.version === 'string' &&
      typeof parsed.until === 'number'
    ) {
      return {version: parsed.version, until: parsed.until};
    }
  } catch {
    // Storage unavailable or corrupt; show the prompt.
  }
  return null;
}

function writeSnooze(version: string): void {
  try {
    window.localStorage.setItem(
      SNOOZE_STORAGE_KEY,
      JSON.stringify({version, until: Date.now() + SNOOZE_MS}),
    );
  } catch {
    // Storage unavailable; the prompt will simply reappear next launch.
  }
}

async function requestUpdateInfo(): Promise<UpdateCheckInfo> {
  const path = '/api/app/update';
  const host = getHostBridge();
  if (host?.api) return host.api<UpdateCheckInfo>(path);
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: {Accept: 'application/json'},
  });
  if (!response.ok) {
    throw new Error(`Update check failed (${response.status})`);
  }
  return (await response.json()) as UpdateCheckInfo;
}

export function UpdatePrompt() {
  const [info, setInfo] = useState<UpdateCheckInfo | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const mountedRef = useRef(true);

  const check = useCallback(async () => {
    try {
      const next = await requestUpdateInfo();
      if (!mountedRef.current) return;
      setInfo(next);
      if (!next.updateAvailable || !next.latestVersion) return;
      const snoozed = readSnooze();
      const stillSnoozed =
        snoozed &&
        snoozed.version === next.latestVersion &&
        snoozed.until > Date.now();
      if (!stillSnoozed) setIsOpen(true);
    } catch {
      // Offline or the update service is unavailable; retry on the next poll.
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const startupTimer = window.setTimeout(() => void check(), STARTUP_DELAY_MS);
    const interval = window.setInterval(() => void check(), CHECK_INTERVAL_MS);
    return () => {
      mountedRef.current = false;
      window.clearTimeout(startupTimer);
      window.clearInterval(interval);
    };
  }, [check]);

  const dismiss = useCallback(() => {
    if (info?.latestVersion) writeSnooze(info.latestVersion);
    setIsOpen(false);
  }, [info?.latestVersion]);

  if (!info || !info.updateAvailable || !info.latestVersion) return null;

  const platform = detectPlatform();
  const asset = pickAsset(info.assets, platform);
  const downloadUrl = asset?.url ?? info.releaseUrl;
  const notes = (info.notes ?? '').trim();

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={open => {
        if (!open) dismiss();
      }}
      purpose="info"
      width={560}
      maxHeight="80dvh">
      <Layout
        header={
          <DialogHeader
            hasDivider
            title="Update available"
            subtitle={`Agent Gitu v${info.latestVersion} is ready`}
            onOpenChange={() => dismiss()}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={3}>
              <Text>
                You're running v{info.currentVersion}. Update to v
                {info.latestVersion} to get the latest fixes and features. Your
                projects and settings stay exactly as they are.
              </Text>
              {notes ? (
                <VStack gap={1}>
                  <Text type="label" weight="semibold">
                    What's new
                  </Text>
                  <div
                    style={{
                      maxHeight: 160,
                      overflowY: 'auto',
                      whiteSpace: 'pre-wrap',
                    }}>
                    <Text type="supporting" color="secondary">
                      {notes.length > 2000 ? `${notes.slice(0, 2000)}…` : notes}
                    </Text>
                  </div>
                </VStack>
              ) : null}
              <Text type="supporting" color="secondary">
                {asset
                  ? `Download the ${PLATFORM_LABELS[platform]} build, then restart Agent Gitu to finish updating.`
                  : 'Open the release page to pick the right download for your computer, then restart Agent Gitu to finish updating.'}
              </Text>
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <HStack hAlign="end" gap={2} width="100%">
              <Button label="Later" variant="ghost" onClick={dismiss} />
              <Button
                label={
                  asset
                    ? `Download for ${PLATFORM_LABELS[platform]}`
                    : 'Open release page'
                }
                variant="primary"
                icon={<AppIcon icon={ExternalLink} />}
                isDisabled={!downloadUrl}
                onClick={() => {
                  if (downloadUrl) {
                    window.open(downloadUrl, '_blank', 'noopener,noreferrer');
                  }
                }}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
