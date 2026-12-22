package dev.agentgitu.mobile.ui.viewmodel

import dev.agentgitu.mobile.data.model.RunFrame
import dev.agentgitu.mobile.data.model.TeamMessage
import dev.agentgitu.mobile.data.model.TeamRequest
import dev.agentgitu.mobile.data.model.TeamView
import dev.agentgitu.mobile.data.model.VoiceCallCard
import dev.agentgitu.mobile.data.model.VoiceCallTranscriptLine
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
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

    @Test
    fun hidesVoiceOnlyMessagesWhileKeepingWorkResultsAndPhoneCallCard() {
        val messages = listOf(
            TeamMessage(id = "voice_req", seq = 1, role = "user", text = "Check backups", via = "voice"),
            TeamMessage(id = "work", seq = 2, role = "agent", agentName = "Gitu", text = "Backups are clean."),
            TeamMessage(
                id = "call_card",
                seq = 3,
                role = "system",
                agentName = "Gitu",
                text = "Phone call · 2:05",
                voiceCall = VoiceCallCard(
                    durationSec = 125,
                    transcript = listOf(
                        VoiceCallTranscriptLine(role = "user", text = "Check backups"),
                        VoiceCallTranscriptLine(role = "agent", text = "Backups are clean."),
                    ),
                ),
            ),
        )
        val bounded = GituAppViewModel.boundTeamView(TeamView(messages = messages))
        assertEquals(listOf("work", "call_card"), bounded.messages.map { it.id })
        assertEquals(125, bounded.messages.last().voiceCall?.durationSec ?: -1)
        assertEquals(2, bounded.messages.last().voiceCall?.transcript?.size ?: 0)
    }

    @Test
    fun mergesNativeFramesByContentKey() {
        val first = RunFrame(seq = 1, t = "2026-01-01T00:00:01Z", typed = buildJsonObject { put("type", "command_finished") })
        val second = RunFrame(seq = 2, t = "2026-01-01T00:00:02Z", typed = buildJsonObject { put("type", "policy_denied") })
        val merged = GituAppViewModel.mergeRunFrames(listOf(first), listOf(first, second))
        assertEquals(listOf(1, 2), merged.map { it.seq })
    }
}
