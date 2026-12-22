package dev.agentgitu.mobile.ui.screens

import dev.agentgitu.mobile.data.model.Run
import dev.agentgitu.mobile.data.model.RunEvent
import dev.agentgitu.mobile.data.model.RunFrame
import dev.agentgitu.mobile.data.model.RunReport
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CodingTimelineTest {

    private var i = 0

    private fun ev(text: String, typed: JsonObject? = null, at: String = "2026-01-01T00:00:01Z"): RunEvent =
        RunEvent(i = i++, t = at, text = text, typed = typed)

    private fun frame(seq: Int, typed: JsonObject, at: String = "2026-01-01T00:00:01Z"): RunFrame =
        RunFrame(seq = seq, t = at, typed = typed)

    private fun run(goal: String = "", report: RunReport? = null, status: String = "running"): Run =
        Run(runId = "r1", goal = goal, status = status, startedAt = "2026-01-01T00:00:00Z", report = report)

    @Test
    fun streamsReplyIntoOneRowThenPatchesWithFinalSay() {
        val parsed = buildCodingTimeline(
            run(),
            listOf(ev("tdelta Hello"), ev("tdelta  world"), ev("say Hello world!")),
        )
        val agents = parsed.items.filterIsInstance<CodingTimelineItem.Agent>()
        assertEquals(1, agents.size)
        assertEquals("Hello world!", agents[0].text)
        assertFalse(agents[0].streaming)
    }

    @Test
    fun thoughtAndDeltaShareOneStreamingRow() {
        val parsed = buildCodingTimeline(run(), listOf(ev("tdelta a"), ev("thought b")))
        val agents = parsed.items.filterIsInstance<CodingTimelineItem.Agent>()
        assertEquals(1, agents.size)
        assertEquals("ab", agents[0].text)
        assertTrue(agents[0].streaming)
    }

    @Test
    fun whitespaceOnlyOpeningDeltaDoesNotCreateARow() {
        val parsed = buildCodingTimeline(run(), listOf(ev("tdelta    ")))
        assertTrue(parsed.items.isEmpty())
    }

    @Test
    fun goalIsNotDuplicatedAsAUserMessage() {
        val parsed = buildCodingTimeline(
            run(goal = "Fix the bug"),
            listOf(ev("user-msg Fix the bug"), ev("say Done")),
        )
        val users = parsed.items.filterIsInstance<CodingTimelineItem.User>()
        assertEquals(1, users.size)
        assertEquals("Fix the bug", users[0].text)
        assertEquals(1, parsed.items.filterIsInstance<CodingTimelineItem.Agent>().size)
    }

    @Test
    fun laterUserMessagesBecomeTheirOwnBubbles() {
        val parsed = buildCodingTimeline(
            run(goal = "Fix the bug"),
            listOf(ev("user-msg Fix the bug"), ev("user-msg Also add tests")),
        )
        val users = parsed.items.filterIsInstance<CodingTimelineItem.User>()
        assertEquals(listOf("Fix the bug", "Also add tests"), users.map { it.text })
    }

    @Test
    fun groupsToolRowsAndAttachesOutputAndDuration() {
        val parsed = buildCodingTimeline(
            run(),
            listOf(
                ev("run      \$ npm test — checking the suite"),
                ev("ok       \$ npm test (120ms)"),
                ev("out      line one ⏎ line two"),
            ),
        )
        val group = parsed.items.filterIsInstance<CodingTimelineItem.Tools>().single()
        val row = group.rows.single()
        assertEquals(CodingToolStatus.OK, row.status)
        assertEquals(120L, row.durationMs)
        assertEquals("checking the suite", row.reason)
        assertEquals("line one\nline two", row.output)
        assertEquals("shell", row.kind)
    }

    @Test
    fun parallelCompletionsMatchTheirOwnRows() {
        val parsed = buildCodingTimeline(
            run(),
            listOf(
                ev("run      \$ sleep 1"),
                ev("run      \$ echo 2"),
                ev("ok       \$ echo 2 (5ms)"),
                ev("ok       \$ sleep 1 (9ms)"),
            ),
        )
        val rows = parsed.items.filterIsInstance<CodingTimelineItem.Tools>().single().rows
        assertEquals(listOf("\$ sleep 1", "\$ echo 2"), rows.map { it.toolKey })
        assertEquals(9L, rows[0].durationMs)
        assertEquals(5L, rows[1].durationMs)
        assertTrue(rows.all { it.status == CodingToolStatus.OK })
    }

    @Test
    fun linesAndTypedFileChangeStampTheEditRow() {
        val typed = buildJsonObject {
            put("type", "file_changed")
            put("path", "src/a.ts")
            put("linesAdded", 3)
            put("linesRemoved", 1)
            put(
                "diff",
                buildJsonArray {
                    add(buildJsonObject { put("kind", "remove"); put("text", "old"); put("oldLine", 4) })
                    add(buildJsonObject { put("kind", "add"); put("text", "new"); put("newLine", 4) })
                },
            )
        }
        val parsed = buildCodingTimeline(
            run(),
            listOf(
                ev("run      edit src/a.ts"),
                ev("lines    src/a.ts +3 -1 lines", typed),
                ev("ok       edit src/a.ts (10ms)"),
            ),
        )
        val row = parsed.items.filterIsInstance<CodingTimelineItem.Tools>().single().rows.single()
        assertEquals("src/a.ts", row.path)
        assertEquals(3, row.linesAdded)
        assertEquals(1, row.linesRemoved)
        assertEquals(listOf("remove", "add"), row.diff.map { it.kind })
    }

    @Test
    fun commandFinishedFrameAddsExitCodeAfterTheProseRow() {
        val parsed = buildCodingTimeline(
            run(),
            listOf(ev("run      \$ false"), ev("ok       \$ false (5ms)")),
            listOf(
                frame(
                    1,
                    buildJsonObject {
                        put("type", "command_finished")
                        put("command", "false")
                        put("ok", false)
                        put("exitCode", 1)
                        put("durationMs", 5)
                    },
                ),
            ),
        )
        val row = parsed.items.filterIsInstance<CodingTimelineItem.Tools>().single().rows.single()
        assertEquals(CodingToolStatus.ERROR, row.status)
        assertEquals(1, row.exitCode)
    }

    @Test
    fun policyFramesRenderOneNoticeAndCollapseRepeats() {
        val denied = buildJsonObject {
            put("type", "policy_denied")
            put("reason", "project_guard")
            put("tool", "write_file")
            put("operation", "write /etc/passwd")
            put("detail", "outside the workspace")
        }
        val parsed = buildCodingTimeline(run(), emptyList(), listOf(frame(1, denied), frame(2, denied)))
        val notices = parsed.items.filterIsInstance<CodingTimelineItem.Policy>()
        assertEquals(1, notices.size)
        assertEquals(2, notices[0].repeats)
        assertEquals("workspace boundary", notices[0].title)
        assertFalse(notices[0].blocked)
    }

    @Test
    fun narrationEvidencePlanAndStatsBecomeRows() {
        val parsed = buildCodingTimeline(
            run(),
            listOf(
                ev("evidence ev_1 PASS (shell)"),
                ev("plan 3 steps"),
                ev("problem the build broke"),
                ev("resolved fixed the import"),
                ev("telemetry calls=4 toolCalls=2 input=1500 output=90"),
            ),
        )
        val evidence = parsed.items.filterIsInstance<CodingTimelineItem.Evidence>().single()
        assertTrue(evidence.passed)
        val metas = parsed.items.filterIsInstance<CodingTimelineItem.Meta>()
        assertTrue(metas.any { it.label == "plan" && it.body.startsWith("3 steps") })
        assertTrue(metas.any { it.label == "recovery" && it.body == "the build broke" && it.tone == CodingTone.BAD })
        assertTrue(metas.any { it.label == "recovery" && it.body == "fixed the import" && it.tone == CodingTone.OK })
        assertTrue(metas.any { it.label == "Run stats" && it.body == "2 tool actions · 1.5K tokens used" })
    }

    @Test
    fun intakeBurstCollapsesToOneQuietLine() {
        val parsed = buildCodingTimeline(
            run(),
            listOf(
                ev("project  locked: demo @ /work/demo"),
                ev("ledger   created: task-1"),
                ev("effort   high · 3 passes"),
                ev("context  3 primary files"),
            ),
        )
        val intake = parsed.items.filterIsInstance<CodingTimelineItem.Intake>().single()
        assertEquals("Session started", intake.title)
        assertTrue(intake.digest.contains("demo"))
        assertTrue(intake.digest.contains("high effort"))
        assertTrue(intake.digest.contains("3 files"))
    }

    @Test
    fun reportIsSuppressedWhenItRepeatsTheLastReply() {
        val repeated = buildCodingTimeline(
            run(report = RunReport(summary = "All done", status = "complete"), status = "completed"),
            listOf(ev("say All done")),
        )
        assertTrue(repeated.items.filterIsInstance<CodingTimelineItem.Report>().isEmpty())

        val distinct = buildCodingTimeline(
            run(report = RunReport(summary = "Fixed the parser", status = "complete"), status = "completed"),
            listOf(ev("say All done")),
        )
        val report = distinct.items.filterIsInstance<CodingTimelineItem.Report>().single()
        assertEquals("Completed", report.badge)
        assertEquals("Fixed the parser", report.text)
    }

    @Test
    fun unknownInternalTagsStayHidden() {
        val parsed = buildCodingTimeline(
            null,
            listOf(
                ev("warn     reasoning-only replies"),
                ev("done     blocked: nope"),
                ev("meta     internal bookkeeping"),
                ev("file     {\"name\":\"x\"}"),
            ),
        )
        assertTrue(parsed.items.isEmpty())
    }

    @Test
    fun reasoningDeltasAccumulateForTheReasoningPill() {
        val parsed = buildCodingTimeline(
            run(),
            listOf(
                ev("activity reasoning-delta \"looking at \""),
                ev("activity reasoning-delta \"the tests\""),
                ev("activity reasoning-reset"),
                ev("activity reasoning-delta \"fresh\""),
            ),
        )
        assertEquals("fresh", parsed.reasoning)
    }

    @Test
    fun encryptedBase64ReasoningBlobsAreFilteredOut() {
        val blob = "LPdZO0ZY2N72hIG1fi05tFZcVHy3nFog/6bLX5Lcnb0jyQsGLpZHgfr2qEU+ZGAtPDoCkr+WVyMIVuSmO1o5tQNNjeXd4P7EFvTI=rt1.1.7JAyKaKIGjUes92omhPQRj0qvBQcXqwJRlkwOiL5A2S77fLPkImcJbakt+RQEl2fSLM5fAYac"
        val parsed = buildCodingTimeline(
            run(),
            listOf(ev("activity reasoning-delta \"$blob\"")),
            listOf(
                frame(
                    1,
                    buildJsonObject {
                        put("type", "reasoning")
                        put("text", blob)
                    },
                ),
            ),
        )
        assertEquals("", parsed.reasoning)
    }

    @Test
    fun mixedReasoningKeepsEnglishAndDropsEncryptedSignatures() {
        val blob = "gAAAAABn8vK2xQ9pL7mN4wR6tY1uI3oP5aS8dF0gH2jK4lZ6xC8vB0nM2qW4eR6tY8uI0oP2aS4dF6gH8jK0="
        val cleaned = sanitizeVisibleReasoning("Checking src/server/ui-home.ts and https://example.com/docs/guide\n$blob")
        assertEquals("Checking src/server/ui-home.ts and https://example.com/docs/guide", cleaned)
    }

    @Test
    fun repeatedReasoningSnapshotFramesDoNotDuplicate() {
        val parsed = buildCodingTimeline(
            run(),
            emptyList(),
            listOf(
                frame(1, buildJsonObject { put("type", "reasoning"); put("text", "Checking tests") }),
                frame(2, buildJsonObject { put("type", "reasoning"); put("text", "Checking tests and fixing layout") }),
            ),
        )
        assertEquals("Checking tests and fixing layout", parsed.reasoning)
    }

    @Test
    fun browserScreenshotsAndImageFilesRenderInlineInTimeline() {
        val parsed = buildCodingTimeline(
            run(),
            listOf(
                ev("browseshot data:image/png;base64,iVBORw0KGgo="),
                ev("""file {"id":"f1","name":"landing.png","mime":"image/png","kind":"assistant","previewUrl":"/api/runs/r1/files/f1?inline=1","downloadUrl":"/api/runs/r1/files/f1"}"""),
                ev("""file {"id":"f2","name":"notes.txt","mime":"text/plain","kind":"user","downloadUrl":"/api/runs/r1/files/f2"}"""),
            ),
        )
        val media = parsed.items.filterIsInstance<CodingTimelineItem.Media>()
        assertEquals(2, media.size)
        assertTrue(media[0].isBrowserShot)
        assertEquals("data:image/png;base64,iVBORw0KGgo=", media[0].url)
        assertEquals("Visual check", media[0].title)
        assertEquals("/api/runs/r1/files/f1?inline=1", media[1].url)
        assertEquals("landing.png", media[1].title)
    }

    @Test
    fun unfinishedToolRowsAreSweptWhenTheRunIsOver() {
        val parsed = buildCodingTimeline(
            run(status = "failed"),
            listOf(ev("run      \$ npm test")),
        )
        val row = parsed.items.filterIsInstance<CodingTimelineItem.Tools>().single().rows.single()
        assertEquals(CodingToolStatus.INTERRUPTED, row.status)
        assertFalse(parsed.hasWorkingTool)
    }

    @Test
    fun workingTextFollowsTheLatestPhase() {
        val running = buildCodingTimeline(run(), listOf(ev("run      \$ npm test")))
        assertTrue(running.workingText!!.contains("npm test"))
        assertTrue(running.hasWorkingTool)

        val finished = buildCodingTimeline(run(), listOf(ev("run      \$ npm test"), ev("ok       \$ npm test (10ms)")))
        assertFalse(finished.hasWorkingTool)
        assertEquals("Thinking…", finished.workingText)
    }
}
