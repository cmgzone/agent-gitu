package dev.agentgitu.mobile.ui.screens

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.webkit.JavascriptInterface
import android.widget.Toast
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AddToHomeScreen
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.KeyboardArrowLeft
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import dev.agentgitu.mobile.R
import dev.agentgitu.mobile.data.model.CoworkWidget
import dev.agentgitu.mobile.ui.components.BadgeTone
import dev.agentgitu.mobile.ui.components.StitchBadge
import dev.agentgitu.mobile.ui.theme.LocalStitchPalette
import dev.agentgitu.mobile.ui.viewmodel.GituAppViewModel
import dev.agentgitu.mobile.widget.AgentWidgetUpdater
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlin.math.roundToInt

/**
 * Full panel view for one agent-authored cowork widget, mirroring the web app's
 * widget lane: native cards for data widgets and a sandboxed WebView runtime for
 * interactive HTML apps.
 */
@Composable
fun WidgetPanelDialog(widget: CoworkWidget, vm: GituAppViewModel, onDismiss: () -> Unit) {
    val s = LocalStitchPalette.current
    val context = LocalContext.current
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            color = s.surfaceContainerLowest,
            border = BorderStroke(1.dp, s.outlineVariant),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp),
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onDismiss, modifier = Modifier.size(30.dp)) {
                        Icon(Icons.Default.KeyboardArrowLeft, contentDescription = "Back", tint = s.onSurface)
                    }
                    Text(
                        text = widget.title.ifBlank { "Widget" },
                        style = MaterialTheme.typography.titleMedium,
                        color = s.onSurface,
                        modifier = Modifier
                            .weight(1f)
                            .padding(horizontal = 6.dp),
                        maxLines = 1,
                    )
                    StitchBadge(text = widget.kind.uppercase(), tone = BadgeTone.NEUTRAL)
                    IconButton(
                        onClick = {
                            val pinned = AgentWidgetUpdater.requestPinPanel(context, widget.id)
                            if (!pinned) {
                                Toast.makeText(context, context.getString(R.string.widget_pin_unavailable), Toast.LENGTH_LONG).show()
                            }
                        },
                        modifier = Modifier.size(30.dp),
                    ) {
                        Icon(
                            Icons.Default.AddToHomeScreen,
                            contentDescription = "Pin panel to home screen",
                            tint = s.onSurfaceVariant,
                            modifier = Modifier.size(17.dp),
                        )
                    }
                    IconButton(
                        onClick = {
                            vm.deleteWidget(widget.id)
                            onDismiss()
                        },
                        modifier = Modifier.size(30.dp),
                    ) {
                        Icon(Icons.Default.DeleteOutline, contentDescription = "Delete widget", tint = s.error, modifier = Modifier.size(17.dp))
                    }
                }
                if (widget.kind == "app") {
                    WidgetAppFrame(widget = widget, vm = vm, onActionStaged = onDismiss)
                } else {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(max = 440.dp)
                            .verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        WidgetNativeBody(widget = widget, vm = vm)
                    }
                }
            }
        }
    }
}

