package dev.agentgitu.mobile.ui.screens

import dev.agentgitu.mobile.data.model.Run
import dev.agentgitu.mobile.data.model.RunEvent
import dev.agentgitu.mobile.data.model.RunFile
import dev.agentgitu.mobile.data.model.RunFrame
import dev.agentgitu.mobile.data.model.RunReport
import dev.agentgitu.mobile.ui.components.formatShortTime
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull

/*
 * Inline coding timeline for the native app.
 *
 * The web coding page renders the runtime's prose stream row by row: streamed
 * replies, grouped tool cards with their output and diffs, narration, evidence
 * and refusals all sit in one chronological column. The native page used to
 * split that stream into "chat bubbles" plus a flat steps dump, and it matched
 * event kinds against `ev.t` (a timestamp) so prose rows never became bubbles
 * at all. This parser is the port of the web rules; the UI renders its items.
 *
 * Pure Kotlin on purpose: no Android or Compose imports, so the whole mapping
 * is unit-testable.
 */

enum class CodingTone { NOTE, OK, WARN, BAD }

enum class CodingToolStatus { RUNNING, OK, ERROR, DENIED, BLOCKED, INTERRUPTED }

data class CodingDiffLine(
    val kind: String,
    val text: String,
    val oldLine: Int? = null,
    val newLine: Int? = null,
)

data class CodingToolRow(
    val key: String,
    val toolKey: String,
    val summary: String,
    val reason: String = "",
    val kind: String = "tool",
    val status: CodingToolStatus = CodingToolStatus.RUNNING,
    val durationMs: Long? = null,
    val exitCode: Int? = null,
    val output: String = "",
    val patch: Boolean = false,
    val path: String? = null,
    val linesAdded: Int = 0,
    val linesRemoved: Int = 0,
    val diff: List<CodingDiffLine> = emptyList(),
    val startedAt: String = "",
)

sealed interface CodingTimelineItem {
    val key: String

    data class User(
        override val key: String,
        val text: String,
        val time: String,
    ) : CodingTimelineItem

    data class Agent(
        override val key: String,
        val text: String,
        val streaming: Boolean = false,
        val time: String = "",
    ) : CodingTimelineItem

    data class Tools(
        override val key: String,
        val rows: List<CodingToolRow>,
    ) : CodingTimelineItem

    data class Meta(
        override val key: String,
        val label: String,
        val body: String,
        val tone: CodingTone = CodingTone.NOTE,
        val detail: String? = null,
        val repeats: Int = 1,
    ) : CodingTimelineItem

    data class Evidence(
        override val key: String,
        val text: String,
        val passed: Boolean,
    ) : CodingTimelineItem

    data class Policy(
        override val key: String,
        val blocked: Boolean,
        val title: String,
        val operation: String = "",
        val tool: String? = null,
        val detail: String? = null,
        val repeats: Int = 1,
    ) : CodingTimelineItem

    data class Intake(
        override val key: String,
        val title: String,
        val digest: String,
    ) : CodingTimelineItem

    data class Media(
        override val key: String,
        val url: String,
        val title: String = "Visual check",
        val subtitle: String = "Browser screenshot",
        val isBrowserShot: Boolean = true,
        val time: String = "",
    ) : CodingTimelineItem

    data class Report(
        override val key: String,
        val text: String,
        val filesChanged: List<String> = emptyList(),
        val verification: List<String> = emptyList(),
        val blockers: List<String> = emptyList(),
        val files: List<RunFile> = emptyList(),
        val badge: String? = null,
        val status: String? = null,
    ) : CodingTimelineItem

    data class Hidden(override val key: String) : CodingTimelineItem
}

data class ParsedCodingTimeline(
    val items: List<CodingTimelineItem>,
    val reasoning: String = "",
    val workingText: String? = null,
    val hasWorkingTool: Boolean = false,
    val toolCount: Int = 0,
)

fun buildCodingTimeline(
    run: Run?,
    events: List<RunEvent>,
    frames: List<RunFrame> = emptyList(),
): ParsedCodingTimeline = CodingTimelineParser(run).parse(events, frames)

// ── Shared presentation helpers (ported from the web scripts) ──────────────

internal fun codingToolKind(summary: String): String = when {
    summary.startsWith("write ") || summary.startsWith("edit ") -> "edit"
    summary.startsWith("read ") -> "read"
    summary.startsWith("list ") -> "list"
    summary.startsWith("search ") -> "search"
    summary.startsWith("\$ ") -> "shell"
    summary.startsWith("fetch ") -> "web"
    summary.startsWith("browse") -> "browser"
    else -> "tool"
}

internal fun humanToolSummary(kind: String, summary: String): String = when (kind) {
    "read" -> "Read " + summary.removePrefix("read ")
    "edit" -> "Edit " + summary.substringAfter(' ')
    "list" -> "List " + summary.removePrefix("list ")
    "search" -> "Search " + summary.removePrefix("search ")
    "web" -> "Fetch " + summary.removePrefix("fetch ")
    "browser" -> if (summary.startsWith("fetch ")) "Fetch " + summary.removePrefix("fetch ") else "Browser · $summary"
    "shell" -> summary.removePrefix("\$ ")
    else -> if (summary.startsWith("app ")) {
        summary.removePrefix("app ").replaceFirstChar { it.uppercase() }
    } else if (summary.startsWith("mcp ")) {
        summary.removePrefix("mcp ").replaceFirstChar { it.uppercase() }
    } else if (summary.startsWith("conn ")) {
        summary.removePrefix("conn ").replaceFirstChar { it.uppercase() }
    } else {
        summary
    }
}

internal fun splitToolSummary(body: String): String = body.substringBefore(" — ").trim()

internal fun splitToolReason(body: String): String =
    if (body.contains(" — ")) body.substringAfter(" — ").trim() else ""

