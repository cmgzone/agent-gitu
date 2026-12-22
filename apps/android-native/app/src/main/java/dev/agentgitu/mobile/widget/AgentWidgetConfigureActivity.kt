package dev.agentgitu.mobile.widget

import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import dev.agentgitu.mobile.R
import dev.agentgitu.mobile.data.local.ThemePreference
import dev.agentgitu.mobile.data.model.AgentWidgetCard
import dev.agentgitu.mobile.ui.components.BadgeTone
import dev.agentgitu.mobile.ui.components.StitchBadge
import dev.agentgitu.mobile.ui.theme.AgentGituTheme
import dev.agentgitu.mobile.ui.theme.LocalStitchPalette

/**
 * Launcher-driven configuration for one home-screen widget instance: the user
 * picks which agent-built panel that instance shows. Also reachable later from
 * the gear in the widget header.
 */
class AgentWidgetConfigureActivity : ComponentActivity() {
    private var appWidgetId = AppWidgetManager.INVALID_APPWIDGET_ID

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        appWidgetId = intent?.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
            ?: AppWidgetManager.INVALID_APPWIDGET_ID
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish()
            return
        }
        // Cancel by default so backing out while adding a widget does not place it.
        setResult(RESULT_CANCELED)
        setContent {
            AgentGituTheme(preference = ThemePreference.DARK) {
                AgentWidgetConfigureScreen(
                    appWidgetId = appWidgetId,
                    onCancel = { finish() },
                    onConfirm = { panelId ->
                        AgentWidgetUpdater.savePanelId(this, appWidgetId, panelId)
                        AgentWidgetUpdater.renderAll(this, widgetIds = intArrayOf(appWidgetId))
                        setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId))
                        finish()
                    },
                )
            }
        }
    }
}

@Composable
private fun AgentWidgetConfigureScreen(
    appWidgetId: Int,
    onCancel: () -> Unit,
    onConfirm: (String) -> Unit,
) {
    val context = LocalContext.current
    val s = LocalStitchPalette.current
    var snapshot by remember { mutableStateOf(AgentWidgetUpdater.cachedSnapshot(context)) }
    var selected by remember {
        mutableStateOf(
            AgentWidgetUpdater.panelIdFor(context, appWidgetId)
                ?: AgentWidgetUpdater.takePendingPanel(context),
        )
    }
    var refreshing by remember { mutableStateOf(false) }
    val widgets = snapshot?.widgets.orEmpty()

    Surface(color = s.surface, modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(context.getString(R.string.widget_configure_title), style = MaterialTheme.typography.headlineSmall, color = s.onSurface)
            Text(context.getString(R.string.widget_configure_subtitle), style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
            TextButton(
                enabled = !refreshing,
                onClick = {
                    refreshing = true
                    AgentWidgetUpdater.refreshAsync(context) {
                        // onDone runs on the widget worker; UI state belongs on the main thread.
                        Handler(Looper.getMainLooper()).post {
                            snapshot = AgentWidgetUpdater.cachedSnapshot(context)
                            refreshing = false
                        }
                    }
                },
            ) {
                Text(
                    text = context.getString(if (refreshing) R.string.widget_configure_refreshing else R.string.widget_configure_refresh),
                    color = s.primary,
                )
            }

            if (widgets.isEmpty()) {
                Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.Center) {
                    Text(
                        text = context.getString(if (snapshot == null) R.string.widget_configure_signed_out else R.string.widget_configure_empty),
                        style = MaterialTheme.typography.bodySmall,
                        color = s.onSurfaceVariant,
                    )
                }
            } else {
                LazyColumn(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    items(widgets, key = { it.id }) { card ->
                        AgentWidgetChoiceRow(
                            card = card,
                            selected = selected == card.id,
                            onClick = { selected = card.id },
                        )
                    }
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = onCancel, modifier = Modifier.weight(1f)) {
                    Text(context.getString(R.string.widget_configure_cancel), color = s.onSurface)
                }
                Button(
                    onClick = { selected?.let(onConfirm) },
                    enabled = selected != null && widgets.any { it.id == selected },
                    modifier = Modifier.weight(1f),
                ) {
                    Text(context.getString(R.string.widget_configure_save))
                }
            }
        }
    }
}

@Composable
private fun AgentWidgetChoiceRow(card: AgentWidgetCard, selected: Boolean, onClick: () -> Unit) {
    val s = LocalStitchPalette.current
    val avatarColor = remember(card.id) {
        runCatching { android.graphics.Color.parseColor(card.authorColor ?: "#71717A") }.getOrDefault(0xFF71717A.toInt())
    }
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = if (selected) s.surfaceContainerHigh else s.surfaceContainerLow,
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(28.dp)
                    .clip(CircleShape)
                    .background(Color(avatarColor)),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = card.authorName.trim().take(1).uppercase().ifBlank { "?" },
                    style = MaterialTheme.typography.labelMedium,
                    color = Color.White,
                )
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(card.title.ifBlank { "Widget" }, style = MaterialTheme.typography.titleSmall, color = s.onSurface, maxLines = 1)
                Text(
                    text = widgetCardLine(card),
                    style = MaterialTheme.typography.labelSmall,
                    color = s.onSurfaceVariant,
                    maxLines = 1,
                )
            }
            StitchBadge(text = AgentWidgetFormat.kindLabel(card.kind), tone = BadgeTone.NEUTRAL)
            RadioButton(selected = selected, onClick = onClick)
        }
    }
}

private fun widgetCardLine(card: AgentWidgetCard): String {
    val author = card.authorName.ifBlank { "Teammate" }
    val preview = AgentWidgetFormat.previewLine(card)
    return "$author · $preview"
}
