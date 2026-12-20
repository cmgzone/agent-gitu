package dev.agentgitu.mobile.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.view.View
import android.widget.RemoteViews
import dev.agentgitu.mobile.MainActivity
import dev.agentgitu.mobile.R
import dev.agentgitu.mobile.data.model.AgentWidgetCard
import dev.agentgitu.mobile.data.model.AgentWidgetSnapshot
import dev.agentgitu.mobile.push.PushDeepLink
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

/** Builds the RemoteViews for the agent-authored widgets panel. */
internal object AgentWidgetRenderer {
    private const val COLOR_TEXT_SECONDARY = 0xFFA1A1AA.toInt()
    private const val COLOR_TEXT_MUTED = 0xFF7A7A85.toInt()
    private const val COLOR_ATTENTION = 0xFFFCA5A5.toInt()

    private const val HUB_REQUEST_CODE = 4101
    private const val REFRESH_REQUEST_CODE = 4102
    private const val CALL_REQUEST_CODE = 4103
    private const val TEMPLATE_REQUEST_CODE = 4104
    private const val CONFIG_REQUEST_CODE = 4200

    private val avatarCache = ConcurrentHashMap<String, Bitmap>()
    private val fallbackColors = intArrayOf(
        0xFFF97316.toInt(),
        0xFF38BDF8.toInt(),
        0xFFA78BFA.toInt(),
        0xFF34D399.toInt(),
        0xFFF472B6.toInt(),
        0xFFFBBF24.toInt(),
    )

    fun build(
        context: Context,
        widgetId: Int,
        panelId: String?,
        snapshot: AgentWidgetSnapshot?,
        savedAtMs: Long,
        signedOut: Boolean,
        offline: Boolean,
    ): RemoteViews {
        val views = RemoteViews(context.packageName, R.layout.widget_agents)
        val openHub = hubPendingIntent(context)
        val configure = configurePendingIntent(context, widgetId)

        views.setOnClickPendingIntent(R.id.widget_header, openHub)
        views.setOnClickPendingIntent(R.id.widget_refresh, refreshPendingIntent(context))
        views.setOnClickPendingIntent(R.id.widget_config, configure)
        val adapterIntent = Intent(context, AgentWidgetService::class.java).apply {
            putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId)
            // Distinct data URI keeps each placed widget on its own adapter instance.
            data = Uri.parse(toUri(Intent.URI_INTENT_SCHEME))
        }
        views.setRemoteAdapter(R.id.widget_list, adapterIntent)
        views.setPendingIntentTemplate(R.id.widget_list, collectionTemplatePendingIntent(context))

        val widgets = if (signedOut) emptyList() else snapshot?.widgets.orEmpty()
        val configured = panelId != null
        val selected = panelId?.let { id -> widgets.firstOrNull { it.id == id } }

        views.setTextViewText(R.id.widget_title, selected?.title ?: context.getString(R.string.widget_title))

        val summaryText: String
        val summaryColor: Int
        when {
            signedOut -> {
                summaryText = "Sign in to connect"
                summaryColor = COLOR_TEXT_SECONDARY
            }
            snapshot == null && offline -> {
                summaryText = "Can't reach server"
                summaryColor = COLOR_ATTENTION
            }
            snapshot == null -> {
                summaryText = "Loading…"
                summaryColor = COLOR_TEXT_SECONDARY
            }
            selected != null -> {
                summaryText = "${AgentWidgetFormat.kindLabel(selected.kind)} · ${selected.authorName.ifBlank { "Teammate" }}"
                summaryColor = COLOR_TEXT_SECONDARY
            }
            else -> {
                summaryText = AgentWidgetFormat.summary(widgets, snapshot.widgetCount)
                summaryColor = COLOR_TEXT_SECONDARY
            }
        }
        views.setTextViewText(R.id.widget_summary, summaryText)
        views.setTextColor(R.id.widget_summary, summaryColor)

        if (widgets.isEmpty() || (configured && selected == null)) {
            views.setViewVisibility(R.id.widget_list, View.GONE)
            views.setViewVisibility(R.id.widget_empty, View.VISIBLE)
            val emptyTextRes = when {
                signedOut -> R.string.widget_signed_out
                snapshot == null && offline -> R.string.widget_unreachable
                snapshot == null -> R.string.widget_loading
                configured -> R.string.widget_panel_missing
                else -> R.string.widget_empty
            }
            views.setTextViewText(R.id.widget_empty, context.getString(emptyTextRes))
            views.setOnClickPendingIntent(
                R.id.widget_empty,
                if (configured && !signedOut) configure else openHub,
            )
        } else {
            views.setViewVisibility(R.id.widget_empty, View.GONE)
            views.setViewVisibility(R.id.widget_list, View.VISIBLE)
        }