private val TERMINAL_TOOL_SUMMARY_RE = Regex("^(.*?)(?:\\s+\\(\\d+ms\\))$")
private val LEADING_DOLLAR_RE = Regex("^\\$\\s*")
private val WHITESPACE_RE = Regex("\\s+")
private val TOOL_HINT_RE = Regex("^(read|write|edit|list|search)\\s+([\\s\\S]*)$")
private val THINK_PREFIX_RE = Regex("^think\\s*")
private val BRACKET_NOISE_RE = Regex("[{}\\[\\]]")
private val CHANGES_HEADER_RE = Regex("\\bCHANGES?\\s*\\(", RegexOption.IGNORE_CASE)
private val CHANGE_BULLET_RE = Regex("[-\\u2022]\\s*(NEW|CREATED|UPDATED|MODIFIED|REWROTE|DELETED|REMOVED)\\s+([^\\s(,;:]+)")
private val DURATION_MS_RE = Regex("\\((\\d+)ms\\)$")
private val PATCH_HEADER_RE = Regex("(?m)^(?:diff --git |@@ |--- )")
private val LINES_COUNT_RE = Regex("\\s+\\+(\\d+)(?:\\s+-(\\d+))?\\s+lines.*$", RegexOption.IGNORE_CASE)
private val LEADING_INT_RE = Regex("^(\\d+)")
private val INTAKE_PROJECT_RE = Regex("^locked:\\s*([^@\\n]+?)\\s+@")
private val INTAKE_EFFORT_RE = Regex("^([a-z]+)", RegexOption.IGNORE_CASE)
private val INTAKE_CONTEXT_RE = Regex("^(\\d+) primary")
private val TELEMETRY_TOOLS_RE = Regex("toolCalls=(\\d+)")
private val TELEMETRY_INPUT_RE = Regex("input=(\\d+)")

internal fun terminalToolSummary(value: String): String =
    TERMINAL_TOOL_SUMMARY_RE.find(value.trim())?.groupValues?.get(1)?.trim() ?: ""

internal fun normalizeToolKey(value: String): String =
    value.replace(LEADING_DOLLAR_RE, "").replace(WHITESPACE_RE, " ").trim()

internal fun codingToolActivityHint(summary: String, working: Boolean): String {
    val text = summary.trim()
    val match = TOOL_HINT_RE.find(text)
    if (match != null) {
        val verb = match.groupValues[1]
        val rest = match.groupValues[2]
        val pair = when (verb) {
            "read" -> "Reading" to "Read"
            "write" -> "Writing" to "Wrote"
            "edit" -> "Editing" to "Edited"
            "list" -> "Listing" to "Listed"
            else -> "Searching" to "Searched"
        }
        return (if (working) pair.first else pair.second) + " " + rest
    }
    if (text.startsWith("\$ ")) return (if (working) "Running " else "Ran ") + text.removePrefix("\$ ")
    return text.ifEmpty { if (working) "Preparing action" else "Action completed" }
}

private val ROUTER_REASONING_SIG_RE = Regex("=rt\\d+\\.\\d+\\.")
private val BASE64_ONLY_RE = Regex("^[A-Za-z0-9+/=._:-]+$")
private val SOURCE_FILE_EXT_RE = Regex("\\.(?:kt|kts|java|ts|tsx|js|mjs|cjs|jsx|json|md|css|scss|html|xml|yml|yaml|toml|gradle|py|go|rs|sh|ps1|txt|log|png|jpg|svg|apk)$", RegexOption.IGNORE_CASE)

internal fun isOpaqueReasoningToken(rawToken: String): Boolean {
    val token = rawToken.trim().trim('"', '\'', ',', ';', '(', ')', '[', ']', '{', '}')
    if (token.length < 28) return false
    if (token.contains("://")) return false
    if (ROUTER_REASONING_SIG_RE.containsMatchIn(token)) return true
    if (token.startsWith("gAAAA") && token.length >= 32) return true
    if (!BASE64_ONLY_RE.matches(token)) return false
    if (SOURCE_FILE_EXT_RE.containsMatchIn(token) && !token.contains('+') && !token.contains('=')) return false
    val hasUpper = token.any { it in 'A'..'Z' }
    val hasLower = token.any { it in 'a'..'z' }
    val hasDigit = token.any { it in '0'..'9' }
    val hasB64Punct = token.any { it == '+' || it == '=' || it == '/' }
    if (token.length >= 40 && hasUpper && hasLower && hasDigit && hasB64Punct) return true
    if (token.length >= 64 && hasUpper && hasLower && hasDigit) return true
    // Base64-wrapped single line chunks (e.g. 64-76 chars ending in '=' or containing '+'/'/')
    if (token.length >= 32 && (token.endsWith("=") || token.contains('+')) && hasUpper && hasLower && hasDigit) return true
    return false
}

/**
 * Strip encrypted/opaque base64 reasoning signatures (e.g. OpenAI `gAAAA...`,
 * router `...=rt1.1....` blobs, Anthropic/Gemini thought signatures) so the
 * mobile reasoning drawer only displays readable human reasoning.
 */
internal fun sanitizeVisibleReasoning(raw: String): String {
    if (raw.isBlank()) return ""
    // Collapse base64 blocks that were hard-wrapped across consecutive lines.
    val rawLines = raw.replace("\r\n", "\n").split('\n')
    val mergedLines = mutableListOf<String>()
    val pendingB64 = StringBuilder()
    fun flushB64() {
        if (pendingB64.isEmpty()) return
        val joined = pendingB64.toString()
        pendingB64.setLength(0)
        if (!isOpaqueReasoningToken(joined)) {
            mergedLines.add(joined)
        }
    }
    for (line in rawLines) {
        val trimmed = line.trim()
        val looksLikeWrappedChunk = trimmed.length >= 12 &&
            !trimmed.any { it.isWhitespace() } &&
            BASE64_ONLY_RE.matches(trimmed) &&
            !trimmed.contains("://") &&
            !SOURCE_FILE_EXT_RE.containsMatchIn(trimmed) &&
            trimmed.any { it in 'A'..'Z' } &&
            trimmed.any { it in 'a'..'z' } &&
            trimmed.any { it in '0'..'9' }
        if (looksLikeWrappedChunk) {
            pendingB64.append(trimmed)
        } else {
            flushB64()
            mergedLines.add(line)
        }
    }
    flushB64()

    val cleanedLines = mutableListOf<String>()
    for (line in mergedLines) {
        if (line.isBlank()) {
            if (cleanedLines.isNotEmpty() && cleanedLines.last().isNotEmpty()) cleanedLines.add("")
            continue
        }
        val tokens = line.split(WHITESPACE_RE).filter { it.isNotEmpty() }
        val kept = tokens.filterNot { isOpaqueReasoningToken(it) }
        if (kept.isNotEmpty()) {
            cleanedLines.add(kept.joinToString(" "))
        }
    }
    val result = cleanedLines.joinToString("\n").trim()
    // Drop residual junk if nothing resembling readable prose remains.
    return if (result.any { it.isLetter() } && result.length >= 2) result else ""
}

