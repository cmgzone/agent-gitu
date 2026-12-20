package dev.agentgitu.mobile.widget

import dev.agentgitu.mobile.data.model.AgentWidgetItem
import kotlinx.serialization.json.Json

enum class WidgetTone {
    IDLE,
    WORKING,
    ATTENTION,
}

data class AgentRowVisual(
    val badge: String,
    val statusLine: String,
    val tone: WidgetTone,
)

data class WidgetSummary(
    val text: String,
    val tone: WidgetTone,
)

data class WidgetWindow(
    val shown: List<AgentWidgetItem>,
    val hiddenCount: Int,
)

/**
 * Pure presentation rules for the home-screen agents widget, kept free of
 * Android classes so they can be unit tested on the JVM.
 */
object AgentWidgetFormat {
    const val DEFAULT_SLOTS = 4
    private const val MIN_SLOTS = 1
    private const val MAX_SLOTS = 16

    /** Vertical space taken by widget padding, header, and the call footer. */
    private const val OVERHEAD_DP = 90
    private const val ROW_DP = 36

    val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
        encodeDefaults = true
    }

    fun maxSlotsForHeight(heightDp: Int): Int =
        if (heightDp <= 0) DEFAULT_SLOTS else ((heightDp - OVERHEAD_DP) / ROW_DP).coerceIn(MIN_SLOTS, MAX_SLOTS)

    /** How many teammate rows fit; any overflow is represented by a "+N more" row. */
    fun visibleWindow(agents: List<AgentWidgetItem>, maxSlots: Int): WidgetWindow {
        val slots = maxSlots.coerceAtLeast(1)
        if (agents.size <= slots) return WidgetWindow(agents, 0)
        val shown = agents.take((slots - 1).coerceAtLeast(1))
        return WidgetWindow(shown, agents.size - shown.size)
    }

    fun rowVisual(item: AgentWidgetItem): AgentRowVisual = when (item.status.lowercase()) {
        "attention" -> AgentRowVisual(
            badge = "Needs you",
            statusLine = item.statusText.ifBlank { "Needs your answer" },
            tone = WidgetTone.ATTENTION,
        )
        "working" -> AgentRowVisual(
            badge = "Working",
            statusLine = item.statusText.ifBlank { "Working…" },
            tone = WidgetTone.WORKING,
        )
        else -> AgentRowVisual(
            badge = "Idle",
            statusLine = if (item.tagline.isBlank()) "Idle" else "Idle · ${item.tagline}",
            tone = WidgetTone.IDLE,
        )
    }

    fun summary(agents: List<AgentWidgetItem>): WidgetSummary {
        val attention = agents.count { it.status.equals("attention", ignoreCase = true) }
        val working = agents.count { it.status.equals("working", ignoreCase = true) }
        val idle = (agents.size - attention - working).coerceAtLeast(0)
        val parts = mutableListOf<String>()
        if (attention > 0) parts += if (attention == 1) "1 needs you" else "$attention need you"
        if (working > 0) parts += "$working working"
        if (idle > 0 && parts.isNotEmpty()) parts += "$idle idle"
        val text = when {
            agents.isEmpty() -> "No teammates yet"
            parts.isEmpty() -> "All idle"
            else -> parts.joinToString(" · ")
        }
        val tone = when {
            attention > 0 -> WidgetTone.ATTENTION
            working > 0 -> WidgetTone.WORKING
            else -> WidgetTone.IDLE
        }
        return WidgetSummary(text, tone)
    }

    /** P.A (chief of staff) is the Call button target; fall back to the first teammate. */
    fun callAgent(agents: List<AgentWidgetItem>): AgentWidgetItem? =
        agents.firstOrNull { it.chiefOfStaff } ?: agents.firstOrNull()

    fun callButtonLabel(agent: AgentWidgetItem?): String =
        if (agent?.name.isNullOrBlank()) "Open app" else "Call ${agent.name.trim()}"
}
