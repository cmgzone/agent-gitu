package dev.agentgitu.mobile.widget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import dev.agentgitu.mobile.R
import dev.agentgitu.mobile.data.local.SecureSessionStore
import dev.agentgitu.mobile.data.model.AgentWidgetSnapshot
import dev.agentgitu.mobile.data.network.ServerUrlValidator
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Fetches the single widget snapshot from the paired Gitu server, caches it
 * locally for offline rendering, and paints every placed widget instance.
 *
 * Refresh policy: push (FCM), widget tap, and app resume / connect. No polling.
 */
object AgentWidgetUpdater {
    private const val PREFS = "agent_widget_state"
    private const val KEY_SNAPSHOT = "snapshot_json"
    private const val KEY_SAVED_AT = "saved_at_ms"
    private const val KEY_PANEL_PREFIX = "panel_id_"
    private const val KEY_PENDING_PANEL = "pending_panel_id"
    private const val COALESCE_MS = 1_500L

    private val json = AgentWidgetFormat.json
    private val gate = Any()
    private var lastRefreshRequestedAt = 0L
    private val executor = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "agent-widget-sync")
    }
    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(3, TimeUnit.SECONDS)
            .readTimeout(5, TimeUnit.SECONDS)
            .callTimeout(8, TimeUnit.SECONDS)
            .build()
    }

    /** Refresh every placed widget in the background; [onDone] runs once when finished. */
    fun refreshAsync(context: Context, onDone: (() -> Unit)? = null) {
        val appContext = context.applicationContext
        val now = System.currentTimeMillis()
        // Coalesce bursts (onResume + refreshAll, or a push plus its silent widget wake).
        val shouldFetch = synchronized(gate) {
            if (now - lastRefreshRequestedAt < COALESCE_MS) {
                false
            } else {
                lastRefreshRequestedAt = now
                true
            }
        }
        if (!shouldFetch) {
            onDone?.invoke()
            return
        }
        try {
            executor.execute {
                try {
                    val fresh = runCatching { fetchAndStore(appContext) }.getOrDefault(false)
                    runCatching { renderAll(appContext, offline = !fresh) }
                    if (fresh) {
                        // Paint real previews of HTML panels after the data is shown.
                        runCatching { loadSnapshot(appContext)?.first?.widgets?.let { AgentWidgetPreviewRenderer.refresh(appContext, it) } }
                    }
                } catch (_: Throwable) {
                    // Best effort: keep showing the cached snapshot.
                } finally {
                    onDone?.invoke()
                }
            }
        } catch (_: Throwable) {
            onDone?.invoke()
        }
    }

    /** Blocking refresh for short-lived background handlers that cannot wait on the queue. */
    fun refreshNow(context: Context): Boolean {
        val appContext = context.applicationContext
        synchronized(gate) { lastRefreshRequestedAt = System.currentTimeMillis() }
        return try {
            val fresh = fetchAndStore(appContext)
            renderAll(appContext, offline = !fresh)
            fresh
        } catch (_: Throwable) {
            runCatching { renderAll(appContext, offline = true) }
            false
        }
    }

    /** Render the cached snapshot for the given (or all) widget instances. */
    fun renderAll(context: Context, offline: Boolean = false, widgetIds: IntArray? = null) {
        val appContext = context.applicationContext
        val manager = AppWidgetManager.getInstance(appContext) ?: return
        val ids = widgetIds ?: manager.getAppWidgetIds(ComponentName(appContext, AgentWidgetProvider::class.java))
        if (ids.isEmpty()) return
        val session = runCatching { SecureSessionStore(appContext).load() }.getOrNull()
        val signedOut = session == null
        val cached = if (signedOut) null else loadSnapshot(appContext)
        for (id in ids) {
            val views = AgentWidgetRenderer.build(
                context = appContext,
                widgetId = id,
                panelId = panelIdFor(appContext, id),
                snapshot = cached?.first,
                savedAtMs = cached?.second ?: 0L,
                signedOut = signedOut,
                offline = offline,
            )
            runCatching { manager.updateAppWidget(id, views) }
        }
        // The scrollable list pulls its rows from AgentWidgetService, so tell it
        // the cached snapshot changed after the views were rebound.
        runCatching { manager.notifyAppWidgetViewDataChanged(ids, R.id.widget_list) }
    }

    // --- Per-widget panel selection (each home-screen instance shows one panel) ---

    internal fun panelIdFor(context: Context, appWidgetId: Int): String? =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_PANEL_PREFIX + appWidgetId, null)
            ?.takeIf { it.isNotBlank() }

    internal fun savePanelId(context: Context, appWidgetId: Int, panelId: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY_PANEL_PREFIX + appWidgetId, panelId)
            .apply()
    }

    /** Remember the panel a pin request is for; the config screen preselects it. */
    fun setPendingPanel(context: Context, panelId: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY_PENDING_PANEL, panelId)
            .apply()
    }

    internal fun takePendingPanel(context: Context): String? {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val pending = prefs.getString(KEY_PENDING_PANEL, null)?.takeIf { it.isNotBlank() } ?: return null
        prefs.edit().remove(KEY_PENDING_PANEL).apply()
        return pending
    }

    /** Ask the launcher to pin a widget instance preselected for [panelId]. */
    fun requestPinPanel(context: Context, panelId: String): Boolean {
        setPendingPanel(context, panelId)
        val manager = AppWidgetManager.getInstance(context) ?: return false
        val provider = ComponentName(context, AgentWidgetProvider::class.java)
        return runCatching {
            manager.isRequestPinAppWidgetSupported && manager.requestPinAppWidget(provider, null, null)
        }.getOrDefault(false)
    }

    /** Forget cached teammate status when the user signs out. */
    fun clear(context: Context) {
        val appContext = context.applicationContext
        runCatching {
            appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .remove(KEY_SNAPSHOT)
                .remove(KEY_SAVED_AT)
                .commit()
        }
        runCatching { renderAll(appContext) }
    }

    private data class WidgetSession(val base: String, val accessKey: String, val cookie: String)

    private fun widgetSession(context: Context): WidgetSession? {
        val session = SecureSessionStore(context).load() ?: return null
        val base = runCatching { ServerUrlValidator.normalizeServerUrl(session.serverUrl) }.getOrNull() ?: return null
        return WidgetSession(base, session.accessKey?.trim().orEmpty(), session.cookie?.trim().orEmpty())
    }

    private fun Request.Builder.withWidgetAuth(session: WidgetSession): Request.Builder {
        if (session.accessKey.isNotEmpty()) {
            header("Authorization", "Bearer ${session.accessKey}")
            header("X-Gitu-Access-Key", session.accessKey)
        }
        if (session.cookie.isNotEmpty()) header("Cookie", session.cookie)
        return this
    }

    private fun fetchAndStore(context: Context): Boolean {
        val session = widgetSession(context) ?: return false
        val request = Request.Builder()
            .url("${session.base}/api/mobile/widget")
            .get()
            .header("Accept", "application/json")
            .withWidgetAuth(session)
            .build()
        val snapshot = httpClient.newCall(request).execute().use { response ->
            if (!response.isSuccessful) return@use null
            val body = response.body?.string().orEmpty()
            if (body.isBlank()) return@use null
            runCatching { json.decodeFromString<AgentWidgetSnapshot>(body) }.getOrNull()
        } ?: return false
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY_SNAPSHOT, json.encodeToString(snapshot))
            .putLong(KEY_SAVED_AT, System.currentTimeMillis())
            .commit()
        return true
    }

    /** Sandboxed HTML document for one widget app (already includes its SDK). */
    internal fun fetchWidgetHtml(context: Context, widgetId: String): String? {
        val session = widgetSession(context) ?: return null
        val request = Request.Builder()
            .url("${session.base}/api/cowork/widgets/$widgetId/app")
            .get()
            .header("Accept", "text/html")
            .withWidgetAuth(session)
            .build()
        return httpClient.newCall(request).execute().use { response ->
            if (!response.isSuccessful) return@use null
            response.body?.string()?.takeIf { it.isNotBlank() }
        }
    }

    /** Persisted widget-app state, as a JSON object literal, for the static preview. */
    internal fun fetchWidgetState(context: Context, widgetId: String): String? {
        val session = widgetSession(context) ?: return null
        val request = Request.Builder()
            .url("${session.base}/api/cowork/widgets/$widgetId/runtime")
            .post("{\"op\":\"state\"}".toRequestBody("application/json".toMediaType()))
            .header("Accept", "application/json")
            .withWidgetAuth(session)
            .build()
        return httpClient.newCall(request).execute().use { response ->
            if (!response.isSuccessful) return@use null
            val body = response.body?.string().orEmpty()
            val state = runCatching { json.parseToJsonElement(body).jsonObject["state"] as? JsonObject }.getOrNull()
            state?.toString() ?: "{}"
        }
    }

    internal fun cachedSnapshot(context: Context): AgentWidgetSnapshot? = loadSnapshot(context)?.first

    private fun loadSnapshot(context: Context): Pair<AgentWidgetSnapshot, Long>? {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_SNAPSHOT, null)?.takeIf { it.isNotBlank() } ?: return null
        val savedAt = prefs.getLong(KEY_SAVED_AT, 0L)
        val snapshot = runCatching { json.decodeFromString<AgentWidgetSnapshot>(raw) }.getOrNull() ?: return null
        return snapshot to savedAt
    }
}