internal fun publicThinkingStatus(text: String): String {
    val description = text.replace(THINK_PREFIX_RE, "").replace(WHITESPACE_RE, " ").trim()
    if (description.isEmpty() || BRACKET_NOISE_RE.containsMatchIn(description)) return "Thinking…"
    val cut = if (description.length > 90) description.take(89).trim() + "…" else description
    return "Thinking · " + cut.replaceFirstChar { it.uppercase() }.trimEnd('.', '!', '?') + "…"
}

internal fun shortText(text: String, limit: Int): String {
    val clean = text.replace(WHITESPACE_RE, " ").trim()
    return if (clean.length > limit) clean.take((limit - 1).coerceAtLeast(1)).trim() + "…" else clean
}

private val POLICY_REASON_LABELS = mapOf(
    "project_guard" to "workspace boundary",
    "user_instruction" to "your instruction",
    "approval_required" to "approval",
    "risk_policy" to "risk policy",
    "loop_detected" to "repetition guard",
    "repeated_skill_operation" to "repeated operation",
    "edit_pressure" to "edit pressure",
    "budget_exhausted" to "budget exhausted",
    "prerequisite_missing" to "missing prerequisite",
)

internal fun policyReasonLabel(code: String): String =
    POLICY_REASON_LABELS[code] ?: if (code.isNotBlank()) code.replace('_', ' ') else "policy"

internal fun JsonObject?.str(key: String): String? = (this?.get(key) as? JsonPrimitive)?.contentOrNull
internal fun JsonObject?.int(key: String): Int? = (this?.get(key) as? JsonPrimitive)?.intOrNull
internal fun JsonObject?.long(key: String): Long? = (this?.get(key) as? JsonPrimitive)?.longOrNull
internal fun JsonObject?.bool(key: String): Boolean? = (this?.get(key) as? JsonPrimitive)?.booleanOrNull

// ── Report phrasing (ported from reports.js) ───────────────────────────────

internal data class ParsedOutcome(
    val lede: String,
    val changes: List<Pair<String, String>> = emptyList(),
)

private val CHANGE_VERBS = mapOf(
    "NEW" to "Added", "CREATED" to "Added", "UPDATED" to "Updated", "MODIFIED" to "Updated",
    "REWROTE" to "Rewrote", "DELETED" to "Removed", "REMOVED" to "Removed",
)

internal fun parseCodingOutcome(summary: String): ParsedOutcome {
    val text = summary.trim()
    val cut = CHANGES_HEADER_RE.find(text)?.range?.first ?: -1
    val head = if (cut >= 0) text.substring(0, cut).trim() else text
    val rest = if (cut >= 0) text.substring(cut) else ""
    val changes = mutableListOf<Pair<String, String>>()
    if (rest.isNotEmpty()) {
        CHANGE_BULLET_RE
            .findAll(rest)
            .forEach { m -> changes.add(m.groupValues[1].uppercase() to m.groupValues[2].trimEnd(')', '.', ',')) }
    }
    return ParsedOutcome(head, changes)
}

internal fun codingReportMessage(report: RunReport): String {
    val parsed = parseCodingOutcome(report.summary)
    val parts = mutableListOf(parsed.lede.ifBlank { report.summary.trim() })
    val delivered = if (report.changes.isNotEmpty()) report.changes
    else parsed.changes.map { (action, path) -> (CHANGE_VERBS[action] ?: "Changed") + " " + path }
    if (delivered.isNotEmpty()) parts.add("### Delivered\n" + delivered.joinToString("\n") { "- $it" })
    if (report.remainingRisks.isNotEmpty()) parts.add("### Remaining risks\n" + report.remainingRisks.joinToString("\n") { "- $it" })
    if (report.followUps.isNotEmpty()) parts.add("### Follow-ups\n" + report.followUps.joinToString("\n") { "- $it" })
    return parts.joinToString("\n\n")
}

internal fun reportRepeatsReply(report: RunReport?, reply: String?): Boolean {
    if (report == null || reply.isNullOrBlank()) return false
    val trimmed = reply.trim()
    if (report.status == "blocked" && report.responseKind == "discussion" &&
        report.remainingRisks.isEmpty() && report.followUps.isEmpty()
    ) {
        return report.summary.trim() == trimmed
    }
    if (report.status == "complete") return codingReportMessage(report).trim() == trimmed
    // Older servers send no status: still avoid printing the same sentence twice.
    if (report.status == null) {
        return report.summary.trim() == trimmed || parseCodingOutcome(report.summary).lede.trim() == trimmed
    }
    return false
}

internal fun reportStatusLabel(status: String?): String = when (status) {
    "complete" -> "Completed"
    "blocked" -> "Blocked"
    "aborted" -> "Stopped"
    "failed" -> "Failed"
    "stalled" -> "Paused"
    null -> "Verified"
    else -> status.replaceFirstChar { it.uppercase() }
}

// ── The parser ─────────────────────────────────────────────────────────────

private sealed interface StreamEntry {
    val at: String

    class Ev(val ev: RunEvent) : StreamEntry {
        override val at: String get() = ev.t
    }

    class Fr(val frame: RunFrame) : StreamEntry {
        override val at: String get() = frame.t
    }
}

