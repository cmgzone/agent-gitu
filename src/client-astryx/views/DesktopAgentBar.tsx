import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {HStack} from '@astryxdesign/core/Layout';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {
  getDesktopDockBridge,
  getDesktopLocalPcBridge,
  type DesktopCloudBridge,
  type DesktopCloudState,
  type DesktopLocalPcStatus,
} from '../bridge';
import {AppIcon, Cloud, Layers, Monitor} from '../components/AppIcons';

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
  if (!cloudBridge) return null;
  const dockBridge = getDesktopDockBridge();
  const localPcBridge = getDesktopLocalPcBridge();

  const mode = cloudStatus?.mode === 'cloud' ? 'cloud' : 'local';
  const activeCloudName = cloudStatus?.activeCloud?.name || '';
  const cloudLabel =
    mode === 'cloud' && activeCloudName ? `Cloud · ${activeCloudName}` : 'Cloud';
  const pcConnected = Boolean(localPcStatus?.connected);
  const pcEnabled = localPcStatus?.enabled !== false;

  return (
    <Card
      className="gitu-desktop-agent-bar"
      padding={1}
      variant="default"
      aria-label="Workspace agent switcher">
      <HStack gap={1} vAlign="center">
        {cloudBridge ? (
          <>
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
            <Button
              label={cloudLabel}
              size="sm"
              variant={mode === 'cloud' ? 'primary' : 'ghost'}
              icon={<AppIcon icon={Cloud} size="sm" />}
              isDisabled={switchingMode}
              onClick={onOpenCloudDialog}
            />
          </>
        ) : null}
        {mode === 'cloud' && localPcBridge && onOpenLocalPcSettings ? (
          <Button
            label={pcConnected ? 'PC Linked' : pcEnabled ? 'PC Linking' : 'PC Paused'}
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
        ) : null}
        {dockBridge ? (
          <Button
            label="Dock"
            size="sm"
            variant="ghost"
            icon={<AppIcon icon={Layers} size="sm" />}
            onClick={() => {
              void dockBridge.openChat({mode: 'chat'});
            }}
          />
        ) : null}
      </HStack>
    </Card>
  );
}
