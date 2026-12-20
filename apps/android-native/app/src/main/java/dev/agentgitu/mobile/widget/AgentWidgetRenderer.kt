package dev.agentgitu.mobile.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import dev.agentgitu.mobile.MainActivity
import dev.agentgitu.mobile.R
import dev.agentgitu.mobile.data.model.AgentWidgetItem
import dev.agentgitu.mobile.data.model.AgentWidgetSnapshot
import dev.agentgitu.mobile.push.PushDeepLink
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

/** Builds the RemoteViews for the "Agents" home-screen widget. */
internal object AgentWidgetRenderer {
    private const val COLOR_TEXT_PRIMARY = 0xFFFAFAFA.toInt()
    private const val COLOR_TEXT_SECONDARY = 0xFFA1A1AA.toInt()
    private const val COLOR_TEXT_MUTED = 0xFF7A7A85.toInt()
    private const val COLOR_WORKING = 0xFFFCD34D.toInt()
    private const val COLOR_ATTENTION = 0xFFFCA5A5.toInt()

    private const val HUB_REQUEST_CODE = 4101
    private const val REFRESH_REQUEST_CODE = 4102
    private const val CALL_REQUEST_CODE = 4103
    private const val ROW_REQUEST_BASE = 5000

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
        options: Bundle?,
        snapshot: AgentWidgetSnapshot?,
        savedAtMs: Long,
        signedOut: Boolean,
        offline: Boolean,
    ): RemoteViews {
        val views = RemoteViews(context.packageName, R.layout.widget_agents)
        val openHub = hubPendingIntent(context)

        views.setOnClickPendingIntent(R.id.widget_header, openHub)
        views.setOnClickPendingIntent(R.id.widget_refresh, refreshPendingIntent(context))
        views.removeAllViews(R.id.widget_rows)

        val agents = if (signedOut) emptyList() else snapshot?.agents.orEmpty()

        // Header summary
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
            else -> {
                val summary = AgentWidgetFormat.summary(agents)
                summaryText = summary.text
                summaryColor = toneColor(summary.tone)
            }
        }
        views.setTextViewText(R.id.widget_summary, summaryText)
        views.setTextColor(R.id.widget_summary, summaryColor)

        // Body: teammate rows or a single informative empty state
        if (agents.isEmpty()) {
            views.setViewVisibility(R.id.widget_rows, View.GONE)
            views.setViewVisibility(R.id.widget_empty, View.VISIBLE)
            val emptyTextRes = when {
                signedOut -> R.string.widget_signed_out
                snapshot == null && offline -> R.string.widget_unreachable
                snapshot == null -> R.string.widget_loading
                else -> R.string.widget_empty
            }
            views.setTextViewText(R.id.widget_empty, context.getString(emptyTextRes))
            views.setOnClickPendingIntent(R.id.widget_empty, openHub)
        } else {
            views.setViewVisibility(R.id.widget_empty, View.GONE)
            views.setViewVisibility(R.id.widget_rows, View.VISIBLE)
            val slots = AgentWidgetFormat.maxSlotsForHeight(widgetHeightDp(context, options))
            val window = AgentWidgetFormat.visibleWindow(agents, slots)
            for (item in window.shown) {
                val row = buildRow(context, item)
                val requestCode = ROW_REQUEST_BASE + (item.id.hashCode() and 0x0FFFFFFF)
                row.setOnClickPendingIntent(R.id.agent_row_root, conversationPendingIntent(context, item.conversationId, requestCode))
                views.addView(R.id.widget_rows, row)
            }
            if (window.hiddenCount > 0) {
                val more = RemoteViews(context.packageName, R.layout.widget_more_row)
                more.setTextViewText(R.id.widget_more, context.getString(R.string.widget_more_row, window.hiddenCount))
                more.setOnClickPendingIntent(R.id.widget_more, openHub)
                views.addView(R.id.widget_rows, more)
            }
        }

        // Footer: freshness hint + the Call P.A / Open app action
        val updatedText = if (savedAtMs > 0L && !signedOut) {
            val time = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(savedAtMs))
            if (offline) context.getString(R.string.widget_updated_offline, time)
            else context.getString(R.string.widget_updated, time)
        } else {
            ""
        }
        views.setTextViewText(R.id.widget_updated, updatedText)
        views.setTextColor(R.id.widget_updated, if (offline) COLOR_ATTENTION else COLOR_TEXT_MUTED)

        val callAgent = if (signedOut) null else AgentWidgetFormat.callAgent(agents)
        val callLabel = if (callAgent != null) {
            AgentWidgetFormat.callButtonLabel(callAgent)
        } else {
            context.getString(R.string.widget_open_app)
        }
        views.setTextViewText(R.id.widget_call, callLabel)
        views.setTextColor(R.id.widget_call, Color.parseColor("#18181B"))
        val callIntent = if (callAgent != null && callAgent.conversationId.isNotBlank()) {
            conversationPendingIntent(context, callAgent.conversationId, CALL_REQUEST_CODE)
        } else {
            openHub
        }
        views.setOnClickPendingIntent(R.id.widget_call, callIntent)

        return views
    }

    private fun buildRow(context: Context, item: AgentWidgetItem): RemoteViews {
        val row = RemoteViews(context.packageName, R.layout.widget_agent_row)
        val visual = AgentWidgetFormat.rowVisual(item)
        row.setTextViewText(R.id.agent_row_name, item.name.ifBlank { "Teammate" })
        row.setTextViewText(R.id.agent_row_status, visual.statusLine)
        row.setTextColor(R.id.agent_row_status, toneColor(visual.tone))
        row.setTextViewText(R.id.agent_row_badge, visual.badge)
        row.setTextColor(R.id.agent_row_badge, toneColor(visual.tone))
        val badgeBg = when (visual.tone) {
            WidgetTone.ATTENTION -> R.drawable.widget_badge_attention
            WidgetTone.WORKING -> R.drawable.widget_badge_working
            WidgetTone.IDLE -> R.drawable.widget_badge_idle
        }
        row.setInt(R.id.agent_row_badge, "setBackgroundResource", badgeBg)
        row.setImageViewBitmap(R.id.agent_row_avatar, avatarBitmap(item))
        return row
    }

    private fun toneColor(tone: WidgetTone): Int = when (tone) {
        WidgetTone.ATTENTION -> COLOR_ATTENTION
        WidgetTone.WORKING -> COLOR_WORKING
        WidgetTone.IDLE -> COLOR_TEXT_SECONDARY
    }

    private fun widgetHeightDp(context: Context, options: Bundle?): Int {
        if (options == null) return 0
        val landscape = context.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
        val primary = if (landscape) AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT else AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT
        val height = options.getInt(primary, 0)
        if (height > 0) return height
        return options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0)
    }

    private fun avatarBitmap(item: AgentWidgetItem): Bitmap {
        val key = "${item.avatar.color}|${item.name}"
        avatarCache[key]?.let { return it }
        if (avatarCache.size > 64) avatarCache.clear()
        val size = 72
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.color = parseAvatarColor(item.avatar.color, item.name)
        canvas.drawCircle(size / 2f, size / 2f, size / 2f, paint)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 3f
        paint.color = 0x33FFFFFF
        canvas.drawCircle(size / 2f, size / 2f, size / 2f - 2f, paint)
        val initial = item.name.trim().take(1).uppercase().ifBlank { "?" }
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

    private fun parseAvatarColor(raw: String, name: String): Int {
        val trimmed = raw.trim()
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

    private fun conversationPendingIntent(context: Context, conversationId: String, requestCode: Int): PendingIntent {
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
