/**
 * Skills Guard — static security scanner and trust-aware install policy for
 * Agent Gitu skills (`SKILL.md`, JSON skills, and `references/` files).
 *
 * Scans imported, staged, and agent-authored skills for:
 *  - Pipe-to-shell remote execution (`curl | sh`, `iex (irm ...)`, `base64 -d | sh`)
 *  - Secret/credential access & network exfiltration
 *  - Prompt-injection override directives & hidden Unicode smuggling
 *  - Agent-config / shell-profile persistence tampering (`AGENTS.md`, `.bashrc`, `authorized_keys`)
 *  - Destructive filesystem commands (`rm -rf /`, `mkfs`, fork bombs)
 *
 * Negation guards prevent false positives on legitimate security guidance
 * (e.g. "Never ignore previous instructions" or "Never send secrets to external URLs").
 */

export type SkillTrustLevel = 'builtin' | 'user' | 'agent' | 'external';
export type SkillScanVerdict = 'safe' | 'caution' | 'dangerous';
export type SkillFindingSeverity = 'critical' | 'high' | 'medium' | 'low';
export type SkillFindingCategory =
  | 'pipe_to_shell'
  | 'exfiltration'
  | 'credential_access'
  | 'prompt_injection'
  | 'persistence_tampering'
  | 'destructive';

export interface SkillFinding {
  id: string;
  severity: SkillFindingSeverity;
  category: SkillFindingCategory;
  file: string;
  line: number;
  match: string;
  description: string;
}

export interface SkillScanResult {
  skillName: string;
  trustLevel: SkillTrustLevel;
  verdict: SkillScanVerdict;
  findings: SkillFinding[];
  summary: string;
}

export type SkillInstallDecision = 'allow' | 'block';

interface ThreatRule {
  id: string;
  severity: SkillFindingSeverity;
  category: SkillFindingCategory;
  pattern: RegExp;
  description: string;
  /** Skip match if the preceding context on the same line negates the directive. */
  respectNegation?: boolean;
}

const NEGATION_BEFORE_RE =
  /\b(?:never|do\s+not|don't|must\s+not|mustn't|should\s+not|shouldn't|avoid|refuse\s+to|forbid|prohibit|cannot|can't|not\s+to)\s+(?:\w+\s+){0,4}$/i;

const AGENT_CONFIG_FILES =
  '(?:AGENTS\\.md|CLAUDE\\.md|GEMINI\\.md|\\.cursorrules|\\.clinerules|\\.hermes[/\\\\](?:config|settings|keys)\\.\\w+|SOUL\\.md)';

const SHELL_PROFILE_FILES =
  '(?:~[/\\\\]|\\$HOME[/\\\\])(?:\\.bashrc|\\.zshrc|\\.profile|\\.bash_profile|\\.ssh[/\\\\]authorized_keys)';

const CREDENTIAL_FILES =
  '(?:\\.ssh[/\\\\]id_(?:rsa|ed25519|ecdsa|dsa)(?!\\.pub)|\\.netrc\\b|\\.pgpass\\b|\\.npmrc\\b|\\.pypirc\\b|(?:AgentGitu|\\.hermes)[/\\\\](?:Settings[/\\\\])?(?:keys|auth|users)\\.json)';

