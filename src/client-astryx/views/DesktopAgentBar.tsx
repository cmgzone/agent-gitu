import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {HStack} from '@astryxdesign/core/Layout';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {useEffect, useState} from 'react';
import {createPortal} from 'react-dom';
import {
  getDesktopDockBridge,
  getDesktopLocalPcBridge,
  type DesktopCloudBridge,
  type DesktopCloudState,
  type DesktopLocalPcStatus,
} from '../bridge';
import {AppIcon, Cloud, Layers, Monitor} from '../components/AppIcons';

function isSidebarSlotHostVisible(slot: HTMLElement | null): boolean {
  if (!slot || !slot.isConnected) return false;
  const host = slot.parentElement;
  if (!host || !host.isConnected) return false;
  if (host.hidden || host.getAttribute('aria-hidden') === 'true') return false;
  const style = window.getComputedStyle(host);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = host.getBoundingClientRect();
  return rect.width > 40 && rect.height > 40 && rect.right > 0;
}

function findVisibleSidebarSlot(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const isCowork = document.body.classList.contains('cowork');
  const selector = isCowork
    ? '[data-desktop-agent-slot="cowork"]'
    : '[data-desktop-agent-slot="code"]';
  const candidate = document.querySelector<HTMLElement>(selector);
  if (isSidebarSlotHostVisible(candidate)) {
    return candidate;
  }
  const fallbackSelector = isCowork
    ? '[data-desktop-agent-slot="code"]'
    : '[data-desktop-agent-slot="cowork"]';
  const fallback = document.querySelector<HTMLElement>(fallbackSelector);
  return isSidebarSlotHostVisible(fallback) ? fallback : null;
}

function useSidebarAgentSlot(enabled: boolean): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(() =>
    enabled ? findVisibleSidebarSlot() : null,
  );

  useEffect(() => {
    if (!enabled || typeof document === 'undefined') {
      setSlot(null);
      return;
    }
    const sync = () => {
      const next = findVisibleSidebarSlot();
      setSlot(prev => (prev === next ? prev : next));
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['class', 'hidden', 'style'],
      childList: true,
      subtree: true,
    });
    window.addEventListener('gitu:view-change', sync);
    window.addEventListener('resize', sync);
    return () => {
      observer.disconnect();
      window.removeEventListener('gitu:view-change', sync);
      window.removeEventListener('resize', sync);
    };
  }, [enabled]);

  return slot;
}

export function DesktopAgentBar({
  cloudBridge,
  cloudStatus,
  localPcStatus,
  switchingMode,
  onSwitchLocal,
  onOpenCloudDialog,
  onOpenLocalPcSettings,
}: {
  cloudBridge: DesktopCloudBridge | null;
  cloudStatus: DesktopCloudState | null;
  localPcStatus?: DesktopLocalPcStatus | null;
  switchingMode: boolean;
  onSwitchLocal: () => void;
  onOpenCloudDialog: () => void;
  onOpenLocalPcSettings?: () => void;
}) {
  const slot = useSidebarAgentSlot(Boolean(cloudBridge));
  if (!cloudBridge) return null;
  const dockBridge = getDesktopDockBridge();
  const localPcBridge = getDesktopLocalPcBridge();

  const mode = cloudStatus?.mode === 'cloud' ? 'cloud' : 'local';
  const activeCloudName = cloudStatus?.activeCloud?.name || '';
  const cloudLabel =
    mode === 'cloud' && activeCloudName ? `Cloud · ${activeCloudName}` : 'Cloud';
  const pcConnected = Boolean(localPcStatus?.connected);
  const pcEnabled = localPcStatus?.enabled !== false;
  const showPcButton = Boolean(
    mode === 'cloud' && localPcBridge && onOpenLocalPcSettings,
  );

  const localButton = (
    <Button
      label="Local"
      size="sm"
      variant={mode === 'local' ? 'primary' : 'ghost'}
      icon={<AppIcon icon={Monitor} size="sm" />}
      isDisabled={switchingMode}
      isLoading={switchingMode && mode === 'cloud'}
      onClick={() => {
        if (mode === 'cloud') onSwitchLocal();
      }}
    />
  );

  const cloudButton = (
    <Button
      label={cloudLabel}
      size="sm"
      variant={mode === 'cloud' ? 'primary' : 'ghost'}
      icon={<AppIcon icon={Cloud} size="sm" />}
      isDisabled={switchingMode}
      onClick={onOpenCloudDialog}
    />
  );

  const pcButton = showPcButton ? (
    <Button
      label={pcConnected ? 'PC' : pcEnabled ? 'PC…' : 'PC Off'}
      size="sm"
      variant="ghost"
      icon={
        <StatusDot
          variant={pcConnected ? 'success' : pcEnabled ? 'warning' : 'neutral'}
          isPulsing={pcEnabled && !pcConnected}
          label={pcConnected ? 'PC Linked' : pcEnabled ? 'Reconnecting' : 'Paused'}
        />
      }
      onClick={onOpenLocalPcSettings}
    />
  ) : null;

  const dockButton = dockBridge ? (
    <Button
      label="Dock"
      size="sm"
      variant="ghost"
      icon={<AppIcon icon={Layers} size="sm" />}
      onClick={() => {
        void dockBridge.openChat({mode: 'chat'});
      }}
    />
  ) : null;

  if (slot) {
    return createPortal(
      <Card
        className="gitu-desktop-agent-bar gitu-desktop-agent-bar--sidebar"
        padding={0.5}
        variant="default"
        aria-label="Workspace agent switcher">
        <HStack gap={0.5} vAlign="center" wrap="wrap">
          {localButton}
          {cloudButton}
          {pcButton}
          {dockButton}
        </HStack>
      </Card>,
      slot,
    );
  }

  return (
    <Card
      className="gitu-desktop-agent-bar gitu-desktop-agent-bar--floating"
      padding={0.5}
      variant="default"
      aria-label="Workspace agent switcher">
      <HStack gap={0.5} vAlign="center">
        {localButton}
        {cloudButton}
        {pcButton}
        {dockButton}
      </HStack>
    </Card>
  );
}
