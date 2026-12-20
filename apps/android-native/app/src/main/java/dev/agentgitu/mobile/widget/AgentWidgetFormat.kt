package dev.agentgitu.mobile.widget

import dev.agentgitu.mobile.data.model.AgentWidgetCallAgent
import dev.agentgitu.mobile.data.model.AgentWidgetCard
import kotlinx.serialization.json.Json
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** One flattened line of a panel's native content for the home-screen widget. */
sealed class AgentPanelLine {
    data class Text(val text: String, val emphasis: Boolean = false) : AgentPanelLine()
    data class Stat(val label: String, val value: String) : AgentPanelLine()
    data class Check(val text: String, val done: Boolean) : AgentPanelLine()
    data class Progress(val label: String, val value: Int) : AgentPanelLine()
}

/**
 * Pure presentation rules for the home-screen widgets panel, kept free of
 * Android classes so they can be unit tested on the JVM.
 */
object AgentWidgetFormat {
    /** Keeps one RemoteViews payload bounded even for very busy teams. */
    const val MAX_ROWS = 12

    val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
        encodeDefaults = true
    }

    fun rowsToShow(widgets: List<AgentWidgetCard>): List<AgentWidgetCard> = widgets.take(MAX_ROWS)

    fun kindLabel(kind: String): String = when (kind.lowercase()) {
        "app" -> "App"
        "stats" -> "Stats"
        "list" -> "List"
        "progress" -> "Progress"
        "links" -> "Links"
        "rich" -> "Rich"
        else -> "Text"
    }

    /** One-line body preview mirroring the card content the web app renders. */
    fun previewLine(card: AgentWidgetCard): String {
        val preview = card.preview
        val parts: List<String> = when (card.kind.lowercase()) {
            "stats" -> preview.stats.map { "${it.label}: ${it.value}" }
            "list" -> preview.items.map { (if (it.done) "✓ " else "• ") + it.text }
            "progress" -> {
                val progress = preview.progress
                listOf("${progress?.label?.ifBlank { "Progress" } ?: "Progress"} · ${(progress?.value ?: 0).coerceIn(0, 100)}%")
            }
            "links" -> preview.links
            "app" -> listOf("Interactive app") + preview.appActions
            else -> buildList {
                if (preview.text.isNotBlank()) add(preview.text)
                preview.stats.forEach { add("${it.label}: ${it.value}") }
                addAll(preview.schedule)
            }
        }
        return parts
            .map { it.trim() }
            .filter { it.isNotBlank() }
            .distinct()
            .joinToString(" · ")
            .ifBlank { "No content yet." }
    }

    /** Flattens a panel into the native lines the widget can render without a WebView. */
    fun panelLines(card: AgentWidgetCard): List<AgentPanelLine> {
        val preview = card.preview
        val lines: List<AgentPanelLine> = when (card.kind.lowercase()) {
            "stats" -> preview.stats.map { AgentPanelLine.Stat(it.label, it.value) }
            "list" -> preview.items.map { AgentPanelLine.Check(it.text, it.done) }
            "progress" -> listOf(
                AgentPanelLine.Progress(
                    label = preview.progress?.label?.ifBlank { "Progress" } ?: "Progress",
                    value = (preview.progress?.value ?: 0).coerceIn(0, 100),
                ),
            )
            "links" -> preview.links.map { AgentPanelLine.Text(it, emphasis = true) }
            "app" -> buildList {
                add(AgentPanelLine.Text("Interactive app · tap to open", emphasis = true))
                preview.appActions.forEach { add(AgentPanelLine.Text("↗ $it")) }
            }
            "rich" -> buildList {
                preview.text.takeIf { it.isNotBlank() }?.let { add(AgentPanelLine.Text(it)) }
                preview.stats.forEach { add(AgentPanelLine.Stat(it.label, it.value)) }
                preview.schedule.forEach { add(AgentPanelLine.Text(it)) }
            }
            else -> listOfNotNull(preview.text.takeIf { it.isNotBlank() }?.let { AgentPanelLine.Text(it) })
        }
        return lines.ifEmpty { listOf(AgentPanelLine.Text("No content yet.")) }
    }

    fun summary(widgets: List<AgentWidgetCard>, total: Int): String {
        if (widgets.isEmpty()) return "No widgets yet"
        val apps = widgets.count { it.kind.equals("app", ignoreCase = true) }
        val panels = widgets.size - apps
        val parts = buildList {
            if (apps > 0) add(if (apps == 1) "1 app" else "$apps apps")
            if (panels > 0) add(if (panels == 1) "1 panel" else "$panels panels")
        }
        val shown = parts.joinToString(" · ").ifBlank { "${widgets.size} widgets" }
        return if (total > widgets.size) "$shown · ${widgets.size} of $total" else shown
    }

    fun shortTime(raw: String, now: Instant = Instant.now(), zone: ZoneId = ZoneId.systemDefault()): String {
        if (raw.isBlank()) return ""
        val instant = runCatching { Instant.parse(raw) }.getOrNull() ?: return ""
        val local = instant.atZone(zone)
        val today = now.atZone(zone).toLocalDate()
        return if (local.toLocalDate() == today) {
            DateTimeFormatter.ofPattern("HH:mm").format(local)
        } else {
            DateTimeFormatter.ofPattern("MMM d").format(local)
        }
    }

    fun metaLine(card: AgentWidgetCard, now: Instant = Instant.now(), zone: ZoneId = ZoneId.systemDefault()): String {
        val author = card.authorName.ifBlank { "Teammate" }
        val time = shortTime(card.updatedAt, now, zone)
        return if (time.isBlank()) author else "$author · $time"
    }

    fun callAgent(callAgent: AgentWidgetCallAgent?): AgentWidgetCallAgent? =
        callAgent?.takeIf { it.name.isNotBlank() || it.conversationId.isNotBlank() }

    fun callButtonLabel(callAgent: AgentWidgetCallAgent?): String {
        val name = callAgent?.name?.trim().orEmpty()
        return if (name.isBlank()) "Open app" else "Call $name"
    }
}
