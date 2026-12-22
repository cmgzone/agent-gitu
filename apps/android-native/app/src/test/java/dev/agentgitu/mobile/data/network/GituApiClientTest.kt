package dev.agentgitu.mobile.data.network

import dev.agentgitu.mobile.data.model.ComputersStreamPayload
import dev.agentgitu.mobile.data.model.CoworkHubSnapshot
import dev.agentgitu.mobile.data.model.InboxStreamEvent
import dev.agentgitu.mobile.data.model.PendingAttachment
import dev.agentgitu.mobile.data.model.PersonalVaultFields
import dev.agentgitu.mobile.data.model.RunEvent
import dev.agentgitu.mobile.data.model.TeamConversation
import dev.agentgitu.mobile.data.model.TeamStreamFrame
import dev.agentgitu.mobile.data.model.TeamThread
import dev.agentgitu.mobile.data.model.TeamView
import dev.agentgitu.mobile.data.model.Teammate
import dev.agentgitu.mobile.data.model.VoiceCallTranscriptLine
import dev.agentgitu.mobile.ui.viewmodel.GituAppViewModel
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.ByteArrayInputStream

class GituApiClientTest {

    private lateinit var server: MockWebServer

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun connectsCapturesSessionCookieAndSendsBearerKey() = runTest {
        val cookieToken = "a".repeat(64)
        server.enqueue(
            MockResponse().setBody("""{"required":true,"configured":true,"requiresEmail":true,"authenticated":false}"""),
        )
        server.enqueue(
            MockResponse()
                .addHeader("Set-Cookie", "gitu_session=$cookieToken; Path=/; HttpOnly")
                .setBody("""{"ok":true}"""),
        )
        server.enqueue(
            MockResponse().setBody("""{"app":"Agent Gitu","mobileProtocol":1,"version":"0.4.15"}"""),
        )

        val baseUrl = server.url("/").toString().trimEnd('/')
        val client = GituApiClient(baseUrl, accessKey = "secret-access-key-1234")
        val status = client.connect(email = "owner@example.com", password = "my-strong-passphrase")

        assertEquals("Agent Gitu", status.app)
        assertEquals(1, status.mobileProtocol)
        assertEquals("gitu_session=$cookieToken", client.currentSessionCookie)

        val statusReq = server.takeRequest()
        assertEquals("/api/auth/status", statusReq.path)
        assertEquals("Bearer secret-access-key-1234", statusReq.getHeader("Authorization"))

        val loginReq = server.takeRequest()
        assertEquals("/api/auth/login", loginReq.path)

        val mobileReq = server.takeRequest()
        assertEquals("/api/mobile/status", mobileReq.path)
        assertEquals("gitu_session=$cookieToken", mobileReq.getHeader("Cookie"))
    }

    @Test
    fun mergesEventsAndExtractsReasoning() {
        val prev = listOf(
            RunEvent(i = 1, t = "2026-11-25T09:00:00Z", text = "Started"),
            RunEvent(
                i = 2,
                t = "2026-11-25T09:00:01Z",
                text = "",
                typed = buildJsonObject {
                    put("type", "reasoning")
                    put("text", "Checking tests")
                },
            ),
        )
        val incoming = listOf(
            RunEvent(i = 2, t = "2026-11-25T09:00:01Z", text = "", typed = prev[1].typed),
            RunEvent(
                i = 3,
                t = "2026-11-25T09:00:02Z",
                text = "Done",
                typed = buildJsonObject {
                    put("type", "thought_summary")
                    put("text", "All passing")
                },
            ),
        )
        val merged = GituAppViewModel.mergeRunEvents(prev, incoming)
        assertEquals(listOf(1, 2, 3), merged.map { it.i })

        val reasoning = GituAppViewModel.extractReasoningText(merged)
        assertTrue(reasoning.contains("Checking tests"))
        assertTrue(reasoning.contains("All passing"))
    }

    @Test
    fun streamTeamChatAndMergeFramesHandlesProgressAndIncrementalDeltas() = runTest {
        val sse = buildString {
            append(": heartbeat\n\n")
            append("data: ")
            append("""{"messages":[{"id":"m1","seq":1,"role":"user","text":"Hi","ts":"2026-12-22T10:00:00Z"}],"messageChangeSeq":1,"busy":true,"working":"a1"}""")
            append("\n\n")
            append("data: ")
            append("""{"progressOnly":true,"busy":true,"working":"a1","progresses":[{"agentId":"a1","agentName":"Nova","text":"Drafting reply…","phase":"responding"}]}""")
            append("\n\n")
            append("data: ")
            append("""{"messages":[{"id":"m2","seq":2,"role":"agent","agentId":"a1","text":"Hello!","ts":"2026-12-22T10:00:02Z"}],"messageUpdates":[{"id":"m1","seq":1,"role":"user","text":"Hi there","revision":1,"ts":"2026-12-22T10:00:00Z"}],"removedMessageIds":[],"messageChangeSeq":2,"busy":false}""")
            append("\n\n")
        }
        server.enqueue(MockResponse().setResponseCode(200).addHeader("Content-Type", "text/event-stream").setBody(sse))
        val client = GituApiClient(server.url("").toString().trimEnd('/'))
        val frames = mutableListOf<TeamStreamFrame>()
        client.streamTeamChat("conv-1", threadId = "main", after = 0, sinceChange = 0).collect { frames.add(it) }
        assertEquals(3, frames.size)
        val req = server.takeRequest()
        assertEquals("/api/cowork/conversations/conv-1/stream?after=0&change=0&compact=1", req.path)

        var view: TeamView? = null
        frames.forEach { view = GituAppViewModel.mergeTeamStreamFrame(view, it) }
        val finalView = view!!
        assertEquals(listOf("m1", "m2"), finalView.messages.map { it.id })
        assertEquals("Hi there", finalView.messages[0].text)
        assertEquals("Hello!", finalView.messages[1].text)
        assertEquals(false, finalView.busy)
    }

