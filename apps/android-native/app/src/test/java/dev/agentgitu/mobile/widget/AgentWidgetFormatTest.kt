package dev.agentgitu.mobile.widget

import dev.agentgitu.mobile.data.model.AgentWidgetCallAgent
import dev.agentgitu.mobile.data.model.AgentWidgetCard
import dev.agentgitu.mobile.data.model.AgentWidgetListItem
import dev.agentgitu.mobile.data.model.AgentWidgetPreview
import dev.agentgitu.mobile.data.model.AgentWidgetProgress
import dev.agentgitu.mobile.data.model.AgentWidgetSnapshot
import dev.agentgitu.mobile.data.model.AgentWidgetStat
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class AgentWidgetFormatTest {

    private val now: Instant = Instant.parse("2026-12-20T10:30:00Z")
    private val zone: ZoneId = ZoneId.of("UTC")

    private fun card(
        id: String,
        title: String,
        kind: String = "text",
        preview: AgentWidgetPreview = AgentWidgetPreview(),
        authorName: String = "P.A",
        updatedAt: String = "2026-12-20T10:15:00Z",
        conversationId: String = "dm-1",
    ) = AgentWidgetCard(
        id = id,
        conversationId = conversationId,
        title = title,
        kind = kind,
        authorName = authorName,
        updatedAt = updatedAt,
        preview = preview,
    )

    @Test
    fun decodesServerSnapshotAndIgnoresUnknownFields() {
        val raw = """
            {
              "generatedAt": "2026-12-20T10:00:00.000Z",
              "widgetCount": 2,
              "futureField": true,
              "callAgent": { "name": "P.A", "conversationId": "dm-pa" },
              "widgets": [
                {
                  "id": "w1",
                  "conversationId": "dm-pa",
                  "title": "Deploy plan",
                  "kind": "list",
                  "icon": "rocket",
                  "authorName": "P.A",
                  "authorColor": "#f97316",
                  "updatedAt": "2026-12-20T09:59:00.000Z",
                  "preview": { "items": [ { "text": "Build", "done": true }, { "text": "Ship" } ], "unknown": 1 },
                  "extra": "ignored"
                },
                {
                  "id": "w2",
                  "conversationId": "dm-eng",
                  "title": "Usage",
                  "kind": "stats",
                  "authorName": "Engineer",
                  "updatedAt": "2026-12-20T09:58:00.000Z",
                  "preview": { "stats": [ { "label": "Requests", "value": "42" } ] }
                }
              ]
            }
        """.trimIndent()
        val snapshot = AgentWidgetFormat.json.decodeFromString<AgentWidgetSnapshot>(raw)
        assertEquals("2026-12-20T10:00:00.000Z", snapshot.generatedAt)
        assertEquals(2, snapshot.widgetCount)
        assertEquals("dm-pa", snapshot.callAgent?.conversationId)
        assertEquals(2, snapshot.widgets.size)
        assertEquals("Deploy plan", snapshot.widgets[0].title)
        assertEquals(true, snapshot.widgets[0].preview.items[0].done)
        assertEquals("#f97316", snapshot.widgets[0].authorColor)
    }

    @Test
    fun decodesTolerantlyWhenOptionalFieldsAreMissing() {
        val snapshot = AgentWidgetFormat.json.decodeFromString<AgentWidgetSnapshot>(
            """{"widgets":[{"id":"w1","title":"Note","kind":"text"}]}""",
        )
        assertEquals(1, snapshot.widgets.size)
        assertEquals("", snapshot.widgets[0].conversationId)
        assertEquals("", snapshot.widgets[0].preview.text)
        assertNull(snapshot.callAgent)
    }

    @Test
    fun previewsEachWidgetKindLikeTheWebCards() {
        val text = card(
            "w1",
            "Note",
            preview = AgentWidgetPreview(text = "All tests pass."),
        )
        assertEquals("All tests pass.", AgentWidgetFormat.previewLine(text))

        val stats = card(
            "w2",
            "Usage",
            kind = "stats",
            preview = AgentWidgetPreview(
                stats = listOf(AgentWidgetStat("Requests", "42"), AgentWidgetStat("Errors", "0")),
            ),
        )
        assertEquals("Requests: 42 · Errors: 0", AgentWidgetFormat.previewLine(stats))

        val list = card(
            "w3",
            "Plan",
            kind = "list",
            preview = AgentWidgetPreview(
                items = listOf(AgentWidgetListItem("Build", done = true), AgentWidgetListItem("Ship", done = false)),
            ),
        )
        assertEquals("✓ Build · • Ship", AgentWidgetFormat.previewLine(list))

        val progress = card(
            "w4",
            "Deploy",
            kind = "progress",
            preview = AgentWidgetPreview(progress = AgentWidgetProgress("Rollout", 140)),
        )
        assertEquals("Rollout · 100%", AgentWidgetFormat.previewLine(progress))

        val links = card(
            "w5",
            "Sources",
            kind = "links",
            preview = AgentWidgetPreview(links = listOf("Docs", "Repo")),
        )
        assertEquals("Docs · Repo", AgentWidgetFormat.previewLine(links))

        val app = card(
            "w6",
            "Tracker",
            kind = "app",
            preview = AgentWidgetPreview(appActions = listOf("Refresh report")),
        )
        assertEquals("Interactive app · Refresh report", AgentWidgetFormat.previewLine(app))

        val rich = card(
            "w7",
            "Digest",
            kind = "rich",
            preview = AgentWidgetPreview(
                text = "Morning update",
                stats = listOf(AgentWidgetStat("Tasks", "3")),
                schedule = listOf("Standup 09:00"),
            ),
        )
        assertEquals("Morning update · Tasks: 3 · Standup 09:00", AgentWidgetFormat.previewLine(rich))

        val empty = card("w8", "Blank")
        assertEquals("No content yet.", AgentWidgetFormat.previewLine(empty))
    }

    @Test
    fun summarizesWidgetKindsAndOverflow() {
        val widgets = listOf(
            card("w1", "Tracker", kind = "app"),
            card("w2", "Plan", kind = "list"),
            card("w3", "Usage", kind = "stats"),
        )
        assertEquals("1 app · 2 panels", AgentWidgetFormat.summary(widgets, widgets.size))
        assertEquals("1 app · 2 panels · 3 of 9", AgentWidgetFormat.summary(widgets, 9))
        assertEquals("No widgets yet", AgentWidgetFormat.summary(emptyList(), 0))
        assertEquals(
            "2 panels",
            AgentWidgetFormat.summary(listOf(card("a", "A", kind = "text"), card("b", "B", kind = "rich")), 2),
        )
    }

    @Test
    fun formatsRelativeTimesAndAuthorMeta() {
        assertEquals("10:15", AgentWidgetFormat.shortTime("2026-12-20T10:15:00Z", now, zone))
        assertEquals("Dec 18", AgentWidgetFormat.shortTime("2026-12-18T22:00:00Z", now, zone))
        assertEquals("", AgentWidgetFormat.shortTime("", now, zone))
        assertEquals("", AgentWidgetFormat.shortTime("not a date", now, zone))

        assertEquals("P.A · 10:15", AgentWidgetFormat.metaLine(card("w1", "Plan"), now, zone))
        assertEquals("Teammate", AgentWidgetFormat.metaLine(card("w2", "Plan", authorName = "", updatedAt = ""), now, zone))
    }

    @Test
    fun labelsTheKindOfEachCard() {
        assertEquals("App", AgentWidgetFormat.kindLabel("app"))
        assertEquals("Stats", AgentWidgetFormat.kindLabel("stats"))
        assertEquals("List", AgentWidgetFormat.kindLabel("list"))
        assertEquals("Progress", AgentWidgetFormat.kindLabel("progress"))
        assertEquals("Links", AgentWidgetFormat.kindLabel("links"))
        assertEquals("Rich", AgentWidgetFormat.kindLabel("rich"))
        assertEquals("Text", AgentWidgetFormat.kindLabel("text"))
        assertEquals("Text", AgentWidgetFormat.kindLabel("something-new"))
    }

    @Test
    fun flattensPanelsIntoNativeLines() {
        assertEquals(
            listOf(AgentPanelLine.Text("All tests pass.")),
            AgentWidgetFormat.panelLines(card("w1", "Note", preview = AgentWidgetPreview(text = "All tests pass."))),
        )

        assertEquals(
            listOf(AgentPanelLine.Stat("Requests", "42"), AgentPanelLine.Stat("Errors", "0")),
            AgentWidgetFormat.panelLines(
                card(
                    "w2",
                    "Usage",
                    kind = "stats",
                    preview = AgentWidgetPreview(stats = listOf(AgentWidgetStat("Requests", "42"), AgentWidgetStat("Errors", "0"))),
                ),
            ),
        )

        assertEquals(
            listOf(AgentPanelLine.Check("Build", true), AgentPanelLine.Check("Ship", false)),
            AgentWidgetFormat.panelLines(
                card(
                    "w3",
                    "Plan",
                    kind = "list",
                    preview = AgentWidgetPreview(
                        items = listOf(AgentWidgetListItem("Build", done = true), AgentWidgetListItem("Ship")),
                    ),
                ),
            ),
        )

        assertEquals(
            listOf(AgentPanelLine.Progress("Rollout", 100)),
            AgentWidgetFormat.panelLines(
                card(
                    "w4",
                    "Deploy",
                    kind = "progress",
                    preview = AgentWidgetPreview(progress = AgentWidgetProgress("Rollout", 140)),
                ),
            ),
        )

        assertEquals(
            listOf(AgentPanelLine.Text("Docs", emphasis = true), AgentPanelLine.Text("Repo", emphasis = true)),
            AgentWidgetFormat.panelLines(
                card(
                    "w5",
                    "Sources",
                    kind = "links",
                    preview = AgentWidgetPreview(links = listOf("Docs", "Repo")),
                ),
            ),
        )

        assertEquals(
            listOf(
                AgentPanelLine.Text("Interactive app · tap to open", emphasis = true),
                AgentPanelLine.Text("↗ Refresh report"),
            ),
            AgentWidgetFormat.panelLines(
                card(
                    "w6",
                    "Tracker",
                    kind = "app",
                    preview = AgentWidgetPreview(appActions = listOf("Refresh report")),
                ),
            ),
        )

        assertEquals(
            listOf(
                AgentPanelLine.Text("Morning update"),
                AgentPanelLine.Stat("Tasks", "3"),
                AgentPanelLine.Text("Standup 09:00"),
            ),
            AgentWidgetFormat.panelLines(
                card(
                    "w7",
                    "Digest",
                    kind = "rich",
                    preview = AgentWidgetPreview(
                        text = "Morning update",
                        stats = listOf(AgentWidgetStat("Tasks", "3")),
                        schedule = listOf("Standup 09:00"),
                    ),
                ),
            ),
        )

        assertEquals(
            listOf(AgentPanelLine.Text("No content yet.")),
            AgentWidgetFormat.panelLines(card("w8", "Blank")),
        )
    }

    @Test
    fun listsEveryWidgetAndCapsOnlyPathologicalPayloads() {
        val widgets = (1..6).map { card("w$it", "Widget $it") }
        assertEquals(widgets, AgentWidgetFormat.rowsToShow(widgets))

        val huge = (1..AgentWidgetFormat.MAX_ROWS + 5).map { card("h$it", "Widget $it") }
        assertEquals(AgentWidgetFormat.MAX_ROWS, AgentWidgetFormat.rowsToShow(huge).size)
    }

    @Test
    fun callButtonTargetsChiefOfStaffThenFallsBack() {
        val pa = AgentWidgetCallAgent("P.A", "dm-pa")
        assertEquals(pa, AgentWidgetFormat.callAgent(pa))
        assertEquals("Call P.A", AgentWidgetFormat.callButtonLabel(pa))

        assertEquals("Open app", AgentWidgetFormat.callButtonLabel(null))
        assertEquals("Open app", AgentWidgetFormat.callButtonLabel(AgentWidgetCallAgent("", "")))
        assertNull(AgentWidgetFormat.callAgent(null))
        assertEquals("Call Forge", AgentWidgetFormat.callButtonLabel(AgentWidgetCallAgent("Forge", "")))
    }
}
