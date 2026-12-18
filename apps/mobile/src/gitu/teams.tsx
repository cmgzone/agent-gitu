import { ArrowUp, ChevronLeft, MessageCircle, Plus, RefreshCw, Square, Users } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Button, Card, CheckRow, colors, ErrorNotice, Field, IconButton, s, Sheet } from '../ui';
import type { GituApi } from './client';
import { usePolling } from './hooks';
import type { TeamConversation, TeamRequest, TeamRoster, Teammate } from './types';

export function Teams({ api, selected, select }: { api: GituApi; selected?: string; select: (id?: string) => void }) {
  const load = useCallback((signal: AbortSignal) => api.teams(signal), [api]);
  const { value: roster, error: loadError, refresh } = usePolling(load, 5000);
  const [profile, setProfile] = useState<Teammate | 'new'>();
  const [newGroup, setNewGroup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // A chat created here is opened immediately, before the 5s roster poll sees it.
  const [created, setCreated] = useState<TeamConversation[]>([]);
  useEffect(() => {
    if (!roster) return;
    setCreated((list) => {
      const next = list.filter((chat) => !roster.conversations.some((known) => known.id === chat.id));
      return next.length === list.length ? list : next;
    });
  }, [roster]);
  const conversations = roster
    ? [...roster.conversations, ...created.filter((chat) => !roster.conversations.some((known) => known.id === chat.id))]
    : [];
  const open = (chat: TeamConversation) => {
    setCreated((list) => [...list.filter((item) => item.id !== chat.id), chat]);
    select(chat.id);
    refresh();
  };
  const direct = async (agent: Teammate) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const existing = conversations.find((chat) => chat.kind === 'dm' && chat.memberIds.length === 1 && chat.memberIds[0] === agent.id);
      const chat = existing || (await api.createTeamChat([agent.id])).conversation;
      open(chat);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not open this conversation.');
    } finally {
      setBusy(false);
    }
  };
  const conversation = conversations.find((chat) => chat.id === selected);
  return (
    <View style={{ flex: 1 }}>
      {!!(loadError || error) && (
        <View style={{ paddingHorizontal: 22 }}>
          <ErrorNotice error={error || loadError} />
          <Button small icon={RefreshCw} onPress={refresh}>
            Retry Teams
          </Button>
        </View>
      )}
      {!roster ? (
        <ActivityIndicator style={{ margin: 24 }} color={colors.blueDark} />
      ) : selected ? (
        conversation ? (
          <TeamChat key={conversation.id} api={api} conversation={conversation} roster={roster} back={() => select(undefined)} />
        ) : (
          <View style={{ padding: 22, gap: 16 }}>
            <Text style={s.muted}>This conversation is no longer available.</Text>
            <Button onPress={() => select(undefined)}>Back to Teams</Button>
          </View>
        )
      ) : (
        <ScrollView contentContainerStyle={{ padding: 22, gap: 18 }}>
          <Text style={s.title}>Meet your team</Text>
          <Text style={s.muted}>Your Cowork teammates and conversations, shared with Gitu on your computer.</Text>
          <View style={[s.row, { flexWrap: 'wrap', gap: 10 }]}>
            <Button primary icon={Plus} onPress={() => setProfile('new')}>
              Add teammate
            </Button>
            <Button icon={Users} disabled={!roster.agents.length} onPress={() => setNewGroup(true)}>
              New session
            </Button>
          </View>
          {!roster.agents.length && (
            <Card>
              <Text style={s.muted}>Add your first teammate with a name and instructions, then start a conversation.</Text>
            </Card>
          )}
          {roster.agents.map((agent) => (
            <Card key={agent.id}>
              <View style={[s.row, { gap: 12 }]}>
                <View style={[s.iconBox, { backgroundColor: colors.lavender }]}>
                  <Users size={21} color={colors.blueDark} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.heading}>{agent.name}</Text>
                  <Text style={s.small}>{agent.tagline || (agent.chiefOfStaff ? 'Chief of staff' : 'Teammate')}</Text>
                </View>
              </View>
              <Text numberOfLines={3} style={[s.muted, { marginVertical: 12 }]}>
                {agent.systemPrompt}
              </Text>
              <View style={[s.row, { gap: 10, flexWrap: 'wrap' }]}>
                <Button small icon={MessageCircle} disabled={busy} onPress={() => void direct(agent)}>
                  Chat with {agent.name}
                </Button>
                <Button small onPress={() => setProfile(agent)}>
                  View profile
                </Button>
              </View>
            </Card>
          ))}
          <Text style={s.heading}>Conversations</Text>
          {!conversations.length && <Text style={s.muted}>Start a direct chat or assemble a group.</Text>}
          {conversations.map((chat) => (
            <Pressable key={chat.id} accessibilityRole="button" onPress={() => select(chat.id)} style={{ padding: 18, borderRadius: 18, backgroundColor: colors.sky, gap: 6 }}>
              <Text style={s.heading}>{chat.title}</Text>
              <Text style={s.small}>{chat.memberIds.map((id) => roster.agents.find((agent) => agent.id === id)?.name || 'Former teammate').join(' · ')}</Text>
              {!!chat.chiefId && <Text style={s.small}>Coordinated by {roster.agents.find((agent) => agent.id === chat.chiefId)?.name || 'Chief of staff'}</Text>}
            </Pressable>
          ))}
        </ScrollView>
      )}
      {profile && (
        <TeammateProfile
          api={api}
          agent={profile === 'new' ? undefined : profile}
          close={() => setProfile(undefined)}
          saved={() => {
            setProfile(undefined);
            refresh();
          }}
        />
      )}
      {newGroup && roster && (
        <NewGroup
          api={api}
          roster={roster}
          close={() => setNewGroup(false)}
          created={(chat) => {
            setNewGroup(false);
            open(chat);
          }}
        />
      )}
    </View>
  );
}

