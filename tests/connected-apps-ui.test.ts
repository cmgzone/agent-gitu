import { readFileSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { CONNECTED_APPS_JS } from '../src/server/ui-connected-apps.js';
import { authPage } from '../src/server/ui-auth.js';
import { COWORK_JS } from '../src/server/ui-cowork.js';
import { WORKSPACE_SEARCH_CSS } from '../src/server/ui-workspace-search.js';

function fixture() {
  const control = () => ({
    onclick: undefined as undefined | (() => void),
    onkeydown: undefined as undefined | ((event: { key: string; preventDefault: () => void }) => void),
    attributes: {} as Record<string, string>,
    tabIndex: 0,
    focus: vi.fn(),
    setAttribute(name: string, value: string) {
      this.attributes[name] = value;
    },
  });
  const content = {
    innerHTML: '',
    attributes: {} as Record<string, string>,
    setAttribute(name: string, value: string) {
      this.attributes[name] = value;
    },
    querySelectorAll: () => [],
    insertAdjacentHTML(_position: string, html: string) {
      this.innerHTML += html;
    },
  };
  const providerButton = { disabled: false };
  const elements = {
    cwChat: { innerHTML: '' },
    cwInfoBtn: control(),
    cwServicesContent: content,
    cwServicesBack: { onclick: undefined as undefined | (() => void) },
    cwServicesRefresh: { onclick: undefined as undefined | (() => void) },
    cwServicesSearch: { onsubmit: undefined },
    cwServicesQuery: { value: '', oninput: undefined as undefined | (() => void) },
    cwServicesAvailable: control(),
    cwServicesConnected: control(),
    cwServicesCount: { textContent: '' },
    cwServicesAgent: { innerHTML: '', value: 'writer', onchange: undefined as undefined | (() => void) },
    cwProviderForm: { onsubmit: undefined as undefined | ((event: { preventDefault: () => void }) => Promise<void>), querySelector: () => providerButton },
    cwProviderKey: { value: 'fixture-provider-key' },
    cwProviderError: { hidden: true, textContent: '' },
    cwMailForm: { hidden: true },
    cwMailAdd: { hidden: false },
    cwMailAddress: { focus: vi.fn() },
  };
  const cw = {
    connectionsOpen: false,
    connectionRevision: 0,
    active: null,
    selectedAgentId: 'writer',
    connectionsAgentId: 'writer',
    servicesTab: 'available',
    servicesSearch: '',
    services: [] as { slug: string; name: string }[],
    requests: [] as { id: string; agentId: string; appConnection?: { service: string; name: string; reason?: string } }[],
    mail: undefined as
      | {
          accounts: { id: string; label: string; address: string }[];
          available: { id: string; label: string; address: string }[];
          providers: { id: string; name: string; imap: { host: string; port: number; secure: boolean }; smtp: { host: string; port: number; secure: boolean }; note: string }[];
        }
      | undefined,
    mailFormOpen: false,
  };
  const api = vi.fn();
  const context = createContext({
    cwEnsure: () => cw,
    $: (id: keyof typeof elements) => elements[id],
    api,
    cwSaveDraft: vi.fn(),
    openCowork: vi.fn(),
    cwStopPoll: vi.fn(),
    cwClosePanels: vi.fn(),
    cwSyncPanels: vi.fn(),
    cwPageNavHtml: () => '<nav aria-label="Agent navigation">Home | Chat | Profile</nav>',
    cwBindTopNav: vi.fn(),
    cwAgentById: vi.fn(),
    cwOpenProfile: vi.fn(),
    cwRenderChat: vi.fn(),
    cwStartStream: vi.fn(),
    cwPoll: vi.fn(),
    setInterval: vi.fn(),
    setTimeout: vi.fn(),
    clearTimeout: vi.fn(),
    URL,
    cwIcon: () => '<svg aria-hidden="true"></svg>',
    cwActionWords: (value: string) => value,
    document: { title: '' },
    location: { replace: vi.fn() },
    toast: vi.fn(),
    esc: (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!),
  });
  new Script(CONNECTED_APPS_JS).runInContext(context);
  context.openSettings = vi.fn(() => context.cwMountConnections(elements.cwChat));
  context.closeSettings = vi.fn(() => context.cwCloseConnectionManager());
  return { content, elements, cw, api, context };
}

describe('account and Connections UI', () => {
  it('loads saved native mailboxes and health from the API even without an OAuth provider', async () => {
    const f=fixture();f.cw.connectionsOpen=true;
    f.api.mockResolvedValue({configured:false,canConfigure:true,mail:{accounts:[{id:'native',label:'Support',address:'support@example.test',mailHealth:{imap:{state:'timeout',message:'Incoming IMAP timed out.'},smtp:{state:'ok',message:'Outgoing SMTP verified.'}}}],available:[],providers:[]}});
    await f.context.cwLoadServices('',false);
    expect(f.content.innerHTML).toContain('support@example.test');
    expect(f.content.innerHTML).toContain('data-cwmailcheck="native"');
    expect(f.content.innerHTML).toContain('Incoming IMAP timed out.');
    expect(f.content.innerHTML).toContain('Outgoing SMTP verified.');
  });
  it('shows native incoming and outgoing health separately and distinguishes assignment from live connectivity', () => {
    const f=fixture();
    f.cw.mail={accounts:[{id:'native',label:'Support',address:'support@example.test',mailHealth:{checkedAt:'2026-10-21T00:00:00Z',imap:{state:'timeout',message:'Incoming IMAP connection timed out; credentials were not verified.'},smtp:{state:'ok',message:'Outgoing SMTP sign-in verified. No email was sent.'}}}] as never,available:[],providers:[]};
    const html=f.context.cwMailSectionHtml('writer');
    expect(html).toContain('data-cwmailcheck="native"');
    expect(html).toContain('Assigned to this teammate');
    expect(html).toContain('Incoming IMAP connection timed out');expect(html).toContain('Outgoing SMTP sign-in verified');
    expect(html).not.toContain('credentials expired');
  });
  it('runs the native connection check without sending or replacing mailbox settings', async () => {
    const f=fixture(),button={disabled:false,getAttribute:()=> 'native',setAttribute:vi.fn(),removeAttribute:vi.fn(),onclick:undefined as undefined|(()=>Promise<void>)};
    f.context.cwLoadServices=vi.fn();
    f.api.mockResolvedValue({imap:{state:'timeout'},smtp:{state:'ok'}});
    f.context.cwBindMail({querySelectorAll:(selector:string)=>selector==='[data-cwmailcheck]'?[button]:[]},'writer');
    await button.onclick!();
    expect(f.api).toHaveBeenCalledExactlyOnceWith('/api/connected-apps/mail/check',expect.objectContaining({body:JSON.stringify({accountId:'native'})}));
    expect(f.context.cwLoadServices).toHaveBeenCalledOnce();expect(button.disabled).toBe(false);
    expect(f.context.toast).toHaveBeenCalledWith('Mailbox check completed. Review incoming and outgoing results.',true);
  });
  it('offers fresh sign-in beside expired accounts while keeping active accounts usable and accurately counted', async () => {
    const f=fixture();f.cw.connectionsOpen=true;f.cw.servicesTab='connected';
    f.api.mockResolvedValue({configured:true,services:[{slug:'gmail',name:'Gmail'}],accounts:[
      {id:'old',toolkit:'gmail',status:'EXPIRED',disabled:false,connectionIssue:'sign-in-expired'},
      {id:'live',toolkit:'gmail',status:'ACTIVE',disabled:false},
    ]});
    await f.context.cwLoadServices('',false);
    expect(f.content.innerHTML).toContain('Sign-in link expired · sign-in was not completed');
    expect(f.content.innerHTML).toContain('data-cwconnect="gmail"');
    expect(f.content.innerHTML).toContain('aria-label="Sign in again to Gmail"');
    expect(f.content.innerHTML).toContain('data-cwdisconnect="old"');
    expect(f.content.innerHTML).toContain('data-cwdisconnect="live"');
    expect(f.elements.cwServicesCount.textContent).toBe('1');
  });
  it('starts a fresh browser sign-in and automatically watches the exact new account', async () => {
    const f=fixture();f.cw.connectionsOpen=true;
    const openAppSignIn=vi.fn(async()=>true);f.context.window={gituDesktop:{openAppSignIn}};
    const button={disabled:false,getAttribute:()=> 'gmail',onclick:undefined as undefined|(()=>Promise<void>)};
    f.context.cwRenderServices=vi.fn();
    f.api.mockResolvedValue({url:'https://connect.composio.dev/fresh',accountId:'new-account'});
    f.context.cwBindServiceActions({querySelectorAll:(selector:string)=>selector==='[data-cwconnect]'?[button]:[]},'writer');
    await button.onclick!();
    expect(openAppSignIn).toHaveBeenCalledWith('https://connect.composio.dev/fresh');
    expect(f.context.cwEnsure().serviceSignIn).toMatchObject({agentId:'writer',service:'gmail',accountId:'new-account'});
    expect(f.context.setTimeout).toHaveBeenCalledWith(expect.any(Function),2500);
    expect(f.context.cwServiceSignInHtml('writer')).toContain('Continue sign-in');
    expect(f.context.cwServiceSignInHtml('other')).toBe('');
  });
  it('opens the mailbox form for the native Mail app instead of starting an OAuth sign-in', async () => {
    const f=fixture();f.cw.connectionsOpen=true;
    const button={disabled:false,getAttribute:()=> 'mail',onclick:undefined as undefined|(()=>Promise<void>)};
    f.context.cwBindServiceActions({querySelectorAll:(selector:string)=>selector==='[data-cwconnect]'?[button]:[]},'writer');
    await button.onclick!();
    expect(f.api.mock.calls.map((call: unknown[]) => call[0])).not.toContain('/api/connected-apps/connect');
    expect(f.cw.mailFormOpen).toBe(false);
    expect(f.elements.cwMailForm.hidden).toBe(false);
    expect(f.elements.cwMailAdd.hidden).toBe(true);
    expect(f.elements.cwMailAddress.focus).toHaveBeenCalled();
    expect(f.context.openSettings).toHaveBeenCalledWith('connections');
  });
  it('waits for the newly linked account rather than accepting a different active mailbox', async () => {
    const f=fixture();f.cw.connectionsOpen=true;
    const flow={agentId:'writer',service:'gmail',accountId:'new',url:'https://connect.composio.dev/fresh',expiresAt:Date.now()+600000};
    f.context.cwEnsure().serviceSignIn=flow;f.context.cwRenderServices=vi.fn();
    f.api.mockResolvedValueOnce({configured:true,accounts:[{id:'other',toolkit:'gmail',status:'ACTIVE',disabled:false},{id:'new',toolkit:'gmail',status:'INITIATED',disabled:false}]});
    await f.context.cwRefreshServiceSignIn(flow);
    expect(f.context.cwEnsure().serviceSignIn).toBe(flow);
    expect(f.context.toast).not.toHaveBeenCalled();
    f.api.mockResolvedValueOnce({configured:true,accounts:[{id:'new',toolkit:'gmail',status:'ACTIVE',disabled:false}]});
    await f.context.cwRefreshServiceSignIn(flow);
    expect(f.context.cwEnsure().serviceSignIn).toBe(null);
    expect(f.context.toast).toHaveBeenCalledWith('Account connected for this teammate.');
    expect(f.context.cwEnsure().appAccountStates.writer.accounts[0].id).toBe('new');
  });
  it('replaces timed-out links with a fresh sign-in action and stops polling after closing', async () => {
    const f=fixture();f.cw.connectionsOpen=true;
    const flow={agentId:'writer',service:'gmail',accountId:'new',url:'https://connect.composio.dev/old',expiresAt:Date.now()-1};
    f.context.cwEnsure().serviceSignIn=flow;f.context.cwRenderServices=vi.fn();
    await f.context.cwRefreshServiceSignIn(flow);
    expect(f.api).not.toHaveBeenCalled();
    expect(f.context.cwServiceSignInHtml('writer')).toContain('Start fresh sign-in');
    expect(f.context.cwServiceSignInHtml('writer')).not.toContain('href=');
    f.context.cwCloseConnectionManager();f.context.setTimeout.mockClear();
    f.context.cwWatchServiceSignIn();
    expect(f.context.setTimeout).not.toHaveBeenCalled();
  });
  it('keeps the current form and keyboard focus when a sign-in poll has no status change', async () => {
    const f=fixture();f.cw.connectionsOpen=true;
    const flow={agentId:'writer',service:'gmail',accountId:'new',url:'https://connect.composio.dev/fresh',expiresAt:Date.now()+600000};
    const data={accounts:[{id:'new',toolkit:'gmail',status:'INITIATED',disabled:false}],availableAccounts:[],appPermissions:[],accountStatusIncomplete:false};
    f.context.cwEnsure().serviceSignIn=flow;f.context.cwEnsure().servicesData=data;
    f.context.cwRenderServices=vi.fn();f.api.mockResolvedValue(data);
    await f.context.cwRefreshServiceSignIn(flow);
    expect(f.context.cwRenderServices).not.toHaveBeenCalled();
    expect(f.context.setTimeout).toHaveBeenCalledWith(expect.any(Function),2500);
  });
  it('preserves connection status across temporary failures and ignores late sign-in results for another teammate', async () => {
    const f=fixture();f.cw.connectionsOpen=true;
    const flow={agentId:'writer',service:'gmail',accountId:'new',url:'https://connect.composio.dev/fresh',expiresAt:Date.now()+600000};
    f.context.cwEnsure().serviceSignIn=flow;f.context.cwRenderServices=vi.fn();
    f.api.mockRejectedValueOnce(new Error('provider credentials must not appear'));
    await f.context.cwRefreshServiceSignIn(flow);
    expect(f.context.cwServiceSignInHtml('writer')).toContain('Retrying automatically');
    expect(f.context.cwServiceSignInHtml('writer')).not.toContain('credentials');
    expect(f.context.cwEnsure().serviceSignIn.expired).not.toBe(true);
    let finish!:(data:unknown)=>void;f.api.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
    const pending=f.context.cwRefreshServiceSignIn(flow);
    f.cw.connectionsAgentId='another';
    finish({accounts:[{id:'new',toolkit:'gmail',status:'ACTIVE',disabled:false}]});
    await pending;
    expect(f.context.cwEnsure().serviceSignIn).toBe(flow);
    expect(f.context.toast).not.toHaveBeenCalled();
  });
  it('opens one workspace manager in Settings without switching modes', () => {
    const f = fixture();
    f.context.cwOpenWorkspaceConnections();
    expect(f.context.openSettings).toHaveBeenCalledWith('connections');
    expect(f.context.openCowork).not.toHaveBeenCalled();
  });
  it('opens recommended app sign-in on the first click and keeps a retry link', async () => {
    const f = fixture(),
      openAppSignIn = vi.fn(async () => true);
    f.context.window = { gituDesktop: { openAppSignIn } };
    f.context.cwRenderMsgs = vi.fn();
    f.context.cwPollAppConnections = vi.fn();
    f.cw.requests.push({ id: 'connect-request', agentId: 'writer', appConnection: { service: 'tavily', name: 'Tavily' } });
    const button = { disabled: false, getAttribute: () => 'connect-request', onclick: undefined as undefined | (() => Promise<void>) };
    const root = { querySelectorAll: (selector: string) => (selector === '[data-cwconnectrequest]' ? [button] : []) };
    f.api.mockResolvedValue({ url: 'https://connect.composio.dev/link', accountId: 'own' });
    f.context.cwBindAppConnections(root);
    await button.onclick!();
    expect(openAppSignIn).toHaveBeenCalledWith('https://connect.composio.dev/link');
    expect(f.context.cwRenderMsgs).toHaveBeenCalledOnce();
    expect(f.context.cwPollAppConnections).toHaveBeenCalledOnce();
    expect(f.context.cwAppConnectionHtml(f.cw.requests[0])).toContain('Continue sign-in');
    expect(f.context.toast).toHaveBeenCalledWith('Finish sign-in in your browser. This card updates automatically.');
  });
  it('reserves a web popup before the async request and closes it on failure', async () => {
    const f = fixture(),
      tab = { opener: {}, closed: false, close: vi.fn(), location: { replace: vi.fn() } };
    f.context.window = { open: vi.fn(() => tab) };
    const signIn = f.context.cwPrepareAppSignIn();
    expect(f.context.window.open).toHaveBeenCalledWith('about:blank', '_blank');
    expect(tab.opener).toBe(null);
    expect(await signIn.open('https://connect.composio.dev/link')).toBe(true);
    expect(tab.location.replace).toHaveBeenCalledWith('https://connect.composio.dev/link');
    await expect(signIn.open('https://evil.example')).rejects.toThrow('Invalid sign-in link');
    signIn.cancel();
    expect(tab.close).toHaveBeenCalledOnce();
    f.context.cwAppSignInError(new Error(JSON.stringify({ code: 'APP_SIGN_IN_FAILED', error: 'Check this app’s authentication setup in Composio.' })), 'writer');
    expect(f.context.toast).toHaveBeenCalledWith('Check this app’s authentication setup in Composio.', true);
  });
  it('supports encrypted key setup on a hosted server without Windows instructions', async () => {
    const f = fixture();
    f.cw.connectionsOpen = true;
    f.api.mockResolvedValueOnce({ configured: false, canConfigure: true, keyStorage: 'server-encrypted' });
    await f.context.cwLoadServices('', false);
    expect(f.content.innerHTML).toContain('encrypted on your Gitu server');
    expect(f.content.innerHTML).not.toContain('Windows account');
    f.api.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ configured: true, services: [], accounts: [] });
    await f.elements.cwProviderForm.onsubmit!.call(f.elements.cwProviderForm, { preventDefault: vi.fn() });
    expect(f.api).toHaveBeenCalledWith('/api/connected-apps/configure', expect.objectContaining({ body: JSON.stringify({ apiKey: 'fixture-provider-key' }) }));
    expect(f.elements.cwProviderKey.value).toBe('');
    await vi.waitFor(() => expect(f.content.innerHTML).toContain('Browse apps'));
  });
  it('renders Pikpam Hosted Authorize & Register flow on authPage', () => {
    const page = authPage(true, true);
    expect(page).toContain('https://pikpam.com/oauth/authorize?client_id=client_gitu_agent');
    expect(page).toContain("localStorage.setItem('auth_token'");
    expect(page).toContain("fetch('/api/auth/pikrouter'");
    expect(page).toContain("location.replace('/')");
    expect(page).toContain('Continue with Pikpam');
    expect(page).toContain('/brand/auth-hero.jpg');
    expect(page).not.toContain('background: transparent !important');
    for (const p of [page, authPage(false, true), authPage(false, false, true, false, false, { google: true })]) {
      expect(() => new Script(p.split('<script>')[1]!.split('</script>')[0]!)).not.toThrow();
    }
  });
  it('renders services and account status safely and returns to chat', async () => {
    const f = fixture();
    f.api.mockResolvedValue({
      configured: true,
      services: [
        { name: '<img onerror=alert(1)>', slug: 'gmail', status: 'ACTIVE' },
        { name: 'Slack', slug: 'slack', status: 'EXPIRED' },
      ],
      accounts: [
        { id: 'own', toolkit: 'gmail', status: 'ACTIVE', disabled: false },
        { id: 'expired', toolkit: 'slack', status: 'EXPIRED', disabled: false },
      ],
    });
    f.context.cwOpenConnections();
    await f.context.cwLoadServices('', false);
    expect(f.elements.cwChat.innerHTML).toContain('Apps & accounts');
    expect(f.content.innerHTML).toContain('&lt;img');
    expect(f.content.innerHTML).not.toContain('<img');
    expect(f.content.innerHTML).toContain('Connected');
    expect(f.content.innerHTML).toContain('Reconnect needed');
    expect(f.content.innerHTML).not.toContain('data-cwdisconnect');
    f.elements.cwServicesConnected.onclick!();
    expect(f.content.innerHTML).toContain('data-cwdisconnect="own"');
    f.context.closeSettings();
    expect(f.cw.connectionsOpen).toBe(false);
    expect(f.context.cwRenderChat).not.toHaveBeenCalled();
  });
  it('shows incomplete provider status without labelling saved accounts disconnected', async () => {
    const f = fixture();
    f.api.mockResolvedValue({ configured: true, accountStatusIncomplete: true, catalogUnavailable: true, accounts: [{ id: 'saved', toolkit: 'gmail', status: 'UNKNOWN', disabled: true }], services: [] });
    f.context.cwOpenConnections();
    await vi.waitFor(() => expect(f.content.innerHTML).toContain('Saved access is preserved'));
    f.elements.cwServicesConnected.onclick!();
    expect(f.content.innerHTML).toContain('Status unavailable');
    expect(f.content.innerHTML).toContain('data-cwdisconnect="saved"');
    expect(f.content.innerHTML).not.toContain('Disconnected');
    expect(f.context.cwServiceStatus('PENDING', false)).toBe('Waiting for sign-in');
  });

  it('offers an Email section that connects any mailbox and opens it from a mail suggestion', async () => {
    const f = fixture();
    const mailPayload = {
      accounts: [{ id: 'mail-1', label: 'Support', address: 'help@example.com' }],
      available: [{ id: 'mail-2', label: 'Sales', address: 'sales@example.com' }],
      providers: [
        {
          id: 'gmail',
          name: 'Gmail',
          imap: { host: 'imap.gmail.com', port: 993, secure: true },
          smtp: { host: 'smtp.gmail.com', port: 465, secure: true },
          note: 'App password required.',
        },
      ],
    };
    f.cw.mail = mailPayload;
    const html = f.context.cwMailSectionHtml('writer');
    expect(html).toContain('>Email<');
    expect(html).toContain('help@example.com');
    expect(html).toContain('data-cwmaildisconnect="mail-1"');
    expect(html).toContain('data-cwmailassign="mail-2"');
    expect(html).toContain('id="cwMailAddress"');
    expect(html).toContain('<option value="gmail">Gmail</option>');
    expect(f.context.cwMailSectionHtml('')).toBe('');
    // Picking a provider fills the documented servers, and submit posts them for this teammate.
    const elements: Record<string, Record<string, unknown>> = {};
    const field = (id: string) => (elements[id] = { id, value: '', checked: false, hidden: false, textContent: '', focus: vi.fn() });
    [
      'cwMailForm',
      'cwMailAdd',
      'cwMailError',
      'cwMailNote',
      'cwMailProvider',
      'cwMailAddress',
      'cwMailPassword',
      'cwMailLabel',
      'cwMailUsername',
      'cwMailImapHost',
      'cwMailImapPort',
      'cwMailImapSecure',
      'cwMailSmtpHost',
      'cwMailSmtpPort',
      'cwMailSmtpSecure',
      'cwMailSelfSigned',
    ].forEach(field);
    elements['cwMailForm']!.querySelector = () => ({ disabled: false });
    mailPayload.providers[0]!.note = 'App password required.';
    elements['cwMailProvider']!.value = 'gmail';
    const root = { querySelector: (selector: string) => elements[selector.slice(1)] ?? null, querySelectorAll: () => [] };
    f.context.cwBindMail(root, 'writer');
    expect(elements['cwMailImapHost']!.value).toBe('imap.gmail.com');
    expect(elements['cwMailImapPort']!.value).toBe(993);
    expect(elements['cwMailImapSecure']!.checked).toBe(true);
    expect(elements['cwMailSmtpHost']!.value).toBe('smtp.gmail.com');
    expect(elements['cwMailNote']!.textContent).toBe('App password required.');
    elements['cwMailAddress']!.value = 'help@example.com';
    elements['cwMailPassword']!.value = 'app-password';
    f.api.mockResolvedValueOnce({ account: { id: 'mail-3' } });
    await (elements['cwMailForm']!.onsubmit as (event: { preventDefault: () => void }) => Promise<void>)({ preventDefault: vi.fn() });
    const mailCall = f.api.mock.calls.find((call) => String(call[0]) === '/api/connected-apps/mail');
    expect(mailCall).toBeDefined();
    expect(JSON.parse(String((mailCall![1] as { body: string }).body))).toMatchObject({
      agentId: 'writer',
      provider: 'gmail',
      address: 'help@example.com',
      imapHost: 'imap.gmail.com',
      imapPort: 993,
      imapSecure: true,
      smtpHost: 'smtp.gmail.com',
      smtpPort: 465,
      smtpSecure: true,
    });
    expect(elements['cwMailPassword']!.value).toBe('');
    // Typing an address from a known provider selects it and fills both servers.
    f.cw.mail = mailPayload; // a refresh clears it, exactly like the live page
    f.cw.mail.providers.push({
      id: 'fastmail',
      name: 'Fastmail',
      domains: ['fastmail.com'],
      imap: { host: 'imap.fastmail.com', port: 993, secure: true },
      smtp: { host: 'smtp.fastmail.com', port: 465, secure: true },
      note: 'App password.',
    });
    elements['cwMailProvider']!.value = 'custom';
    elements['cwMailImapHost']!.value = '';
    elements['cwMailSmtpHost']!.value = '';
    elements['cwMailAddress']!.value = 'person@fastmail.com';
    (elements['cwMailAddress']!.oninput as () => void)();
    expect(elements['cwMailProvider']!.value).toBe('fastmail');
    expect(elements['cwMailImapHost']!.value).toBe('imap.fastmail.com');
    expect(elements['cwMailSmtpHost']!.value).toBe('smtp.fastmail.com');
    expect(elements['cwMailNote']!.textContent).toBe('App password.');
    // An unknown domain leaves the manual path exactly as the user set it.
    elements['cwMailAddress']!.value = 'person@unknown.example';
    (elements['cwMailAddress']!.oninput as () => void)();
    expect(elements['cwMailProvider']!.value).toBe('fastmail');
    // A mailbox has no sign-in page, so its card opens the mailbox form instead of Composio.
    f.api.mockClear();
    f.cw.requests = [{ id: 'req-mail', agentId: 'writer', appConnection: { service: 'mail', name: 'Mailbox', reason: 'Handle the inbox.' } }];
    const button = { disabled: false, getAttribute: () => 'req-mail', onclick: undefined as undefined | (() => Promise<void>) };
    f.context.cwBindAppConnections({ querySelectorAll: (selector: string) => (selector === '[data-cwconnectrequest]' ? [button] : []) });
    await button.onclick!();
    expect(f.cw.connectionsOpen).toBe(true);
    expect(f.elements.cwMailForm.hidden).toBe(false);
    expect(f.api.mock.calls.some((call) => String(call[0]).includes('/api/connected-apps/connect'))).toBe(false);
  });
  it('shows real role suggestions once, filters the catalog, and switches views without a network call', async () => {
    const f = fixture();
    f.api.mockResolvedValue({
      configured: true,
      agents: [{ id: 'writer', name: 'Atlas' }],
      services: [
        { slug: 'github', name: 'GitHub' },
        { slug: 'future-tool', name: 'Future tool', description: 'Team diagrams' },
      ],
      accounts: [{ id: 'private-id-1234', toolkit: 'github', status: 'ACTIVE', disabled: false }],
      availableAccounts: [{ id: 'unassigned', toolkit: 'gmail', status: 'ACTIVE', disabled: false }],
      requests: [
        { agentId: 'writer', status: 'accepted', appConnection: { service: 'github', name: 'GitHub', reason: 'Review repository code.' } },
        { agentId: 'someone-else', status: 'open', appConnection: { service: 'slack', name: 'Slack' } },
        { agentId: 'writer', status: 'dismissed', appConnection: { service: 'facebook', name: 'Facebook' } },
      ],
    });
    f.context.cwOpenConnections();
    await f.context.cwLoadServices('', false);
    expect(f.content.innerHTML).toContain('Suggested for Atlas');
    expect(f.content.innerHTML.match(/data-service="github"/g)).toHaveLength(1);
    expect(f.content.innerHTML).toContain('data-service="future-tool"');
    expect(f.content.innerHTML).not.toContain('data-service="slack"');
    expect(f.content.innerHTML).not.toContain('data-service="facebook"');
    expect(f.content.innerHTML).not.toContain('private-id-1234');
    const calls = f.api.mock.calls.length;
    f.elements.cwServicesConnected.onclick!();
    expect(f.api).toHaveBeenCalledTimes(calls);
    expect(f.content.innerHTML).toContain('data-cwassignapp="unassigned"');
    expect(f.content.innerHTML).not.toContain('data-service="future-tool"');
    expect(f.elements.cwServicesConnected.attributes['aria-selected']).toBe('true');
    expect(f.elements.cwServicesAvailable.tabIndex).toBe(-1);
    f.elements.cwServicesConnected.onkeydown!({ key: 'ArrowLeft', preventDefault: vi.fn() });
    expect(f.elements.cwServicesAvailable.focus).toHaveBeenCalledOnce();
    expect(f.elements.cwServicesAvailable.attributes['aria-selected']).toBe('true');
    f.cw.servicesSearch = 'diagrams';
    f.context.cwRenderServices();
    expect(f.content.innerHTML).toContain('Future tool');
    expect(f.content.innerHTML).not.toContain('data-service="github"');
  });
  it('deduplicates paged apps and keeps the current search when refreshing', async () => {
    const f = fixture();
    f.api.mockResolvedValueOnce({ configured: true, services: [{ slug: 'first', name: 'App one' }], cursor: 'next-page' });
    f.context.cwOpenConnections();
    await vi.waitFor(() => expect(f.content.innerHTML).toContain('App one'));
    f.api.mockResolvedValueOnce({
      configured: true,
      services: [
        { slug: 'first', name: 'App one' },
        { slug: 'second', name: 'App two' },
      ],
    });
    await f.context.cwLoadServices('App', true);
    expect(f.api.mock.calls[1]![0]).toContain('search=App&cursor=next-page');
    expect(f.content.innerHTML.match(/data-service="first"/g)).toHaveLength(1);
    expect(f.content.innerHTML).toContain('App two');
    f.api.mockResolvedValue({ configured: true, services: [] });
    f.elements.cwServicesRefresh.onclick!();
    expect(f.api.mock.calls.at(-1)![0]).toContain('search=App');
  });
  it('passes the selected teammate to assign and remove actions, and blocks duplicate clicks', async () => {
    const f = fixture();
    const assign = { disabled: false, onclick: undefined as undefined | (() => Promise<void>), getAttribute: () => 'existing-account' };
    const remove = { disabled: false, onclick: undefined as undefined | (() => Promise<void>), getAttribute: () => 'own-account' };
    const root = { querySelectorAll: (selector: string) => (selector === '[data-cwassignapp]' ? [assign] : selector === '[data-cwdisconnect]' ? [remove] : []) };
    let resolve!: () => void;
    f.api.mockReturnValueOnce(
      new Promise<void>((r) => {
        resolve = r;
      }),
    );
    f.context.cwBindServiceActions(root, 'atlas');
    const pending = assign.onclick!();
    await assign.onclick!();
    expect(f.api).toHaveBeenCalledOnce();
    expect(f.api.mock.calls[0]![1].body).toBe(JSON.stringify({ agentId: 'atlas', accountId: 'existing-account' }));
    resolve();
    await pending;
    f.api.mockResolvedValue({});
    await remove.onclick!();
    expect(f.api).toHaveBeenCalledWith('/api/connected-apps/disconnect', expect.objectContaining({ body: JSON.stringify({ agentId: 'atlas', accountId: 'own-account' }) }));
  });
  it('clears old teammate content immediately and ignores a late response for that teammate', async () => {
    const f = fixture();
    f.api.mockResolvedValueOnce({ configured: true, services: [{ slug: 'github', name: 'GitHub' }] });
    f.context.cwOpenConnections();
    await vi.waitFor(() => expect(f.content.innerHTML).toContain('GitHub'));
    let resolve!: (data: unknown) => void;
    f.api.mockReturnValueOnce(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const oldSearch = f.context.cwLoadServices('', false);
    f.api.mockResolvedValueOnce({ configured: true, services: [{ slug: 'instagram', name: 'Instagram' }] });
    f.elements.cwServicesAgent.value = 'nova';
    f.elements.cwServicesAgent.onchange!();
    expect(f.content.innerHTML).not.toContain('GitHub');
    await vi.waitFor(() => expect(f.content.innerHTML).toContain('Instagram'));
    resolve({ configured: true, services: [{ slug: 'github', name: 'GitHub' }] });
    await oldSearch;
    expect(f.content.innerHTML).not.toContain('GitHub');
    expect(f.api.mock.calls.at(-1)![0]).toContain('agentId=nova');
  });
  it('ignores a stale provider response after leaving Connections and shows recoverable errors', async () => {
    const f = fixture();
    f.cw.connectionsOpen = true;
    let resolve!: (data: unknown) => void;
    f.api.mockReturnValueOnce(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const loading = f.context.cwLoadServices('', false);
    f.cw.connectionsOpen = false;
    resolve({ configured: true, services: [{ name: 'Gmail', slug: 'gmail' }], accounts: [] });
    await loading;
    expect(f.content.innerHTML).toBe('');
    f.cw.connectionsOpen = true;
    f.api.mockRejectedValueOnce(new Error('Secret provider error'));
    await f.context.cwLoadServices('', false);
    expect(f.content.innerHTML).toContain('refresh');
    expect(f.content.innerHTML).not.toContain('Secret');
  });
  it('prevents asynchronous chat renders from replacing Connections', () => {
    const cw = { connectionsOpen: true };
    const chat = { innerHTML: 'Connections' };
    const context = createContext({ window: { addEventListener: vi.fn() }, S: { cw }, document: {}, $: () => chat });
    new Script(COWORK_JS).runInContext(context);
    context.cwRenderChat();
    expect(chat.innerHTML).toBe('Connections');
  });

  it('auto-selects a teammate when opening Connections with Pikpam apps and shows Pikpam accounts even without teammates', async () => {
    const f = fixture();
    f.cw.connectionsOpen = true;
    f.cw.connectionsAgentId = '';
    f.api
      .mockResolvedValueOnce({
        configured: true,
        keyStorage: 'Pikpam account',
        agents: [{ id: 'pa-1', name: 'P.A' }],
        services: [],
        accounts: [],
        availableAccounts: [],
      })
      .mockResolvedValueOnce({
        configured: true,
        keyStorage: 'Pikpam account',
        agents: [{ id: 'pa-1', name: 'P.A' }],
        services: [{ slug: 'gmail', name: 'Gmail', description: 'Read email' }],
        accounts: [],
        availableAccounts: [{ id: 'pik-acc-1', toolkit: 'gmail', status: 'ACTIVE', disabled: false, label: 'Work' }],
      });
    await f.context.cwLoadServices('', false);
    expect(f.api).toHaveBeenNthCalledWith(1, '/api/connected-apps?agentId=&search=');
    expect(f.api).toHaveBeenNthCalledWith(2, '/api/connected-apps?agentId=pa-1&search=');
    expect(f.cw.connectionsAgentId).toBe('pa-1');
    expect(f.content.innerHTML).toContain('Using your Pikpam connected apps');
    expect(f.content.innerHTML).toContain('data-cwassignapp="pik-acc-1"');

    const emptyTeam = fixture();
    emptyTeam.cw.connectionsOpen = true;
    emptyTeam.cw.connectionsAgentId = '';
    emptyTeam.api.mockResolvedValue({
      configured: true,
      keyStorage: 'Pikpam account',
      agents: [],
      services: [{ slug: 'gmail', name: 'Gmail' }],
      accounts: [],
      availableAccounts: [{ id: 'pik-acc-2', toolkit: 'slack', status: 'ACTIVE', disabled: false, label: 'HQ' }],
    });
    await emptyTeam.context.cwLoadServices('', false);
    expect(emptyTeam.content.innerHTML).toContain('Connected in Pikpam');
    expect(emptyTeam.content.innerHTML).toContain('Gmail');
    expect(emptyTeam.content.innerHTML).toContain('data-cwneedagent="slack"');
    expect(emptyTeam.content.innerHTML).toContain('HQ · Connected in Pikpam');
    expect(emptyTeam.content.innerHTML).not.toContain('Choose a teammate</p>');
  });

  it('opens pikpam.com sign-in links, detects new Pikpam accounts via beforeIds, and handles ?composio=connected callback', async () => {
    const f = fixture();
    f.cw.connectionsOpen = true;
    f.cw.servicesData = { availableAccounts: [{ id: 'old-acc', toolkit: 'gmail', status: 'ACTIVE', disabled: false }] };
    const openAppSignIn = vi.fn(async () => true);
    f.context.window = { gituDesktop: { openAppSignIn } };
    const button = { disabled: false, getAttribute: () => 'gmail', onclick: undefined as undefined | (() => Promise<void>) };
    f.context.cwRenderServices = vi.fn();
    f.api.mockResolvedValueOnce({ url: 'https://pikpam.com/integrations/oauth/gmail', accountId: '' });
    f.context.cwBindServiceActions({ querySelectorAll: (selector: string) => (selector === '[data-cwconnect]' ? [button] : []) }, 'writer');
    await button.onclick!();
    expect(openAppSignIn).toHaveBeenCalledWith('https://pikpam.com/integrations/oauth/gmail');
    const flow = f.context.cwEnsure().serviceSignIn;
    expect(flow).toMatchObject({ agentId: 'writer', service: 'gmail', accountId: '', beforeIds: ['old-acc'] });

    f.api
      .mockResolvedValueOnce({
        configured: true,
        accounts: [],
        availableAccounts: [
          { id: 'old-acc', toolkit: 'gmail', status: 'ACTIVE', disabled: false },
          { id: 'new-pik-acc', toolkit: 'gmail', status: 'ACTIVE', disabled: false },
        ],
      })
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({
        configured: true,
        accounts: [{ id: 'new-pik-acc', toolkit: 'gmail', status: 'ACTIVE', disabled: false }],
        availableAccounts: [{ id: 'old-acc', toolkit: 'gmail', status: 'ACTIVE', disabled: false }],
      });
    await f.context.cwRefreshServiceSignIn(flow);
    expect(f.api).toHaveBeenCalledWith('/api/connected-apps/assign', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ agentId: 'writer', accountId: 'new-pik-acc' }),
    }));
    expect(f.context.cwEnsure().serviceSignIn).toBe(null);

    const bootstrapSrc = readFileSync(new URL('../src/server/ui-assets/scripts/bootstrap.js', import.meta.url), 'utf8');
    const callbackStart = bootstrapSrc.indexOf('  (function handlePikRouterOAuthCallbackOnLoad()');
    const callbackEnd = bootstrapSrc.indexOf('  var TITLE_BASE =');
    const timers: (() => void)[] = [];
    const replaceState = vi.fn();
    const toast = vi.fn();
    const openSettings = vi.fn();
    const callbackContext = createContext({
      window: {
        location: { pathname: '/', search: '?composio=connected&keep=1', hash: '#cw' },
        history: { replaceState },
      },
      URLSearchParams,
      localStorage: { setItem: vi.fn() },
      setTimeout: (fn: () => void) => { timers.push(fn); return 1; },
      toast,
      openSettings,
      checkPikRouterAuthStatus: vi.fn(),
    });
    new Script(bootstrapSrc.slice(callbackStart, callbackEnd)).runInContext(callbackContext);
    expect(replaceState).toHaveBeenCalledWith({}, '', '/?keep=1#cw');
    timers.forEach(fn => fn());
    expect(toast).toHaveBeenCalledWith('Returned from app authorization. Connection status refreshed.');
    expect(openSettings).toHaveBeenCalledWith('connections');
  });

  it('opens credential form for API_KEY Pikpam apps even when authConfig id and fields are empty and keeps Astryx logo CSS clean', async () => {
    const f = fixture();
    f.cw.connectionsOpen = true;
    f.cw.connectionsAgentId = 'writer';
    f.api.mockResolvedValue({
      configured: true,
      keyStorage: 'Pikpam account',
      agents: [{ id: 'writer', name: 'Writer' }],
      services: [{
        slug: 'openai',
        name: 'OpenAI',
        authConfigs: [{ id: '', scheme: 'API_KEY', managed: false, fields: [] }],
      }],
      accounts: [],
      availableAccounts: [],
    });
    await f.context.cwLoadServices('', false);
    expect(f.content.innerHTML).toContain('data-cwconnect-api="openai"');
    expect(f.content.innerHTML).not.toContain('data-cwconnect="openai"');

    const dialog: Record<string, unknown> = {
      style: { cssText: '', display: '' },
      hidden: true,
      innerHTML: '',
      setAttribute: vi.fn(),
      querySelector: vi.fn(() => ({
        querySelector: vi.fn(() => ({ onclick: undefined, focus: vi.fn() })),
        querySelectorAll: vi.fn(() => []),
        onsubmit: undefined,
      })),
    };
    f.context.document = {
      title: '',
      getElementById: vi.fn(() => null),
      createElement: vi.fn(() => dialog),
      body: { appendChild: vi.fn() },
    };
    const apiBtn = {
      getAttribute: (attr: string) => (attr === 'data-cwconnect-api' ? 'openai' : ''),
      onclick: undefined as undefined | (() => void),
    };
    f.context.cwBindPikpamCredentialButtons({
      querySelectorAll: (sel: string) => (sel === '[data-cwconnect-api]' ? [apiBtn] : []),
    }, 'writer');
    apiBtn.onclick!();
    expect(dialog.innerHTML).toContain('name="api_key"');
    expect(WORKSPACE_SEARCH_CSS).toContain('.cw-service-logo { width:24px; height:24px; object-fit:contain; }');
    expect(WORKSPACE_SEARCH_CSS).toContain('.cw-service-action.connected {');
  });
});