@Composable
private fun WidgetNativeBody(widget: CoworkWidget, vm: GituAppViewModel) {
    val s = LocalStitchPalette.current
    val context = LocalContext.current
    val data = widget.data
    when (widget.kind) {
        "list" -> {
            val items = data.array("items")
            if (items.isEmpty()) {
                Text("This checklist is empty.", style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
            }
            items.forEachIndexed { index, element ->
                val item = element as? JsonObject ?: return@forEachIndexed
                val done = (item["done"] as? JsonPrimitive)?.booleanOrNull == true
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { vm.toggleWidgetChecklist(widget.id, index, !done) },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Checkbox(checked = done, onCheckedChange = { vm.toggleWidgetChecklist(widget.id, index, it) })
                    Text(item.text("text").orEmpty(), style = MaterialTheme.typography.bodySmall, color = s.onSurface)
                }
            }
        }

        "stats" -> {
            val items = data.array("items")
            if (items.isEmpty()) {
                Text("No stats yet.", style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
            }
            items.forEach { element ->
                val item = element as? JsonObject ?: return@forEach
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(item.text("label").orEmpty(), style = MaterialTheme.typography.labelMedium, color = s.onSurfaceVariant)
                    Text(item.text("value").orEmpty(), style = MaterialTheme.typography.titleMedium, color = s.onSurface)
                }
            }
        }

        "progress" -> {
            val label = data.text("label").orEmpty().ifBlank { "Progress" }
            val value = ((data["value"] as? JsonPrimitive)?.contentOrNull?.toFloatOrNull() ?: 0f).coerceIn(0f, 100f)
            Text("$label · ${value.roundToInt()}%", style = MaterialTheme.typography.labelMedium, color = s.onSurfaceVariant)
            LinearProgressIndicator(
                progress = { value / 100f },
                modifier = Modifier.fillMaxWidth(),
                color = s.primary,
                trackColor = s.surfaceContainerLow,
            )
        }

        "links" -> {
            val items = data.array("items")
            if (items.isEmpty()) {
                Text("No links yet.", style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
            }
            items.forEach { element ->
                val item = element as? JsonObject ?: return@forEach
                val url = item.text("url") ?: item.text("href")
                TextButton(onClick = { if (!url.isNullOrBlank()) openExternal(context, url) }) {
                    Text(item.text("title") ?: item.text("label") ?: url ?: "Open link", color = s.primary)
                }
            }
        }

        "rich" -> {
            data.text("text")?.takeIf { it.isNotBlank() }?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = s.onSurface)
            }
            data.array("stats").forEach { element ->
                val item = element as? JsonObject ?: return@forEach
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(item.text("label").orEmpty(), style = MaterialTheme.typography.labelMedium, color = s.onSurfaceVariant)
                    Text(item.text("value").orEmpty(), style = MaterialTheme.typography.labelLarge, color = s.onSurface)
                }
            }
            data.array("schedule").forEach { element ->
                val item = element as? JsonObject ?: return@forEach
                Column {
                    Text(item.text("label").orEmpty(), style = MaterialTheme.typography.labelMedium, color = s.onSurface)
                    item.text("when")?.takeIf { it.isNotBlank() }?.let {
                        Text(it, style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                    }
                }
            }
        }

        else -> Text(
            widgetCardPreview(widget),
            style = MaterialTheme.typography.bodySmall,
            color = s.onSurfaceVariant,
        )
    }
}