private val TOOL_ACTIVITY_BOUNDARY = Regex(
    "^(?:tdelta |thought |say |user-msg |activity (?:reasoning|content|tool)|think(?:\\s|$)|evidence |plan |criteria |hypothesis |decision |ask-user|approval-required|queued |stopped |continue |done )",
)

private val INTAKE_TAGS = setOf("project", "ledger", "branch", "criteria", "skill", "risk", "effort", "context")

private val STORY_TAGS = mapOf(
    "problem" to "recovery",
    "resolved" to "recovery",
    "note" to "working",
    "hypothesis" to "theory",
    "step" to "step",
    "todo" to "todo",
    "decision" to "decision",
    "replan" to "replan",
)

private class CodingTimelineParser(private val run: Run?) {
    private val items = mutableListOf<CodingTimelineItem>()
    private val reasoningDelta = StringBuilder()
    private var reasoningSnapshot = ""
    private var workingText: String? = null
    private var seq = 0

    /** Index of the live streamed reply row, or -1. */
    private var streamIndex = -1

    /** Index of the tool group accepting rows, or -1. */
    private var groupIndex = -1

    private var lastToolRowKey: String? = null
    private var lastOutputRowKey: String? = null
    private val recentFinished = ArrayDeque<Pair<String, String>>()
    private var parallelPending = false

    private var goalSettled = false
    private var lastNarration = ""
    private var lastPublicReply: String? = null

    private var intakeIndex = -1
    private val intakeSeen = mutableSetOf<String>()
    private val intakeDigest = linkedMapOf<String, String>()

    private var lastRecoveryIndex = -1
    private var lastRecoverIndex = -1
    private var lastPolicyIndex = -1
    private var lastPolicyKey = ""

    private var toolCount = 0

    fun parse(events: List<RunEvent>, frames: List<RunFrame>): ParsedCodingTimeline {
        goalSettled = run == null || run.goal.isBlank()
        if (run != null && run.goal.isNotBlank()) {
            items.add(CodingTimelineItem.User("goal", run.goal, formatShortTime(run.startedAt)))
        }
        for (entry in mergeEntries(events, frames)) {
            when (entry) {
                is StreamEntry.Ev -> {
                    onEvent(entry.ev)
                    applyEventTyped(entry.ev)
                }
                is StreamEntry.Fr -> onFrame(entry.frame)
            }
        }
        // A live tail stays a live row so the UI keeps its caret between polls;
        // a finished run finalizes it like the next boundary event would.
        if (run == null || !run.isRunning) {
            closeStream()
            // A row left "working" by a crashed/restarted run owns a spinner
            // forever otherwise; web sweeps these to Interrupted on open.
            items.forEachIndexed { idx, item ->
                if (item is CodingTimelineItem.Tools && item.rows.any { it.status == CodingToolStatus.RUNNING }) {
                    items[idx] = item.copy(rows = item.rows.map { row ->
                        if (row.status == CodingToolStatus.RUNNING) row.copy(status = CodingToolStatus.INTERRUPTED) else row
                    })
                }
            }
        }
        appendReport()
        val deltaClean = sanitizeVisibleReasoning(reasoningDelta.toString())
        val snapClean = sanitizeVisibleReasoning(reasoningSnapshot)
        val visibleReasoning = when {
            deltaClean.isEmpty() -> snapClean
            snapClean.isEmpty() -> deltaClean
            snapClean.length >= deltaClean.length -> snapClean
            else -> deltaClean
        }
        return ParsedCodingTimeline(
            items = items.filterNot { it is CodingTimelineItem.Hidden },
            reasoning = visibleReasoning,
            workingText = workingText,
            hasWorkingTool = activeRows().isNotEmpty(),
            toolCount = toolCount,
        )
    }

    private fun mergeEntries(events: List<RunEvent>, frames: List<RunFrame>): List<StreamEntry> {
        val out = ArrayList<StreamEntry>(events.size + frames.size)
        var e = 0
        var f = 0
        while (e < events.size || f < frames.size) {
            val ev = events.getOrNull(e)
            val fr = frames.getOrNull(f)
            val takeEvent = when {
                ev == null -> false
                fr == null -> true
                ev.t.isBlank() -> true
                fr.t.isBlank() -> false
                else -> ev.t <= fr.t
            }
            if (takeEvent) {
                out.add(StreamEntry.Ev(ev!!))
                e++
            } else {
                out.add(StreamEntry.Fr(fr!!))
                f++
            }
        }
        return out
    }

    // ── Prose stream ──────────────────────────────────────────────────────

