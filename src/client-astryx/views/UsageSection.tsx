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

const tokenFormat = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 0,
});

function formatTokens(value: number | undefined): string {
  return tokenFormat.format(typeof value === 'number' && Number.isFinite(value) ? value : 0);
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
        const res = await host.api<UsageResponse>(
          `/api/usage${refresh ? '?refresh=true' : ''}`,
        );
        setData(res);
        setErrorMsg('');
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Could not load usage.',
        );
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
  const availableCredits = credits?.available ?? credits?.balance;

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
  ];

  return (
    <VStack gap={4}>
      <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
        <VStack gap={1}>
          <Heading level={4}>Usage</Heading>
          <Text color="secondary">
            Credit balance and token usage for this workspace.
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

      {errorMsg ? <Banner variant="error" message={errorMsg} /> : null}

      <Card padding={4}>
        <VStack gap={3}>
          <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
            <HStack gap={2} vAlign="center">
              <AppIcon icon={Wallet} size="md" color="accent" />
              <Heading level={5}>Pikpam credits</Heading>
            </HStack>
            {credits ? (
              <Badge variant="success" label="Connected" />
            ) : (
              <Badge
                variant="neutral"
                label={loading ? 'Checking…' : 'Not connected'}
              />
            )}
          </HStack>

          {credits ? (
            <Grid columns={{minWidth: 180, max: 3}} gap={3}>
              <VStack gap={1}>
                <Text color="secondary">Available credits</Text>
                <Heading level={4}>{formatCredits(availableCredits)}</Heading>
                <Text type="supporting" color="secondary">
                  {credits.creditRate || '100 Credits = $1.00 USD'}
                </Text>
              </VStack>
              <VStack gap={1}>
                <Text color="secondary">USD value</Text>
                <Heading level={4}>{formatUsd(credits.usdValue)}</Heading>
                <Text type="supporting" color="secondary">
                  Approximate spendable value
                </Text>
              </VStack>
              {credits.lifetimeSpentCredits !== undefined ? (
                <VStack gap={1}>
                  <Text color="secondary">Lifetime spent</Text>
                  <Heading level={4}>
                    {formatCredits(credits.lifetimeSpentCredits)}
                  </Heading>
                  <Text type="supporting" color="secondary">
                    {credits.totalUsageCalls !== undefined
                      ? `${formatTokens(credits.totalUsageCalls)} model calls on your Pikpam account`
                      : 'Across all Pikpam models'}
                  </Text>
                </VStack>
              ) : null}
            </Grid>
          ) : (
            <Text color="secondary">
              {loading
                ? 'Loading your credit balance…'
                : 'Sign in to Pikpam to load your credit balance.'}
            </Text>
          )}

          <HStack gap={2} wrap="wrap">
            <Button
              label="Top up credits"
              variant="primary"
              size="sm"
              onClick={() => host?.openTopup()}
            />
          </HStack>
        </VStack>
      </Card>

      <VStack gap={2}>
        <Heading level={5}>Tokens</Heading>
        <Grid columns={{minWidth: 180, max: 3}} gap={3}>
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
        <Text type="supporting" color="secondary">
          {tokens
            ? `Across ${tokenFormat.format(tokens.sessions)} runs and ${tokenFormat.format(tokens.coworkTurns)} Cowork turns on this device.`
            : 'Token totals are collected from runs stored on this device.'}
        </Text>
      </VStack>
    </VStack>
  );
}
