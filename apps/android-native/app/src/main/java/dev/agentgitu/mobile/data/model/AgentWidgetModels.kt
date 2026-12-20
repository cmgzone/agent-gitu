package dev.agentgitu.mobile.data.model

import kotlinx.serialization.Serializable

@Serializable
data class AgentWidgetAvatar(
    val color: String = "",
    val shape: String = "orb",
    val imageUrl: String? = null,
)

@Serializable
data class AgentWidgetItem(
    val id: String = "",
    val name: String = "",
    val tagline: String = "",
    val chiefOfStaff: Boolean = false,
    val avatar: AgentWidgetAvatar = AgentWidgetAvatar(),
    val conversationId: String = "",
    /** "attention" | "working" | "idle" */
    val status: String = "idle",
    val statusText: String = "",
    val updatedAt: String? = null,
)

/** Snapshot returned by GET /api/mobile/widget for the home-screen agents widget. */
@Serializable
data class AgentWidgetSnapshot(
    val generatedAt: String = "",
    val agents: List<AgentWidgetItem> = emptyList(),
    val attentionCount: Int = 0,
    val workingCount: Int = 0,
)