    private fun onEvent(ev: RunEvent) {
        val raw = ev.text
        if (raw.isEmpty()) return
        if (raw.startsWith("live-chat ")) return
        if (raw == "activity preparing-project" || raw == "activity indexing-project" || raw == "activity preparing-model") return
        if (raw == "activity reasoning-reset") {
            reasoningDelta.setLength(0)
            reasoningSnapshot = ""
            return
        }
        if (raw.startsWith("activity reasoning-delta ")) {
            val chunk = runCatching {
                Json.parseToJsonElement(raw.removePrefix("activity reasoning-delta ")).jsonPrimitive.contentOrNull
            }.getOrNull()
            if (chunk != null) {
                reasoningDelta.append(chunk)
                trimReasoning()
            }
            return
        }
        if (raw.startsWith("tdelta ")) {
            onStreamChunk(raw.substring(7))
            return
        }
        if (raw.startsWith("thought ")) {
            onStreamChunk(raw.substring(8))
            return
        }
        if (raw.startsWith("say ")) {
            onSay(raw.substring(4))
            return
        }
        if (raw.startsWith("reason ")) return

        if (TOOL_ACTIVITY_BOUNDARY.containsMatchIn(raw)) sealToolGroup()

        val text = raw.trim()
        if (text.isEmpty()) return
        val tag = text.substringBefore(' ')
        val body = text.substring(tag.length).trim()

        when {
            text.startsWith("activity reasoning") -> workingText = "Reasoning…"
            text.startsWith("activity content") -> workingText = "Responding…"
            text.startsWith("activity tool") -> {
                closeStream()
                workingText = "Preparing tool action…"
            }
            text.startsWith("think") -> workingText = publicThinkingStatus(text)
            text.startsWith("approval-required") -> workingText = "Waiting for your approval…"
            text.startsWith("ask-user") -> {
                closeStream()
                workingText = "Waiting for your answers…"
            }
            raw.startsWith("user-msg ") -> onUserMessage(ev, raw.substring(9))
            text.startsWith("continue ") -> Unit
            text.startsWith("queued ") || text.startsWith("stopped ") -> {
                closeStream()
                val rest = body.let { if (it.contains(" — ")) it.substringAfter(" — ") else it }
                addMeta(tag, rest, CodingTone.NOTE)
            }
            text.startsWith("parallel") -> {
                closeStream()
                parallelPending = true
                workingText = "Running parallel tools…"
            }
            text.startsWith("lines ") -> onLines(text)
            text.startsWith("telemetry ") -> {
                closeStream()
                onTelemetry(text)
            }
            text.startsWith("recovery ") -> {
                closeStream()
                onRecovery()
            }
            text.startsWith("recover ") -> {
                closeStream()
                onRecover(ev, text)
            }
            text.startsWith("report ") || text.startsWith("checkpoint ") -> closeStream()
            text.startsWith("browseshot ") -> onBrowseShot(ev, text.removePrefix("browseshot ").trim())
            text.startsWith("run finished: ") -> Unit
            text.startsWith("file ") -> onFileEvent(ev, text.removePrefix("file ").trim())
            text.startsWith("subagent-state ") || text.startsWith("subagent ") -> Unit
            tag == "run" -> onToolStart(ev, body)
            tag == "ok" || tag == "error" || tag == "denied" || tag == "blocked" -> onToolFinish(tag, body)
            tag == "out" -> onToolOutput(body)
            tag == "evidence" -> onEvidence(ev, body)
            tag == "plan" -> onPlan(ev, body)
            tag == "done" -> closeStream()
            tag == "warn" -> Unit
            tag in INTAKE_TAGS -> onIntake(tag, body)
            STORY_TAGS.containsKey(tag) -> onStory(tag, body)
            else -> Unit // The web timeline is an allowlist; unknown tags stay hidden.
        }
    }

    private fun onStreamChunk(chunk: String) {
        if (chunk.isBlank() && streamIndex < 0) return
        if (streamIndex < 0) {
            items.add(CodingTimelineItem.Agent("agent_${seq++}", "", streaming = true))
            streamIndex = items.lastIndex
        }
        val row = items[streamIndex] as CodingTimelineItem.Agent
        items[streamIndex] = row.copy(text = row.text + chunk)
        workingText = "Responding…"
    }

    private fun onSay(proseRaw: String) {
        val prose = proseRaw.trim()
        val idx = streamIndex
        streamIndex = -1
        if (prose.isEmpty()) {
            if (idx >= 0) finalizeStreamRow(idx)
            return
        }
        lastPublicReply = prose
        if (idx >= 0) {
            val row = items[idx] as CodingTimelineItem.Agent
            items[idx] = row.copy(text = prose, streaming = false)
            lastNarration = prose
        } else {
            items.add(CodingTimelineItem.Agent("agent_${seq++}", prose, streaming = false))
            lastNarration = prose
        }
        workingText = if (run?.isRunning == true) "Thinking…" else null
    }

    private fun closeStream() {
        val idx = streamIndex
        streamIndex = -1
        if (idx >= 0) finalizeStreamRow(idx)
    }

    private fun finalizeStreamRow(idx: Int) {
        val row = items[idx] as CodingTimelineItem.Agent
        var text = row.text.trim()
        if (text.isEmpty()) {
            items[idx] = CodingTimelineItem.Hidden(row.key)
            return
        }
        val prev = lastNarration
        if (prev.isNotEmpty()) {
            if (text == prev) {
                items[idx] = CodingTimelineItem.Hidden(row.key)
                return
            }
            if (text.length > prev.length && text.startsWith(prev)) {
                text = text.substring(prev.length).trimStart(' ', '\n', '.', ',', ';', '—', '-')
            }
        }
        lastNarration = row.text.trim()
        items[idx] = row.copy(text = text, streaming = false)
    }

    private fun onUserMessage(ev: RunEvent, rawText: String) {
        closeStream()
        val text = rawText.trim()
        if (text.isEmpty()) return
        val goal = run?.goal?.trim().orEmpty()
        if (!goalSettled && goal.isNotEmpty() && (text == goal || text.startsWith(goal))) {
            goalSettled = true
            return
        }
        lastNarration = ""
        reasoningDelta.setLength(0)
        reasoningSnapshot = ""
        items.add(CodingTimelineItem.User("user_${seq++}", text, formatShortTime(ev.t)))
        workingText = null
    }

    // ── Tool lifecycle ───────────────────────────────────────────────────

    private fun sealToolGroup() {
        val idx = groupIndex
        if (idx < 0) return
        val group = items[idx] as CodingTimelineItem.Tools
        if (group.rows.any { it.status == CodingToolStatus.RUNNING }) return
        groupIndex = -1
    }

    private fun ensureToolGroup() {
        if (groupIndex >= 0) return
        items.add(CodingTimelineItem.Tools("tools_${seq++}", emptyList()))
        groupIndex = items.lastIndex
    }

    private fun onToolStart(ev: RunEvent, body: String) {
        val summary = splitToolSummary(body)
        val reason = splitToolReason(body)
        val kind = codingToolKind(summary)
        val row = CodingToolRow(
            key = "tool_${seq++}",
            toolKey = summary,
            summary = humanToolSummary(kind, summary),
            reason = reason,
            kind = kind,
            startedAt = ev.t,
        )
        ensureToolGroup()
        val idx = groupIndex
        val group = items[idx] as CodingTimelineItem.Tools
        items[idx] = group.copy(rows = group.rows + row)
        lastToolRowKey = row.key
        toolCount++
        workingText = codingToolActivityHint(summary, true)
        retryPendingUpgrades()
    }

