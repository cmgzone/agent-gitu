package dev.agentgitu.mobile.ui.viewmodel

import dev.agentgitu.mobile.data.model.TeamMessage
import dev.agentgitu.mobile.data.model.TeamRequest
import dev.agentgitu.mobile.data.model.TeamView
import org.junit.Assert.assertEquals
import org.junit.Test

class TeamViewBoundsTest {

    @Test
    fun keepsOnlyNewestMessagesWhenHistoryIsLong() {
        val messages = (1..500).map { i ->
            TeamMessage(id = "m$i", seq = i, text = "msg $i", ts = "2026-01-01T00:00:${i % 60}")
        }
        val bounded = GituAppViewModel.boundTeamView(TeamView(messages = messages))
        assertEquals(GituAppViewModel.MAX_TEAM_VIEW_MESSAGES, bounded.messages.size)
        assertEquals("m201", bounded.messages.first().id)
        assertEquals("m500", bounded.messages.last().id)
    }

    @Test
    fun removesDuplicateMessageIdsAndKeepsNewestRevision() {
        val messages = listOf(
            TeamMessage(id = "dup", seq = 1, revision = 0, text = "old"),
            TeamMessage(id = "dup", seq = 1, revision = 3, text = "new"),
            TeamMessage(id = "other", seq = 2, text = "other"),
            TeamMessage(id = "", seq = 3, text = "anon-1"),
            TeamMessage(id = "", seq = 3, text = "anon-1"),
        )
        val bounded = GituAppViewModel.boundTeamView(TeamView(messages = messages))
        assertEquals(3, bounded.messages.size)
        assertEquals(listOf("dup", "other"), bounded.messages.take(2).map { it.id })
        assertEquals("new", bounded.messages.first().text)
        assertEquals(3, bounded.messages.first().revision)
    }

    @Test
    fun removesDuplicateRequestIds() {
        val requests = (1..150).map { i ->
            TeamRequest(id = "r${i % 120}", status = if (i % 2 == 0) "open" else "resolved")
        }
        val bounded = GituAppViewModel.boundTeamView(TeamView(requests = requests))
        assertEquals(bounded.requests.size, bounded.requests.map { it.id }.distinct().size)
        assertEquals(GituAppViewModel.MAX_TEAM_VIEW_REQUESTS, bounded.requests.size)
    }
}