function TeammateProfile({ api, agent, close, saved }: { api: GituApi; agent?: Teammate; close: () => void; saved: () => void }) {
  const [name, setName] = useState(agent?.name || '');
  const [tagline, setTagline] = useState(agent?.tagline || '');
  const [prompt, setPrompt] = useState(agent?.systemPrompt || '');
  const [provider, setProvider] = useState(agent?.provider || '');
  const [model, setModel] = useState(agent?.model || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      // Profile edits must preserve current permissions, skills, avatar and chief status.
      const current = agent ? (await api.teams()).agents.find((item) => item.id === agent.id) : undefined;
      if (agent && !current) throw new Error('This teammate was removed. Return to Teams and refresh.');
      await api.saveTeammate({ ...current, name: name.trim(), tagline: tagline.trim(), systemPrompt: prompt.trim(), provider, model });
      saved();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save this teammate.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet title={agent ? `${agent.name}’s profile` : 'Add a teammate'} onClose={() => !busy && close()}>
      <Field label="Teammate name" value={name} onChangeText={setName} editable={!busy} />
      <Field label="Role or tagline" value={tagline} onChangeText={setTagline} editable={!busy} />
      <Field label="Instructions" multiline value={prompt} onChangeText={setPrompt} editable={!busy} placeholder="What should this teammate help with?" />
      <Field label="Provider (optional)" value={provider} onChangeText={setProvider} editable={!busy} autoCapitalize="none" placeholder="Use the server default" />
      <Field label="Model (optional)" value={model} onChangeText={setModel} editable={!busy} autoCapitalize="none" placeholder="Use the provider default" />
      <Text style={[s.small, { marginBottom: 16 }]}>
        {agent
          ? `Skills: ${agent.skills.join(', ') || 'None selected'}. Computer: ${agent.useHostComputer ? 'My computer' : 'Private workspace'}. Configure tools and permissions in desktop Cowork.`
          : 'New teammates start with file reads and chat. Configure additional tools, skills and permissions in desktop Cowork.'}
      </Text>
      <ErrorNotice error={error} />
      <Button primary busy={busy} disabled={!name.trim() || !prompt.trim()} onPress={() => void save()}>
        Save teammate
      </Button>
    </Sheet>
  );
}