    private fun onToolFinish(statusWord: String, body: String) {
        val key = terminalToolSummary(body)
        if (key.isEmpty()) return
        val duration = DURATION_MS_RE.find(body)?.groupValues?.get(1)?.toLongOrNull()
        val status = when (statusWord) {
            "ok" -> CodingToolStatus.OK
            "error" -> CodingToolStatus.ERROR
            "denied" -> CodingToolStatus.DENIED
            else -> CodingToolStatus.BLOCKED
        }
        finishRow(key, status, duration, null)
        workingText = if (activeRows().isNotEmpty()) "Running parallel tools…" else "Thinking…"
    }

    private fun finishRow(
        hint: String,
        status: CodingToolStatus,
        durationMs: Long?,
        exitCode: Int?,
        exactOnly: Boolean = false,
    ): Boolean {
        val row = findRow(hint, allowFallback = !exactOnly, exactOnly = exactOnly) ?: return false
        updateRow(row.key) { current ->
            current.copy(
                status = status,
                durationMs = durationMs ?: current.durationMs,
                exitCode = exitCode ?: current.exitCode,
            )
        }
        lastToolRowKey = row.key
        lastOutputRowKey = row.key
        recentFinished.addLast(normalizeToolKey(hint) to row.key)
        while (recentFinished.size > 12) recentFinished.removeFirst()
        parallelPending = activeRows().isNotEmpty()
        return true
    }

    private fun onToolOutput(body: String) {
        val key = lastOutputRowKey ?: lastToolRowKey ?: findRow("", allowFallback = true)?.key ?: return
        val clean = body.replace(" ⏎ ", "\n")
        val patch = PATCH_HEADER_RE.containsMatchIn(clean)
        updateRow(key) { row ->
            if (row.kind == "edit" && patch) {
                val added = clean.lineSequence().count { it.startsWith("+") && !it.startsWith("+++") }
                val removed = clean.lineSequence().count { it.startsWith("-") && !it.startsWith("---") }
                row.copy(output = clean, patch = true, linesAdded = if (added > 0) added else row.linesAdded, linesRemoved = if (removed > 0) removed else row.linesRemoved)
            } else {
                row.copy(output = clean)
            }
        }
    }

    private fun onLines(raw: String) {
        val counts = LINES_COUNT_RE.find(raw)
        var hint = raw.removePrefix("lines")
        if (counts != null) hint = hint.replace(counts.value, "")
        hint = hint.trim()
        val row = findRow(hint, allowFallback = true) ?: return
        val added = counts?.groupValues?.get(1)?.toIntOrNull() ?: 0
        val removed = counts?.groupValues?.get(2)?.takeIf { it.isNotEmpty() }?.toIntOrNull() ?: 0
        updateRow(row.key) { it.copy(path = hint.ifEmpty { it.path }, linesAdded = added, linesRemoved = removed) }
    }

    private fun activeRows(): List<CodingToolRow> =
        items.filterIsInstance<CodingTimelineItem.Tools>().flatMap { it.rows }.filter { it.status == CodingToolStatus.RUNNING }

    private fun findRow(hint: String, allowFallback: Boolean, exactOnly: Boolean = false): CodingToolRow? {
        val rows = activeRows()
        if (rows.isEmpty()) return null
        val raw = hint.trim()
        val key = normalizeToolKey(raw)
        if (raw.isNotEmpty()) {
            rows.firstOrNull { normalizeToolKey(it.toolKey) == key }?.let { return it }
        }
        val partial = rows.filter { row ->
            val candidate = normalizeToolKey(row.toolKey)
            key.isNotEmpty() && candidate.isNotEmpty() && (candidate.contains(key) || key.contains(candidate))
        }
        if (partial.size == 1) return partial[0]
        if (exactOnly) return null
        if (rows.size == 1) return rows[0]
        return if (allowFallback && parallelPending) rows[0] else null
    }

    private fun updateRow(rowKey: String, transform: (CodingToolRow) -> CodingToolRow) {
        items.forEachIndexed { idx, item ->
            if (item !is CodingTimelineItem.Tools) return@forEachIndexed
            val at = item.rows.indexOfFirst { it.key == rowKey }
            if (at < 0) return@forEachIndexed
            val rows = item.rows.toMutableList()
            rows[at] = transform(rows[at])
            items[idx] = item.copy(rows = rows)
        }
    }

    // ── Typed companions and native frames ──────────────────────────────

    private val pendingUpgrades = mutableListOf<JsonObject>()

    private fun applyEventTyped(ev: RunEvent) {
        val typed = ev.typed ?: return
        when (typed.str("type")) {
            "file_changed" -> applyFileChange(typed)
            "command_finished" -> applyCommandFinish(typed)
            "policy_denied", "operation_blocked" -> appendPolicy(typed)
            else -> Unit
        }
    }

    private fun onFrame(frame: RunFrame) {
        val typed = frame.typed ?: return
        when (typed.str("type")) {
            "command_finished" -> applyCommandFinish(typed)
            "file_changed" -> applyFileChange(typed)
            "policy_denied", "operation_blocked" -> appendPolicy(typed)
            "reasoning" -> {
                typed.str("text")?.let { text ->
                    // Native reasoning frames carry accumulated turn snapshots, not deltas;
                    // replace the snapshot instead of quadratically appending duplicates.
                    val cleaned = sanitizeVisibleReasoning(text)
                    if (cleaned.isNotEmpty()) {
                        reasoningSnapshot = cleaned.takeLast(24_000)
                    }
                }
            }
            "test_started" -> workingText = "Running tests…"
            "test_finished" -> onTestFinished(typed)
            "command_started" -> workingText = "Running " + shortText(typed.str("command").orEmpty(), 70) + "…"
            "file_read" -> typed.str("path")?.let { workingText = "Reading " + shortText(it, 70) + "…" }
            "recovering" -> workingText = "Recovering" + (typed.str("message")?.let { " · " + shortText(it, 80) } ?: "") + "…"
            else -> Unit
        }
    }

