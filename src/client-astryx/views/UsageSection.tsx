import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {useCallback, useEffect, useState} from 'react';
import {getHostBridge} from '../bridge';
import {AppIcon, RefreshCw, Wallet} from '../components/AppIcons';

interface UsageCredits {
  balance: number;
  available?: number;
  usdValue?: number;
  creditRate?: string;
  lifetimeSpentCredits?: number;
  totalUsageCalls?: number;
}

interface UsageTokens {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  messages: number;
  sessions: number;
  coworkTurns: number;
}

interface UsageResponse {
  credits: UsageCredits | null;
  tokens: UsageTokens;
}

interface RunUsageSummary {
  runId: string;
  goal?: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    costUsd?: number;
  };
}

const tokenFormat = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 0,
});

function formatTokens(value: number | undefined): string {
  return tokenFormat.format(
    typeof value === 'number' && Number.isFinite(value) ? value : 0,
  );
}

function formatCredits(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  if (value < 0.01) return value.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
  if (value % 1 === 0) return value.toFixed(0);
  return value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function formatUsd(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return `$${value.toFixed(2)}`;
}

export function UsageSection() {
  const host = getHostBridge();
  const [data, setData] = useState<UsageResponse | null>(null);
  const [runs, setRuns] = useState<RunUsageSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const load = useCallback(
    async (refresh = false) => {
      if (!host) {
        setLoading(false);
        return;
      }
      if (refresh) setRefreshing(true);
      else setLoading(true);
      try {
        const [usageRes, runsRes] = await Promise.allSettled([
          host.api<UsageResponse>(`/api/usage${refresh ? '?refresh=true' : ''}`),
          host.api<RunUsageSummary[]>('/api/runs'),
        ]);
        if (usageRes.status === 'fulfilled') {
          setData(usageRes.value);
          setErrorMsg('');
        } else {
          setErrorMsg(
            usageRes.reason instanceof Error
              ? usageRes.reason.message
              : 'Could not load usage.',
          );
        }
        if (runsRes.status === 'fulfilled' && Array.isArray(runsRes.value)) {
          setRuns(runsRes.value);
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [host],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  const tokens = data?.tokens;
  const credits = data?.credits;
  const availableCredits = Math.max(0, credits?.available ?? credits?.balance ?? 0);
  const spentCredits = Math.max(0, credits?.lifetimeSpentCredits ?? 0);
  const creditPool = Math.max(1, availableCredits + spentCredits);
  const remainingPct = Math.round((availableCredits / creditPool) * 100);
  const spentPct = Math.round((spentCredits / creditPool) * 100);

  const inTok = tokens?.inputTokens ?? 0;
  const outTok = tokens?.outputTokens ?? 0;
  const cacheTok = tokens?.cachedTokens ?? 0;
  const hasTokens = inTok + outTok + cacheTok > 0;
  const totalTok = Math.max(1, inTok + outTok + cacheTok);
  const cacheHitPct =
    inTok + cacheTok > 0
      ? Math.round((cacheTok / (inTok + cacheTok)) * 100)
      : 0;

  const inShare = hasTokens ? (inTok / totalTok) * 100 : 0;
  const outShare = hasTokens ? (outTok / totalTok) * 100 : 0;
  const cacheShare = hasTokens ? Math.max(0, 100 - inShare - outShare) : 0;

  const maxMix = Math.max(1, inTok, outTok, cacheTok);
  const mixRows = [
    {
      label: 'Input tokens',
      value: inTok,
      pct: ((inTok / totalTok) * 100).toFixed(1),
      width: Math.max(inTok > 0 ? 2 : 0, (inTok / maxMix) * 100),
      barClass: 'gitu-usage-fill-input',
    },
    {
      label: 'Output tokens',
      value: outTok,
      pct: ((outTok / totalTok) * 100).toFixed(1),
      width: Math.max(outTok > 0 ? 2 : 0, (outTok / maxMix) * 100),
      barClass: 'gitu-usage-fill-output',
    },
    {
      label: 'Cached tokens',
      value: cacheTok,
      pct: ((cacheTok / totalTok) * 100).toFixed(1),
      width: Math.max(cacheTok > 0 ? 2 : 0, (cacheTok / maxMix) * 100),
      barClass: 'gitu-usage-fill-cached',
    },
  ];

  const sessionPoints = runs
    .slice(0, 12)
    .reverse()
    .map(r => ({
      id: r.runId,
      label: (r.goal || r.runId).slice(0, 28),
      input: r.usage?.inputTokens ?? 0,
      output: r.usage?.outputTokens ?? 0,
      cost: r.usage?.costUsd ?? 0,
    }))
    .filter(p => p.input + p.output > 0);

  const fallbackBars = [
    {label: 'Input', value: inTok, barClass: 'gitu-usage-fill-input'},
    {label: 'Output', value: outTok, barClass: 'gitu-usage-fill-output'},
    {label: 'Cached', value: cacheTok, barClass: 'gitu-usage-fill-cached'},
  ];
  const fallbackMax = Math.max(1, inTok, outTok, cacheTok);
  const sessionMax = Math.max(
    1,
    ...sessionPoints.map(p => p.input + p.output),
  );

  const tokenCards: Array<{
    label: string;
    value: number | undefined;
    detail: string;
  }> = [
    {
      label: 'Input tokens',
      value: tokens?.inputTokens,
      detail: 'Prompts sent to models',
    },
    {
      label: 'Output tokens',
      value: tokens?.outputTokens,
      detail: 'Model replies',
    },
    {
      label: 'Cached tokens',
      value: tokens?.cachedTokens,
      detail: 'Input served from cache',
    },
    {
      label: 'Cowork & runs',
      value: (tokens?.sessions ?? 0) + (tokens?.coworkTurns ?? 0),
      detail: `${formatTokens(tokens?.messages)} messages`,
    },
  ];

  return (
    <VStack gap={4}>
      <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
        <VStack gap={1}>
          <Heading level={4}>Usage</Heading>
          <Text color="secondary">
            Live credit balance, token mix, and session spend analytics.
          </Text>
        </VStack>
        <Button
          label={refreshing ? 'Refreshing…' : 'Refresh'}
          variant="secondary"
          size="sm"
          icon={<AppIcon icon={RefreshCw} />}
          isDisabled={loading || refreshing}
          onClick={() => void load(true)}
        />
      </HStack>

      {errorMsg ? <Banner status="error" title={errorMsg} /> : null}

      <Card padding={4}>
        <VStack gap={3}>
          <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
            <HStack gap={2} vAlign="center">
              <AppIcon icon={Wallet} size="md" color="accent" />
              <Heading level={5}>Pikpam Credits</Heading>
              {credits ? (
                <Badge variant="success" label="Connected" />
              ) : (
                <Badge
                  variant="neutral"
                  label={loading ? 'Checking…' : 'Not connected'}
                />
              )}
            </HStack>
            <Button
              label="Top up / Cloud"
              variant="primary"
              size="sm"
              onClick={() => host?.openTopup()}
            />
          </HStack>

          {credits ? (
            <VStack gap={3}>
              <Grid columns={{minWidth: 160, max: 3}} gap={3}>
                <VStack gap={1}>
                  <Text color="secondary">Available credits</Text>
                  <Heading level={3}>{formatCredits(availableCredits)}</Heading>
                  <Text type="supporting" color="secondary">
                    {credits.creditRate || '100 Credits = $1.00 USD'}
                  </Text>
                </VStack>
                <VStack gap={1}>
                  <Text color="secondary">USD value</Text>
                  <Heading level={3}>{formatUsd(credits.usdValue)}</Heading>
                  <Text type="supporting" color="secondary">
                    Approximate spendable value
                  </Text>
                </VStack>
                <VStack gap={1}>
                  <Text color="secondary">Lifetime spent</Text>
                  <Heading level={3}>{formatCredits(spentCredits)}</Heading>
                  <Text type="supporting" color="secondary">
                    {credits.totalUsageCalls !== undefined
                      ? `${formatTokens(credits.totalUsageCalls)} model calls`
                      : 'Across Pikpam models'}
                  </Text>
                </VStack>
              </Grid>

              <VStack gap={1}>
                <HStack hAlign="between" vAlign="center">
                  <Text type="supporting" color="secondary">
                    Remaining {remainingPct}%
                  </Text>
                  <Text type="supporting" color="secondary">
                    Lifetime spent {spentPct}%
                  </Text>
                </HStack>
                <svg
                  className="gitu-usage-bar-svg"
                  viewBox="0 0 100 3"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label={`Remaining credits ${remainingPct}%`}>
                  <rect
                    className="gitu-usage-track"
                    x="0"
                    y="0"
                    width="100"
                    height="3"
                    rx="1.5"
                  />
                  <rect
                    className="gitu-usage-fill-cached"
                    x="0"
                    y="0"
                    width={Math.max(remainingPct > 0 ? 2 : 0, remainingPct)}
                    height="3"
                    rx="1.5"
                  />
                </svg>
              </VStack>
            </VStack>
          ) : (
            <Text color="secondary">
              {loading
                ? 'Loading your credit balance…'
                : 'Sign in to Pikpam to load your credit balance.'}
            </Text>
          )}
        </VStack>
      </Card>

      <VStack gap={2}>
        <Heading level={5}>Tokens</Heading>
        <Grid columns={{minWidth: 160, max: 4}} gap={3}>
          {tokenCards.map(card => (
            <Card key={card.label} padding={4}>
              <VStack gap={1}>
                <Text color="secondary">{card.label}</Text>
                <Heading level={4}>{formatTokens(card.value)}</Heading>
                <Text type="supporting" color="secondary">
                  {card.detail}
                </Text>
              </VStack>
            </Card>
          ))}
        </Grid>
      </VStack>

      <VStack gap={2}>
        <Heading level={5}>Usage Analytics</Heading>
        <Grid columns={{minWidth: 280, max: 2}} gap={3}>
          <Card padding={4}>
            <VStack gap={3}>
              <HStack hAlign="between" vAlign="center">
                <Heading level={5}>Token Distribution</Heading>
                <Badge variant="success" label={`${cacheHitPct}% cache hit`} />
              </HStack>

              <svg
                className="gitu-usage-stack-svg"
                viewBox="0 0 100 5"
                preserveAspectRatio="none"
                role="img"
                aria-label="Stacked token distribution">
                <rect
                  className="gitu-usage-track"
                  x="0"
                  y="0"
                  width="100"
                  height="5"
                  rx="2"
                />
                {inShare > 0 ? (
                  <rect
                    className="gitu-usage-fill-input"
                    x="0"
                    y="0"
                    width={inShare}
                    height="5"
                    rx="1.5"
                  />
                ) : null}
                {outShare > 0 ? (
                  <rect
                    className="gitu-usage-fill-output"
                    x={inShare}
                    y="0"
                    width={outShare}
                    height="5"
                    rx="1.5"
                  />
                ) : null}
                {cacheShare > 0 ? (
                  <rect
                    className="gitu-usage-fill-cached"
                    x={inShare + outShare}
                    y="0"
                    width={cacheShare}
                    height="5"
                    rx="1.5"
                  />
                ) : null}
              </svg>

              <VStack gap={2}>
                {mixRows.map(row => (
                  <VStack key={row.label} gap={1}>
                    <HStack hAlign="between" vAlign="center">
                      <Text type="supporting" color="secondary">
                        {row.label}
                      </Text>
                      <Text type="supporting">
                        {formatTokens(row.value)} ({row.pct}%)
                      </Text>
                    </HStack>
                    <svg
                      className="gitu-usage-bar-svg"
                      viewBox="0 0 100 2.5"
                      preserveAspectRatio="none"
                      aria-hidden="true">
                      <rect
                        className="gitu-usage-track"
                        x="0"
                        y="0"
                        width="100"
                        height="2.5"
                        rx="1.25"
                      />
                      <rect
                        className={row.barClass}
                        x="0"
                        y="0"
                        width={row.width}
                        height="2.5"
                        rx="1.25"
                      />
                    </svg>
                  </VStack>
                ))}
              </VStack>
            </VStack>
          </Card>

          <Card padding={4}>
            <VStack gap={3}>
              <HStack hAlign="between" vAlign="center">
                <Heading level={5}>Token Volume by Session</Heading>
                <Text type="supporting" color="secondary">
                  Input + Output
                </Text>
              </HStack>

              <svg
                className="gitu-usage-chart-svg"
                viewBox="0 0 320 156"
                role="img"
                aria-label="Token volume chart">
                <rect
                  className="gitu-usage-chart-bg"
                  x="0"
                  y="0"
                  width="320"
                  height="156"
                  rx="8"
                />
                <line className="gitu-usage-grid" x1="10" y1="36" x2="310" y2="36" />
                <line className="gitu-usage-grid" x1="10" y1="72" x2="310" y2="72" />
                <line className="gitu-usage-grid" x1="10" y1="108" x2="310" y2="108" />

                {sessionPoints.length === 0
                  ? fallbackBars.map((bar, idx) => {
                      const slot = 296 / fallbackBars.length;
                      const bw = 44;
                      const cx = 12 + slot * (idx + 0.5);
                      const h = Math.max(
                        bar.value > 0 ? 6 : 2,
                        (bar.value / fallbackMax) * 108,
                      );
                      return (
                        <g key={bar.label}>
                          <rect
                            className={bar.barClass}
                            x={cx - bw / 2}
                            y={132 - h}
                            width={bw}
                            height={h}
                            rx="4">
                            <title>{`${bar.label}: ${formatTokens(bar.value)}`}</title>
                          </rect>
                          <text
                            className="gitu-usage-axis-label"
                            x={cx}
                            y="147"
                            textAnchor="middle">
                            {bar.label}
                          </text>
                        </g>
                      );
                    })
                  : sessionPoints.map((pt, idx) => {
                      const slot = 296 / sessionPoints.length;
                      const bw = Math.max(10, Math.min(34, slot * 0.58));
                      const cx = 12 + slot * (idx + 0.5);
                      const total = pt.input + pt.output;
                      const totalH = Math.max(6, (total / sessionMax) * 110);
                      const outH = totalH * (pt.output / Math.max(1, total));
                      const topY = 132 - totalH;
                      return (
                        <g key={pt.id}>
                          <rect
                            className="gitu-usage-fill-input"
                            x={cx - bw / 2}
                            y={topY}
                            width={bw}
                            height={totalH}
                            rx="3">
                            <title>
                              {`${pt.label}\nInput: ${formatTokens(pt.input)} · Output: ${formatTokens(pt.output)}\nEst. cost: $${pt.cost.toFixed(4)}`}
                            </title>
                          </rect>
                          {outH > 1.5 ? (
                            <rect
                              className="gitu-usage-fill-output"
                              x={cx - bw / 2}
                              y={topY}
                              width={bw}
                              height={outH}
                              rx="3"
                            />
                          ) : null}
                          <text
                            className="gitu-usage-axis-label"
                            x={cx}
                            y="147"
                            textAnchor="middle">
                            {`#${idx + 1}`}
                          </text>
                        </g>
                      );
                    })}
              </svg>

              <HStack gap={3} vAlign="center" wrap="wrap">
                <Text type="supporting" color="secondary">
                  ● Input (Cobalt) · ● Output (Amber) · ● Cached (Emerald)
                </Text>
              </HStack>
            </VStack>
          </Card>
        </Grid>
      </VStack>
    </VStack>
  );
}