function NewGroup({ api, roster, close, created }: { api: GituApi; roster: TeamRoster; close: () => void; created: (chat: TeamConversation) => void }) {
  const [title, setTitle] = useState('');
  const [members, setMembers] = useState<string[]>([]);
  const [chief, setChief] = useState('');
  const [chiefPicked, setChiefPicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (chiefPicked) {
      if (chief && !members.includes(chief)) setChief('');
      return;
    }
    setChief(roster.agents.find((agent) => agent.chiefOfStaff && members.includes(agent.id))?.id || '');
  }, [members, chief, chiefPicked, roster.agents]);
  const create = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      created((await api.createTeamChat(members, title.trim() || undefined, chief || undefined)).conversation);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not create this group.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet title="New session" subtitle="Choose one teammate for a fresh session, or two or more for a group." onClose={() => !busy && close()}>
      <Field label="Session name (optional)" value={title} onChangeText={setTitle} editable={!busy} />
      {roster.agents.map((agent) => (
        <CheckRow
          key={agent.id}
          label={agent.name}
          checked={members.includes(agent.id)}
          onPress={() => {
            if (busy) return;
            setMembers((value) => (value.includes(agent.id) ? value.filter((id) => id !== agent.id) : [...value, agent.id]));
          }}
        />
      ))}
      {members.length >= 2 && (
        <View style={{ gap: 6, marginVertical: 16 }}>
          <Text style={s.label}>Chief of staff</Text>
          <CheckRow label="No chief — default coordinator triages" checked={!chief} onPress={() => { if (busy) return; setChiefPicked(true); setChief(''); }} />
          {roster.agents
            .filter((agent) => members.includes(agent.id))
            .map((agent) => (
              <CheckRow key={agent.id} label={agent.name} checked={chief === agent.id} onPress={() => { if (busy) return; setChiefPicked(true); setChief(agent.id); }} />
            ))}
        </View>
      )}
      <ErrorNotice error={error} />
      <Button primary busy={busy} disabled={members.length < 1} onPress={() => void create()}>
        {members.length > 1 ? 'Create group' : 'Create session'}
      </Button>
    </Sheet>
  );
}