    private fun queuePendingUpgrade(typed: JsonObject) {
        pendingUpgrades.add(typed)
        if (pendingUpgrades.size > 32) {
            pendingUpgrades.removeAt(0)
        }
    }

    private fun applyCommandFinish(typed: JsonObject) {
        val command = typed.str("command") ?: return
        val ok = typed.bool("ok") == true
        val duration = typed.long("durationMs")
        val exitCode = typed.int("exitCode")
        if (finishRow(command, if (ok) CodingToolStatus.OK else CodingToolStatus.ERROR, duration, exitCode, exactOnly = true)) return
        val normalized = normalizeToolKey(command)
        val recent = recentFinished.lastOrNull { it.first == normalized } ?: run {
            queuePendingUpgrade(typed)
            return
        }
        updateRow(recent.second) { row ->
            row.copy(
                status = if (ok) CodingToolStatus.OK else CodingToolStatus.ERROR,
                durationMs = duration ?: row.durationMs,
                exitCode = exitCode ?: row.exitCode,
            )
        }
    }

    private fun applyFileChange(typed: JsonObject) {
        val path = typed.str("path") ?: return
        val row = findRow(path, allowFallback = true)
        if (row == null) {
            queuePendingUpgrade(typed)
            return
        }
        val added = typed.int("linesAdded")
        val removed = typed.int("linesRemoved")
        val diff = typed["diff"]?.let { element ->
            (element as? kotlinx.serialization.json.JsonArray)?.mapNotNull { entry ->
                val obj = entry as? JsonObject ?: return@mapNotNull null
                CodingDiffLine(
                    kind = obj.str("kind") ?: "context",
                    text = obj.str("text") ?: "",
                    oldLine = obj.int("oldLine"),
                    newLine = obj.int("newLine"),
                )
            }
        }
        updateRow(row.key) { current ->
            current.copy(
                path = path,
                linesAdded = added ?: current.linesAdded,
                linesRemoved = removed ?: current.linesRemoved,
                diff = if (!diff.isNullOrEmpty()) diff else current.diff,
            )
        }
    }

    private fun retryPendingUpgrades() {
        if (pendingUpgrades.isEmpty()) return
        val retry = pendingUpgrades.toList()
        pendingUpgrades.clear()
        retry.forEach { typed ->
            when (typed.str("type")) {
                "command_finished" -> applyCommandFinish(typed)
                "file_changed" -> applyFileChange(typed)
            }
        }
    }

    private fun appendPolicy(typed: JsonObject) {
        val blocked = typed.str("type") == "operation_blocked"
        val reason = typed.str("reason").orEmpty()
        val operation = typed.str("operation").orEmpty()
        val key = "$reason|$operation"
        val idx = items.lastIndex
        if (lastPolicyIndex == idx && lastPolicyKey == key && items[idx] is CodingTimelineItem.Policy) {
            val row = items[idx] as CodingTimelineItem.Policy
            items[idx] = row.copy(repeats = row.repeats + 1)
            return
        }
        items.add(
            CodingTimelineItem.Policy(
                key = "policy_${seq++}",
                blocked = blocked,
                title = policyReasonLabel(reason),
                operation = operation,
                tool = typed.str("tool"),
                detail = typed.str("detail"),
            ),
        )
        lastPolicyIndex = items.lastIndex
        lastPolicyKey = key
    }

    private fun onTestFinished(typed: JsonObject) {
        val status = typed.str("status") ?: return
        val bits = mutableListOf<String>()
        typed.int("passed")?.takeIf { it > 0 }?.let { bits.add("$it passed") }
        typed.int("failed")?.takeIf { it > 0 }?.let { bits.add("$it failed") }
        typed.int("skipped")?.takeIf { it > 0 }?.let { bits.add("$it skipped") }
        addMeta(
            if (status == "passed") "Tests passed" else "Tests failed",
            bits.joinToString(" · "),
            if (status == "passed") CodingTone.OK else CodingTone.BAD,
        )
    }

    // ── Meta rows ────────────────────────────────────────────────────────

    @Suppress("UNUSED_PARAMETER")
    private fun addMeta(label: String, body: String, tone: CodingTone = CodingTone.NOTE, detail: String? = null): Int {
        items.add(CodingTimelineItem.Meta("meta_${seq++}", label, body, tone, detail))
        return items.lastIndex
    }

    private fun onEvidence(ev: RunEvent, body: String) {
        val typed = ev.typed?.takeIf { it.str("type") == "evidence_recorded" }
        val passed = typed?.bool("passed") ?: body.contains("PASS")
        val text = if (typed != null) {
            val kind = typed.str("kind").orEmpty()
            val id = typed.str("evidenceId").orEmpty()
            listOf(kind, id).filter { it.isNotBlank() }.joinToString(" ") + if (passed) " passed" else " failed"
        } else {
            body
        }
        items.add(CodingTimelineItem.Evidence("evidence_${seq++}", text, passed))
        workingText = "Recording evidence…"
    }

    private fun onPlan(ev: RunEvent, body: String) {
        val typed = ev.typed?.takeIf { it.str("type") == "plan_created" }
        val followUp = typed == null && body.endsWith(" follow-up steps")
        val count = typed?.int("steps")
            ?: LEADING_INT_RE.find(body)?.groupValues?.get(1)?.toIntOrNull()
            ?: 0
        addMeta(
            "plan",
            "$count${if (followUp) " follow-up" else ""} ${if (count == 1) "step" else "steps"} — review it, then approve to build",
        )
        workingText = "Building plan…"
    }

