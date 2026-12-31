import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { useState, type ReactNode } from 'react';
import { AppIcon, Check, Copy } from './AppIcons';

type MarkdownBlock =
  | { type: 'code'; lang: string; code: string }
  | { type: 'heading'; level: number; text: string }
  | { type: 'quote'; lines: string[] }
  | { type: 'list'; ordered: boolean; items: Array<{ marker: string; text: string }> }
  | { type: 'hr' }
  | { type: 'paragraph'; text: string };

interface FenceMarker {
  ch: '`' | '~';
  len: number;
  lang: string;
}

function parseFenceOpen(line: string): FenceMarker | null {
  const trimmed = line.trimStart();
  const ch = trimmed[0];
  if (ch !== '`' && ch !== '~') return null;
  let len = 0;
  while (len < trimmed.length && trimmed[len] === ch) len += 1;
  if (len < 3) return null;
  const rest = trimmed.slice(len).trim();
  // CommonMark info strings on backtick fences cannot contain backticks.
  if (ch === '`' && rest.includes('`')) return null;
  const lang = rest.split(/\s+/)[0] ?? '';
  return { ch, len, lang };
}

function isFenceClose(line: string, open: FenceMarker): boolean {
  const trimmed = line.trimStart();
  let len = 0;
  while (len < trimmed.length && trimmed[len] === open.ch) len += 1;
  return len >= open.len && trimmed.slice(len).trim().length === 0;
}

export function parseInboxMarkdown(input: string): MarkdownBlock[] {
  const lines = input.replace(/\r\n?/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    const fence = parseFenceOpen(line);
    if (fence) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const cur = lines[i] ?? '';
        if (isFenceClose(cur, fence)) {
          i += 1;
          break;
        }
        codeLines.push(cur);
        i += 1;
      }
      blocks.push({ type: 'code', lang: fence.lang, code: codeLines.join('\n') });
      continue;
    }

    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1]!.length,
        text: headingMatch[2]!.trim(),
      });
      i += 1;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
        quoteLines.push((lines[i] ?? '').trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'quote', lines: quoteLines });
      continue;
    }

    const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      const items: Array<{ marker: string; text: string }> = [];
      while (i < lines.length) {
        const m = (lines[i] ?? '').trim().match(/^[-*•]\s+(.+)$/);
        if (!m) break;
        items.push({ marker: '•', text: m[1]! });
        i += 1;
      }
      blocks.push({ type: 'list', ordered: false, items });
      continue;
    }

    const olMatch = trimmed.match(/^(\d+[.)])\s+(.+)$/);
    if (olMatch) {
      const items: Array<{ marker: string; text: string }> = [];
      while (i < lines.length) {
        const m = (lines[i] ?? '').trim().match(/^(\d+[.)])\s+(.+)$/);
        if (!m) break;
        items.push({ marker: m[1]!, text: m[2]! });
        i += 1;
      }
      blocks.push({ type: 'list', ordered: true, items });
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i] ?? '';
      const curTrim = cur.trim();
      if (!curTrim) break;
      if (
        parseFenceOpen(cur) ||
        /^([-*_])\1{2,}$/.test(curTrim) ||
        /^#{1,4}\s+/.test(curTrim) ||
        curTrim.startsWith('>') ||
        /^[-*•]\s+/.test(curTrim) ||
        /^\d+[.)]\s+/.test(curTrim)
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', text: paraLines.join('\n') });
    } else {
      i += 1;
    }
  }

  return blocks;
}

