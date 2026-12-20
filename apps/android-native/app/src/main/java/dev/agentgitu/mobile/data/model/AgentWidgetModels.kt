package dev.agentgitu.mobile.data.model

import kotlinx.serialization.Serializable

@Serializable
data class AgentWidgetStat(
    val label: String = "",
    val value: String = "",
)

@Serializable
data class AgentWidgetListItem(
    val text: String = "",
    val done: Boolean = false,
)

@Serializable
data class AgentWidgetProgress(
    val label: String = "",
    val value: Int = 0,
)

/** Compact subset of a cowork widget that a home-screen RemoteViews card can draw. */
@Serializable
data class AgentWidgetPreview(
    val text: String = "",
    val stats: List<AgentWidgetStat> = emptyList(),
    val items: List<AgentWidgetListItem> = emptyList(),
    val progress: AgentWidgetProgress? = null,
    val links: List<String> = emptyList(),
    val schedule: List<String> = emptyList(),
    val appActions: List<String> = emptyList(),
)

/** One agent-authored panel from the web app's widget lane. */
@Serializable
data class AgentWidgetCard(
    val id: String = "",
    val conversationId: String = "",
    val title: String = "",
    val kind: String = "text",
    val icon: String? = null,
    val authorName: String = "",
    val authorColor: String? = null,
    val updatedAt: String = "",
    val preview: AgentWidgetPreview = AgentWidgetPreview(),
)

@Serializable
data class AgentWidgetCallAgent(
    val name: String = "",
    val conversationId: String = "",
)

/** Snapshot returned by GET /api/mobile/widget for the home-screen widgets panel. */
@Serializable
data class AgentWidgetSnapshot(
    val generatedAt: String = "",
    val widgets: List<AgentWidgetCard> = emptyList(),
    val widgetCount: Int = 0,
    val callAgent: AgentWidgetCallAgent? = null,
)