    @Test
    fun streamCoworkHubComputersAndInboxParseLiveEvents() = runTest {
        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .addHeader("Content-Type", "text/event-stream")
                .setBody("data: {\"agents\":[{\"id\":\"a1\",\"name\":\"Nova\"}],\"busyAgentIds\":[\"a1\"],\"conversations\":[{\"id\":\"c1\",\"title\":\"Nova\"}]}\n\n"),
        )
        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .addHeader("Content-Type", "text/event-stream")
                .setBody("data: {\"computers\":[{\"agentId\":\"a1\",\"state\":\"running\"}]}\n\n"),
        )
        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .addHeader("Content-Type", "text/event-stream")
                .setBody("event: ready\ndata: {\"role\":\"owner\"}\n\nevent: inbox\ndata: {\"roomId\":\"room-9\",\"ts\":12345}\n\n"),
        )
        val client = GituApiClient(server.url("").toString().trimEnd('/'))

        val hubEvents = mutableListOf<CoworkHubSnapshot>()
        client.streamCoworkHub().collect { hubEvents.add(it) }
        assertEquals(1, hubEvents.size)
        assertEquals(listOf("a1"), hubEvents.first().busyAgentIds)
        assertEquals(listOf("c1"), hubEvents.first().conversations.map { it.id })

        val compEvents = mutableListOf<ComputersStreamPayload>()
        client.streamAgentComputers().collect { compEvents.add(it) }
        assertEquals(1, compEvents.size)
        assertEquals("running", compEvents.first().computers.first().state)

        val inboxEvents = mutableListOf<InboxStreamEvent>()
        client.streamInbox().collect { inboxEvents.add(it) }
        assertEquals(2, inboxEvents.size)
        assertEquals("ready", inboxEvents[0].event)
        assertEquals("inbox", inboxEvents[1].event)
        assertEquals("room-9", inboxEvents[1].roomId)
    }

    @Test
    fun sendRunMessagePostsToExistingRunEndpointWithOptions() = runTest {
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))
        val client = GituApiClient(server.url("").toString().trimEnd('/'))
        client.sendRunMessage(
            runId = "run-abc-123",
            text = "Now add dark mode",
            mode = "agent",
            provider = "openai",
            model = "gpt-5",
            useSelectedModel = true,
            effort = "medium",
        )
        val recorded = server.takeRequest()
        assertEquals("POST", recorded.method)
        assertEquals("/api/runs/run-abc-123/message", recorded.path)
        val body = recorded.body.readUtf8()
        assertTrue(body.contains("\"text\":\"Now add dark mode\""))
        assertTrue(body.contains("\"mode\":\"agent\""))
        assertTrue(body.contains("\"provider\":\"openai\""))
        assertTrue(body.contains("\"model\":\"gpt-5\""))
        assertTrue(body.contains("\"useSelectedModel\":true"))
        assertTrue(body.contains("\"effort\":\"medium\""))
        assertTrue(body.contains("\"review\":false"))
    }

    @Test
    fun sendTeamMessageOmitsThreadIdForMainConversation() = runTest {
        server.enqueue(MockResponse().setResponseCode(202).setBody("""{"ok":true,"queued":false}"""))
        val client = GituApiClient(server.url("").toString().trimEnd('/'))
        client.sendTeamMessage("conv_1", "msg_1", "Hello team", threadId = "main")
        val recorded = server.takeRequest()
        val body = recorded.body.readUtf8()
        assertTrue("Main chat message must not send threadId=main", !body.contains("threadId"))
    }

    @Test
    fun sendTeamMessageForwardsDeliveryChoiceOnlyWhenValid() = runTest {
        server.enqueue(MockResponse().setResponseCode(202).setBody("""{"ok":true,"steered":true}"""))
        server.enqueue(MockResponse().setResponseCode(202).setBody("""{"ok":true,"queued":true}"""))
        val client = GituApiClient(server.url("").toString().trimEnd('/'))
        client.sendTeamMessage("conv_1", "msg_1", "Steer this", delivery = "steer")
        val steered = server.takeRequest().body.readUtf8()
        assertTrue(steered.contains("\"delivery\":\"steer\""))
        client.sendTeamMessage("conv_1", "msg_2", "Just chatting", delivery = "bogus")
        val plain = server.takeRequest().body.readUtf8()
        assertFalse(plain.contains("delivery"))
    }

    @Test
    fun sendTeamMessageMarksVoiceDispatchesOnlyForVoice() = runTest {
        server.enqueue(MockResponse().setResponseCode(202).setBody("""{"ok":true}"""))
        server.enqueue(MockResponse().setResponseCode(202).setBody("""{"ok":true}"""))
        val client = GituApiClient(server.url("").toString().trimEnd('/'))
        client.sendTeamMessage("conv_1", "voice_turn", "Check backups", via = "voice")
        val voiceBody = server.takeRequest().body.readUtf8()
        assertTrue(voiceBody.contains("\"via\":\"voice\""))
        client.sendTeamMessage("conv_1", "text_turn", "Hello", via = "web")
        val textBody = server.takeRequest().body.readUtf8()
        assertFalse(textBody.contains("\"via\""))
    }

    @Test
    fun teamChatParsesPhoneCallCardAndVoiceProvenance() = runTest {
        server.enqueue(
            MockResponse().setBody(
                """{"messages":[{"id":"m1","seq":1,"role":"system","agentName":"Gitu","text":"Phone call · 1:05","voiceCall":{"durationSec":65,"transcript":[{"role":"user","text":"Hi"},{"role":"agent","text":"Done"}]}},{"id":"m2","seq":2,"role":"user","text":"hidden request","via":"voice"}],"busy":false}""",
            ),
        )
        val client = GituApiClient(server.url("").toString().trimEnd('/'))
        val view = client.teamChat("conv_1")
        val card = view.messages.first().voiceCall
        assertEquals(65, card?.durationSec ?: -1)
        assertEquals("user", card?.transcript?.first()?.role)
        assertEquals("Done", card?.transcript?.last()?.text)
        assertTrue(view.messages.last().isVoiceOnly)
        assertFalse(view.messages.first().isVoiceOnly)
    }

    @Test
    fun recordVoiceCallCardPostsPhoneCallTranscript() = runTest {
        server.enqueue(
            MockResponse().setResponseCode(201).setBody("""{"ok":true,"message":{"id":"voicecall_1"}}"""),
        )
        val client = GituApiClient(server.url("").toString().trimEnd('/'))
        client.recordVoiceCallCard(
            conversationId = "conv_1",
            messageId = "voicecall_1",
            durationSec = 65,
            transcript = listOf(
                VoiceCallTranscriptLine(role = "user", text = "Check backups"),
                VoiceCallTranscriptLine(role = "agent", text = "All clean."),
            ),
            agentId = "agent_1",
            agentName = "Gitu",
        )
        val req = server.takeRequest()
        assertEquals("POST", req.method)
        assertEquals("/api/cowork/conversations/conv_1/voice-calls", req.path)
        val body = req.body.readUtf8()
        assertTrue(body.contains("\"id\":\"voicecall_1\""))
        assertTrue(body.contains("\"durationSec\":65"))
        assertTrue(body.contains("\"agentId\":\"agent_1\""))
        assertTrue(body.contains("\"role\":\"user\""))
        assertTrue(body.contains("\"text\":\"All clean.\""))
        assertFalse(body.contains("\"threadId\":\"main\""))
    }

    @Test
    fun voiceCallLifecycleEndpointsMatchServerProtocol() = runTest {
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """{"configured":true,"mode":"pikpam","url":"wss://demo.livekit.cloud","agentName":"gitu-voice","pikpamConnected":true,"worker":{"phase":"ready","message":"Pikpam Managed Voice is ready."}}""",
            ),
        )
        server.enqueue(
            MockResponse().setResponseCode(201).setBody(
                """{"callId":"call_123","mode":"pikpam","url":"wss://demo.livekit.cloud","token":"jwt_token","name":"Chief"}""",
            ),
        )
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """{"text":"I checked the logs and everything looks healthy.","runId":"run_42"}""",
            ),
        )
        server.enqueue(
            MockResponse().setResponseCode(200).setBody("""{"ok":true}"""),
        )

        val client = GituApiClient(server.url("").toString().trimEnd('/'))
        client.setPikpamToken("pikpam-jwt-123")
        val cfg = client.voiceConfig()
        assertTrue(cfg.configured)
        assertEquals("pikpam", cfg.mode)
        assertEquals("gitu-voice", cfg.agentName)

        val started = client.startVoiceCall(
            kind = "cowork",
            conversationId = "conv_9",
            threadId = "main",
            agentId = "agent_chief",
        )
        assertEquals("call_123", started.callId)
        assertEquals("pikpam", started.mode)
        assertEquals("jwt_token", started.token)

        val rawReply = client.voiceCallReplyRaw("call_123", "turn_1", "How are the logs?")
        assertTrue(rawReply.contains("everything looks healthy"))

        client.endVoiceCall("call_123")

        val cfgReq = server.takeRequest()
        assertEquals("/api/voice/config", cfgReq.path)
        assertEquals("pikpam-jwt-123", cfgReq.getHeader("X-Pikpam-Token"))

        val startReq = server.takeRequest()
        assertEquals("/api/voice/calls", startReq.path)
        assertEquals("pikpam-jwt-123", startReq.getHeader("X-Pikpam-Token"))
        val startBody = startReq.body.readUtf8()
        assertTrue(startBody.contains("conv_9"))
        assertTrue(startBody.contains("\"kind\":\"cowork\""))
        assertTrue("Voice call must omit threadId=main", !startBody.contains("threadId"))

        val replyReq = server.takeRequest()
        assertEquals("/api/voice/calls/call_123/reply", replyReq.path)
        assertTrue(replyReq.body.readUtf8().contains("How are the logs?"))

        val endReq = server.takeRequest()
        assertEquals("DELETE", endReq.method)
        assertEquals("/api/voice/calls/call_123", endReq.path)
    }

    @Test
    fun inboxWorkspaceWhisperWatchAndDelegationEndpointsMatchServer() = runTest {
        server.enqueue(
            MockResponse().setBody(
                """{"notesVisibility":"owner_only","projectPath":"/work/acme","notes":[{"id":"n1","roomId":"r1","kind":"summary","title":"Kickoff","content":"Ship Friday","createdByType":"agent","createdByName":"Nova"}],"tasks":[{"id":"t1","roomId":"r1","title":"Build checkout","kind":"coding","status":"pending_approval","requestedByType":"member","requestedByName":"Sarah"}]}""",
            ),
        )
        server.enqueue(MockResponse().setResponseCode(201).setBody("""{"message":{"id":"m1"}}"""))
        server.enqueue(MockResponse().setBody("""{"room":{"id":"r1","agentTriggerMode":"watch"}}"""))
        server.enqueue(
            MockResponse().setResponseCode(201).setBody(
                """{"note":{"id":"n2","roomId":"r1","kind":"summary","title":"Meeting Summary","content":"Done"},"createdTasks":[{"id":"t2","roomId":"r1","title":"Deploy","kind":"action","status":"todo"}],"tasks":[]}""",
            ),
        )
        server.enqueue(
            MockResponse().setResponseCode(202).setBody(
                """{"runId":"run_99","projectPath":"/work/acme","task":{"id":"t1","roomId":"r1","title":"Build checkout","kind":"coding","status":"in_progress","codeRunId":"run_99"}}""",
            ),
        )
        server.enqueue(MockResponse().setResponseCode(201).setBody("""{"message":{"id":"m2"}}"""))

        val client = GituApiClient(server.url("").toString().trimEnd('/'))
        val ws = client.inboxWorkspace("r1")
        assertEquals("owner_only", ws.notesVisibility)
        assertEquals(1, ws.notes.size)
        assertEquals("pending_approval", ws.tasks.first().status)

        client.sendInboxMessage("r1", "Keep floor at 8k", visibility = "owner_only")
        client.updateInboxRoom("r1", agentTriggerMode = "watch", notesVisibility = "shared_readonly")
        val sum = client.summarizeInboxMeeting("r1")
        assertEquals("Meeting Summary", sum.note?.title)
        assertEquals(1, sum.createdTasks.size)

        val codeRes = client.delegateInboxTaskCode("r1", "t1")
        assertEquals("run_99", codeRes.runId)

        client.shareInboxNote("r1", "n2", text = "Recap for Sarah", includeTasks = true)

        val r1 = server.takeRequest()
        assertEquals("/api/inbox/rooms/r1/workspace", r1.path)
        val r2 = server.takeRequest()
        assertEquals("/api/inbox/rooms/r1/messages", r2.path)
        assertTrue(r2.body.readUtf8().contains(""""visibility":"owner_only""""))
        val r3 = server.takeRequest()
        assertEquals("PATCH", r3.method)
        assertTrue(r3.body.readUtf8().contains(""""agentTriggerMode":"watch""""))
        val r4 = server.takeRequest()
        assertEquals("/api/inbox/rooms/r1/summarize", r4.path)
        val r5 = server.takeRequest()
        assertEquals("/api/inbox/rooms/r1/tasks/t1/delegate-code", r5.path)
        val r6 = server.takeRequest()
        assertEquals("/api/inbox/rooms/r1/notes/n2/share", r6.path)
    }

    @Test
    fun coworkMessageMutationsRequestDeleteAndComputerHandoffEndpointsMatchServer() = runTest {
        server.enqueue(MockResponse().setResponseCode(202).setBody("""{"ok":true,"queued":false}"""))
        server.enqueue(MockResponse().setResponseCode(202).setBody("""{"ok":true,"queued":false}"""))
        server.enqueue(MockResponse().setResponseCode(202).setBody("""{"ok":true,"queued":false}"""))
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """{"computer":{"agentId":"ag_1","name":"gitu-cowork-abc","state":"running","control":"shared","workspace":"/workspace","useHostComputer":false}}""",
            ),
        )
        server.enqueue(
            MockResponse().setResponseCode(202).setBody(
                """{"computer":{"agentId":"ag_1","name":"gitu-cowork-abc","state":"running","control":"user","handoff":{"reason":"You have control."},"workspace":"/workspace","useHostComputer":false}}""",
            ),
        )
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))

        val baseUrl = server.url("").toString().trimEnd('/')
        val client = GituApiClient(baseUrl)

        client.sendTeamMessage("conv_1", "msg_2", "Follow up", referencedMessageIds = listOf("msg_1"))
        client.editTeamMessage("conv_1", "msg_2", "Follow up edited", revision = 0)
        client.retryTeamMessage("conv_1", "msg_2", attempt = 1)
        client.deleteTeamMessage("conv_1", "msg_2")
        client.deleteTeamRequest("req_77")

        val comp = client.getAgentComputer("ag_1").computer
        assertTrue(comp.isRunning)
        assertEquals("shared", comp.control)

        val handoffComp = client.agentComputerAction("ag_1", "take-control").computer
        assertTrue(handoffComp.isUserControl)
        assertEquals("You have control.", handoffComp.handoff?.reason)

        client.agentComputerInput(
            "ag_1",
            buildJsonObject {
                put("action", "launch")
                put("app", "browser")
            },
        )

        assertEquals("$baseUrl/api/cowork/agents/ag_1/computer/view", client.agentComputerViewUrl("ag_1"))
        assertEquals("$baseUrl/api/cowork/agents/ag_1/computer/view?preview=1", client.agentComputerViewUrl("ag_1", preview = true))
        assertEquals("$baseUrl/api/server-browser/ag_1/view", client.serverBrowserViewUrl("ag_1"))
        assertEquals("$baseUrl/api/server-browser/workspace/view", client.serverBrowserViewUrl("workspace"))

        val sendReq = server.takeRequest()
        assertEquals("POST", sendReq.method)
        assertTrue(sendReq.body.readUtf8().contains(""""referencedMessageIds":["msg_1"]"""))

        val editReq = server.takeRequest()
        assertEquals("PATCH", editReq.method)
        assertEquals("/api/cowork/conversations/conv_1/messages/msg_2", editReq.path)
        val editBody = editReq.body.readUtf8()
        assertTrue(editBody.contains("Follow up edited"))
        assertTrue(editBody.contains(""""revision":0"""))

        val retryReq = server.takeRequest()
        assertEquals("POST", retryReq.method)
        assertEquals("/api/cowork/conversations/conv_1/messages/msg_2/retry", retryReq.path)
        assertTrue(retryReq.body.readUtf8().contains(""""attempt":1"""))

        val delMsgReq = server.takeRequest()
        assertEquals("DELETE", delMsgReq.method)
        assertEquals("/api/cowork/conversations/conv_1/messages/msg_2", delMsgReq.path)

        val delCardReq = server.takeRequest()
        assertEquals("DELETE", delCardReq.method)
        assertEquals("/api/cowork/requests/req_77", delCardReq.path)

        val getCompReq = server.takeRequest()
        assertEquals("GET", getCompReq.method)
        assertEquals("/api/cowork/agents/ag_1/computer", getCompReq.path)

        val handoffReq = server.takeRequest()
        assertEquals("POST", handoffReq.method)
        assertEquals("/api/cowork/agents/ag_1/computer", handoffReq.path)
        assertTrue(handoffReq.body.readUtf8().contains(""""action":"take-control""""))

        val launchReq = server.takeRequest()
        assertEquals("POST", launchReq.method)
        assertTrue(launchReq.body.readUtf8().contains(""""app":"browser""""))
    }

    @Test
    fun uploadCoworkAttachmentStreamsChunksAndCompletes() = runTest {
        val bytes = "hello upload".toByteArray()
        server.enqueue(
            MockResponse().setResponseCode(201).setBody(
                """{"file":{"id":"file-123","name":"photo.jpg","mime":"image/jpeg","size":12,"offset":0,"state":"uploading"},"chunkBytes":4}""",
            ),
        )
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """{"file":{"id":"file-123","state":"uploading","offset":12}}""",
            ),
        )
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """{"file":{"id":"file-123","state":"ready"}}""",
            ),
        )

        val client = GituApiClient(server.url("").toString().trimEnd('/'))
        val progress = mutableListOf<Float>()
        val uploadId = client.uploadCoworkAttachment(
            conversationId = "conv_1",
            name = "photo.jpg",
            mime = "image/jpeg",
            sizeBytes = bytes.size.toLong(),
            openStream = { ByteArrayInputStream(bytes) },
            onProgress = { progress.add(it) },
        )

        assertEquals("file-123", uploadId)
        assertEquals(1f, progress.last(), 0.0001f)

        val createReq = server.takeRequest()
        assertEquals("POST", createReq.method)
        assertEquals("/api/files/uploads", createReq.path)
        val createBody = createReq.body.readUtf8()
        assertTrue(createBody.contains(""""scope":"cowork:conv_1""""))
        assertTrue(createBody.contains(""""name":"photo.jpg""""))
        assertTrue(createBody.contains(""""size":12"""))

        val chunkReq = server.takeRequest()
        assertEquals("PATCH", chunkReq.method)
        assertEquals("/api/files/uploads/file-123?scope=cowork%3Aconv_1", chunkReq.path)
        assertEquals("0", chunkReq.getHeader("Upload-Offset"))
        assertArrayEquals(bytes, chunkReq.body.readByteArray())

        val completeReq = server.takeRequest()
        assertEquals("POST", completeReq.method)
        assertEquals("/api/files/uploads/file-123/complete?scope=cowork%3Aconv_1", completeReq.path)
    }

    @Test
    fun sendTeamMessageUsesArtifactIdForUploadedAttachments() = runTest {
        server.enqueue(MockResponse().setResponseCode(202).setBody("""{"ok":true,"queued":false}"""))
        val client = GituApiClient(server.url("").toString().trimEnd('/'))
        client.sendTeamMessage(
            conversationId = "conv_1",
            messageId = "msg_upload",
            text = "Photo attached",
            files = listOf(
                PendingAttachment(
                    name = "photo.jpg",
                    mime = "image/jpeg",
                    dataUrl = "",
                    sizeBytes = 12,
                    localId = "att-1",
                    uploadId = "file-123",
                    progress = 1f,
                ),
            ),
        )

        val body = server.takeRequest().body.readUtf8()
        assertTrue(body.contains(""""artifactId":"file-123""""))
        assertTrue(!body.contains("dataUrl"))
    }

    @Test
    fun dedupesLegacyDuplicateDirectConversations() {
        val older = TeamConversation(
            id = "cc-old",
            kind = "dm",
            title = "P.A",
            memberIds = listOf("ca-pa"),
            updatedAt = "2026-11-19T08:45:57.610Z",
        )
        val newer = TeamConversation(
            id = "cc-new",
            kind = "dm",
            title = "P.A",
            memberIds = listOf("ca-pa"),
            updatedAt = "2026-11-27T21:02:49.508Z",
        )
        val group = TeamConversation(
            id = "cc-group",
            kind = "group",
            title = "Pikpam Team",
            memberIds = listOf("ca-pa", "ca-atlas"),
            updatedAt = "2026-11-20T00:00:00.000Z",
        )
        val otherDm = TeamConversation(
            id = "cc-forge",
            kind = "dm",
            title = "Forge",
            memberIds = listOf("ca-forge"),
            updatedAt = "2026-11-20T00:00:00.000Z",
        )

        val deduped = GituAppViewModel.dedupeDirectConversations(listOf(older, newer, group, otherDm))
        assertEquals(listOf("cc-new", "cc-group", "cc-forge"), deduped.map { it.id })
    }

    @Test
    fun restoresPersistedSessionCookie() = runTest {
        server.enqueue(
            MockResponse().setBody(
                """{"required":true,"configured":true,"requiresEmail":true,"authenticated":true}""",
            ),
        )
        val client = GituApiClient(server.url("").toString().trimEnd('/'))
        client.restoreSession("gitu_session=restored-cookie", null, null)

        val status = client.verifyRestoredSession()
        assertEquals("Agent Gitu", status.app)

        val request = server.takeRequest()
        assertEquals("/api/auth/status", request.path)
        assertEquals("gitu_session=restored-cookie", request.getHeader("Cookie"))
    }

    @Test
    fun dedupeDirectConversationsPreservesDistinctNamedSessions() {
        val defaultDm = TeamConversation(
            id = "cc-default",
            kind = "dm",
            title = "P.A",
            memberIds = listOf("ca-pa"),
            updatedAt = "2026-11-27T21:02:49.508Z",
        )
        val namedSession = TeamConversation(
            id = "cc-launch",
            kind = "dm",
            title = "Launch Research",
            memberIds = listOf("ca-pa"),
            updatedAt = "2026-11-28T10:00:00.000Z",
        )

        val deduped = GituAppViewModel.dedupeDirectConversations(listOf(defaultDm, namedSession))
        assertEquals(listOf("cc-default", "cc-launch"), deduped.map { it.id })
    }

    @Test
    fun resolveNewSessionTitleHandlesExplicitFirstAndSubsequentSessions() {
        val pa = Teammate(id = "ca-pa", name = "P.A")
        val atlas = Teammate(id = "ca-atlas", name = "Atlas")
        val existingDm = TeamConversation(
            id = "cc-1",
            kind = "dm",
            title = "P.A",
            memberIds = listOf("ca-pa"),
        )

        assertEquals(
            "Sprint Kickoff",
            GituAppViewModel.resolveNewSessionTitle(
                memberIds = listOf("ca-pa"),
                rawTitle = "  Sprint Kickoff  ",
                teammates = listOf(pa, atlas),
                existingConversations = listOf(existingDm),
            ),
        )
        assertNull(
            GituAppViewModel.resolveNewSessionTitle(
                memberIds = listOf("ca-atlas"),
                rawTitle = null,
                teammates = listOf(pa, atlas),
                existingConversations = listOf(existingDm),
            ),
        )
        assertNull(
            GituAppViewModel.resolveNewSessionTitle(
                memberIds = listOf("ca-pa", "ca-atlas"),
                rawTitle = "",
                teammates = listOf(pa, atlas),
                existingConversations = listOf(existingDm),
            ),
        )
        assertEquals(
            "P.A · Session 2",
            GituAppViewModel.resolveNewSessionTitle(
                memberIds = listOf("ca-pa"),
                rawTitle = null,
                teammates = listOf(pa, atlas),
                existingConversations = listOf(existingDm),
            ),
        )
    }

    @Test
    fun uniqueConversationThreadsDeduplicatesByIdAndKeepsMainNamedThread() {
        val serverThreads = listOf(
            TeamThread(id = "main", title = "main"),
            TeamThread(id = "cth-1", title = "main"),
            TeamThread(id = "cth-2", title = "mobile-fcm"),
            TeamThread(id = "cth-2", title = "mobile-fcm duplicate"),
        )

        val unique = GituAppViewModel.uniqueConversationThreads(serverThreads)
        assertEquals(listOf("main", "cth-1", "cth-2"), unique.map { it.id })
    }

    @Test
    fun createTeamThreadPostsTitleAndOptionalTopic() = runTest {
        server.enqueue(
            MockResponse().setBody("""{"ok":true,"thread":{"id":"cth-9","title":"mobile-fcm","topic":"Push fixes"}}"""),
        )
        val client = GituApiClient(server.url("").toString().trimEnd('/'))

        val thread = client.createTeamThread("conv_1", "mobile-fcm", "Push fixes")
        assertEquals("cth-9", thread.id)
        assertEquals("mobile-fcm", thread.title)
        assertEquals("Push fixes", thread.topic)

        val req = server.takeRequest()
        assertEquals("POST", req.method)
        assertEquals("/api/cowork/conversations/conv_1/threads", req.path)
        val body = req.body.readUtf8()
        assertTrue(body.contains(""""title":"mobile-fcm""""))
        assertTrue(body.contains(""""topic":"Push fixes""""))
    }

    @Test
    fun createConversationCreatesDmAndGroup() = runTest {
        server.enqueue(
            MockResponse().setBody("""{"ok":true,"conversation":{"id":"cc-dm","kind":"dm","title":"P.A","memberIds":["ca-pa"]}}"""),
        )
        server.enqueue(
            MockResponse().setBody("""{"ok":true,"conversation":{"id":"cc-grp","kind":"group","title":"Launch Team","memberIds":["ca-pa","ca-forge"],"chiefId":"ca-pa"}}"""),
        )
        val client = GituApiClient(server.url("").toString().trimEnd('/'))

        val dm = client.createConversation(listOf("ca-pa"), "P.A", null)
        assertEquals("cc-dm", dm.id)
        assertEquals("dm", dm.kind)

        val group = client.createConversation(listOf("ca-pa", "ca-forge"), "Launch Team", "ca-pa")
        assertEquals("cc-grp", group.id)
        assertEquals("group", group.kind)

        val dmReq = server.takeRequest()
        assertEquals("/api/cowork/conversations", dmReq.path)
        assertTrue(dmReq.body.readUtf8().contains(""""kind":"dm""""))

        val grpReq = server.takeRequest()
        assertEquals("/api/cowork/conversations", grpReq.path)
        val grpBody = grpReq.body.readUtf8()
        assertTrue(grpBody.contains(""""kind":"group""""))
        assertTrue(grpBody.contains(""""chiefId":"ca-pa""""))
    }

    @Test
    fun startRunPostsGoalAndDecodesRunId() = runTest {
        server.enqueue(MockResponse().setResponseCode(202).setBody("""{"runId":"run_42"}"""))
        val client = GituApiClient(server.url("").toString().trimEnd('/'))

        val started = client.startRun(
            goal = "Fix session creation",
            projectPath = "/workspace/app",
            mode = "agent",
            provider = "openai",
            model = "gpt-5",
            effort = "high",
        )
        assertEquals("run_42", started.runId)

        val req = server.takeRequest()
        assertEquals("POST", req.method)
        assertEquals("/api/runs", req.path)
        val body = req.body.readUtf8()
        assertTrue(body.contains(""""goal":"Fix session creation""""))
        assertTrue(body.contains(""""projectPath":"/workspace/app""""))
        assertTrue(body.contains(""""review":false"""))
    }

    @Test
    fun personalVaultEndpointsMatchServer() = runTest {
        server.enqueue(
            MockResponse().setBody(
                """{"items":[{"id":"pv-1","category":"login","label":"Acme","sites":["acme.com"],"summary":"alice@acme.com · acme.com","fields":[{"field":"email","label":"Email","secret":false,"preview":"alice@acme.com","hasValue":true},{"field":"password","label":"Password","secret":true,"hasValue":true}]}],"policy":{"agentAccessEnabled":true,"enforceSiteMatch":false,"blockInsecureHttp":true}}""",
            ),
        )
        server.enqueue(
            MockResponse().setBody(
                """{"item":{"id":"pv-1","category":"login","label":"Acme","sites":["acme.com"],"fields":{"email":"alice@acme.com","password":"secret-pw"}},"meta":{"id":"pv-1","category":"login","label":"Acme"}}""",
            ),
        )
        server.enqueue(
            MockResponse().setBody(
                """{"ok":true,"item":{"id":"pv-2","category":"card","label":"Visa","sites":["shop.example.com"],"summary":"Visa · •••• 4444","cardBrand":"Visa","cardLast4":"4444","fields":[]}}""",
            ),
        )
        server.enqueue(
            MockResponse().setBody(
                """{"ok":true,"item":{"id":"pv-2","category":"card","label":"Visa Corp","sites":["shop.example.com"],"summary":"Visa · •••• 4444","cardBrand":"Visa","cardLast4":"4444","fields":[]}}""",
            ),
        )
        server.enqueue(MockResponse().setBody("""{"ok":true,"deleted":"pv-2"}"""))
        server.enqueue(
            MockResponse().setBody(
                """{"ok":true,"policy":{"agentAccessEnabled":false,"enforceSiteMatch":true,"blockInsecureHttp":true}}""",
            ),
        )

        val client = GituApiClient(server.url("").toString().trimEnd('/'))

        val listed = client.listVaultItems()
        assertEquals(1, listed.items.size)
        assertEquals("pv-1", listed.items.first().id)
        assertTrue(listed.policy.agentAccessEnabled)

        val detail = client.getVaultItem("pv-1", reveal = true)
        assertEquals("secret-pw", detail.item.fields.password)

        val created = client.createVaultItem(
            category = "card",
            label = "Visa",
            sites = listOf("shop.example.com"),
            fields = PersonalVaultFields(cardholderName = "Alice", cardNumber = "4111222233334444", cvv = "731"),
        )
        assertEquals("pv-2", created.id)
        assertEquals("4444", created.cardLast4)

        val updated = client.updateVaultItem(
            id = "pv-2",
            label = "Visa Corp",
            sites = listOf("shop.example.com"),
            fields = PersonalVaultFields(cardholderName = "Alice"),
        )
        assertEquals("Visa Corp", updated.label)

        client.deleteVaultItem("pv-2")

        val policy = client.updateVaultPolicy(agentAccessEnabled = false, enforceSiteMatch = true)
        assertEquals(false, policy.agentAccessEnabled)
        assertEquals(true, policy.enforceSiteMatch)

        val listReq = server.takeRequest()
        assertEquals("GET", listReq.method)
        assertEquals("/api/vault/items", listReq.path)

        val getReq = server.takeRequest()
        assertEquals("GET", getReq.method)
        assertEquals("/api/vault/items/pv-1?reveal=1", getReq.path)

        val postReq = server.takeRequest()
        assertEquals("POST", postReq.method)
        assertEquals("/api/vault/items", postReq.path)
        val postBody = postReq.body.readUtf8()
        assertTrue(postBody.contains(""""category":"card""""))
        assertTrue(postBody.contains(""""cardNumber":"4111222233334444""""))

        val putReq = server.takeRequest()
        assertEquals("PUT", putReq.method)
        assertEquals("/api/vault/items/pv-2", putReq.path)
        assertTrue(putReq.body.readUtf8().contains(""""label":"Visa Corp""""))

        val delReq = server.takeRequest()
        assertEquals("DELETE", delReq.method)
        assertEquals("/api/vault/items/pv-2", delReq.path)

        val polReq = server.takeRequest()
        assertEquals("POST", polReq.method)
        assertEquals("/api/vault/policy", polReq.path)
        val polBody = polReq.body.readUtf8()
        assertTrue(polBody.contains(""""agentAccessEnabled":false"""))
        assertTrue(polBody.contains(""""enforceSiteMatch":true"""))
    }

    @Test
    fun hostDesktopStatusSettingsAndControlMatchServer() = runTest {
        server.enqueue(
            MockResponse().setBody(
                """{"status":{"supported":true,"enabled":true,"autoOpenLiveBar":true,"platform":"win32","active":true,"control":"shared","yielding":false,"mouseGuard":true,"lastAction":{"agentId":"ag_1","agentName":"P.A","action":"scroll","summary":"scroll down 4"}}}""",
            ),
        )
        server.enqueue(
            MockResponse().setBody(
                """{"supported":true,"platform":"win32","active":true,"enabled":true,"autoOpenLiveBar":true,"mouseYield":true}""",
            ),
        )
        server.enqueue(
            MockResponse().setBody(
                """{"supported":true,"platform":"win32","active":false,"enabled":false,"autoOpenLiveBar":true,"mouseYield":false,"status":{"supported":true,"enabled":false,"autoOpenLiveBar":true,"platform":"win32","active":false,"control":"shared","mouseGuard":false}}""",
            ),
        )
        server.enqueue(
            MockResponse().setBody(
                """{"status":{"supported":true,"enabled":true,"autoOpenLiveBar":true,"platform":"win32","active":true,"control":"user","pausedReason":"Paused from mobile."}}""",
            ),
        )

        val base = server.url("").toString().trimEnd('/')
        val client = GituApiClient(base)

        val st = client.getHostDesktopStatus()
        assertTrue(st.status.supported)
        assertTrue(st.status.active)
        assertEquals("scroll down 4", st.status.lastAction?.summary)

        val settings = client.getHostDesktopSettings()
        assertTrue(settings.enabled)
        assertTrue(settings.mouseYield)

        val updated = client.updateHostDesktopSettings(enabled = false, mouseYield = false)
        assertFalse(updated.enabled)
        assertFalse(updated.mouseYield)

        val paused = client.controlHostDesktop(action = "pause", reason = "Paused from mobile.")
        assertEquals("user", paused.status.control)
        assertEquals("$base/api/host-desktop/view?agentId=ag_1", client.hostDesktopViewUrl("ag_1"))

        val r1 = server.takeRequest()
        assertEquals("/api/host-desktop/status", r1.path)
        val r2 = server.takeRequest()
        assertEquals("/api/host-desktop/settings", r2.path)
        val r3 = server.takeRequest()
        assertEquals("POST", r3.method)
        assertEquals("/api/host-desktop/settings", r3.path)
        val r3Body = r3.body.readUtf8()
        assertTrue(r3Body.contains(""""enabled":false"""))
        assertTrue(r3Body.contains(""""mouseYield":false"""))
        val r4 = server.takeRequest()
        assertEquals("POST", r4.method)
        assertEquals("/api/host-desktop/control", r4.path)
        assertTrue(r4.body.readUtf8().contains(""""action":"pause""""))
    }

    @Test
    fun listAgentsResponseParsesSkillObjectsAndStrings() = runTest {
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """
                {
                  "agents": [
                    {
                      "id": "ag_1",
                      "name": "Nova",
                      "tagline": "Chief",
                      "skills": ["ai-prompt-research"]
                    }
                  ],
                  "availableSkills": [
                    {"name": "ai-prompt-research", "description": "Research prompts", "scope": "global"},
                    "legacy-skill"
                  ]
                }
                """.trimIndent(),
            ),
        )
        val client = GituApiClient(server.url("").toString().trimEnd('/'))
        val resp = client.listAgentsResponse()
        assertEquals(1, resp.agents.size)
        assertEquals(listOf("ai-prompt-research", "legacy-skill"), resp.availableSkillNames)
    }

    @Test
    fun teamChatParsesSubAgentsTreeObjectAndWidgets() = runTest {
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """
                {
                  "messages": [
                    {
                      "id": "m1",
                      "conversationId": "conv_1",
                      "role": "agent",
                      "text": "Hello from P.A",
                      "ts": "2026-12-18T15:00:00Z"
                    }
                  ],
                  "subAgents": {
                    "conversationId": "conv_1",
                    "nodes": [
                      {
                        "id": "sub_1",
                        "role": "researcher",
                        "objective": "Audit",
                        "status": "running",
                        "depth": 2,
                        "spend": {"costUsd": 0.04, "turns": 2},
                        "children": []
                      }
                    ],
                    "totals": {"active": 1, "spendUsd": 0.04}
                  },
                  "widgets": [
                    {
                      "id": "w1",
                      "conversationId": "conv_1",
                      "title": "Notes",
                      "kind": "text",
                      "data": {"text": "hi"},
                      "archivedAt": null
                    }
                  ]
                }
                """.trimIndent(),
            ),
        )
        val client = GituApiClient(server.url("").toString().trimEnd('/'))
        val view = client.teamChat("conv_1", "main")
        assertEquals(1, view.messages.size)
        assertEquals("Hello from P.A", view.messages.first().text)
        assertEquals(1, view.subAgentNodes.size)
        assertEquals("sub_1", view.subAgentNodes.first().id)
        assertEquals(0.04, view.subAgentNodes.first().spend?.costUsd ?: 0.0, 0.0001)
        assertEquals(1, view.widgets.size)
        assertFalse(view.widgets.first().isArchived)
    }
}