function TeamChat({ api, conversation, roster, back }: { api: GituApi; conversation: TeamConversation; roster: TeamRoster; back: () => void }) {
  const [thread, setThread] = useState('');
  const [topics, setTopics] = useState(false);
  const [topicTitle, setTopicTitle] = useState('');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<{ id: string; text: string; thread: string } | undefined>(undefined);
  const scroll = useRef<ScrollView>(null);
  const nearBottom = useRef(true);
  const load = useCallback((signal: AbortSignal) => api.teamChat(conversation.id, thread || undefined, signal), [api, conversation.id, thread]);
  const { value: snapshot, error: pollError, refresh } = usePolling(load);
  const view = snapshot?.threadId === (thread || null) ? snapshot : undefined;
  const perform = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work();
      refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not send this action.');
    } finally {
      setBusy(false);
    }
  };
  const send = () =>
    perform(async () => {
      const text = draft.trim();
      if (!text) return;
      if (pending.current?.text !== text || pending.current?.thread !== thread) {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        pending.current = { id: `mobile-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`, text, thread };
      }
      await api.sendTeamMessage(conversation.id, pending.current.id, text, thread || undefined);
      pending.current = undefined;
      setDraft('');
      nearBottom.current = true;
    });
  const chooseThread = (id: string) => {
    setThread(id);
    setDraft('');
    setError('');
    setTopics(false);
    nearBottom.current = true;
  };
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <View style={[s.row, { padding: 12, gap: 8, borderBottomWidth: 1, borderColor: colors.line }]}>
        <IconButton icon={ChevronLeft} label="Back to Teams" onPress={back} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={s.heading}>
            {conversation.title}
          </Text>
          <Text numberOfLines={1} style={s.small}>
            {conversation.memberIds.map((id) => roster.agents.find((agent) => agent.id === id)?.name || 'Former teammate').join(' · ')}
          </Text>
        </View>
        <Button small disabled={busy} onPress={() => setTopics(true)}>
          {view?.threads.find((topic) => topic.id === thread)?.title || 'Main'}
        </Button>
      </View>
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={100}
        onScroll={(event) => {
          const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent;
          nearBottom.current = layoutMeasurement.height + contentOffset.y >= contentSize.height - 90;
        }}
        onContentSizeChange={() => {
          if (nearBottom.current) scroll.current?.scrollToEnd({ animated: false });
        }}
        contentContainerStyle={{ padding: 22, gap: 16 }}
      >
        <ErrorNotice error={error || pollError} />
        {!!pollError && (
          <Button small icon={RefreshCw} onPress={refresh}>
            Reconnect conversation
          </Button>
        )}
        {!view && !pollError && <ActivityIndicator color={colors.blueDark} />}
        {view?.deleted && <Text style={s.muted}>This conversation was removed in Cowork.</Text>}
        {view && !view.deleted && !view.messages.length && (
          <Card>
            <Text style={s.muted}>Send a message to your team. Use @Name to address a teammate.</Text>
          </Card>
        )}
        {view?.messages.map((message) => (
          <View
            key={message.id}
            style={{
              alignSelf: message.role === 'user' ? 'flex-end' : 'flex-start',
              width: '94%',
              padding: 16,
              borderRadius: 18,
              backgroundColor: message.role === 'user' ? colors.sky : message.role === 'system' ? colors.lavender : colors.card,
              gap: 6,
            }}
          >
            <Text style={s.label}>{message.role === 'user' ? 'You' : message.agentName || (message.role === 'system' ? 'Team activity' : 'Teammate')}</Text>
            <Text selectable style={s.text}>
              {message.text}
            </Text>
            {!!message.artifactIds?.length && (
              <Text style={s.small}>{message.artifactIds.map((id) => view.artifacts.find((file) => file.id === id)?.name || 'Saved file').join(' · ')}</Text>
            )}
            {message.status === 'failed' && <Text style={[s.small, { color: colors.danger }]}>Delivery failed. Open Cowork on your computer to retry this saved message.</Text>}
          </View>
        ))}
        {view?.requests
          .filter((request) => request.status === 'open')
          .map((request) => (
            <TeamRequestCard
              key={request.id}
              request={request}
              agentName={roster.agents.find((agent) => agent.id === request.agentId)?.name || 'Teammate'}
              api={api}
              busy={busy}
              perform={perform}
            />
          ))}
        {view?.busy && (
          <Card style={{ gap: 6 }}>
            <Text style={s.label}>
              Live update{view.queued ? ` · ${view.queued} queued` : ''}
            </Text>
            {view.progresses.length ? (
              view.progresses.map((progress, index) => {
                const iconUri = mobileProgressFaviconUrl(progress);
                return (
                  <View key={progress.agentId || index} style={{ gap: 2 }}>
                    <Text style={s.small}>{progress.agentName || view.working || 'Teammate'}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      {iconUri ? <MobileFaviconBadge uri={iconUri} /> : null}
                      <Text selectable style={[s.text, { flex: 1 }]}>
                        {describeMobileTeamProgress(progress)}
                      </Text>
                    </View>
                  </View>
                );
              })
            ) : (
              <Text style={s.muted}>{view.working ? `${view.working} is working on your request…` : 'Working on your request…'}</Text>
            )}
          </Card>
        )}
        {!!view?.workHistory.length && (
          <Card>
            <Text style={s.label}>Recent activity</Text>
            {view.workHistory.slice(-5).map((work) => (
              <Text key={work.id} style={[s.small, { marginTop: 8 }]}>
                {work.agentName}: {work.publicUpdate || work.tool}
                {work.ok ? '' : ' · needs attention'}
              </Text>
            ))}
          </Card>
        )}
        {view?.missions.map((mission) => (
          <Card key={mission.id}>
            <Text style={s.heading}>{mission.goal}</Text>
            <Text style={s.small}>{mission.status}</Text>
          </Card>
        ))}
      </ScrollView>
      <View style={{ padding: 14, borderTopWidth: 1, borderColor: colors.line, gap: 10 }}>
        {view?.busy && (
          <Button small icon={Square} busy={busy} onPress={() => void perform(() => api.stopTeamChat(conversation.id))}>
            Stop team
          </Button>
        )}
        <View style={[s.row, { gap: 10, alignItems: 'flex-end' }]}>
          <TextInput
            accessibilityLabel="Message your team"
            multiline
            value={draft}
            onChangeText={setDraft}
            editable={!busy && !!view && !view.deleted}
            placeholder="Message your team…"
            placeholderTextColor={colors.muted}
            style={[s.input, { flex: 1, maxHeight: 140 }]}
          />
          <Button primary icon={ArrowUp} busy={busy} disabled={!draft.trim() || !view || view.deleted} onPress={() => void send()}>
            Send
          </Button>
        </View>
      </View>
      {topics && (
        <Sheet title="Conversation topics" onClose={() => !busy && setTopics(false)}>
          <Button disabled={busy} onPress={() => chooseThread('')}>
            Main conversation
          </Button>
          {view?.threads.map((topic) => (
            <Button key={topic.id} disabled={busy} onPress={() => chooseThread(topic.id)}>
              {topic.title}
            </Button>
          ))}
          <View style={{ marginTop: 20 }}>
            <Field label="New topic" value={topicTitle} onChangeText={setTopicTitle} editable={!busy} />
            <ErrorNotice error={error} />
            <Button
              primary
              icon={Plus}
              busy={busy}
              disabled={!topicTitle.trim()}
              onPress={() =>
                void perform(async () => {
                  const result = await api.createTeamThread(conversation.id, topicTitle.trim());
                  setTopicTitle('');
                  chooseThread(result.thread.id);
                })
              }
            >
              Create topic
            </Button>
          </View>
        </Sheet>
      )}
    </KeyboardAvoidingView>
  );
}

