import type { CoworkAgent } from './store.js';

export interface AgentWelcomeSpec {
  title: string;
  detail: string;
  options: string[];
  recommended: string;
}

/** Marker prefix/flag helper so the server recognizes welcome cards cleanly. */
export function isAgentWelcomeTitle(title: string): boolean {
  return /^Hi,\s*I['’]m\s+.+Where would you like to start\?$/i.test(title.trim());
}

/**
 * Generate a friendly, role-tailored welcome question card for any newly
 * created Cowork agent so it immediately greets the user with concrete A/B/C
 * starting options instead of sitting silently in an empty chat.
 */
export function buildAgentWelcomeSpec(agent: Pick<CoworkAgent, 'name' | 'tagline' | 'description' | 'systemPrompt' | 'roles'>): AgentWelcomeSpec | undefined {
  const name = (agent.name ?? '').trim();
  if (!name) return undefined;
  // P.A has its own dedicated fast-onboarding question flow.
  if (/^p[.\s]*a[.\s]*$/i.test(name)) return undefined;

  const roleText = [
    agent.tagline ?? '',
    agent.description ?? '',
    ...(agent.roles ?? []).map((r) => `${r.name} ${r.title ?? ''} ${r.responsibilities}`),
    agent.systemPrompt ?? '',
  ]
    .join(' ')
    .toLowerCase();

  if (/\b(research|analyst|scout|competitor|market|source verification|fact[- ]?check|intel|investigat)/i.test(roleText)) {
    const options = [
      'Research a company or competitor — I gather what is public, verify it and summarise the key points with sources.',
      'Summarise a document — Send a file or link and I pull out the essentials you need.',
      'Build a market or industry report — I map the size, players and trends of a sector into one scannable report.',
    ];
    return {
      title: `Hi, I'm ${name}, your research analyst. I dig into sources, check facts and turn the mess into a short, clear report. Where would you like to start?`,
      detail: 'Pick an option below or type your own to get started.',
      options,
      recommended: options[0]!,
    };
  }

  if (/\b(code|coding|engineer|developer|software|full[- ]?stack|backend|frontend|debug|bug|repo|git|forge)\b/i.test(roleText)) {
    const options = [
      'Inspect a project & suggest improvements — I read the codebase, map key files and highlight quick wins.',
      'Fix a bug or error — Share the error or broken screen and I will trace the root cause and verify the fix.',
      'Build a new feature — Tell me what you want added and I will plan, implement and test it.',
    ];
    return {
      title: `Hi, I'm ${name}, your software engineer. I inspect codebases, build features and verify every change. Where would you like to start?`,
      detail: 'Pick an option below or type your own to get started.',
      options,
      recommended: options[0]!,
    };
  }

  if (/\b(mail|email|inbox|triage|calendar|schedule|support|customer|helpdesk)\b/i.test(roleText)) {
    const options = [
      'Triage unread messages — I scan your inbox, group urgent items and highlight what needs a reply.',
      'Draft a reply or outreach email — Tell me who you are writing to and I will prepare a ready-to-send draft.',
      'Set up an automatic check — I can watch your inbox on a schedule and flag anything urgent.',
    ];
    return {
      title: `Hi, I'm ${name}, your inbox & messaging specialist. I sort priorities, draft clear replies and keep threads moving. Where would you like to start?`,
      detail: 'Pick an option below or type your own to get started.',
      options,
      recommended: options[0]!,
    };
  }

  if (/\b(design|ui|ux|creative|brand|visual|figma|layout|pixel|aesthetic)\b/i.test(roleText)) {
    const options = [
      'Audit and upgrade an existing screen — Share a screenshot or page and I will pinpoint high-impact visual fixes.',
      'Design a new page or component — Describe the look you want and I will craft a polished interactive version.',
      'Refine colors & visual system — I will align typography, contrast and spacing across your UI.',
    ];
    return {
      title: `Hi, I'm ${name}, your design & UI specialist. I turn rough screens into sharp, cohesive interfaces. Where would you like to start?`,
      detail: 'Pick an option below or type your own to get started.',
      options,
      recommended: options[0]!,
    };
  }

  if (/\b(devops|ops|vps|server|cloud|deploy|infra|docker|monitor|security|sre)\b/i.test(roleText)) {
    const options = [
      'Run a live system health check — I inspect server load, containers, SSL expiry and service status.',
      'Deploy or update an app — Share the repo or target server and I will prepare a safe rollout.',
      'Set up automated monitoring — I can check your systems on a schedule and alert you if anything degrades.',
    ];
    return {
      title: `Hi, I'm ${name}, your infrastructure & ops specialist. I monitor servers, verify deployments and keep services healthy. Where would you like to start?`,
      detail: 'Pick an option below or type your own to get started.',
      options,
      recommended: options[0]!,
    };
  }

  if (/\b(marketing|content|writer|copy|social|seo|growth|sales|outreach|campaign)\b/i.test(roleText)) {
    const options = [
      'Draft copy or a campaign — Share your product and audience and I will write ready-to-publish copy.',
      'Audit positioning & messaging — I review your site or offer and suggest sharper angles.',
      'Build a content or launch plan — I map out a practical schedule with concrete deliverables.',
    ];
    return {
      title: `Hi, I'm ${name}, your content & growth specialist. I turn ideas into crisp copy, campaigns and action plans. Where would you like to start?`,
      detail: 'Pick an option below or type your own to get started.',
      options,
      recommended: options[0]!,
    };
  }

  const rawRole = (agent.tagline || agent.description || '').trim().replace(/[.]+$/, '');
  const rolePhrase = rawRole
    ? `your ${rawRole.replace(/^(?:your|an?|the)\s+/i, '').slice(0, 90)}`
    : 'your AI teammate';
  const options = [
    'Start a quick task — Tell me the goal and I will get straight to work and report back clearly.',
    'Review a file, link or problem — Share what you are working on and I will break down the best next steps.',
    'Set up an ongoing routine — Tell me what you want tracked or repeated and I will automate it.',
  ];
  return {
    title: `Hi, I'm ${name}, ${rolePhrase}. Where would you like to start?`,
    detail: 'Pick an option below or type your own to get started.',
    options,
    recommended: options[0]!,
  };
}