@Composable
private fun WidgetAppFrame(widget: CoworkWidget, vm: GituAppViewModel, onActionStaged: () -> Unit) {
    val s = LocalStitchPalette.current
    var html by remember(widget.id) { mutableStateOf<String?>(null) }
    var failed by remember(widget.id) { mutableStateOf(false) }
    LaunchedEffect(widget.id) {
        val loaded = vm.widgetAppHtml(widget.id)
        if (loaded == null) failed = true else html = loaded
    }
    when {
        failed -> Text(
            "This widget app could not be loaded.",
            style = MaterialTheme.typography.bodySmall,
            color = s.error,
        )
        html == null -> Box(modifier = Modifier.fillMaxWidth().height(200.dp), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(color = s.primary)
        }
        else -> WidgetAppWebView(html = html!!, widget = widget, vm = vm, onActionStaged = onActionStaged)
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun WidgetAppWebView(html: String, widget: CoworkWidget, vm: GituAppViewModel, onActionStaged: () -> Unit) {
    val scope = rememberCoroutineScope()
    val document = remember(html) { injectWidgetBridge(html) }
    key(widget.id) {
        AndroidView(
            modifier = Modifier
                .fillMaxWidth()
                .height(470.dp),
            factory = { context ->
                WebView(context).apply {
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = false
                    settings.allowFileAccess = false
                    settings.allowContentAccess = false
                    // Agent-authored HTML must never reach the network or the app's session.
                    settings.blockNetworkLoads = true
                    settings.javaScriptCanOpenWindowsAutomatically = false
                    settings.mediaPlaybackRequiresUserGesture = true
                    webViewClient = WebViewClient()
                    addJavascriptInterface(WidgetAppBridge(scope, this, widget, vm, onActionStaged), "GituBridge")
                    loadDataWithBaseURL(null, document, "text/html", "utf-8", null)
                }
            },
        )
    }
}

/** Limits what agent-authored widget code can ask the host to do. */
class WidgetAppBridge(
    private val scope: CoroutineScope,
    private val webView: WebView,
    private val widget: CoworkWidget,
    private val vm: GituAppViewModel,
    private val onActionStaged: () -> Unit,
) {
    @JavascriptInterface
    fun rpc(id: String, method: String, payloadJson: String) {
        scope.launch(Dispatchers.Main) {
            val payload = runCatching { Json.parseToJsonElement(payloadJson) as? JsonObject }.getOrNull() ?: JsonObject(emptyMap())
            var result: JsonElement = JsonNull
            var error: String? = null
            when (method) {
                "resize" -> result = JsonPrimitive(true)

                "agent" -> {
                    val name = (payload["name"] as? JsonPrimitive)?.contentOrNull
                    val action = widget.data.array("actions")
                        .firstOrNull { ((it as? JsonObject)?.get("name") as? JsonPrimitive)?.contentOrNull == name } as? JsonObject
                    val prompt = action?.text("prompt")
                    if (prompt.isNullOrBlank()) {
                        error = "Unknown widget action"
                    } else {
                        vm.stageWidgetAction(prompt)
                        result = JsonObject(mapOf("staged" to JsonPrimitive(true)))
                        onActionStaged()
                    }
                }

                "state", "saveState", "fetch" -> {
                    val response = vm.widgetRuntime(
                        widgetId = widget.id,
                        op = method,
                        state = payload,
                        name = (payload["name"] as? JsonPrimitive)?.contentOrNull,
                        params = payload["params"] as? JsonObject,
                    )
                    if (response == null) {
                        error = "Widget request failed"
                    } else {
                        result = if (method == "fetch") response["data"] ?: JsonNull else response["state"] ?: JsonNull
                    }
                }

                else -> error = "Unsupported widget request"
            }
            val reply = buildString {
                append("window.__gituReply && window.__gituReply(")
                append(JsonPrimitive(id))
                append(", ")
                append(result)
                append(", ")
                append(error?.let { JsonPrimitive(it) } ?: JsonNull)
                append(");")
            }
            webView.evaluateJavascript(reply, null)
        }
    }
}

private fun injectWidgetBridge(html: String): String {
    val shim = """<script>(function(){
  window.__gituReply = function(id, result, error){ window.postMessage({ type:'gitu-widget-result', id:id, result:result, error: error || undefined }, '*'); };
  window.addEventListener('message', function(event){
    var message = event.data;
    if (!message || message.type !== 'gitu-widget' || typeof message.id !== 'string') return;
    try { window.GituBridge.rpc(message.id, String(message.method || ''), JSON.stringify(message.payload || {})); }
    catch (error) { window.__gituReply(message.id, null, String((error && error.message) || error)); }
  });
})();</script>"""
    val head = Regex("<head(?:\\s[^>]*)?>", RegexOption.IGNORE_CASE).find(html)
    return if (head == null) shim + html else html.substring(0, head.range.last + 1) + shim + html.substring(head.range.last + 1)
}

/** Short human-readable summary for a widget card; never raw JSON or HTML. */
internal fun widgetCardPreview(widget: CoworkWidget): String {
    val data = widget.data
    val text = when (widget.kind) {
        "stats" -> data.array("items").mapNotNull { element ->
            val item = element as? JsonObject ?: return@mapNotNull null
            listOfNotNull(item.text("label"), item.text("value")).joinToString(": ").takeIf { it.isNotBlank() }
        }.joinToString(" · ")
        "progress" -> {
            val label = data.text("label").orEmpty().ifBlank { "Progress" }
            val value = ((data["value"] as? JsonPrimitive)?.contentOrNull ?: "0").toFloatOrNull()?.roundToInt() ?: 0
            "$label · ${value.coerceIn(0, 100)}%"
        }
        "links" -> data.array("items").mapNotNull { element ->
            val item = element as? JsonObject ?: return@mapNotNull null
            item.text("title") ?: item.text("label") ?: item.text("url")
        }.joinToString(" · ")
        "rich" -> listOfNotNull(data.text("text"), data.text("summary")).joinToString(" · ")
        "app" -> "Interactive app · tap to open"
        else -> data.text("text") ?: data.text("value") ?: ""
    }
    return text.trim().ifBlank { "Tap to open" }
}

private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.contentOrNull

private fun JsonObject.array(key: String): JsonArray = this[key] as? JsonArray ?: JsonArray(emptyList())

private fun openExternal(context: Context, raw: String) {
    val uri = runCatching { Uri.parse(raw) }.getOrNull() ?: return
    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}