function TeamRequestCard({
  request,
  agentName,
  api,
  busy,
  perform,
}: {
  request: TeamRequest;
  agentName: string;
  api: GituApi;
  busy: boolean;
  perform: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const [answer, setAnswer] = useState('');
  const localPerms = new Set(['host', 'local_computer', 'local_screen', 'local_writes', 'local_commands', 'local_files', 'computer_switch']);
  const isLocalPermission = request.kind === 'permission' && (Boolean(request.localAccess) || (request.permission ? localPerms.has(request.permission) : false));
  const localAccess = request.localAccess;
  return (
    <Card style={{ backgroundColor: colors.orange }}>
      <Text style={s.label}>{isLocalPermission ? 'Local computer permission' : `${agentName} needs you`}</Text>
      <Text style={[s.heading, { marginTop: 8 }]}>{request.title}</Text>
      <Text style={[s.muted, { marginVertical: 10 }]}>{request.detail}</Text>
      {isLocalPermission && localAccess ? (
        <View style={{ marginBottom: 10, gap: 4 }}>
          <Text style={s.muted}>
            {localAccess.deviceName
              ? `PC: ${localAccess.deviceName}`
              : localAccess.scope === 'local_pc'
                ? 'Target: Linked Local PC'
                : localAccess.scope === 'agent_host'
                  ? 'Target: Agent computer mode'
                  : 'Target: Host computer'}
          </Text>
          {localAccess.folderPath ? <Text style={s.muted}>Folder: {localAccess.folderPath}</Text> : null}
          {localAccess.needsPairing ? (
            <Text style={s.muted}>Pair your Local PC in Settings → Local PC Link if no machine is linked yet.</Text>
          ) : null}
        </View>
      ) : null}
      {request.kind === 'credential' ? (
        <Text style={s.muted}>Open this conversation in desktop Cowork to provide the connection securely, then return here.</Text>
      ) : request.kind === 'question' ? (
        <>
          {request.options.map((option, index) => (
            <Button key={`${index}:${option}`} small disabled={busy} onPress={() => setAnswer(option)}>
              {option}
            </Button>
          ))}
          <Field label="Your answer" multiline value={answer} onChangeText={setAnswer} editable={!busy} />
          <Button primary busy={busy} disabled={!answer.trim()} onPress={() => void perform(() => api.resolveTeamRequest(request.id, 'answer', answer.trim()))}>
            Send answer
          </Button>
        </>
      ) : (
        <View style={[s.row, { gap: 10, flexWrap: 'wrap' }]}>
          <Button primary busy={busy} onPress={() => void perform(() => api.resolveTeamRequest(request.id, request.kind === 'permission' ? 'approve' : 'accept'))}>
            {request.kind === 'permission' ? 'Approve' : 'Accept'}
          </Button>
          <Button danger disabled={busy} onPress={() => void perform(() => api.resolveTeamRequest(request.id, request.kind === 'permission' ? 'deny' : 'dismiss'))}>
            {request.kind === 'permission' ? 'Deny' : 'Dismiss'}
          </Button>
        </View>
      )}
    </Card>
  );
}

const MOBILE_SERVICE_BRANDS: Record<string, { name: string; domain?: string }> = {
  gmail: { name: 'Gmail', domain: 'gmail.com' },
  googlemail: { name: 'Gmail', domain: 'gmail.com' },
  mail: { name: 'Mail' },
  github: { name: 'GitHub', domain: 'github.com' },
  gitlab: { name: 'GitLab', domain: 'gitlab.com' },
  googlecalendar: { name: 'Google Calendar', domain: 'calendar.google.com' },
  googledrive: { name: 'Google Drive', domain: 'drive.google.com' },
  googledocs: { name: 'Google Docs', domain: 'docs.google.com' },
  googlesheets: { name: 'Google Sheets', domain: 'sheets.google.com' },
  slack: { name: 'Slack', domain: 'slack.com' },
  notion: { name: 'Notion', domain: 'notion.so' },
  linear: { name: 'Linear', domain: 'linear.app' },
  jira: { name: 'Jira', domain: 'atlassian.com' },
  figma: { name: 'Figma', domain: 'figma.com' },
  stripe: { name: 'Stripe', domain: 'stripe.com' },
  shopify: { name: 'Shopify', domain: 'shopify.com' },
  hubspot: { name: 'HubSpot', domain: 'hubspot.com' },
  outlook: { name: 'Outlook', domain: 'outlook.com' },
  dropbox: { name: 'Dropbox', domain: 'dropbox.com' },
  whatsapp: { name: 'WhatsApp', domain: 'whatsapp.com' },
  zoom: { name: 'Zoom', domain: 'zoom.us' },
};

function mobilePrettyService(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
  return MOBILE_SERVICE_BRANDS[key]?.name || raw.replace(/[_-]+/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function mobilePrettyAction(rawOp: string, rawSvc: string): string {
  let op = rawOp.trim();
  if (!op) return '';
  if (op.startsWith('mcp:')) {
    const parts = op.split(':');
    op = parts.slice(2).join(' ') || parts[parts.length - 1] || op;
  }
  const lowSvc = rawSvc.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (lowSvc && op.toLowerCase().replace(/[^a-z0-9]/g, '').startsWith(lowSvc) && op.length > lowSvc.length) {
    const escaped = rawSvc.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s_-]+/g, '[_:\\s-]*');
    op = op.replace(new RegExp(`^${escaped}[_:\\s-]*`, 'i'), '') || op;
  }
  const words = op.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1).toLowerCase() : '';
}

