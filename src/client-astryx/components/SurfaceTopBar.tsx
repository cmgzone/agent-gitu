import {Button} from '@astryxdesign/core/Button';
import {HStack} from '@astryxdesign/core/Layout';
import {useMemo, type ReactNode} from 'react';
import {getHostBridge, type CoworkAvatar} from '../bridge';
import {AppIcon, Home, Users} from './AppIcons';
import {PlushPortrait} from './PlushPortrait';

export type SurfaceMode = 'cowork' | 'code' | 'inbox';

/**
 * The floating top bar used by Cowork surfaces (Inbox, Agent profile,
 * Settings): round icon buttons on the edges and a centered mode pill.
 * It sits inside a rounded card so these pages read as one surface.
 */
export function SurfaceTopBar({
  active,
  left,
  right,
  onCowork,
  onCode,
  onInbox,
}: {
  active: SurfaceMode;
  left?: ReactNode;
  right?: ReactNode;
  onCowork: () => void;
  onCode: () => void;
  onInbox: () => void;
}) {
  const host = getHostBridge();
  const coworkAvatar = useMemo<CoworkAvatar | undefined>(() => {
    const cw = host?.ensureCowork?.();
    const selected =
      cw?.agents?.find(agent => agent.id === cw.selectedAgentId) ||
      cw?.agents?.[0];
    const avatar = selected?.avatar;
    return avatar && typeof avatar === 'object'
      ? (avatar as CoworkAvatar)
      : undefined;
  }, [host]);

  return (
    <HStack className="gitu-surface-topbar" width="100%">
      {left ? (
        <HStack className="gitu-surface-left-slot">{left}</HStack>
      ) : null}

      <HStack className="gitu-surface-mode-wrap">
        <HStack
          className="gitu-surface-mode-nav"
          role="navigation"
          aria-label="App modes">
          <Button
            className="gitu-surface-mode-btn"
            label="Cowork"
            variant="ghost"
            size="sm"
            aria-pressed={active === 'cowork'}
            icon={<PlushPortrait avatar={coworkAvatar} name="Cowork" size={24} />}
            onClick={onCowork}
          />
          <Button
            className="gitu-surface-mode-btn"
            label="Code"
            variant="ghost"
            size="sm"
            aria-pressed={active === 'code'}
            icon={<AppIcon icon={Home} size="sm" />}
            onClick={onCode}
          />
          <Button
            className="gitu-surface-mode-btn"
            label="Inbox"
            variant="ghost"
            size="sm"
            aria-pressed={active === 'inbox'}
            icon={<AppIcon icon={Users} size="sm" />}
            onClick={onInbox}
          />
        </HStack>
      </HStack>

      {right ? (
        <HStack className="gitu-surface-right-slot">{right}</HStack>
      ) : null}
    </HStack>
  );
}
