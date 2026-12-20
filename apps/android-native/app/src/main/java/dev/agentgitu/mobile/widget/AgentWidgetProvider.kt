package dev.agentgitu.mobile.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.os.Bundle

/** Home-screen widget listing every teammate with its live status. */
class AgentWidgetProvider : AppWidgetProvider() {

    companion object {
        const val ACTION_REFRESH = "dev.agentgitu.mobile.widget.ACTION_REFRESH"
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        // Paint the cached snapshot immediately, then fetch fresh status in the background.
        AgentWidgetUpdater.renderAll(context, widgetIds = appWidgetIds)
        AgentWidgetUpdater.refreshAsync(context)
    }

    override fun onAppWidgetOptionsChanged(context: Context, appWidgetManager: AppWidgetManager, appWidgetId: Int, newOptions: Bundle) {
        // Resizing changes how many teammate rows fit.
        AgentWidgetUpdater.renderAll(context, widgetIds = intArrayOf(appWidgetId))
    }

    override fun onEnabled(context: Context) {
        AgentWidgetUpdater.refreshAsync(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == ACTION_REFRESH) {
            val pendingResult = goAsync()
            AgentWidgetUpdater.renderAll(context)
            AgentWidgetUpdater.refreshAsync(context) {
                runCatching { pendingResult.finish() }
            }
            return
        }
        super.onReceive(context, intent)
    }
}
