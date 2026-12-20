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
 * Backs the scrollable widget list on the home screen, so every agent-built
 * widget stays reachable no matter how tall the launcher makes the widget.
 */
class AgentWidgetService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory =
        AgentWidgetFactory(
            context = applicationContext,
            appWidgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID),
        )
}

internal class AgentWidgetFactory(
    private val context: Context,
    private val appWidgetId: Int,
) : RemoteViewsService.RemoteViewsFactory {
    private var widgets: List<AgentWidgetCard> = emptyList()

    override fun onCreate() = Unit

    override fun onDataSetChanged() {
        val all = AgentWidgetUpdater.cachedSnapshot(context)?.widgets.orEmpty()
        val panelId = if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) null else AgentWidgetUpdater.panelIdFor(context, appWidgetId)
        // A configured home-screen widget shows only its chosen panel; an
        // unconfigured one keeps the full lane so it is never blank.
        widgets = if (panelId == null) all else all.filter { it.id == panelId }
    }

    override fun onDestroy() {
        widgets = emptyList()
    }

    override fun getCount(): Int = widgets.size

    override fun getViewAt(position: Int): RemoteViews? {
        val card = widgets.getOrNull(position) ?: return null
        val row = AgentWidgetRenderer.buildRow(context, card)
        // Collection items cannot own PendingIntents; the ListView template plus
        // this fill-in intent decides which conversation opens.
        row.setOnClickFillInIntent(
            R.id.agent_row_root,
            Intent().putExtra(PushDeepLink.EXTRA_TARGET_ID, card.conversationId),
        )
        return row
    }

    override fun getLoadingView(): RemoteViews? = null

    override fun getViewTypeCount(): Int = 1

    override fun getItemId(position: Int): Long = position.toLong()

    override fun hasStableIds(): Boolean = false
}