function mobileProgressFaviconUrl(progress: {
  text?: string;
  webUrl?: unknown;
  appService?: unknown;
  mcpServer?: unknown;
}): string | undefined {
  const rawBrand = typeof progress.appService === 'string' && progress.appService
    ? progress.appService
    : typeof progress.mcpServer === 'string'
      ? progress.mcpServer
      : '';
  const key = rawBrand.trim().toLowerCase().replace(/-?mcp$|-server$/g, '').replace(/[\s_-]+/g, '');
  let domain = MOBILE_SERVICE_BRANDS[key]?.domain;
  if (!domain && typeof progress.webUrl === 'string') {
    const m = /^https?:\/\/([^/?#]+)/i.exec(progress.webUrl);
    if (m?.[1]) domain = m[1].replace(/:\d+$/, '').toLowerCase();
  }
  return domain && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)
    ? `https://icons.duckduckgo.com/ip3/${domain}.ico`
    : undefined;
}

function MobileFaviconBadge({ uri }: { uri: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <Image
      source={{ uri }}
      onError={() => setFailed(true)}
      style={{ width: 14, height: 14, borderRadius: 3 }}
    />
  );
}

function describeMobileTeamProgress(progress: {
  text?: string;
  tool?: unknown;
  detail?: unknown;
  phase?: unknown;
  toolOk?: unknown;
  webUrl?: unknown;
  appService?: unknown;
  mcpServer?: unknown;
}): string {
  const detail = typeof progress.detail === 'string' ? progress.detail.replace(/\s+/g, ' ').trim() : '';
  const safeDetail = detail
    .replace(/https?:\/\/[^\s"'<>]+/gi, (m) => m.replace(/^(https?:\/\/)[^/@\s]+@/i, '$1').split(/[?#]/)[0] || m)
    .replace(/\b(authorization|bearer|token|password|passwd|secret|api[_-]?key|access[_-]?token)\b(\s*[:=]\s*|\s+)([^\s"']+)/gi, '$1$2***');
  const tool = typeof progress.tool === 'string' ? progress.tool : '';
  if (tool) {
    if (progress.toolOk === false) return safeDetail ? `Step failed: ${safeDetail}` : 'A step failed';
    if (typeof progress.appService === 'string' && progress.appService) {
      const action = safeDetail.startsWith('app ') ? mobilePrettyAction(safeDetail.replace(/^app\s+[^\s·]+\s*·?\s*/, ''), progress.appService) : '';
      return `Using ${mobilePrettyService(progress.appService)}${action ? ` (${action})` : ''}…`;
    }
    if (typeof progress.mcpServer === 'string' && progress.mcpServer) {
      const action = safeDetail.startsWith('mcp ') ? mobilePrettyAction(safeDetail.slice(4), progress.mcpServer) : '';
      return `Using ${mobilePrettyService(progress.mcpServer)}${action ? ` (${action})` : ''}…`;
    }
    if (tool === 'read_file' && safeDetail.startsWith('read ')) return `Reading ${safeDetail.slice(5)}…`;
    if (tool === 'write_file' && safeDetail.startsWith('write ')) return `Writing ${safeDetail.slice(6)}…`;
    if (tool === 'apply_edit' && safeDetail.startsWith('edit ')) return `Editing ${safeDetail.slice(5)}…`;
    if (tool === 'run_command' && safeDetail.startsWith('$ ')) return `Running: ${safeDetail.slice(2)}`;
    if (safeDetail) return `${tool.replace(/_/g, ' ')}: ${safeDetail}`;
    return `Running ${tool.replace(/_/g, ' ')}…`;
  }
  const text = typeof progress.text === 'string' ? progress.text.trim() : '';
  if (text && !/^(?:working|thinking)[\s.…]*$/i.test(text)) return text;
  if (progress.phase === 'responding') return 'Writing a reply…';
  if (progress.phase === 'reasoning') return 'Planning next step…';
  return 'Working on your request…';
}