    private fun onIntake(tag: String, body: String) {
        if (!intakeSeen.add("$tag::$body")) return
        when (tag) {
            "project" -> INTAKE_PROJECT_RE.find(body)?.groupValues?.get(1)
                ?.let { intakeDigest["project"] = it }
            "effort" -> INTAKE_EFFORT_RE.find(body)?.groupValues?.get(1)
                ?.let { intakeDigest["effort"] = "$it effort" }
            "context" -> INTAKE_CONTEXT_RE.find(body)?.groupValues?.get(1)
                ?.let { intakeDigest["context"] = "$it files" }
        }
        val started = intakeSeen.any { it.startsWith("ledger::created:") }
        val title = if (started) "Session started" else "Session resumed"
        val digest = listOf("project", "effort", "context")
            .mapNotNull { intakeDigest[it] }
            .joinToString(" ") { "· $it" }
        if (intakeIndex >= 0) {
            val row = items[intakeIndex] as CodingTimelineItem.Intake
            items[intakeIndex] = row.copy(title = title, digest = digest)
        } else {
            items.add(CodingTimelineItem.Intake("intake", title, digest))
            intakeIndex = items.lastIndex
        }
    }

    private fun onTelemetry(text: String) {
        val tools = TELEMETRY_TOOLS_RE.find(text)?.groupValues?.get(1)
        val input = TELEMETRY_INPUT_RE.find(text)?.groupValues?.get(1)?.toIntOrNull()
        val bits = mutableListOf<String>()
        if (tools != null) bits.add("$tools tool actions")
        if (input != null && input > 0) bits.add(humanTokenCount(input) + " tokens used")
        addMeta("Run stats", bits.joinToString(" · ").ifEmpty { "completed" })
    }

    private fun humanTokenCount(n: Int): String {
        if (n < 1000) return n.toString()
        val k = Math.round(n / 100.0) / 10.0
        return (if (k % 1.0 == 0.0) k.toInt().toString() else k.toString()) + "K"
    }

    private fun onRecovery() {
        if (lastRecoveryIndex == items.lastIndex) return
        lastRecoveryIndex = addMeta("recovery", "Retrying the model…", CodingTone.WARN)
    }

    private fun onRecover(ev: RunEvent, text: String) {
        val typed = ev.typed?.takeIf { it.str("type") == "recovering" }
        val detail = typed?.str("message") ?: text.removePrefix("recover").trim()
        val attempt = typed?.int("attempt")
        val max = typed?.int("maxAttempts")
        val nums = when {
            attempt != null && max != null -> "retry $attempt of $max"
            attempt != null -> "retry $attempt"
            else -> ""
        }
        if (lastRecoverIndex == items.lastIndex) {
            val row = items[items.lastIndex] as CodingTimelineItem.Meta
            items[items.lastIndex] = row.copy(
                repeats = row.repeats + 1,
                detail = nums.ifEmpty { row.detail },
            )
        } else {
            lastRecoverIndex = addMeta(
                "recovering",
                listOf(nums, detail).filter { it.isNotBlank() }.joinToString(" · "),
                CodingTone.WARN,
            )
        }
        workingText = "Recovering" + (detail.takeIf { it.isNotBlank() }?.let { " · " + shortText(it, 90) } ?: "") + "…"
    }

    private fun onStory(tag: String, body: String) {
        val tone = when (tag) {
            "problem" -> CodingTone.BAD
            "resolved", "step", "todo" -> CodingTone.OK
            else -> CodingTone.NOTE
        }
        addMeta(STORY_TAGS[tag] ?: tag, body, tone)
        workingText = when (tag) {
            "problem" -> "Investigating a failure…"
            "resolved" -> "Resuming the plan…"
            "replan" -> "Updating the plan…"
            "hypothesis" -> "Working out the cause…"
            else -> workingText
        }
    }

    private val seenMediaKeys = mutableSetOf<String>()

    private fun onBrowseShot(ev: RunEvent, rawSrc: String) {
        val src = rawSrc.trim()
        if (src.isBlank()) return
        if (!src.startsWith("data:image/", ignoreCase = true) && !src.startsWith("/") && !src.startsWith("http://") && !src.startsWith("https://")) {
            return
        }
        closeStream()
        items.add(
            CodingTimelineItem.Media(
                key = "shot_${ev.i}_${seq++}",
                url = src,
                title = "Visual check",
                subtitle = "Browser screenshot",
                isBrowserShot = true,
                time = formatShortTime(ev.t),
            ),
        )
    }

    private fun onFileEvent(ev: RunEvent, rawJson: String) {
        val obj = runCatching { Json.parseToJsonElement(rawJson) as? JsonObject }.getOrNull() ?: return
        val mime = obj.str("mime").orEmpty()
        if (!mime.startsWith("image/", ignoreCase = true)) return
        val previewUrl = obj.str("previewUrl")?.takeIf { it.isNotBlank() }
        val downloadUrl = obj.str("downloadUrl")?.takeIf { it.isNotBlank() }
        val url = previewUrl ?: downloadUrl ?: return
        val id = obj.str("id")?.takeIf { it.isNotBlank() } ?: url
        if (!seenMediaKeys.add(id)) return
        val name = obj.str("name")?.takeIf { it.isNotBlank() } ?: "Screenshot"
        val kind = obj.str("kind").orEmpty()
        closeStream()
        items.add(
            CodingTimelineItem.Media(
                key = "file_img_${id}_${seq++}",
                url = url,
                title = name,
                subtitle = if (kind.equals("user", ignoreCase = true)) "Attached image" else "Captured screenshot",
                isBrowserShot = false,
                time = formatShortTime(ev.t),
            ),
        )
    }

    private fun trimReasoning() {
        if (reasoningDelta.length > 24_000) reasoningDelta.deleteRange(0, reasoningDelta.length - 24_000)
    }

    // ── Report ──────────────────────────────────────────────────────────

    private fun appendReport() {
        val session = run ?: return
        // The report belongs to a finished turn; while the run continues it is
        // the previous turn's outcome and would read as the current one.
        if (session.isRunning) return
        val report = session.report ?: return
        if (report.summary.isBlank() && report.filesChanged.isEmpty() && report.verification.isEmpty()) return
        if (reportRepeatsReply(report, lastPublicReply)) return
        items.add(
            CodingTimelineItem.Report(
                key = "report",
                text = codingReportMessage(report),
                filesChanged = report.filesChanged,
                verification = report.verification,
                blockers = report.blockers.orEmpty(),
                files = session.files,
                badge = reportStatusLabel(report.status),
                status = report.status,
            ),
        )
    }
}
