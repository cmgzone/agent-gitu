package dev.agentgitu.mobile.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import dev.agentgitu.mobile.R
import dev.agentgitu.mobile.data.model.AgentWidgetCard
import dev.agentgitu.mobile.push.PushDeepLink

/**
 * Backs the scrollable widget list on the home screen. An unconfigured widget
 * lists every panel; a configured one shows that panel's full native content
 * (text, stats, checklist, progress, links) without needing a WebView.
 */
class AgentWidgetService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory =
        AgentWidgetFactory(
            context = applicationContext,
            appWidgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID),
        )
}

private sealed class RowContent {
    data class Summary(val card: AgentWidgetCard) : RowContent()
    data class Text(val text: String, val emphasis: Boolean) : RowContent()
    data class Stat(val label: String, val value: String) : RowContent()
    data class Check(val text: String, val done: Boolean) : RowContent()
    data class Progress(val label: String, val value: Int) : RowContent()
    data class Image(val widgetId: String) : RowContent()
}

private data class PanelRow(val content: RowContent, val conversationId: String, val widgetId: String)

internal class AgentWidgetFactory(
    private val context: Context,
    private val appWidgetId: Int,
) : RemoteViewsService.RemoteViewsFactory {
    private var rows: List<PanelRow> = emptyList()

    override fun onCreate() = Unit

    override fun onDataSetChanged() {
        val all = AgentWidgetUpdater.cachedSnapshot(context)?.widgets.orEmpty()
        val panelId = if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) null else AgentWidgetUpdater.panelIdFor(context, appWidgetId)
        val card = panelId?.let { id -> all.firstOrNull { it.id == id } }
        rows = when {
            // Unconfigured: keep the full lane so the widget is never blank.
            panelId == null -> all.map { PanelRow(RowContent.Summary(it), it.conversationId, it.id) }
            // Configured but the panel is gone: the widget header shows the missing state.
            card == null -> emptyList()
            card.kind.equals("app", ignoreCase = true) &&
                AgentWidgetPreviewRenderer.cachedBitmap(context, card.id) != null ->
                listOf(PanelRow(RowContent.Image(card.id), card.conversationId, card.id))
            else -> AgentWidgetFormat.panelLines(card).map { line ->
                val content = when (line) {
                    is AgentPanelLine.Text -> RowContent.Text(line.text, line.emphasis)
                    is AgentPanelLine.Stat -> RowContent.Stat(line.label, line.value)
                    is AgentPanelLine.Check -> RowContent.Check(line.text, line.done)
                    is AgentPanelLine.Progress -> RowContent.Progress(line.label, line.value)
                }
                PanelRow(content, card.conversationId, card.id)
            }
        }
    }

    override fun onDestroy() {
        rows = emptyList()
    }

    override fun getCount(): Int = rows.size

    override fun getViewAt(position: Int): RemoteViews? {
        val row = rows.getOrNull(position) ?: return null
        val views = when (val content = row.content) {
            is RowContent.Summary -> AgentWidgetRenderer.buildRow(context, content.card)

            is RowContent.Text -> RemoteViews(context.packageName, R.layout.widget_content_text).apply {
                setTextViewText(R.id.agent_row_root, content.text)
                setTextColor(R.id.agent_row_root, if (content.emphasis) 0xFFFAFAFA.toInt() else 0xFFA1A1AA.toInt())
            }

            is RowContent.Stat -> RemoteViews(context.packageName, R.layout.widget_content_stat).apply {
                setTextViewText(R.id.content_stat_label, content.label)
                setTextViewText(R.id.content_stat_value, content.value)
            }

            is RowContent.Check -> RemoteViews(context.packageName, R.layout.widget_content_check).apply {
                setTextViewText(R.id.content_check_mark, if (content.done) "✓" else "○")
                setTextColor(R.id.content_check_mark, if (content.done) 0xFF34D399.toInt() else 0xFF7A7A85.toInt())
                setTextViewText(R.id.content_check_text, content.text)
            }

            is RowContent.Progress -> RemoteViews(context.packageName, R.layout.widget_content_progress).apply {
                setTextViewText(R.id.content_progress_label, content.label)
                setTextViewText(R.id.content_progress_percent, "${content.value}%")
                setProgressBar(R.id.content_progress_bar, 100, content.value, false)
            }

            is RowContent.Image -> {
                val preview = AgentWidgetPreviewRenderer.cachedBitmap(context, content.widgetId) ?: return null
                RemoteViews(context.packageName, R.layout.widget_content_image).apply {
                    setImageViewBitmap(R.id.agent_row_root, preview)
                }
            }
        }
        // Collection items cannot own PendingIntents; this fill-in intent is
        // combined with the ListView template to open the owning conversation.
        views.setOnClickFillInIntent(
            R.id.agent_row_root,
            Intent()
                .putExtra(PushDeepLink.EXTRA_TARGET_ID, row.conversationId)
                .putExtra(PushDeepLink.EXTRA_WIDGET_ID, row.widgetId),
        )
        return views
    }

    override fun getLoadingView(): RemoteViews? = null

    override fun getViewTypeCount(): Int = 6

    override fun getItemId(position: Int): Long = position.toLong()

    override fun hasStableIds(): Boolean = false
}