function isSafeHref(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function renderInlineMarkdown(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Match inline code, markdown links, bold, italic, or @mention tokens.
  const tokenRe =
    /`([^`\n]+)`|\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*([^*\n]+)\*\*|(?<!\*)\*([^*\n]+)\*(?!\*)|(?<=^|\s)(@[A-Za-z][A-Za-z0-9_-]{1,31})/g;
  let lastIndex = 0;
  let partIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const key = `${keyPrefix}-${partIdx++}`;
    if (match[1] !== undefined) {
      nodes.push(
        <code key={key} className="gitu-inbox-inline-code">
          {match[1]}
        </code>,
      );
    } else if (match[2] !== undefined && match[3] !== undefined) {
      if (isSafeHref(match[3])) {
        nodes.push(
          <a
            key={key}
            href={match[3]}
            target="_blank"
            rel="noopener noreferrer"
            className="gitu-inbox-md-link"
          >
            {match[2]}
          </a>,
        );
      } else {
        nodes.push(match[2]);
      }
    } else if (match[4] !== undefined) {
      nodes.push(<strong key={key}>{match[4]}</strong>);
    } else if (match[5] !== undefined) {
      nodes.push(<em key={key}>{match[5]}</em>);
    } else if (match[6] !== undefined) {
      nodes.push(
        <strong key={key} className="gitu-inbox-mention">
          {match[6]}
        </strong>,
      );
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function CodeBlockCard({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopyCode = () => {
    void navigator.clipboard?.writeText(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <VStack className="gitu-inbox-code-card" gap={0} width="100%">
      <HStack className="gitu-inbox-code-header" hAlign="between" vAlign="center" gap={2}>
        <Text type="supporting" color="secondary" weight="semibold">
          {lang || 'code'}
        </Text>
        <Button
          size="sm"
          variant="ghost"
          label={copied ? 'Copied' : 'Copy'}
          icon={<AppIcon icon={copied ? Check : Copy} size="xsm" color={copied ? 'success' : 'secondary'} />}
          onClick={handleCopyCode}
        />
      </HStack>
      <pre className="gitu-inbox-code-pre gitu-inbox-code-pre-inline">
        <code>{code}</code>
      </pre>
    </VStack>
  );
}

export function InboxRichMessage({ text, size }: { text: string; size?: 'sm' | 'md' }) {
  const blocks = parseInboxMarkdown(text);
  if (blocks.length === 0) {
    return (
      <Text size={size} className="gitu-inbox-msg-text">
        {text}
      </Text>
    );
  }

  return (
    <VStack gap={2} width="100%" className="gitu-inbox-rich-body">
      {blocks.map((block, idx) => {
        const key = `blk-${idx}`;
        if (block.type === 'code') {
          return <CodeBlockCard key={key} lang={block.lang} code={block.code} />;
        }
        if (block.type === 'hr') {
          return <Divider key={key} />;
        }
        if (block.type === 'heading') {
          return (
            <Text key={key} weight="semibold" className="gitu-inbox-md-heading">
              {renderInlineMarkdown(block.text, key)}
            </Text>
          );
        }
        if (block.type === 'quote') {
          return (
            <VStack key={key} className="gitu-inbox-md-quote" gap={1}>
              {block.lines.map((ql, qIdx) => (
                <Text key={`${key}-q-${qIdx}`} size={size} color="secondary" className="gitu-inbox-msg-text">
                  {renderInlineMarkdown(ql, `${key}-q-${qIdx}`)}
                </Text>
              ))}
            </VStack>
          );
        }
        if (block.type === 'list') {
          return (
            <VStack key={key} className="gitu-inbox-md-list" gap={1}>
              {block.items.map((item, lIdx) => (
                <HStack key={`${key}-l-${lIdx}`} gap={2} vAlign="start">
                  <Text size={size} color="secondary" weight="semibold">
                    {item.marker}
                  </Text>
                  <Text size={size} className="gitu-inbox-msg-text">
                    {renderInlineMarkdown(item.text, `${key}-l-${lIdx}`)}
                  </Text>
                </HStack>
              ))}
            </VStack>
          );
        }
        return (
          <Text key={key} size={size} className="gitu-inbox-msg-text">
            {renderInlineMarkdown(block.text, key)}
          </Text>
        );
      })}
    </VStack>
  );
}