        val updatedText = if (savedAtMs > 0L && !signedOut) {
            val time = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(savedAtMs))
            if (offline) context.getString(R.string.widget_updated_offline, time)
            else context.getString(R.string.widget_updated, time)
        } else {
            ""
        }
        views.setTextViewText(R.id.widget_updated, updatedText)
        views.setTextColor(R.id.widget_updated, if (offline) COLOR_ATTENTION else COLOR_TEXT_MUTED)

        val callAgent = if (signedOut) null else AgentWidgetFormat.callAgent(snapshot?.callAgent)
        views.setTextViewText(R.id.widget_call, AgentWidgetFormat.callButtonLabel(callAgent))
        views.setTextColor(R.id.widget_call, Color.parseColor("#18181B"))
        val callIntent = if (callAgent != null && callAgent.conversationId.isNotBlank()) {
            conversationPendingIntent(context, callAgent.conversationId, CALL_REQUEST_CODE)
        } else {
            openHub
        }
        views.setOnClickPendingIntent(R.id.widget_call, callIntent)

        return views
    }

    internal fun buildRow(context: Context, card: AgentWidgetCard): RemoteViews {
        val row = RemoteViews(context.packageName, R.layout.widget_agent_row)
        row.setTextViewText(R.id.agent_row_name, card.title.ifBlank { "Widget" })
        row.setTextViewText(R.id.agent_row_meta, AgentWidgetFormat.metaLine(card))
        row.setTextViewText(R.id.agent_row_status, AgentWidgetFormat.previewLine(card))
        row.setTextViewText(R.id.agent_row_badge, AgentWidgetFormat.kindLabel(card.kind))
        row.setTextColor(R.id.agent_row_status, COLOR_TEXT_SECONDARY)
        row.setTextColor(R.id.agent_row_badge, COLOR_TEXT_SECONDARY)
        row.setImageViewBitmap(R.id.agent_row_avatar, avatarBitmap(card.authorColor, card.authorName))
        return row
    }

    private fun avatarBitmap(colorRaw: String?, name: String): Bitmap {
        val key = "${colorRaw.orEmpty()}|$name"
        avatarCache[key]?.let { return it }
        if (avatarCache.size > 64) avatarCache.clear()
        val size = 72
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.color = parseAvatarColor(colorRaw, name)
        canvas.drawCircle(size / 2f, size / 2f, size / 2f, paint)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 3f
        paint.color = 0x33FFFFFF
        canvas.drawCircle(size / 2f, size / 2f, size / 2f - 2f, paint)
        val initial = name.trim().take(1).uppercase().ifBlank { "?" }
        val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = size * 0.46f
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            textAlign = Paint.Align.CENTER
        }
        val metrics = textPaint.fontMetrics
        val baseline = size / 2f - (metrics.ascent + metrics.descent) / 2f
        canvas.drawText(initial, size / 2f, baseline, textPaint)
        avatarCache[key] = bitmap
        return bitmap
    }

    private fun parseAvatarColor(raw: String?, name: String): Int {
        val trimmed = raw?.trim().orEmpty()
        if (trimmed.isNotEmpty()) {
            val hex = if (trimmed.startsWith("#")) trimmed else "#$trimmed"
            runCatching { Color.parseColor(hex) }.getOrNull()?.let { return it }
        }
        return fallbackColors[(name.hashCode() and 0x7FFFFFFF) % fallbackColors.size]
    }

    private fun baseActivityIntent(context: Context): Intent =
        Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }

    /** Template applied to every list row; rows fill in the conversation id.
     *  Do not pre-set EXTRA_TARGET_ID here: fillIn keeps template extras and
     *  would drop the row's value. */
    private fun collectionTemplatePendingIntent(context: Context): PendingIntent {
        val intent = baseActivityIntent(context).apply {
            putExtra(PushDeepLink.EXTRA_TARGET, "cowork")
        }
        val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
        return PendingIntent.getActivity(
            context,
            TEMPLATE_REQUEST_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or mutable,
        )
    }

    private fun hubPendingIntent(context: Context): PendingIntent {
        val intent = baseActivityIntent(context).apply {
            putExtra(PushDeepLink.EXTRA_TARGET, "home")
            putExtra(PushDeepLink.EXTRA_TARGET_ID, "")
        }
        return PendingIntent.getActivity(
            context,
            HUB_REQUEST_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    internal fun conversationPendingIntent(context: Context, conversationId: String, requestCode: Int): PendingIntent {
        if (conversationId.isBlank()) return hubPendingIntent(context)
        val intent = baseActivityIntent(context).apply {
            putExtra(PushDeepLink.EXTRA_TARGET, "cowork")
            putExtra(PushDeepLink.EXTRA_TARGET_ID, conversationId)
        }
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun configurePendingIntent(context: Context, widgetId: Int): PendingIntent {
        val intent = Intent(context, AgentWidgetConfigureActivity::class.java).apply {
            putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(
            context,
            CONFIG_REQUEST_CODE + widgetId,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun refreshPendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, AgentWidgetProvider::class.java).setAction(AgentWidgetProvider.ACTION_REFRESH)
        return PendingIntent.getBroadcast(
            context,
            REFRESH_REQUEST_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }
}
