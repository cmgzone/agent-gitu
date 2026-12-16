import {Center} from '@astryxdesign/core/Center';
import {
  createElement,
  useEffect,
  useRef,
  type CSSProperties,
  type ElementType,
} from 'react';
import {getHostBridge, type CoworkAvatar} from '../bridge';

/** Legacy character names → clay silhouettes drawn by <agent-avatar>. */
const SHAPE_SILHOUETTES: Record<string, string> = {
  blob: 'blob',
  orb: 'blob',
  'home-blob': 'blob',
  'dot-orb': 'blob',
  'dot-penta': 'blob',
  penta: 'blob',
  'dot-orange': 'blob',
  squircle: 'squircle',
  block: 'squircle',
  cube: 'squircle',
  'dot-block': 'squircle',
  'dot-blue': 'squircle',
  'dot-plus': 'squircle',
  plus: 'squircle',
  drop: 'drop',
  tip: 'drop',
  'dot-tip': 'drop',
  cloud: 'cloud',
  hexa: 'cloud',
  'dot-hexa': 'cloud',
  'dot-mint': 'cloud',
  luna: 'cloud',
  'dot-luna': 'cloud',
  triangle: 'triangle',
  nova: 'triangle',
  'dot-nova': 'triangle',
  'dot-purple': 'triangle',
  pill: 'pill',
  dia: 'pill',
  'dot-dia': 'pill',
  'dot-pill': 'pill',
};

const AgentAvatarTag = 'agent-avatar' as unknown as ElementType;

function isSafeCustomAvatarUrl(url?: string): boolean {
  if (!url) return false;
  return (
    /^\/api\/(?:cowork|inbox)\/agents\/[\w-]+\/avatar(?:\?v=\d+)?$/.test(url) ||
    /^data:image\/(?:png|jpeg|webp);base64,/i.test(url)
  );
}

export function PlushPortrait({
  avatar,
  name,
  size = 48,
  expression,
  move,
}: {
  avatar?: CoworkAvatar;
  name: string;
  size?: 24 | 32 | 36 | 40 | 48 | 64 | 72;
  expression?: string;
  move?: string | null;
}) {
  const host = getHostBridge();
  const hasCustom = isSafeCustomAvatarUrl(avatar?.imageUrl);
  const avatarRef = useRef<{
    playMove?: (id: string, loop?: boolean) => void;
    stopMove?: () => void;
  } | null>(null);

  useEffect(() => {
    const el = avatarRef.current;
    if (!el) return;
    if (move && typeof el.playMove === 'function') {
      el.playMove(move, true);
    } else if (!move && typeof el.stopMove === 'function') {
      el.stopMove();
    }
  }, [move]);

  if (hasCustom) {
    return (
      <Center
        width={size}
        height={size}
        style={{
          borderRadius: 'var(--radius-container)',
          backgroundColor: 'var(--color-background-muted)',
          flexShrink: 0,
          overflow: 'hidden',
          padding: 0,
          border: avatar?.color ? `2px solid ${avatar.color}` : undefined,
        }}>
        <img
          className="gitu-astryx-plush"
          src={avatar!.imageUrl!}
          alt={name}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
          }}
        />
      </Center>
    );
  }

  const accent = host?.getCharacterColor?.(avatar) || avatar?.color || '';
  return createElement(AgentAvatarTag, {
    ref: avatarRef,
    shape: SHAPE_SILHOUETTES[avatar?.shape || ''] || 'blob',
    expression: expression || 'idle',
    ...(move ? {'track-cursor': 'false'} : {}),
    ...(/^#[0-9a-f]{6}$/i.test(accent) ? {accent} : {}),
    role: 'img',
    'aria-label': name,
    style: {
      width: size,
      height: size,
      display: 'block',
      flexShrink: 0,
    } as CSSProperties,
  });
}
