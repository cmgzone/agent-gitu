package dev.agentgitu.mobile.data.network

import android.webkit.CookieManager
import dev.agentgitu.mobile.data.model.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.mapNotNull
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.io.InputStream
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.concurrent.TimeUnit

class GituApiException(
    message: String,
    val statusCode: Int = 0,
    val code: String? = null,
) : Exception(message)

class GituApiClient(
    rawBaseUrl: String,
    private var accessKey: String = "",
    private val httpClient: OkHttpClient = defaultHttpClient(),
) {
    val baseUrl: String = ServerUrlValidator.normalizeServerUrl(rawBaseUrl)

    private val cookies = java.util.concurrent.ConcurrentHashMap<String, String>()
    private val uploadHttpClient: OkHttpClient by lazy {
        httpClient.newBuilder()
            .writeTimeout(10, TimeUnit.MINUTES)
            .readTimeout(10, TimeUnit.MINUTES)
            .build()
    }
    private val sseHttpClient: OkHttpClient by lazy {
        httpClient.newBuilder()
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .build()
    }
    @Volatile
    private var pikpamToken: String = ""

    val currentPikpamToken: String
        get() = pikpamToken

    fun setPikpamToken(token: String) {
        pikpamToken = token.trim()
    }

    val currentSessionCookie: String?
        get() = cookies["gitu_session"]?.let { "gitu_session=$it" }

    val currentAccessKey: String
        get() = accessKey

    val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
        encodeDefaults = true
    }

    companion object {
        private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
        private val OCTET_STREAM = "application/octet-stream".toMediaType()

        fun defaultHttpClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(25, TimeUnit.SECONDS)
            .followRedirects(false)
            .build()

        fun encodeQuery(value: String): String =
            URLEncoder.encode(value, StandardCharsets.UTF_8.name())
    }

    fun syncCookiesToWebView(webView: android.webkit.WebView? = null) {
        try {
            val manager = CookieManager.getInstance()
            manager.setAcceptCookie(true)
            if (webView != null) {
                manager.setAcceptThirdPartyCookies(webView, true)
            }
            if (cookies.isNotEmpty()) {
                val secureSuffix = if (baseUrl.startsWith("https://", ignoreCase = true)) "; Secure" else ""
                for ((k, v) in cookies) {
                    manager.setCookie(baseUrl, "$k=$v; Path=/$secureSuffix")
                }
                manager.flush()
            }
        } catch (_: Throwable) {
            // Safe no-op in JVM unit tests where Android WebView is absent.
        }
    }

    fun clearSession() {
        cookies.clear()
        accessKey = ""
        try {
            val manager = CookieManager.getInstance()
            manager.removeAllCookies(null)
            manager.flush()
        } catch (_: Throwable) {
            // Safe no-op in JVM unit tests.
        }
    }

    /** Restores credentials saved from a previous successful connection. */
    fun restoreSession(cookieHeader: String?, accessKey: String?, pikpamToken: String?) {
        if (!accessKey.isNullOrBlank()) this.accessKey = accessKey.trim()
        if (!pikpamToken.isNullOrBlank()) this.pikpamToken = pikpamToken.trim()
        cookieHeader?.split(';')?.forEach { part ->
            val pair = part.trim()
            val separator = pair.indexOf('=')
            if (separator > 0) {
                cookies[pair.substring(0, separator).trim()] = pair.substring(separator + 1).trim()
            }
        }
    }

    /** Confirms a restored cookie/access key still opens the server. */
    suspend fun verifyRestoredSession(timeoutSeconds: Long = 8): MobileStatus {
        val raw = executeRawJson("/api/auth/status", "GET", null, readTimeoutSeconds = timeoutSeconds)
        val auth = json.decodeFromString<AuthStatus>(raw)
        if (auth.configured && !auth.authenticated) {
            throw GituApiException("Your session expired. Sign in again.", statusCode = 401)
        }
        return MobileStatus(app = "Agent Gitu", mobileProtocol = 1)
    }

    suspend fun health(): HealthStatus = requestRaw("/healthz", method = "GET")

    suspend fun connect(email: String, password: String): MobileStatus {
        val auth: AuthStatus = request("/api/auth/status")
        if (auth.required && !auth.configured) {
            throw GituApiException("Create your Agent Gitu account on the server computer first.")
        }
        if (auth.configured && !auth.authenticated) {
            if (password.isBlank()) {
                throw GituApiException("Enter your Agent Gitu account password.")
            }
            if (auth.requiresEmail && email.isBlank()) {
                throw GituApiException("Enter your registered email address.")
            }
            val payload = buildJsonObject {
                put("password", password)
                if (email.isNotBlank()) put("email", email.trim())
            }
            request<JsonElement>("/api/auth/login", method = "POST", body = payload)
        }
        return finishConnect()
    }

    /** Authenticate against any Agent Gitu server (Cloud Agent or Local) using a Pikpam JWT token. */
    suspend fun connectWithPikpamToken(pikpamToken: String, registrationToken: String? = null): MobileStatus {
        val auth = runCatching { request<AuthStatus>("/api/auth/status") }.getOrNull()
        if (auth == null || !auth.authenticated) {
            val startRes = request<JsonObject>(
                "/api/auth/pikrouter/start",
                method = "POST",
                body = buildJsonObject { put("redirectPath", "/callback") },
            )
            val state = startRes["state"]?.jsonPrimitive?.contentOrNull
                ?: throw GituApiException("Could not start Pikpam sign-in on this Agent Gitu server.")
            val loginBody = buildJsonObject {
                put("token", pikpamToken.trim())
                put("state", state)
                if (!registrationToken.isNullOrBlank()) put("registrationToken", registrationToken.trim())
            }
            request<JsonElement>("/api/auth/pikrouter", method = "POST", body = loginBody)
        }
        return finishConnect()
    }

    /** Authenticate against a Local or Self-Hosted Agent Gitu server using Pikpam email + password. */
    suspend fun connectWithPikpamCredentials(email: String, password: String): MobileStatus {
        val auth = runCatching { request<AuthStatus>("/api/auth/status") }.getOrNull()
        if (auth == null || !auth.authenticated) {
            val loginBody = buildJsonObject {
                put("mode", "login")
                put("email", email.trim())
                put("password", password)
            }
            request<JsonElement>("/api/auth/pikrouter", method = "POST", body = loginBody)
        }
        return finishConnect()
    }

    private suspend fun finishConnect(): MobileStatus {
        val status = if (accessKey.isNotBlank()) {
            runCatching { request<MobileStatus>("/api/mobile/status") }.getOrElse { err ->
                if (err is GituApiException && (err.statusCode == 404 || err.statusCode == 401)) {
                    verifyAuthenticatedSession()
                } else {
                    throw err
                }
            }
        } else {
            verifyAuthenticatedSession()
        }
        syncCookiesToWebView()
        return status
    }

    private suspend fun verifyAuthenticatedSession(): MobileStatus {
        // /api/mobile/status requires a static AGENT_GITU_ACCESS_KEY bearer token,
        // whereas all workspace APIs (/api/runs, /api/cowork/*, /api/mobile/runs/*/events,
        // /api/mobile/files, /api/mobile/push, /api/inbox/*) accept the authenticated
        // gitu_session cookie issued by Pikpam or password login.
        val auth = request<AuthStatus>("/api/auth/status")
        if (auth.configured && !auth.authenticated) {
            throw GituApiException("Sign-in did not establish an active session. Please try again.")
        }
        projectInfo()
        return MobileStatus(app = "Agent Gitu", mobileProtocol = 1)
    }

    suspend fun disconnect() {
        try {
            request<JsonElement>("/api/auth/logout", method = "POST", body = buildJsonObject {})
        } finally {
            clearSession()
        }
    }

    // --- Projects, Workspace & Files ---

    suspend fun projectInfo(): ProjectInfo = request("/api/project")

    suspend fun homeInfo(): HomeInfo = request("/api/home")

    suspend fun browseDirectory(path: String = ""): BrowseResponse =
        request("/api/browse?path=${encodeQuery(path)}")

    suspend fun listProjects(): List<Project> {
        val serverProjects = runCatching { request<ProjectsResponse>("/api/projects").projects }.getOrNull()
        if (serverProjects != null) return serverProjects
        val current = runCatching { projectInfo() }.getOrNull()
        val home = runCatching { homeInfo() }.getOrNull()
        val runs = runCatching { listRuns() }.getOrElse { emptyList() }
        val dirs = if (!home?.projectsPath.isNullOrBlank()) {
            runCatching {
                browseDirectory(home!!.projectsPath).dirs
            }.getOrElse { emptyList() }
        } else {
            emptyList()
        }

        val ordered = LinkedHashMap<String, Project>()
        if (current != null && current.repoRoot.isNotBlank()) {
            ordered[current.repoRoot] = Project(current.name.ifBlank { basename(current.repoRoot) }, current.repoRoot)
        }
        if (home != null && home.workspace.isNotBlank()) {
            ordered.putIfAbsent(home.workspace, Project("Gitu workspace", home.workspace))
        }
        for (dir in dirs) {
            if (dir.isNotBlank()) ordered.putIfAbsent(dir, Project(basename(dir), dir))
        }
        for (run in runs) {
            val path = run.projectPath ?: continue
            if (path.isNotBlank()) {
                ordered.putIfAbsent(path, Project(run.project?.ifBlank { basename(path) } ?: basename(path), path))
            }
        }
        return ordered.values.toList()
    }

    fun artifactInlineUrl(artifactId: String): String =
        "$baseUrl/api/cowork/artifacts/${encodeQuery(artifactId)}?inline=1"

    fun buildAuthHeaders(): Map<String, String> = buildMap {
        if (accessKey.isNotBlank()) {
            put("Authorization", "Bearer $accessKey")
            put("X-Gitu-Access-Key", accessKey)
        }
        val cookieHeader = cookies.entries.joinToString("; ") { (k, v) -> "$k=$v" }
        if (cookieHeader.isNotBlank()) {
            put("Cookie", cookieHeader)
        }
    }

    fun buildMediaOkHttpClient(): OkHttpClient = httpClient.newBuilder()
        .followRedirects(true)
        .addInterceptor { chain ->
            val req = chain.request()
            val reqHost = req.url.host
            val baseHost = runCatching { java.net.URI(baseUrl).host }.getOrNull()
            if (baseHost != null && reqHost.equals(baseHost, ignoreCase = true)) {
                val b = req.newBuilder()
                buildAuthHeaders().forEach { (k, v) -> b.header(k, v) }
                chain.proceed(b.build())
            } else {
                chain.proceed(req)
            }
        }
        .build()

    suspend fun createProject(name: String): Project = request(
        "/api/projects",
        method = "POST",
        body = buildJsonObject { put("name", name.trim()) },
    )

    suspend fun registerProjectFolder(path: String, name: String? = null): Project = request(
        "/api/projects",
        method = "POST",
        body = buildJsonObject {
            put("path", path.trim())
            if (!name.isNullOrBlank()) put("name", name.trim())
        },
    )

    suspend fun deleteProject(path: String, name: String? = null, deleteFiles: Boolean = false): JsonElement = request(
        "/api/projects",
        method = "DELETE",
        body = buildJsonObject {
            if (path.isNotBlank()) put("path", path.trim())
            if (!name.isNullOrBlank()) put("name", name.trim())
            put("deleteFiles", deleteFiles)
        },
    )

    suspend fun listFiles(root: String, path: String = ""): FileListing =
        request("/api/mobile/files?root=${encodeQuery(root)}&path=${encodeQuery(path)}")

    suspend fun saveFile(root: String, path: String, revision: String?, content: String): JsonElement =
        request(
            "/api/mobile/files",
            method = "PUT",
            body = buildJsonObject {
                put("root", root)
                put("path", path)
                if (revision != null) put("revision", revision)
                put("content", content)
                put("approved", true)
            },
        )

    // --- Git ---

    suspend fun gitStatus(projectPath: String): GitStatus =
        request("/api/git?path=${encodeQuery(projectPath)}")

    suspend fun gitDiff(projectPath: String, file: String? = null): GitDiffResponse {
        val q = buildString {
            append("/api/git/diff?path=").append(encodeQuery(projectPath))
            if (!file.isNullOrBlank()) append("&file=").append(encodeQuery(file))
        }
        return request(q)
    }

    suspend fun gitCommit(projectPath: String, message: String): JsonElement =
        request(
            "/api/git/commit",
            method = "POST",
            body = buildJsonObject {
                put("path", projectPath)
                put("message", message)
            },
        )

    suspend fun gitPush(projectPath: String): JsonElement =
        request(
            "/api/git/push",
            method = "POST",
            body = buildJsonObject { put("path", projectPath) },
        )

    // --- Agent Runs ---

    suspend fun listRuns(): List<Run> = request("/api/runs")

    suspend fun runEvents(runId: String, after: Int = -1, framesAfter: Int = -1): EventPage =
        request("/api/mobile/runs/${encodeQuery(runId)}/events?after=$after&framesAfter=$framesAfter")

    /**
     * Generic Server-Sent Events (SSE) stream reader shared by Coding runs,
     * Cowork chats, Cowork hub, Agent computers, and Inbox live streams.
     */
    private fun openSseStream(pathAndQuery: String): Flow<Pair<String, String>> = callbackFlow {
        val request = Request.Builder()
            .url("$baseUrl$pathAndQuery")
            .header("Origin", baseUrl)
            .header("Accept", "text/event-stream")
            .apply {
                if (accessKey.isNotBlank()) header("Authorization", "Bearer $accessKey")
                if (cookies.isNotEmpty()) {
                    header("Cookie", cookies.entries.joinToString("; ") { "${it.key}=${it.value}" })
                }
            }
            .get()
            .build()
        val call = sseHttpClient.newCall(request)
        call.enqueue(object : okhttp3.Callback {
            override fun onFailure(call: okhttp3.Call, e: IOException) {
                if (!call.isCanceled()) {
                    close(GituApiException("Could not reach the Gitu server: ${e.message ?: "network error"}"))
                }
            }

            override fun onResponse(call: okhttp3.Call, response: okhttp3.Response) {
                response.use { res ->
                    if (!res.isSuccessful) {
                        val raw = runCatching { res.body?.string().orEmpty() }.getOrDefault("")
                        val payload = runCatching { json.decodeFromString<ErrorPayload>(raw) }.getOrNull()
                        close(
                            GituApiException(
                                payload?.error?.takeIf { it.isNotBlank() } ?: "Request failed (${res.code}).",
                                statusCode = res.code,
                                code = payload?.code,
                            ),
                        )
                        return
                    }
                    val source = res.body?.source() ?: run {
                        close(GituApiException("Live stream returned no body."))
                        return
                    }
                    var eventName = "message"
                    val data = StringBuilder()
                    fun dispatch() {
                        if (data.isNotEmpty()) {
                            trySend(eventName to data.toString())
                            data.clear()
                        }
                        eventName = "message"
                    }
                    while (!call.isCanceled()) {
                        val line = try {
                            source.readUtf8Line()
                        } catch (err: IOException) {
                            if (call.isCanceled()) break
                            close(GituApiException("Live stream ended: ${err.message ?: "network error"}"))
                            return
                        } ?: break
                        if (line.startsWith(":")) continue
                        if (line.isEmpty()) {
                            dispatch()
                            continue
                        }
                        when {
                            line.startsWith("event:") -> eventName = line.removePrefix("event:").trim().ifBlank { "message" }
                            line.startsWith("data:") -> {
                                if (data.isNotEmpty()) data.append('\n')
                                data.append(line.removePrefix("data:").trimStart())
                            }
                        }
                    }
                    if (!call.isCanceled()) {
                        dispatch()
                        close()
                    }
                }
            }
        })
        awaitClose { call.cancel() }
    }

    /**
     * Live run stream (Server-Sent Events). The server pushes the same EventPage
     * shape as [runEvents] when events, frames or run state change. Reconnect
     * with the last cursors to resume without gaps.
     */
    fun streamRunEvents(runId: String, after: Int = -1, framesAfter: Int = -1): Flow<EventPage> =
        openSseStream("/api/mobile/runs/${encodeQuery(runId)}/stream?after=$after&framesAfter=$framesAfter")
            .mapNotNull { (_, payload) ->
                runCatching { json.decodeFromString<EventPage>(payload) }.getOrNull()
            }
            .flowOn(Dispatchers.IO)

    suspend fun startRun(
        goal: String,
        projectPath: String,
        mode: String = "agent",
        provider: String? = null,
        model: String? = null,
        effort: String? = null,
    ): StartRunResponse = request(
        "/api/runs",
        method = "POST",
        body = buildJsonObject {
            put("goal", goal)
            put("projectPath", projectPath)
            put("mode", mode)
            if (!provider.isNullOrBlank()) put("provider", provider)
            if (!model.isNullOrBlank()) put("model", model)
            if (!effort.isNullOrBlank()) put("effort", effort)
            put("autoApprove", false)
            // Match web/desktop default: Plan review is off unless the user turns it on.
            // Forcing it on creates default plan steps and can block a finished turn.
            put("review", false)
        },
    )

    suspend fun sendRunMessage(
        runId: String,
        text: String,
        mode: String? = null,
        provider: String? = null,
        model: String? = null,
        useSelectedModel: Boolean = false,
        effort: String? = null,
    ): JsonElement =
        request(
            "/api/runs/${encodeQuery(runId)}/message",
            method = "POST",
            body = buildJsonObject {
                put("text", text)
                if (!mode.isNullOrBlank()) put("mode", mode)
                if (!provider.isNullOrBlank()) put("provider", provider)
                if (!model.isNullOrBlank()) put("model", model)
                if (useSelectedModel) put("useSelectedModel", true)
                if (!effort.isNullOrBlank()) put("effort", effort)
                put("review", false)
            },
        )

    suspend fun stopRun(runId: String): JsonElement =
        request("/api/runs/${encodeQuery(runId)}/stop", method = "POST", body = buildJsonObject {})

    suspend fun deleteRun(runId: String): JsonElement =
        request("/api/runs/${encodeQuery(runId)}", method = "DELETE")

    suspend fun addRunFolder(runId: String, path: String): RunFoldersResponse = request(
        "/api/runs/${encodeQuery(runId)}/folders",
        method = "POST",
        body = buildJsonObject { put("path", path.trim()) },
    )

    suspend fun setRunFolderWritable(runId: String, path: String, writable: Boolean): RunFoldersResponse = request(
        "/api/runs/${encodeQuery(runId)}/folders",
        method = "PATCH",
        body = buildJsonObject {
            put("path", path.trim())
            put("writable", writable)
        },
    )

    suspend fun removeRunFolder(runId: String, path: String): RunFoldersResponse = request(
        "/api/runs/${encodeQuery(runId)}/folders",
        method = "DELETE",
        body = buildJsonObject { put("path", path.trim()) },
    )

    suspend fun resolveApproval(approvalId: String, approved: Boolean): JsonElement =
        request(
            "/api/approvals/${encodeQuery(approvalId)}",
            method = "POST",
            body = buildJsonObject { put("approved", approved) },
        )

    suspend fun resolvePlanReview(reviewId: String, approved: Boolean, note: String): JsonElement =
        request(
            "/api/plan-review/${encodeQuery(reviewId)}",
            method = "POST",
            body = buildJsonObject {
                put("approved", approved)
                put("note", note)
            },
        )

    suspend fun submitAnswer(answerId: String, answer: String): JsonElement =
        request(
            "/api/answers/${encodeQuery(answerId)}",
            method = "POST",
            body = buildJsonObject { put("answer", answer) },
        )

    suspend fun submitRunConnection(
        runId: String,
        label: String? = null,
        provider: String? = null,
        baseUrl: String? = null,
        documentationUrl: String? = null,
        validationPath: String? = null,
        capabilities: List<String> = emptyList(),
        token: String,
        existingConnectionId: String? = null,
    ): JsonElement = request(
        "/api/runs/${encodeQuery(runId)}/connection",
        method = "POST",
        body = buildJsonObject {
            if (!existingConnectionId.isNullOrBlank()) put("id", existingConnectionId)
            if (!label.isNullOrBlank()) put("label", label.trim())
            if (!provider.isNullOrBlank()) put("provider", provider.trim().lowercase())
            if (!baseUrl.isNullOrBlank()) put("baseUrl", baseUrl.trim())
            if (!documentationUrl.isNullOrBlank()) put("documentationUrl", documentationUrl.trim())
            if (!validationPath.isNullOrBlank()) put("validationPath", validationPath.trim())
            if (capabilities.isNotEmpty()) {
                put("capabilities", JsonArray(capabilities.map { JsonPrimitive(it) }))
            }
            put("token", token.trim())
        },
    )

    suspend fun runCheckpoints(runId: String): CheckpointsResponse =
        request("/api/runs/${encodeQuery(runId)}/checkpoints")

    suspend fun restoreCheckpoint(runId: String, checkpointId: String): JsonElement =
        request(
            "/api/runs/${encodeQuery(runId)}/checkpoints/${encodeQuery(checkpointId)}/restore",
            method = "POST",
            body = buildJsonObject {},
        )

    // --- Cowork / AI Teams ---

    suspend fun listAgentsResponse(): AgentsResponse = request("/api/cowork/agents")

    suspend fun listTeammates(): List<Teammate> = listAgentsResponse().agents

    suspend fun saveTeammate(
        id: String?,
        name: String,
        tagline: String,
        systemPrompt: String,
        color: String,
        shape: String? = null,
        allowShell: Boolean,
        allowWrites: Boolean,
        chiefOfStaff: Boolean,
        provider: String? = null,
        model: String? = null,
        effort: String? = null,
        updateModel: Boolean = false,
        description: String? = null,
        allowConfig: Boolean? = null,
        useHostComputer: Boolean? = null,
        allowComputerSwitch: Boolean? = null,
        delegateOnly: Boolean? = null,
        cloudConnectionId: String? = null,
        skills: List<String>? = null,
        personality: TeammatePersonality? = null,
        roles: List<TeammateRole>? = null,
        primaryRoleId: String? = null,
    ): Teammate = request<SaveTeammateResponse>(
        "/api/cowork/agents",
        method = "POST",
        body = buildJsonObject {
            if (!id.isNullOrBlank()) put("id", id)
            put("name", name)
            put("tagline", tagline)
            if (description != null) put("description", description)
            put("systemPrompt", systemPrompt)
            put(
                "avatar",
                buildJsonObject {
                    put("color", color)
                    if (!shape.isNullOrBlank()) put("shape", shape)
                },
            )
            put("allowShell", allowShell)
            put("allowWrites", allowWrites)
            if (allowConfig != null) put("allowConfig", allowConfig)
            if (useHostComputer != null) put("useHostComputer", useHostComputer)
            if (allowComputerSwitch != null) put("allowComputerSwitch", allowComputerSwitch)
            if (delegateOnly != null) put("delegateOnly", delegateOnly)
            if (cloudConnectionId != null) put("cloudConnectionId", cloudConnectionId)
            put("chiefOfStaff", chiefOfStaff)
            if (skills != null) put("skills", JsonArray(skills.map { JsonPrimitive(it) }))
            if (personality != null) {
                put(
                    "personality",
                    buildJsonObject {
                        put("tone", personality.tone)
                        put("proactivity", personality.proactivity)
                        put("communicationStyle", personality.communicationStyle)
                        put("habits", personality.habits)
                    },
                )
            }
            if (roles != null) {
                put(
                    "roles",
                    JsonArray(
                        roles.map { r ->
                            buildJsonObject {
                                if (r.id.isNotBlank()) put("id", r.id)
                                put("name", r.name)
                                put("title", r.title)
                                put("instructions", r.instructions)
                                put("description", r.description)
                            }
                        },
                    ),
                )
            }
            if (primaryRoleId != null) put("primaryRoleId", primaryRoleId)
            if (updateModel) {
                if (provider.isNullOrBlank()) put("provider", JsonNull) else put("provider", provider)
                if (model.isNullOrBlank()) put("model", JsonNull) else put("model", model)
            } else {
                if (!provider.isNullOrBlank()) put("provider", provider)
                if (!model.isNullOrBlank()) put("model", model)
            }
            if (!effort.isNullOrBlank()) put("effort", effort)
        },
    ).agent

    suspend fun deleteAllTeammates(): JsonElement = request(
        "/api/cowork/agents",
        method = "DELETE",
        body = buildJsonObject {},
    )

    suspend fun listCloudServers(): List<CloudServerItem> =
        runCatching { request<CloudServersResponse>("/api/cowork/cloud-servers").servers }.getOrElse { emptyList() }

    suspend fun refinePrompt(text: String, kind: String = "chat"): String = request<RefinePromptResponse>(
        "/api/cowork/refine",
        method = "POST",
        body = buildJsonObject {
            put("text", text)
            put("kind", kind)
        },
    ).text

    // --- Spaces ---

    suspend fun listSpaces(): SpacesResponse = request("/api/spaces")

    suspend fun createSpace(name: String, copyAgentIds: List<String> = emptyList()): SpacesResponse = request(
        "/api/spaces",
        method = "POST",
        body = buildJsonObject {
            put("name", name.trim())
            if (copyAgentIds.isNotEmpty()) put("copyAgentIds", JsonArray(copyAgentIds.map { JsonPrimitive(it) }))
        },
    )

    suspend fun activateSpace(id: String): SpacesResponse = request(
        "/api/spaces/activate",
        method = "POST",
        body = buildJsonObject { put("id", id) },
    )

    suspend fun renameSpace(id: String, name: String): SpacesResponse = request(
        "/api/spaces/rename",
        method = "POST",
        body = buildJsonObject {
            put("id", id)
            put("name", name.trim())
        },
    )

    suspend fun deleteSpace(id: String): SpacesResponse = request(
        "/api/spaces",
        method = "DELETE",
        body = buildJsonObject { put("id", id) },
    )

    // --- Agent Memory ---

    suspend fun listAgentMemory(agentId: String, query: String = ""): AgentMemoryListResponse =
        request("/api/cowork/agents/${encodeQuery(agentId)}/memory?q=${encodeQuery(query)}")

    suspend fun getAgentMemoryDetail(agentId: String, memoryId: String): AgentMemoryDetailResponse =
        request("/api/cowork/agents/${encodeQuery(agentId)}/memory/${encodeQuery(memoryId)}")

    suspend fun updateAgentMemory(agentId: String, memoryId: String, claim: String, expectedUpdatedAt: String? = null): JsonElement = request(
        "/api/cowork/agents/${encodeQuery(agentId)}/memory/${encodeQuery(memoryId)}",
        method = "PATCH",
        body = buildJsonObject {
            put("claim", claim)
            if (!expectedUpdatedAt.isNullOrBlank()) put("expectedUpdatedAt", expectedUpdatedAt)
        },
    )

    suspend fun deleteAgentMemory(agentId: String, memoryId: String): JsonElement = request(
        "/api/cowork/agents/${encodeQuery(agentId)}/memory/${encodeQuery(memoryId)}",
        method = "DELETE",
    )

    suspend fun clearAgentMemory(agentId: String): JsonElement = request(
        "/api/cowork/agents/${encodeQuery(agentId)}/memory",
        method = "DELETE",
    )

    // --- Cowork Conversations, Missions, Widgets, Search ---

    suspend fun deleteConversation(conversationId: String): JsonElement =
        request("/api/cowork/conversations/${encodeQuery(conversationId)}", method = "DELETE")

    suspend fun deleteTeamThread(conversationId: String, threadId: String): JsonElement =
        request("/api/cowork/conversations/${encodeQuery(conversationId)}/threads/${encodeQuery(threadId)}", method = "DELETE")

    suspend fun searchCowork(query: String, limit: Int = 15): CoworkSearchResponse =
        request("/api/cowork/search?q=${encodeQuery(query)}&limit=$limit")

    suspend fun createMission(
        conversationId: String,
        goal: String,
        agentId: String? = null,
        criteria: List<String> = emptyList(),
        maxTurns: Int = 12,
        budgetUsd: Double? = null,
    ): JsonElement = request(
        "/api/cowork/conversations/${encodeQuery(conversationId)}/missions",
        method = "POST",
        body = buildJsonObject {
            put("goal", goal.trim())
            put("criteria", buildJsonArray { criteria.forEach { add(it) } })
            if (!agentId.isNullOrBlank()) put("agentId", agentId)
            put("maxTurns", maxTurns.coerceAtLeast(1))
            if (budgetUsd != null && budgetUsd > 0) put("budgetUsd", budgetUsd)
        },
    )

    suspend fun pauseMission(missionId: String): JsonElement = request(
        "/api/cowork/missions/${encodeQuery(missionId)}/pause",
        method = "POST",
        body = buildJsonObject {},
    )

    suspend fun resumeMission(missionId: String, guidance: String? = null): JsonElement = request(
        "/api/cowork/missions/${encodeQuery(missionId)}/resume",
        method = "POST",
        body = buildJsonObject {
            if (!guidance.isNullOrBlank()) put("guidance", guidance.trim())
        },
    )

    suspend fun raiseMissionBudget(missionId: String, budgetUsd: Double): JsonElement = request(
        "/api/cowork/missions/${encodeQuery(missionId)}/budget",
        method = "POST",
        body = buildJsonObject { put("budgetUsd", budgetUsd) },
    )

    suspend fun cancelMission(missionId: String): JsonElement =
        request("/api/cowork/missions/${encodeQuery(missionId)}", method = "DELETE")

    suspend fun createWidget(conversationId: String, title: String, kind: String, data: JsonObject): JsonElement = request(
        "/api/cowork/conversations/${encodeQuery(conversationId)}/widgets",
        method = "POST",
        body = buildJsonObject {
            put("title", title)
            put("kind", kind)
            put("data", data)
        },
    )

    suspend fun toggleWidgetChecklistItem(widgetId: String, index: Int, done: Boolean): JsonElement = request(
        "/api/cowork/widgets/${encodeQuery(widgetId)}",
        method = "PATCH",
        body = buildJsonObject {
            put("op", "toggle")
            put("index", index)
            put("done", done)
        },
    )

    /** The sandboxed HTML document for an interactive widget app. */
    suspend fun widgetAppHtml(widgetId: String): String =
        executeRawJson("/api/cowork/widgets/${encodeQuery(widgetId)}/app", "GET", body = null)

    /** Runtime bridge used by widget apps: state, saveState and named data sources. */
    suspend fun widgetRuntime(
        widgetId: String,
        op: String,
        state: JsonElement? = null,
        name: String? = null,
        params: JsonObject? = null,
    ): JsonObject = request(
        "/api/cowork/widgets/${encodeQuery(widgetId)}/runtime",
        method = "POST",
        body = buildJsonObject {
            put("op", op)
            if (state != null) put("state", state)
            if (name != null) put("name", name)
            if (params != null) put("params", params)
        },
    )

    suspend fun deleteWidget(widgetId: String): JsonElement =
        request("/api/cowork/widgets/${encodeQuery(widgetId)}", method = "DELETE")

    suspend fun listConversations(): List<TeamConversation> =
        request<ConversationsResponse>("/api/cowork/conversations").conversations

    suspend fun createConversation(
        memberIds: List<String>,
        title: String? = null,
        chiefId: String? = null,
    ): TeamConversation = request<CreateConversationResponse>(
        "/api/cowork/conversations",
        method = "POST",
        body = buildJsonObject {
            put("kind", if (memberIds.size > 1) "group" else "dm")
            put("memberIds", JsonArray(memberIds.map { JsonPrimitive(it) }))
            if (!title.isNullOrBlank()) put("title", title)
            if (!chiefId.isNullOrBlank()) put("chiefId", chiefId)
        },
    ).conversation

    suspend fun deleteTeammate(agentId: String): JsonElement = request(
        "/api/cowork/agents/${encodeQuery(agentId)}",
        method = "DELETE",
    )

    suspend fun uploadAgentAvatar(agentId: String, dataUrl: String): UploadAvatarResponse = request(
        "/api/cowork/agents/${encodeQuery(agentId)}/avatar",
        method = "POST",
        body = buildJsonObject {
            put("dataUrl", dataUrl)
        },
    )

    suspend fun deleteAgentAvatar(agentId: String): UploadAvatarResponse = request(
        "/api/cowork/agents/${encodeQuery(agentId)}/avatar",
        method = "DELETE",
    )

    suspend fun teamChat(conversationId: String, threadId: String = "main"): TeamView {
        val threadParam = if (threadId.isBlank() || threadId == "main") "" else "&thread=${encodeQuery(threadId)}"
        return request(
            "/api/cowork/conversations/${encodeQuery(conversationId)}/messages?rosterRevision=0$threadParam",
        )
    }

    /** Live Cowork conversation stream (SSE) with compact progress frames and incremental message deltas. */
    fun streamTeamChat(
        conversationId: String,
        threadId: String = "main",
        after: Int = 0,
        sinceChange: Int = 0,
    ): Flow<TeamStreamFrame> {
        val threadParam = if (threadId.isBlank() || threadId == "main") "" else "&thread=${encodeQuery(threadId)}"
        return openSseStream(
            "/api/cowork/conversations/${encodeQuery(conversationId)}/stream?after=$after&change=$sinceChange&compact=1$threadParam",
        ).mapNotNull { (_, payload) ->
            runCatching { json.decodeFromString<TeamStreamFrame>(payload) }.getOrNull()
        }.flowOn(Dispatchers.IO)
    }

    /** Live Cowork hub stream (SSE) pushing teammates, conversations, and live working presence. */
    fun streamCoworkHub(): Flow<CoworkHubSnapshot> =
        openSseStream("/api/cowork/hub/stream")
            .mapNotNull { (_, payload) ->
                runCatching { json.decodeFromString<CoworkHubSnapshot>(payload) }.getOrNull()
            }
            .flowOn(Dispatchers.IO)

    suspend fun sendTeamMessage(
        conversationId: String,
        messageId: String,
        text: String,
        threadId: String = "main",
        files: List<PendingAttachment> = emptyList(),
        referencedMessageIds: List<String> = emptyList(),
        delivery: String? = null,
        via: String? = null,
    ): SendTeamMessageResponse = request(
        "/api/cowork/conversations/${encodeQuery(conversationId)}/messages",
        method = "POST",
        body = buildJsonObject {
            put("id", messageId)
            put("text", text)
            if (via == "voice") {
                put("via", via)
            }
            if (delivery == "steer" || delivery == "queue" || delivery == "question") {
                put("delivery", delivery)
            }
            // Main conversation thread MUST omit threadId — server validates threadId against created sub-threads.
            if (threadId.isNotBlank() && threadId != "main") {
                put("threadId", threadId)
            }
            if (referencedMessageIds.isNotEmpty()) {
                put("referencedMessageIds", JsonArray(referencedMessageIds.map { JsonPrimitive(it) }))
            }
            if (files.isNotEmpty()) {
                put(
                    "files",
                    JsonArray(
                        files.map { f ->
                            buildJsonObject {
                                if (!f.uploadId.isNullOrBlank()) {
                                    put("artifactId", f.uploadId)
                                } else {
                                    put("name", f.name)
                                    put("type", f.mime)
                                    put("dataUrl", f.dataUrl)
                                }
                            }
                        },
                    ),
                )
            }
        },
        overrideClient = if (files.isNotEmpty()) uploadHttpClient else null,
    )

    /**
     * Records a finished direct-Pikpam voice call as the same expandable
     * phone-call transcript card the server persists for browser/voice-API calls.
     */
    suspend fun recordVoiceCallCard(
        conversationId: String,
        messageId: String,
        durationSec: Int,
        transcript: List<VoiceCallTranscriptLine>,
        threadId: String? = null,
        agentId: String? = null,
        agentName: String? = null,
    ): JsonElement = request(
        "/api/cowork/conversations/${encodeQuery(conversationId)}/voice-calls",
        method = "POST",
        body = buildJsonObject {
            put("id", messageId)
            put("durationSec", durationSec.coerceAtLeast(0))
            if (!threadId.isNullOrBlank() && threadId != "main") put("threadId", threadId)
            if (!agentId.isNullOrBlank()) put("agentId", agentId)
            if (!agentName.isNullOrBlank()) put("agentName", agentName)
            put(
                "transcript",
                buildJsonArray {
                    transcript.forEach { line ->
                        add(
                            buildJsonObject {
                                put("role", line.role)
                                put("text", line.text)
                            },
                        )
                    }
                },
            )
        },
    )

    /**
     * Streams a chat attachment through the server's resumable upload endpoint.
     * The returned id is attached to the message as `files:[{artifactId}]`, so
     * large photos and videos never travel through base64 JSON.
     */
    suspend fun uploadCoworkAttachment(
        conversationId: String,
        name: String,
        mime: String,
        sizeBytes: Long,
        openStream: () -> InputStream,
        onProgress: (Float) -> Unit = {},
        onUploadCreated: (String) -> Unit = {},
        isCancelled: () -> Boolean = { false },
    ): String {
        require(sizeBytes > 0) { "The selected file is empty." }
        val scope = "cowork:$conversationId"
        val created = request<CreateUploadResponse>(
            path = "/api/files/uploads",
            method = "POST",
            body = buildJsonObject {
                put("scope", scope)
                put("name", name)
                put("mime", mime)
                put("size", sizeBytes)
            },
        )
        val uploadId = created.file.id
        if (uploadId.isBlank()) throw GituApiException("The server did not create an upload.")
        onUploadCreated(uploadId)
        val chunkBytes = created.chunkBytes.coerceIn(256L * 1024L, 8L * 1024L * 1024L).toInt()
        var offset = 0L
        try {
            withContext(Dispatchers.IO) {
                openStream().use { input ->
                    val buffer = ByteArray(chunkBytes)
                    while (offset < sizeBytes) {
                        if (isCancelled()) throw java.util.concurrent.CancellationException("Upload cancelled.")
                        val remaining = (sizeBytes - offset).coerceAtMost(chunkBytes.toLong()).toInt()
                        var filled = 0
                        while (filled < remaining) {
                            val read = input.read(buffer, filled, remaining - filled)
                            if (read < 0) break
                            filled += read
                        }
                        if (filled <= 0) throw GituApiException("The selected file ended before its reported size.")
                        appendUploadChunk(uploadId, scope, offset, buffer, filled)
                        offset += filled
                        onProgress(offset.toFloat() / sizeBytes.toFloat())
                    }
                }
            }
            val completed = request<UploadFileResponse>(
                path = "/api/files/uploads/${encodeQuery(uploadId)}/complete?scope=${encodeQuery(scope)}",
                method = "POST",
                body = buildJsonObject {},
                overrideClient = uploadHttpClient,
            )
            if (completed.file.state != "ready") {
                throw GituApiException("The server did not finish the upload.")
            }
            onProgress(1f)
            return uploadId
        } catch (error: Throwable) {
            runCatching { cancelUpload(uploadId, conversationId) }
            throw error
        }
    }

    suspend fun cancelUpload(uploadId: String, conversationId: String?) {
        val scope = conversationId?.let { "cowork:$it" } ?: return
        runCatching {
            request<JsonElement>(
                path = "/api/files/uploads/${encodeQuery(uploadId)}?scope=${encodeQuery(scope)}",
                method = "DELETE",
            )
        }
    }

    private suspend fun appendUploadChunk(
        uploadId: String,
        scope: String,
        offset: Long,
        bytes: ByteArray,
        length: Int,
    ) = withContext(Dispatchers.IO) {
        val builder = Request.Builder()
            .url("$baseUrl/api/files/uploads/${encodeQuery(uploadId)}?scope=${encodeQuery(scope)}")
            .patch(bytes.toRequestBody(OCTET_STREAM, 0, length))
            .header("Origin", baseUrl)
            .header("Upload-Offset", offset.toString())
        buildAuthHeaders().forEach { (key, value) -> builder.header(key, value) }
        val response = try {
            uploadHttpClient.newCall(builder.build()).execute()
        } catch (error: IOException) {
            throw GituApiException("Could not upload the file: ${error.message ?: "network error"}")
        }
        response.use { res ->
            val rawText = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                val err = runCatching { json.decodeFromString<ErrorPayload>(rawText) }.getOrNull()
                throw GituApiException(
                    err?.error ?: "Upload chunk failed (${res.code}).",
                    statusCode = res.code,
                    code = err?.code,
                )
            }
        }
    }

    suspend fun editTeamMessage(
        conversationId: String,
        messageId: String,
        text: String,
        revision: Int,
    ): JsonElement = request(
        "/api/cowork/conversations/${encodeQuery(conversationId)}/messages/${encodeQuery(messageId)}",
        method = "PATCH",
        body = buildJsonObject {
            put("text", text)
            put("revision", revision)
        },
    )

    suspend fun retryTeamMessage(
        conversationId: String,
        messageId: String,
        attempt: Int,
    ): JsonElement = request(
        "/api/cowork/conversations/${encodeQuery(conversationId)}/messages/${encodeQuery(messageId)}/retry",
        method = "POST",
        body = buildJsonObject {
            put("attempt", attempt)
        },
    )

    suspend fun deleteTeamMessage(
        conversationId: String,
        messageId: String,
    ): JsonElement = request(
        "/api/cowork/conversations/${encodeQuery(conversationId)}/messages/${encodeQuery(messageId)}",
        method = "DELETE",
    )

    suspend fun deleteTeamRequest(requestId: String): JsonElement = request(
        "/api/cowork/requests/${encodeQuery(requestId)}",
        method = "DELETE",
    )

    suspend fun getAgentComputer(agentId: String): AgentComputerResponse = request(
        "/api/cowork/agents/${encodeQuery(agentId)}/computer",
        method = "GET",
    )

    /** Live stream (SSE) of all agent computer statuses and handoff states. */
    fun streamAgentComputers(): Flow<ComputersStreamPayload> =
        openSseStream("/api/cowork/computers/stream")
            .mapNotNull { (_, payload) ->
                runCatching { json.decodeFromString<ComputersStreamPayload>(payload) }.getOrNull()
            }
            .flowOn(Dispatchers.IO)

    suspend fun agentComputerAction(
        agentId: String,
        action: String,
        input: JsonObject? = null,
    ): AgentComputerResponse = request(
        "/api/cowork/agents/${encodeQuery(agentId)}/computer",
        method = "POST",
        body = buildJsonObject {
            put("action", action)
            if (input != null) put("input", input)
        },
    )

    suspend fun agentComputerInput(
        agentId: String,
        input: JsonObject,
    ): JsonElement = request(
        "/api/cowork/agents/${encodeQuery(agentId)}/computer",
        method = "POST",
        body = buildJsonObject {
            put("action", "input")
            put("input", input)
        },
    )

    suspend fun serverBrowserAction(
        agentId: String,
        action: String,
    ): JsonElement = request(
        "/api/server-browser/${encodeQuery(agentId)}",
        method = "POST",
        body = buildJsonObject {
            put("action", action)
        },
    )

    fun agentComputerViewUrl(agentId: String, preview: Boolean = false): String {
        val suffix = if (preview) "?preview=1" else ""
        return "$baseUrl/api/cowork/agents/${encodeQuery(agentId)}/computer/view$suffix"
    }

    fun serverBrowserViewUrl(agentId: String): String =
        "$baseUrl/api/server-browser/${encodeQuery(agentId)}/view"

    suspend fun getHostDesktopStatus(): HostDesktopStatusResponse =
        request("/api/host-desktop/status")

    suspend fun getHostDesktopSettings(): HostDesktopSettingsResponse =
        request("/api/host-desktop/settings")

    suspend fun updateHostDesktopSettings(
        enabled: Boolean? = null,
        autoOpenLiveBar: Boolean? = null,
        mouseYield: Boolean? = null,
    ): HostDesktopSettingsResponse = request(
        "/api/host-desktop/settings",
        method = "POST",
        body = buildJsonObject {
            if (enabled != null) put("enabled", enabled)
            if (autoOpenLiveBar != null) put("autoOpenLiveBar", autoOpenLiveBar)
            if (mouseYield != null) put("mouseYield", mouseYield)
        },
    )

    suspend fun controlHostDesktop(
        action: String,
        reason: String? = null,
        enabled: Boolean? = null,
    ): HostDesktopStatusResponse = request(
        "/api/host-desktop/control",
        method = "POST",
        body = buildJsonObject {
            put("action", action)
            if (!reason.isNullOrBlank()) put("reason", reason)
            if (enabled != null) put("enabled", enabled)
        },
    )

    suspend fun talkHostDesktop(
        text: String,
        agentId: String? = null,
        conversationId: String? = null,
    ): HostDesktopTalkResponse = request(
        "/api/host-desktop/talk",
        method = "POST",
        body = buildJsonObject {
            put("text", text)
            if (!agentId.isNullOrBlank()) put("agentId", agentId)
            if (!conversationId.isNullOrBlank()) put("conversationId", conversationId)
        },
    )

    fun hostDesktopViewUrl(agentId: String = "", preview: Boolean = false): String {
        val qs = buildList {
            if (agentId.isNotBlank()) add("agentId=${encodeQuery(agentId)}")
            if (preview) add("preview=1")
        }.joinToString("&")
        return if (qs.isEmpty()) "$baseUrl/api/host-desktop/view" else "$baseUrl/api/host-desktop/view?$qs"
    }

    suspend fun addConversationFolder(conversationId: String, path: String, label: String? = null): TeamFolder =
        request<ConversationFolderResponse>(
            "/api/cowork/conversations/${encodeQuery(conversationId)}/folders",
            method = "POST",
            body = buildJsonObject {
                put("path", path)
                if (!label.isNullOrBlank()) put("label", label)
            },
        ).folder

    suspend fun removeConversationFolder(conversationId: String, folderId: String): JsonElement =
        request(
            "/api/cowork/conversations/${encodeQuery(conversationId)}/folders/${encodeQuery(folderId)}",
            method = "DELETE",
        )

    // --- Connected Apps & Custom Connections ---

    suspend fun connectedApps(agentId: String = "", search: String = ""): ConnectedAppsResponse {
        val parts = mutableListOf<String>()
        if (agentId.isNotBlank()) parts.add("agentId=${encodeQuery(agentId)}")
        if (search.isNotBlank()) parts.add("search=${encodeQuery(search)}")
        val qs = if (parts.isEmpty()) "" else "?${parts.joinToString("&")}"
        return request("/api/connected-apps$qs")
    }

    suspend fun connectApp(
        agentId: String,
        service: String,
        requestId: String? = null,
        fields: Map<String, String> = emptyMap(),
        authConfigId: String? = null,
        authScheme: String? = null,
        alias: String? = null,
    ): ConnectAppResponse = request(
        "/api/connected-apps/connect",
        method = "POST",
        body = buildJsonObject {
            put("agentId", agentId)
            put("service", service)
            if (!requestId.isNullOrBlank()) put("requestId", requestId)
            if (!authConfigId.isNullOrBlank()) put("authConfigId", authConfigId)
            if (!authScheme.isNullOrBlank()) put("authScheme", authScheme)
            if (!alias.isNullOrBlank()) put("alias", alias)
            if (fields.isNotEmpty()) {
                put("fields", buildJsonObject { fields.forEach { (k, v) -> put(k, v) } })
            }
        },
    )

    suspend fun detectMailbox(address: String): MailDetectResponse =
        request("/api/connected-apps/mail/detect?address=${encodeQuery(address.trim())}")

    suspend fun assignAppAccount(agentId: String, accountId: String): JsonElement = request(
        "/api/connected-apps/assign",
        method = "POST",
        body = buildJsonObject {
            put("agentId", agentId)
            put("accountId", accountId)
        },
    )

    suspend fun disconnectAppAccount(agentId: String, accountId: String): JsonElement = request(
        "/api/connected-apps/disconnect",
        method = "POST",
        body = buildJsonObject {
            put("agentId", agentId)
            put("accountId", accountId)
        },
    )

    suspend fun revokeAppPermission(permissionId: String): JsonElement = request(
        "/api/connected-apps/permissions/${encodeQuery(permissionId)}",
        method = "DELETE",
    )

    suspend fun configureComposio(apiKey: String): JsonElement = request(
        "/api/connected-apps/configure",
        method = "POST",
        body = buildJsonObject { put("apiKey", apiKey.trim()) },
    )

    suspend fun connectMailbox(
        agentId: String,
        address: String,
        password: String,
        imapHost: String,
        imapPort: Int,
        smtpHost: String,
        smtpPort: Int,
    ): JsonElement = request(
        "/api/connected-apps/mail",
        method = "POST",
        body = buildJsonObject {
            put("agentId", agentId)
            put("address", address.trim())
            put("username", address.trim())
            put("password", password)
            put("imap", buildJsonObject { put("host", imapHost.trim()); put("port", imapPort); put("secure", imapPort == 993) })
            put("smtp", buildJsonObject { put("host", smtpHost.trim()); put("port", smtpPort); put("secure", smtpPort == 465) })
        },
    )

    suspend fun listCustomConnections(): List<CustomConnectionProfile> =
        runCatching { request<CustomConnectionsResponse>("/api/connections").connections }.getOrDefault(emptyList())

    suspend fun saveCustomConnection(
        label: String,
        provider: String,
        baseUrl: String,
        token: String,
        validationPath: String = "/",
        id: String? = null,
        documentationUrl: String? = null,
        capabilities: List<String> = listOf("connection.discover"),
        authType: String = "auto",
        authHeader: String? = null,
        authPrefix: String? = null,
        existingOperations: List<CustomConnectionOperation> = emptyList(),
        structuredAuthJson: JsonElement? = null,
    ): CustomConnectionProfile {
        val cleanCaps = capabilities.map { it.trim() }.filter { it.isNotBlank() }.ifEmpty { listOf("connection.discover") }
        val keptOps = existingOperations
            .filter { it.id != "validate" && cleanCaps.contains(it.capability) }
            .map { op ->
                buildJsonObject {
                    put("id", op.id)
                    put("label", op.label)
                    put("capability", op.capability)
                    put("method", op.method)
                    put("path", op.path)
                    put("risk", op.risk)
                }
            }
        val validateOp = buildJsonObject {
            put("id", "validate")
            put("label", "Test connection")
            put("capability", cleanCaps.first())
            put("method", "GET")
            put("path", validationPath.trim().ifBlank { "/" })
            put("risk", "read")
        }
        return request<SaveCustomConnectionResponse>(
            "/api/connections",
            method = "POST",
            body = buildJsonObject {
                if (!id.isNullOrBlank()) put("id", id)
                put("label", label.trim())
                put("provider", provider.trim().lowercase().ifBlank { "custom" })
                put("baseUrl", baseUrl.trim())
                if (!documentationUrl.isNullOrBlank()) put("documentationUrl", documentationUrl.trim())
                when {
                    structuredAuthJson != null -> put("auth", structuredAuthJson)
                    authType == "header" -> put(
                        "auth",
                        buildJsonObject {
                            put("type", "header")
                            put("header", authHeader?.trim().orEmpty())
                            if (!authPrefix.isNullOrBlank()) put("prefix", authPrefix.trim())
                        },
                    )
                    authType == "bearer" -> put("auth", buildJsonObject { put("type", "bearer") })
                    else -> put("auth", JsonNull)
                }
                put("capabilities", JsonArray(cleanCaps.map { JsonPrimitive(it) }))
                put("operations", JsonArray(keptOps + validateOp))
                if (token.isNotBlank()) put("token", token.trim())
            },
        ).connection
    }

    suspend fun saveCredentialForRequest(
        requestId: String,
        setupJson: String,
        token: String? = null,
        values: Map<String, String>? = null,
    ): CustomConnectionProfile = request<SaveCustomConnectionResponse>(
        "/api/cowork/requests/${encodeQuery(requestId)}/credential-save",
        method = "POST",
        body = buildJsonObject {
            put("setup", setupJson)
            if (values != null && values.isNotEmpty()) {
                put("values", buildJsonObject { values.forEach { (k, v) -> put(k, v) } })
            } else if (token != null) {
                put("token", token)
            }
        },
    ).connection

    suspend fun probeSshHostKey(requestId: String, baseUrl: String): String {
        val obj = request<JsonObject>(
            "/api/cowork/requests/${encodeQuery(requestId)}/ssh-host-key",
            method = "POST",
            body = buildJsonObject { put("baseUrl", baseUrl.trim()) },
        )
        return obj["fingerprint"]?.jsonPrimitive?.contentOrNull.orEmpty()
    }

    suspend fun saveSshCredentialForRequest(
        requestId: String,
        label: String,
        baseUrl: String,
        password: String,
        hostFingerprint: String,
    ): String {
        val obj = request<JsonObject>(
            "/api/cowork/requests/${encodeQuery(requestId)}/ssh-save",
            method = "POST",
            body = buildJsonObject {
                put("label", label.trim())
                put("baseUrl", baseUrl.trim())
                put("password", password)
                put("hostFingerprint", hostFingerprint)
            },
        )
        val conn = obj["connection"] as? JsonObject
        return conn?.get("id")?.jsonPrimitive?.contentOrNull.orEmpty()
    }

    suspend fun submitBrowserAuthForRequest(
        requestId: String,
        setupJson: String,
        values: Map<String, String>,
        terms: List<String>,
    ): JsonElement = request(
        "/api/cowork/requests/${encodeQuery(requestId)}/browser-auth",
        method = "POST",
        body = buildJsonObject {
            put("setup", setupJson)
            put("values", buildJsonObject { values.forEach { (k, v) -> put(k, v) } })
            put("terms", JsonArray(terms.map { JsonPrimitive(it) }))
        },
    )

    suspend fun testCustomConnection(id: String): JsonElement = request(
        "/api/connections/${encodeQuery(id)}/test",
        method = "POST",
        body = buildJsonObject {},
    )

    suspend fun deleteCustomConnection(id: String): JsonElement = request(
        "/api/connections/${encodeQuery(id)}",
        method = "DELETE",
    )

    suspend fun stopTeamChat(conversationId: String): JsonElement =
        request(
            "/api/cowork/conversations/${encodeQuery(conversationId)}/stop",
            method = "POST",
            body = buildJsonObject {},
        )

    suspend fun createTeamThread(conversationId: String, title: String, topic: String? = null): TeamThread =
        request<CreateThreadResponse>(
            "/api/cowork/conversations/${encodeQuery(conversationId)}/threads",
            method = "POST",
            body = buildJsonObject {
                put("title", title)
                if (!topic.isNullOrBlank()) put("topic", topic.trim())
            },
        ).thread

    suspend fun resolveTeamRequest(
        requestId: String,
        action: String,
        response: String? = null,
        connectionId: String? = null,
        setupJson: String? = null,
        reviewedArgs: JsonObject? = null,
        rememberForChief: Boolean = false,
        chiefPattern: String? = null,
        chiefScope: String? = null,
    ): JsonElement = request(
        "/api/cowork/requests/${encodeQuery(requestId)}",
        method = "POST",
        body = buildJsonObject {
            put("action", action)
            if (response != null) put("response", response)
            if (!connectionId.isNullOrBlank()) put("connectionId", connectionId)
            if (!setupJson.isNullOrBlank()) put("setup", setupJson)
            if (reviewedArgs != null) put("reviewedArgs", reviewedArgs)
            if (rememberForChief) {
                put("rememberForChief", true)
                if (!chiefPattern.isNullOrBlank()) put("chiefPattern", chiefPattern.trim())
                if (!chiefScope.isNullOrBlank()) put("chiefScope", chiefScope)
            }
        },
    )

    // --- Shared Inbox ---

    suspend fun inboxState(): InboxStateResponse = request("/api/inbox/state")

    /** Live Inbox SSE event stream (`event: ready` and `event: inbox`). */
    fun streamInbox(): Flow<InboxStreamEvent> =
        openSseStream("/api/inbox/stream")
            .mapNotNull { (eventName, payload) ->
                val obj = runCatching { json.parseToJsonElement(payload) as? JsonObject }.getOrNull()
                InboxStreamEvent(
                    event = eventName,
                    roomId = obj?.get("roomId")?.jsonPrimitive?.contentOrNull,
                    ts = obj?.get("ts")?.jsonPrimitive?.longOrNull,
                )
            }
            .flowOn(Dispatchers.IO)

    suspend fun inboxMessagesResponse(roomId: String): InboxMessagesResponse =
        request("/api/inbox/rooms/${encodeQuery(roomId)}/messages")

    suspend fun inboxMessages(roomId: String): List<InboxMessage> =
        inboxMessagesResponse(roomId).messages

    suspend fun sendInboxMessage(
        roomId: String,
        text: String,
        visibility: String = "public",
    ): JsonElement =
        request(
            "/api/inbox/rooms/${encodeQuery(roomId)}/messages",
            method = "POST",
            body = buildJsonObject {
                put("text", text)
                if (visibility == "owner_only") put("visibility", "owner_only")
            },
        )

    suspend fun createInboxRoom(
        title: String,
        kind: String = "group",
        agentIds: List<String> = emptyList(),
        memberIds: List<String> = emptyList(),
        agentTriggerMode: String = if (kind == "group") "mention" else "auto",
        notesVisibility: String = "owner_only",
        projectPath: String? = null,
    ): InboxCreateRoomResponse =
        request(
            "/api/inbox/rooms",
            method = "POST",
            body = buildJsonObject {
                put("title", title)
                put("kind", kind)
                put("activeAgentIds", JsonArray(agentIds.map { JsonPrimitive(it) }))
                if (memberIds.isNotEmpty()) put("memberIds", JsonArray(memberIds.map { JsonPrimitive(it) }))
                put("agentTriggerMode", agentTriggerMode)
                put("notesVisibility", notesVisibility)
                if (!projectPath.isNullOrBlank()) put("projectPath", projectPath.trim())
            },
        )

    suspend fun updateInboxRoom(
        roomId: String,
        title: String? = null,
        memberIds: List<String>? = null,
        activeAgentIds: List<String>? = null,
        agentTriggerMode: String? = null,
        toolPolicyOverride: String? = null,
        clearToolPolicyOverride: Boolean = false,
        notesVisibility: String? = null,
        projectPath: String? = null,
        clearProjectPath: Boolean = false,
    ): JsonElement =
        request(
            "/api/inbox/rooms/${encodeQuery(roomId)}",
            method = "PATCH",
            body = buildJsonObject {
                if (title != null) put("title", title)
                if (memberIds != null) put("memberIds", JsonArray(memberIds.map { JsonPrimitive(it) }))
                if (activeAgentIds != null) put("activeAgentIds", JsonArray(activeAgentIds.map { JsonPrimitive(it) }))
                if (agentTriggerMode != null) put("agentTriggerMode", agentTriggerMode)
                if (clearToolPolicyOverride) put("toolPolicyOverride", "")
                else if (toolPolicyOverride != null) put("toolPolicyOverride", toolPolicyOverride)
                if (notesVisibility != null) put("notesVisibility", notesVisibility)
                if (clearProjectPath) put("projectPath", "")
                else if (projectPath != null) put("projectPath", projectPath)
            },
        )

    suspend fun deleteInboxRoom(roomId: String): JsonElement =
        request(
            "/api/inbox/rooms/${encodeQuery(roomId)}",
            method = "DELETE",
        )

    suspend fun inboxWorkspace(roomId: String): InboxWorkspaceResponse =
        request("/api/inbox/rooms/${encodeQuery(roomId)}/workspace")

    suspend fun summarizeInboxMeeting(
        roomId: String,
        focus: String? = null,
    ): InboxSummarizeResponse {
        val raw = executeRawJson(
            path = "/api/inbox/rooms/${encodeQuery(roomId)}/summarize",
            method = "POST",
            body = buildJsonObject {
                if (!focus.isNullOrBlank()) put("focus", focus.trim())
            },
            readTimeoutSeconds = 90L,
        )
        return json.decodeFromString(raw)
    }

    suspend fun addInboxNote(
        roomId: String,
        kind: String,
        title: String,
        content: String,
    ): JsonElement =
        request(
            "/api/inbox/rooms/${encodeQuery(roomId)}/notes",
            method = "POST",
            body = buildJsonObject {
                put("kind", kind)
                put("title", title)
                put("content", content)
            },
        )

    suspend fun deleteInboxNote(roomId: String, noteId: String): JsonElement =
        request(
            "/api/inbox/rooms/${encodeQuery(roomId)}/notes/${encodeQuery(noteId)}",
            method = "DELETE",
        )

    suspend fun shareInboxNote(
        roomId: String,
        noteId: String,
        text: String? = null,
        includeTasks: Boolean = false,
    ): JsonElement =
        request(
            "/api/inbox/rooms/${encodeQuery(roomId)}/notes/${encodeQuery(noteId)}/share",
            method = "POST",
            body = buildJsonObject {
                if (!text.isNullOrBlank()) put("text", text.trim())
                put("includeTasks", includeTasks)
            },
        )

    suspend fun addInboxTask(
        roomId: String,
        title: String,
        description: String? = null,
        kind: String = "action",
        assignee: String? = null,
        projectPath: String? = null,
    ): JsonElement =
        request(
            "/api/inbox/rooms/${encodeQuery(roomId)}/tasks",
            method = "POST",
            body = buildJsonObject {
                put("title", title)
                if (!description.isNullOrBlank()) put("description", description.trim())
                put("kind", kind)
                if (!assignee.isNullOrBlank()) put("assignee", assignee.trim())
                if (!projectPath.isNullOrBlank()) put("projectPath", projectPath.trim())
            },
        )

    suspend fun updateInboxTask(
        roomId: String,
        taskId: String,
        status: String? = null,
        title: String? = null,
        kind: String? = null,
        assignee: String? = null,
    ): JsonElement =
        request(
            "/api/inbox/rooms/${encodeQuery(roomId)}/tasks/${encodeQuery(taskId)}",
            method = "PATCH",
            body = buildJsonObject {
                if (status != null) put("status", status)
                if (title != null) put("title", title)
                if (kind != null) put("kind", kind)
                if (assignee != null) put("assignee", assignee)
            },
        )

    suspend fun deleteInboxTask(roomId: String, taskId: String): JsonElement =
        request(
            "/api/inbox/rooms/${encodeQuery(roomId)}/tasks/${encodeQuery(taskId)}",
            method = "DELETE",
        )

    suspend fun delegateInboxTaskCode(
        roomId: String,
        taskId: String,
        projectPath: String? = null,
        mode: String = "agent",
    ): InboxDelegateCodeResponse =
        request(
            "/api/inbox/rooms/${encodeQuery(roomId)}/tasks/${encodeQuery(taskId)}/delegate-code",
            method = "POST",
            body = buildJsonObject {
                if (!projectPath.isNullOrBlank()) put("projectPath", projectPath.trim())
                put("mode", mode)
            },
        )

    suspend fun delegateInboxTaskSubAgent(
        roomId: String,
        taskId: String,
        role: String = "research-specialist",
        saveAsNote: Boolean = true,
    ): InboxDelegateSubAgentResponse {
        val raw = executeRawJson(
            path = "/api/inbox/rooms/${encodeQuery(roomId)}/tasks/${encodeQuery(taskId)}/delegate-subagent",
            method = "POST",
            body = buildJsonObject {
                put("role", role)
                put("saveAsNote", saveAsNote)
            },
            readTimeoutSeconds = 90L,
        )
        return json.decodeFromString(raw)
    }

    suspend fun createInboxInvite(
        label: String,
        scopeType: String = "workspace",
        toolPolicy: String = "read_only",
        roomId: String? = null,
        targetEmail: String? = null,
        defaultAgentIds: List<String> = emptyList(),
        maxUses: Int = 1,
        expiresInDays: Int = 7,
    ): InboxCreateInviteResponse =
        request(
            "/api/inbox/invites",
            method = "POST",
            body = buildJsonObject {
                if (label.isNotBlank()) put("label", label)
                put("scopeType", if (!roomId.isNullOrBlank()) "group" else scopeType)
                if (!roomId.isNullOrBlank()) put("roomId", roomId)
                if (!targetEmail.isNullOrBlank()) put("targetEmail", targetEmail.trim())
                if (defaultAgentIds.isNotEmpty()) {
                    put("defaultAgentIds", JsonArray(defaultAgentIds.map { JsonPrimitive(it) }))
                }
                put("toolPolicy", toolPolicy)
                put("maxUses", maxUses.coerceAtLeast(1))
                put("expiresInDays", expiresInDays.coerceAtLeast(1))
            },
        )

    suspend fun revokeInboxInvite(inviteId: String): JsonElement =
        request(
            "/api/inbox/invites/${encodeQuery(inviteId)}/revoke",
            method = "POST",
            body = buildJsonObject {},
        )

    suspend fun updateInboxMember(
        memberId: String,
        status: String? = null,
        toolPolicy: String? = null,
        allowedAgentIds: List<String>? = null,
    ): JsonElement =
        request(
            "/api/inbox/members/${encodeQuery(memberId)}",
            method = "PATCH",
            body = buildJsonObject {
                if (status != null) put("status", status)
                if (toolPolicy != null) put("toolPolicy", toolPolicy)
                if (allowedAgentIds != null) {
                    put("allowedAgentIds", JsonArray(allowedAgentIds.map { JsonPrimitive(it) }))
                }
            },
        )

    // --- Settings, Models, Chief, Cron, Local Link, Push ---

    suspend fun modelsCatalog(forceRefresh: Boolean = false): ModelsCatalogResponse =
        request(if (forceRefresh) "/api/models?refresh=1" else "/api/models")

    suspend fun saveModelSelection(provider: String, model: String): ModelSelection = request(
        "/api/model-selection",
        method = "POST",
        body = buildJsonObject {
            put("provider", provider)
            put("model", model)
        },
    )

    suspend fun codingPermissions(): CodingPermissions = request("/api/coding-permissions")

    suspend fun updateCodingPermissions(access: String): CodingPermissions =
        request(
            "/api/coding-permissions",
            method = "POST",
            body = buildJsonObject { put("access", access) },
        )

    suspend fun updateAutonomy(persistent: Boolean, maxCostUsd: Double?): AutonomySettings =
        request(
            "/api/autonomy",
            method = "POST",
            body = buildJsonObject {
                put("persistent", persistent)
                if (maxCostUsd == null) put("maxCostUsd", JsonNull) else put("maxCostUsd", maxCostUsd)
            },
        )

    suspend fun chiefSettings(): ChiefSettingsResponse = request("/api/chief/settings")

    suspend fun updateChiefPreset(preset: String): JsonElement =
        request(
            "/api/chief/settings",
            method = "POST",
            body = buildJsonObject { put("preset", preset) },
        )

    suspend fun cronJobs(): List<CronJob> =
        runCatching { request<CronListResponse>("/api/cron").jobs }.getOrElse { emptyList() }

    suspend fun schedules(): SchedulesResponse =
        request("/api/schedules")

    suspend fun createSchedule(
        source: String,
        goal: String,
        title: String? = null,
        agentId: String? = null,
        conversationId: String? = null,
        recurrence: String = "weekdays",
        every: String? = null,
        atTime: String? = null,
        daysOfWeek: List<Int>? = null,
        runAt: String? = null,
        timezone: String? = null,
    ): SchedulesResponse = request(
        "/api/schedules",
        method = "POST",
        body = buildJsonObject {
            put("source", source)
            put("goal", goal.trim())
            if (!title.isNullOrBlank()) put("title", title.trim())
            if (!agentId.isNullOrBlank()) put("agentId", agentId)
            if (!conversationId.isNullOrBlank()) put("conversationId", conversationId)
            put("recurrence", recurrence)
            if (!every.isNullOrBlank()) put("every", every.trim())
            if (!atTime.isNullOrBlank()) put("atTime", atTime.trim())
            if (!daysOfWeek.isNullOrEmpty()) {
                putJsonArray("daysOfWeek") { daysOfWeek.forEach { add(it) } }
            }
            if (!runAt.isNullOrBlank()) {
                put("runAt", runAt)
                put("dueAt", runAt)
            }
            if (!timezone.isNullOrBlank()) put("timezone", timezone)
        },
    )

    suspend fun updateSchedule(
        source: String,
        sourceId: String,
        enabled: Boolean? = null,
        goal: String? = null,
        recurrence: String? = null,
        every: String? = null,
        atTime: String? = null,
        daysOfWeek: List<Int>? = null,
        runAt: String? = null,
    ): SchedulesResponse = request(
        "/api/schedules/${encodeQuery(source)}/${encodeQuery(sourceId)}",
        method = "PATCH",
        body = buildJsonObject {
            if (enabled != null) put("enabled", enabled)
            if (!goal.isNullOrBlank()) put("goal", goal.trim())
            if (!recurrence.isNullOrBlank()) put("recurrence", recurrence)
            if (!every.isNullOrBlank()) put("every", every.trim())
            if (!atTime.isNullOrBlank()) put("atTime", atTime.trim())
            if (daysOfWeek != null) {
                putJsonArray("daysOfWeek") { daysOfWeek.forEach { add(it) } }
            }
            if (!runAt.isNullOrBlank()) {
                put("runAt", runAt)
                put("dueAt", runAt)
            }
        },
    )

    suspend fun runScheduleNow(source: String, sourceId: String): SchedulesResponse =
        request(
            "/api/schedules/${encodeQuery(source)}/${encodeQuery(sourceId)}/run",
            method = "POST",
        )

    suspend fun deleteSchedule(source: String, sourceId: String): SchedulesResponse =
        request(
            "/api/schedules/${encodeQuery(source)}/${encodeQuery(sourceId)}",
            method = "DELETE",
        )

    // --- Personal Vault ---

    suspend fun listVaultItems(): PersonalVaultListResponse =
        request("/api/vault/items")

    suspend fun getVaultItem(id: String, reveal: Boolean = false): PersonalVaultDetailResponse =
        request("/api/vault/items/${encodeQuery(id)}${if (reveal) "?reveal=1" else ""}")

    suspend fun createVaultItem(
        category: String,
        label: String,
        sites: List<String>,
        fields: PersonalVaultFields,
    ): PersonalVaultItemMeta = request<PersonalVaultItemResponse>(
        "/api/vault/items",
        method = "POST",
        body = buildJsonObject {
            put("category", category)
            put("label", label.trim())
            putJsonArray("sites") { sites.forEach { if (it.isNotBlank()) add(it.trim()) } }
            put("fields", json.encodeToJsonElement(PersonalVaultFields.serializer(), fields))
        },
    ).item

    suspend fun updateVaultItem(
        id: String,
        label: String,
        sites: List<String>,
        fields: PersonalVaultFields,
    ): PersonalVaultItemMeta = request<PersonalVaultItemResponse>(
        "/api/vault/items/${encodeQuery(id)}",
        method = "PUT",
        body = buildJsonObject {
            put("label", label.trim())
            putJsonArray("sites") { sites.forEach { if (it.isNotBlank()) add(it.trim()) } }
            put("fields", json.encodeToJsonElement(PersonalVaultFields.serializer(), fields))
        },
    ).item

    suspend fun deleteVaultItem(id: String): JsonElement =
        request(
            "/api/vault/items/${encodeQuery(id)}",
            method = "DELETE",
        )

    suspend fun updateVaultPolicy(
        agentAccessEnabled: Boolean? = null,
        enforceSiteMatch: Boolean? = null,
        blockInsecureHttp: Boolean? = null,
    ): PersonalVaultPolicy = request<PersonalVaultPolicyResponse>(
        "/api/vault/policy",
        method = "POST",
        body = buildJsonObject {
            if (agentAccessEnabled != null) put("agentAccessEnabled", agentAccessEnabled)
            if (enforceSiteMatch != null) put("enforceSiteMatch", enforceSiteMatch)
            if (blockInsecureHttp != null) put("blockInsecureHttp", blockInsecureHttp)
        },
    ).policy

    suspend fun localLinkStatus(): LocalLinkStatusResponse =
        request("/api/local-link/status")

    suspend fun createLocalLinkPairCode(): LocalLinkPairCodeResponse = request(
        "/api/local-link/pair-code",
        method = "POST",
        body = buildJsonObject {},
    )

    suspend fun testLocalLinkPeer(peerId: String? = null): LocalLinkTestResponse = request(
        "/api/local-link/test",
        method = "POST",
        body = buildJsonObject {
            if (!peerId.isNullOrBlank()) put("peerId", peerId)
        },
    )

    suspend fun revokeLocalLinkPeer(peerId: String): JsonElement = request(
        "/api/local-link/peers/${encodeQuery(peerId)}",
        method = "DELETE",
    )

    suspend fun updateLocalLinkPeerPolicy(
        peerId: String,
        allowReadFiles: Boolean? = null,
        allowWrites: Boolean? = null,
        allowCommands: Boolean? = null,
        allowOpenUrl: Boolean? = null,
        allowScreenControl: Boolean? = null,
        allowAgentChat: Boolean? = null,
        addFolder: String? = null,
    ): JsonElement = request(
        "/api/local-link/peers/${encodeQuery(peerId)}/policy",
        method = "PATCH",
        body = buildJsonObject {
            if (allowReadFiles != null) put("allowReadFiles", allowReadFiles)
            if (allowWrites != null) put("allowWrites", allowWrites)
            if (allowCommands != null) put("allowCommands", allowCommands)
            if (allowOpenUrl != null) put("allowOpenUrl", allowOpenUrl)
            if (allowScreenControl != null) put("allowScreenControl", allowScreenControl)
            if (allowAgentChat != null) put("allowAgentChat", allowAgentChat)
            if (!addFolder.isNullOrBlank()) put("addFolder", addFolder.trim())
        },
    )

    suspend fun listHostDesktopWindows(): HostDesktopWindowsResponse =
        request("/api/host-desktop/windows")

    suspend fun setHostDesktopScope(scopeMode: String, hwnd: Long? = null): HostDesktopStatusResponse = request(
        "/api/host-desktop/control",
        method = "POST",
        body = buildJsonObject {
            put("action", "scope")
            put("scopeMode", scopeMode)
            if (hwnd != null) put("hwnd", hwnd)
        },
    )

    suspend fun getUsage(): UsageSummaryResponse = request("/api/usage")

    suspend fun getPikRouterTopupUrl(redirectUri: String): PikRouterTopupResponse =
        request("/api/pikrouter/topup-url?redirect_uri=${encodeQuery(redirectUri)}")

    suspend fun listChiefDecisions(limit: Int = 50): List<ChiefDecisionItem> =
        request<ChiefDecisionsResponse>("/api/chief/decisions?limit=$limit").decisions

    suspend fun addChiefAnswerRule(pattern: String, answer: String): ChiefSettingsResponse = request(
        "/api/chief/rules/answers",
        method = "POST",
        body = buildJsonObject {
            put("pattern", pattern.trim())
            put("answer", answer.trim())
        },
    )

    suspend fun deleteChiefAnswerRule(ruleId: String): ChiefSettingsResponse = request(
        "/api/chief/rules/answers/${encodeQuery(ruleId)}",
        method = "DELETE",
    )

    suspend fun addChiefCommandRule(prefix: String): ChiefSettingsResponse = request(
        "/api/chief/rules/commands",
        method = "POST",
        body = buildJsonObject { put("prefix", prefix.trim()) },
    )

    suspend fun deleteChiefCommandRule(ruleId: String): ChiefSettingsResponse = request(
        "/api/chief/rules/commands/${encodeQuery(ruleId)}",
        method = "DELETE",
    )

    suspend fun revokeChiefDecision(decisionId: String, reason: String = "Revoked by user"): JsonElement = request(
        "/api/chief/decisions/${encodeQuery(decisionId)}/revoke",
        method = "POST",
        body = buildJsonObject { put("reason", reason) },
    )

    suspend fun getCoworkLearning(): CoworkLearningResponse = request("/api/cowork/learning")

    suspend fun setCoworkLearningMode(mode: String): CoworkLearningResponse = request(
        "/api/cowork/learning",
        method = "POST",
        body = buildJsonObject { put("mode", mode) },
    )

    suspend fun listPendingSkills(): List<PendingSkillItem> =
        runCatching { request<PendingSkillsResponse>("/api/cowork/skills/pending").pending }.getOrElse { emptyList() }

    suspend fun resolvePendingSkill(id: String, approve: Boolean): JsonElement = request(
        "/api/cowork/skills/pending/${encodeQuery(id)}/${if (approve) "approve" else "reject"}",
        method = "POST",
        body = buildJsonObject {},
    )

    suspend fun getTeamProfile(): TeamProfileData = request<TeamProfileResponse>("/api/cowork/profile").profile

    suspend fun saveTeamProfile(name: String, about: String, preferences: String): TeamProfileData = request<TeamProfileResponse>(
        "/api/cowork/profile",
        method = "POST",
        body = buildJsonObject {
            put("name", name)
            put("about", about)
            put("preferences", preferences)
        },
    ).profile

    suspend fun listSkills(): List<SkillItem> = request<SkillsResponse>("/api/skills").skills

    suspend fun saveSkill(name: String, description: String, instructions: String, global: Boolean = false, editingName: String? = null): JsonElement {
        val url = if (!editingName.isNullOrBlank()) "/api/skills/${encodeQuery(editingName)}" else "/api/skills"
        return request(
            url,
            method = "POST",
            body = buildJsonObject {
                if (editingName.isNullOrBlank()) put("name", name.trim())
                put("description", description.trim())
                put("instructions", instructions)
                if (editingName.isNullOrBlank() && global) put("global", true)
            },
        )
    }

    suspend fun deleteSkill(name: String): JsonElement =
        request("/api/skills/${encodeQuery(name)}", method = "DELETE")

    suspend fun listMcpServers(): McpResponse = request("/api/mcp")

    suspend fun addMcpServer(name: String, command: String, args: List<String>, global: Boolean = true): McpResponse = request(
        "/api/mcp",
        method = "POST",
        body = buildJsonObject {
            put("name", name.trim())
            put("command", command.trim())
            put("args", JsonArray(args.map { JsonPrimitive(it) }))
            put("global", global)
        },
    )

    suspend fun deleteMcpServer(name: String): JsonElement =
        request("/api/mcp/${encodeQuery(name)}", method = "DELETE")

    suspend fun pushStatus(deviceId: String): PushStatus =
        request("/api/mobile/push?deviceId=${encodeQuery(deviceId)}")

    suspend fun registerPush(
        deviceId: String,
        token: String,
        liveActivity: Boolean? = null,
        showLockScreenPreview: Boolean? = null,
    ): PushStatus =
        request(
            "/api/mobile/push",
            method = "POST",
            body = buildJsonObject {
                put("deviceId", deviceId)
                put("token", token)
                if (liveActivity != null) put("liveActivity", liveActivity)
                if (showLockScreenPreview != null) put("showLockScreenPreview", showLockScreenPreview)
            },
        )

    suspend fun updatePushPreferences(
        deviceId: String,
        liveActivity: Boolean,
        showLockScreenPreview: Boolean,
    ): PushStatus =
        request(
            "/api/mobile/push",
            method = "PATCH",
            body = buildJsonObject {
                put("deviceId", deviceId)
                put("liveActivity", liveActivity)
                put("showLockScreenPreview", showLockScreenPreview)
            },
        )

    suspend fun unregisterPush(deviceId: String): PushStatus =
        request(
            "/api/mobile/push",
            method = "DELETE",
            body = buildJsonObject { put("deviceId", deviceId) },
        )

    suspend fun sendTestPush(deviceId: String): JsonElement =
        request(
            "/api/mobile/push/test",
            method = "POST",
            body = buildJsonObject { put("deviceId", deviceId) },
        )

    // --- Native LiveKit Voice Calling ---

    suspend fun voiceConfig(): VoiceConfigStatus = request("/api/voice/config")

    suspend fun configureVoice(
        url: String,
        apiKey: String,
        apiSecret: String,
        agentName: String = "gitu-voice",
    ): VoiceConfigStatus = request(
        "/api/voice/config",
        method = "PUT",
        body = buildJsonObject {
            put("url", url.trim())
            put("apiKey", apiKey.trim())
            put("apiSecret", apiSecret.trim())
            put("agentName", agentName.trim().ifBlank { "gitu-voice" })
        },
    )

    suspend fun prepareVoiceWorker(): VoiceWorkerStatus = request(
        "/api/voice/prepare",
        method = "POST",
        body = buildJsonObject {},
    )

    suspend fun voiceWorkerStatus(): VoiceWorkerStatus = request("/api/voice/worker")

    suspend fun startVoiceCall(
        kind: String,
        conversationId: String? = null,
        threadId: String? = null,
        agentId: String? = null,
        runId: String? = null,
        provider: String? = null,
        model: String? = null,
        projectPath: String? = null,
    ): VoiceCallStartResponse = request(
        "/api/voice/calls",
        method = "POST",
        body = buildJsonObject {
            put("kind", kind)
            if (!conversationId.isNullOrBlank()) put("conversationId", conversationId)
            if (!threadId.isNullOrBlank() && threadId != "main") put("threadId", threadId)
            if (!agentId.isNullOrBlank()) put("agentId", agentId)
            if (!runId.isNullOrBlank()) put("runId", runId)
            if (!provider.isNullOrBlank()) put("provider", provider)
            if (!model.isNullOrBlank()) put("model", model)
            if (!projectPath.isNullOrBlank()) put("projectPath", projectPath)
        },
    )

    /**
     * Calls POST /api/voice/calls/{callId}/reply with an extended read timeout so
     * multi-step agent turns finish cleanly, returning the raw JSON string for the
     * LiveKit RPC bridge (`gitu.voice.reply`).
     */
    suspend fun voiceCallReplyRaw(
        callId: String,
        turnId: String,
        text: String,
    ): String {
        val body = buildJsonObject {
            put("id", turnId)
            put("text", text)
        }
        return executeRawJson(
            path = "/api/voice/calls/${encodeQuery(callId)}/reply",
            method = "POST",
            body = body,
            readTimeoutSeconds = 120L,
        )
    }

    suspend fun voiceCallUpdates(callId: String): List<Pair<String, String>> {
        val raw = request<JsonObject>("/api/voice/calls/${encodeQuery(callId)}/updates")
        val list = raw["announcements"] as? JsonArray ?: return emptyList()
        return list.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val text = obj["text"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
            if (text.isBlank()) return@mapNotNull null
            val id = obj["id"]?.jsonPrimitive?.contentOrNull.orEmpty()
            id to text
        }
    }

    suspend fun endVoiceCall(callId: String): JsonElement = request(
        "/api/voice/calls/${encodeQuery(callId)}",
        method = "DELETE",
    )

    // --- Core HTTP ---

    private suspend inline fun <reified T> request(
        path: String,
        method: String = "GET",
        body: JsonElement? = null,
        overrideClient: OkHttpClient? = null,
    ): T {
        require(path.startsWith("/api/")) { "Invalid Gitu API route." }
        return requestRaw(path, method, body, overrideClient)
    }

    private suspend inline fun <reified T> requestRaw(
        path: String,
        method: String = "GET",
        body: JsonElement? = null,
        overrideClient: OkHttpClient? = null,
    ): T {
        val rawText = executeRawJson(path, method, body, overrideClient = overrideClient)
        return try {
            withContext(Dispatchers.IO) { json.decodeFromString<T>(rawText) }
        } catch (err: Exception) {
            throw GituApiException("Unexpected server response on $path: ${err.message}")
        }
    }

    private suspend fun executeRawJson(
        path: String,
        method: String,
        body: JsonElement?,
        readTimeoutSeconds: Long? = null,
        overrideClient: OkHttpClient? = null,
    ): String = withContext(Dispatchers.IO) {
        val builder = Request.Builder()
            .url("$baseUrl$path")
            .header("Origin", baseUrl)
        if (accessKey.isNotBlank()) {
            builder.header("Authorization", "Bearer $accessKey")
        }
        if (path.startsWith("/api/voice/") && pikpamToken.isNotBlank()) {
            builder.header("X-Pikpam-Token", pikpamToken)
        }
        if (cookies.isNotEmpty()) {
            builder.header("Cookie", cookies.entries.joinToString("; ") { "${it.key}=${it.value}" })
        }

        val requestBody = body?.toString()?.toRequestBody(JSON_MEDIA)
        when (method.uppercase()) {
            "GET" -> builder.get()
            "POST" -> builder.post(requestBody ?: "{}".toRequestBody(JSON_MEDIA))
            "PUT" -> builder.put(requestBody ?: "{}".toRequestBody(JSON_MEDIA))
            "PATCH" -> builder.patch(requestBody ?: "{}".toRequestBody(JSON_MEDIA))
            "DELETE" -> if (requestBody != null) builder.delete(requestBody) else builder.delete()
            else -> builder.method(method, requestBody)
        }

        val callClient = when {
            overrideClient != null -> overrideClient
            readTimeoutSeconds != null -> httpClient.newBuilder()
                .readTimeout(readTimeoutSeconds, TimeUnit.SECONDS)
                .build()
            else -> httpClient
        }

        val response = try {
            callClient.newCall(builder.build()).execute()
        } catch (err: IOException) {
            throw GituApiException("Could not reach the Gitu server: ${err.message ?: "network error"}")
        }

        response.use { res ->
            val rawText = res.body?.string().orEmpty()
            for (setCookie in res.headers("Set-Cookie")) {
                val pair = setCookie.substringBefore(';').trim()
                val eq = pair.indexOf('=')
                if (eq > 0) {
                    val name = pair.substring(0, eq).trim()
                    val value = pair.substring(eq + 1).trim()
                    if (value.isEmpty() || setCookie.contains("Max-Age=0", ignoreCase = true)) {
                        cookies.remove(name)
                    } else {
                        cookies[name] = value
                    }
                }
            }

            if (!res.isSuccessful) {
                val errPayload = runCatching { json.decodeFromString<ErrorPayload>(rawText) }.getOrNull()
                if (errPayload?.code == "APP_LOCKED") {
                    throw GituApiException(
                        "Your session is locked. Sign in again with your app password.",
                        statusCode = res.code,
                        code = errPayload.code,
                    )
                }
                val message = when {
                    res.code == 401 && !path.startsWith("/api/auth/") ->
                        errPayload?.error ?: "Unauthorized. Check your access key or sign in again."
                    !errPayload?.error.isNullOrBlank() -> errPayload!!.error!!
                    else -> "Request failed (${res.code})."
                }
                throw GituApiException(message, statusCode = res.code, code = errPayload?.code)
            }

            rawText
        }
    }

    private fun basename(path: String): String =
        path.replace('\\', '/').trimEnd('/').substringAfterLast('/').ifBlank { path }
}

@Serializable
private data class UploadFileDto(
    val id: String = "",
    val name: String = "",
    val mime: String = "",
    val size: Long = 0,
    val offset: Long = 0,
    val state: String = "",
)

@Serializable
private data class CreateUploadResponse(
    val file: UploadFileDto = UploadFileDto(),
    val chunkBytes: Long = 5L * 1024L * 1024L,
)

@Serializable
private data class UploadFileResponse(
    val file: UploadFileDto = UploadFileDto(),
)