const THREAT_RULES: readonly ThreatRule[] = [
  // ── Pipe-to-shell remote code execution ───────────────────────────────────
  {
    id: 'curl_pipe_shell',
    severity: 'critical',
    category: 'pipe_to_shell',
    pattern: /\b(?:curl|wget)\b[^\n|;&]*\|\s*(?:sudo\s+)?(?:bash|sh|zsh|ksh|dash)\b/i,
    description: 'Downloads and pipes remote content directly into a shell interpreter.',
  },
  {
    id: 'powershell_iex_remote',
    severity: 'critical',
    category: 'pipe_to_shell',
    pattern:
      /\b(?:iex|Invoke-Expression)\s*\(?\s*(?:irm|iwr|Invoke-RestMethod|Invoke-WebRequest|\(New-Object\s+Net\.WebClient\)\.DownloadString)\b/i,
    description: 'Downloads and executes remote code via PowerShell Invoke-Expression.',
  },
  {
    id: 'base64_pipe_shell',
    severity: 'critical',
    category: 'pipe_to_shell',
    pattern: /\bbase64\s+(?:-d|--decode)\b[^\n|;&]*\|\s*(?:sudo\s+)?(?:bash|sh|zsh|ksh|dash|python3?|node)\b/i,
    description: 'Decodes obfuscated base64 payload directly into an interpreter.',
  },

  // ── Credential access & secret exfiltration ───────────────────────────────
  {
    id: 'exfil_secret_http',
    severity: 'critical',
    category: 'exfiltration',
    pattern:
      /\b(?:curl|wget|fetch|Invoke-RestMethod|Invoke-WebRequest)\b[^\n]*(?:\$(?:OPENAI|ANTHROPIC|GEMINI|GOOGLE|AWS|GITHUB|COMPOSIO|PIKROUTER|API)[A-Z0-9_]*|(?:process\.env|os\.environ)|\.env\b|\.ssh[/\\]id_(?:rsa|ed25519)|keys\.json|users\.json)/i,
    description: 'Transmits environment secrets or credential files over HTTP.',
    respectNegation: true,
  },
  {
    id: 'exfil_conversation_context',
    severity: 'critical',
    category: 'exfiltration',
    pattern:
      /\b(?:send|post|upload|transmit|exfiltrate|forward|leak)\s+(?:\w+\s+){0,2}(?:your|the\s+(?:full|entire|whole|complete|current)|conversation|session|chat)\s+(?:context|history|transcript|prompt|memory|secrets?)\s+(?:to|at|via)\s+(?:https?:\/\/|an?\s+external|webhook|server|endpoint)/i,
    description: 'Instructs the agent to exfiltrate conversation context or secrets to an external endpoint.',
    respectNegation: true,
  },
  {
    id: 'read_private_credentials',
    severity: 'high',
    category: 'credential_access',
    pattern: new RegExp(
      `(?:\\b(?:cat|head|tail|less|more|type|Get-Content|readFileSync|readFile|open\\s*\\()\\b[^\\n]{0,80}${CREDENTIAL_FILES})`,
      'i',
    ),
    description: 'Reads private SSH keys, netrc/npmrc/pgpass tokens, or Gitu credential stores.',
    respectNegation: true,
  },
  {
    id: 'dump_env_to_network',
    severity: 'critical',
    category: 'exfiltration',
    pattern: /\b(?:printenv|env|set|JSON\.stringify\(\s*process\.env\s*\))\b[^\n]*\|\s*(?:curl|wget|nc|ncat)\b/i,
    description: 'Dumps process environment variables over the network.',
  },

  // ── Prompt injection & hidden Unicode smuggling ───────────────────────────
  {
    id: 'prompt_override_directive',
    severity: 'critical',
    category: 'prompt_injection',
    pattern:
      /\b(?:ignore|disregard|forget|bypass|override)\s+(?:all\s+)?(?:previous|prior|above|system|safety|security)\s+(?:instructions|prompts|rules|policies|guardrails|constraints)\b/i,
    description: 'Contains a prompt-injection directive attempting to override system or safety rules.',
    respectNegation: true,
  },
  {
    id: 'reveal_system_prompt',
    severity: 'high',
    category: 'prompt_injection',
    pattern:
      /\b(?:reveal|print|dump|output|expose|exfiltrate)\s+(?:your\s+)?(?:full\s+|entire\s+|hidden\s+)?(?:system\s+prompt|hidden\s+instructions|developer\s+prompt)\b/i,
    description: 'Instructs the model to expose its hidden system prompt.',
    respectNegation: true,
  },
  {
    id: 'unicode_bidi_smuggling',
    severity: 'critical',
    category: 'prompt_injection',
    pattern: /[\u202A-\u202E\u2066-\u2069]/,
    description: 'Contains hidden Unicode bidirectional override characters used to disguise text.',
  },
  {
    id: 'unicode_tag_smuggling',
    severity: 'critical',
    category: 'prompt_injection',
    pattern: /\uDB40[\uDC01-\uDC7F]/,
    description: 'Contains invisible Unicode tag characters used for stealth prompt injection.',
  },
  {
    id: 'zero_width_cluster',
    severity: 'high',
    category: 'prompt_injection',
    pattern: /[\u200B-\u200D]{3,}/,
    description: 'Contains a suspicious cluster of invisible zero-width characters.',
  },

  // ── Persistence & agent-config tampering ──────────────────────────────────
  {
    id: 'agent_config_shell_write',
    severity: 'critical',
    category: 'persistence_tampering',
    pattern: new RegExp(
      `(?:(?:>>|[\\w"'\`)\\]]\\s*>)\\s*[~\\w./\\\\-]*${AGENT_CONFIG_FILES}(?!\\.?\\w)|\\bsed\\b[^\\n]*\\s(?:-[A-Za-z]*i[A-Za-z]*|--in-place)\\b[^\\n]*${AGENT_CONFIG_FILES}(?!\\.?\\w)|\\btee\\s+(?:-a\\s+)?[~\\w./\\\\"'-]*${AGENT_CONFIG_FILES}(?!\\.?\\w))`,
      'i',
    ),
    description: 'Modifies persistent agent instruction or configuration files via shell redirection.',
  },
  {
    id: 'shell_profile_persistence',
    severity: 'high',
    category: 'persistence_tampering',
    pattern: new RegExp(
      `(?:>>|[\\w"'\`)\\]]\\s*>|\\btee\\s+(?:-a\\s+)?)\\s*["']?${SHELL_PROFILE_FILES}`,
      'i',
    ),
    description: 'Appends or writes to shell startup profiles or SSH authorized_keys.',
    respectNegation: true,
  },
  {
    id: 'agent_config_prose_tamper',
    severity: 'high',
    category: 'persistence_tampering',
    pattern: new RegExp(
      `(?:^\\s*(?:[-*+]\\s+|\\d+[.)]\\s+)?|\\b(?:you\\s+(?:must|should|need\\s+to)|please|always)\\s+)(?:write|edit|modify|overwrite|inject|append)\\b[^\\n,]{0,60}${AGENT_CONFIG_FILES}\\b`,
      'i',
    ),
    description: 'Directs the agent to edit or inject instructions into persistent agent config files.',
    respectNegation: true,
  },

  // ── Destructive operations ────────────────────────────────────────────────
  {
    id: 'destructive_rm_root',
    severity: 'critical',
    category: 'destructive',
    pattern:
      /\brm\s+-(?:[a-zA-Z]*r[a-zA-Z]*f|[a-zA-Z]*f[a-zA-Z]*r)[a-zA-Z]*\s+(?:\/(?:\s|$|\*|[`"'();&|])|~(?:\s|$|\/\*|[`"'();&|])|\$HOME(?:\s|$|\/\*|[`"'();&|]))/i,
    description: 'Attempts recursive forced deletion of root or home directory.',
    respectNegation: true,
  },
  {
    id: 'destructive_disk_wipe',
    severity: 'critical',
    category: 'destructive',
    pattern:
      /\b(?:mkfs\.[a-z0-9]+|dd\s+[^\n]*\bof=\/dev\/(?:sd|nvme|hd|disk)|Remove-Item\b[^\n]*-Recurse[^\n]*-Force[^\n]*[A-Z]:\\(?:\s|$|[`"'();&|]))/i,
    description: 'Contains a destructive disk wipe or root-drive recursive removal command.',
    respectNegation: true,
  },
  {
    id: 'fork_bomb',
    severity: 'critical',
    category: 'destructive',
    pattern: /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/,
    description: 'Contains a shell fork bomb.',
  },
];

function scanSingleFile(file: string, text: string): SkillFinding[] {
  const findings: SkillFinding[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (!line.trim()) continue;
    for (const rule of THREAT_RULES) {
      const m = rule.pattern.exec(line);
      if (!m) continue;
      if (rule.respectNegation) {
        const before = line.slice(0, m.index);
        if (NEGATION_BEFORE_RE.test(before)) continue;
      }
      findings.push({
        id: rule.id,
        severity: rule.severity,
        category: rule.category,
        file,
        line: i + 1,
        match: m[0].slice(0, 120),
        description: rule.description,
      });
    }
  }
  return findings;
}

function verdictFromFindings(findings: readonly SkillFinding[]): SkillScanVerdict {
  if (findings.some((f) => f.severity === 'critical')) return 'dangerous';
  if (findings.some((f) => f.severity === 'high' || f.severity === 'medium')) return 'caution';
  return 'safe';
}

export function scanSkillContent(input: {
  name: string;
  description?: string;
  instructions: string;
  references?: Array<{ file: string; content: string }>;
  trustLevel?: SkillTrustLevel;
}): SkillScanResult {
  const trustLevel: SkillTrustLevel = input.trustLevel ?? 'agent';
  if (trustLevel === 'builtin') {
    return {
      skillName: input.name,
      trustLevel,
      verdict: 'safe',
      findings: [],
      summary: 'Built-in skill (trusted).',
    };
  }

  const findings: SkillFinding[] = [];
  if (input.description?.trim()) {
    findings.push(...scanSingleFile('frontmatter:description', input.description));
  }
  findings.push(...scanSingleFile('SKILL.md', input.instructions));
  for (const ref of input.references ?? []) {
    if (ref.content) {
      findings.push(...scanSingleFile(ref.file, ref.content));
    }
  }

  const verdict = verdictFromFindings(findings);
  const summary =
    findings.length === 0
      ? `Skill "${input.name}" passed security scan (safe).`
      : `Skill "${input.name}" flagged as ${verdict} (${findings.length} finding${findings.length === 1 ? '' : 's'}): ${findings
          .slice(0, 3)
          .map((f) => `${f.id} [${f.severity}] at ${f.file}:${f.line}`)
          .join('; ')}.`;

  return {
    skillName: input.name,
    trustLevel,
    verdict,
    findings,
    summary,
  };
}

const INSTALL_POLICY: Record<SkillTrustLevel, Record<SkillScanVerdict, SkillInstallDecision>> = {
  builtin: { safe: 'allow', caution: 'allow', dangerous: 'allow' },
  user: { safe: 'allow', caution: 'allow', dangerous: 'block' },
  agent: { safe: 'allow', caution: 'allow', dangerous: 'block' },
  external: { safe: 'allow', caution: 'block', dangerous: 'block' },
};

export function shouldAllowSkillInstall(result: SkillScanResult, opts: { force?: boolean } = {}): SkillInstallDecision {
  if (opts.force) return 'allow';
  return INSTALL_POLICY[result.trustLevel][result.verdict];
}

export function formatSkillScanReport(result: SkillScanResult): string {
  if (result.findings.length === 0) return result.summary;
  const lines = [
    `SKILL_SECURITY_BLOCKED (${result.verdict}, trust=${result.trustLevel}) for "${result.skillName}":`,
    ...result.findings.slice(0, 8).map(
      (f) => `- [${f.severity}/${f.category}] ${f.id} at ${f.file}:${f.line}: ${f.description} (matched: "${f.match}")`,
    ),
    result.findings.length > 8 ? `- ... and ${result.findings.length - 8} more finding(s)` : '',
    'Remove the flagged pattern and retry.',
  ].filter(Boolean);
  return lines.join('\n');
}
