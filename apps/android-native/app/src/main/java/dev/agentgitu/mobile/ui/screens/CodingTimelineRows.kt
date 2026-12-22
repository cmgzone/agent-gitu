package dev.agentgitu.mobile.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.agentgitu.mobile.ui.components.*
import dev.agentgitu.mobile.ui.theme.LocalStitchPalette

/**
 * Rows for the inline coding timeline. Each one mirrors a row the web coding
 * page renders (tool group, narration, evidence, refusal) in the Stitch
 * language the rest of the native app uses.
 */

@Composable
internal fun CodingAgentRow(
    item: CodingTimelineItem.Agent,
    coderName: String,
    modelLabel: String?,
    onQuote: (String) -> Unit,
    onOpenFullView: (String) -> Unit,
    onSendAction: (String) -> Unit,
    onOpenRun: (String) -> Unit,
    onCopy: (String) -> Unit,
) {
    val s = LocalStitchPalette.current
    var menuOpen by remember(item.key) { mutableStateOf(false) }
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            Text(coderName, style = MaterialTheme.typography.labelMedium, color = s.onSurface)
            Text(
                text = "• ${if (item.streaming) "writing" else modelLabel?.takeIf { it.isNotBlank() } ?: "reply"}",
                style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                color = if (item.streaming) s.primary else s.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (item.streaming) {
                StreamingDots(s.primary)
            }
        }

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .animateContentSize()
                .clip(RoundedCornerShape(topStart = 6.dp, topEnd = 18.dp, bottomStart = 18.dp, bottomEnd = 18.dp))
                .background(s.surfaceContainerLowest)
                .border(
                    width = 1.dp,
                    color = if (item.streaming) s.primary.copy(alpha = 0.28f) else s.outlineVariant,
                    shape = RoundedCornerShape(topStart = 6.dp, topEnd = 18.dp, bottomStart = 18.dp, bottomEnd = 18.dp),
                )
                .padding(horizontal = 13.dp, vertical = 10.dp),
        ) {
            if (item.streaming) {
                StreamingReplyText(
                    text = item.text,
                    color = s.onSurface,
                    caretColor = s.primary,
                )
            } else {
                RichChatMessageContent(
                    rawText = item.text,
                    baseColor = s.onSurface,
                    onSendAction = onSendAction,
                    onOpenRun = onOpenRun,
                )
            }
        }

        if (!item.streaming) {
            Box {
                Row(
                    modifier = Modifier
                        .clip(CircleShape)
                        .clickable { menuOpen = true }
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        imageVector = Icons.Default.MoreHoriz,
                        contentDescription = "Message actions",
                        tint = s.onSurfaceVariant,
                        modifier = Modifier.size(16.dp),
                    )
                }
                DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                    DropdownMenuItem(
                        text = { Text("Copy") },
                        leadingIcon = { Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp)) },
                        onClick = {
                            menuOpen = false
                            onCopy(item.text)
                        },
                    )
                    DropdownMenuItem(
                        text = { Text("Open full view") },
                        leadingIcon = { Icon(Icons.Default.OpenInFull, contentDescription = null, modifier = Modifier.size(16.dp)) },
                        onClick = {
                            menuOpen = false
                            onOpenFullView(item.text)
                        },
                    )
                    DropdownMenuItem(
                        text = { Text("Quote in composer") },
                        leadingIcon = { Icon(Icons.Default.FormatQuote, contentDescription = null, modifier = Modifier.size(16.dp)) },
                        onClick = {
                            menuOpen = false
                            onQuote(item.text)
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun StreamingDots(color: Color) {
    val transition = rememberInfiniteTransition(label = "streamDots")
    val phase by transition.animateFloat(
        initialValue = 0f,
        targetValue = 3f,
        animationSpec = infiniteRepeatable(tween(950, easing = LinearEasing)),
        label = "streamDotPhase",
    )
    Row(
        horizontalArrangement = Arrangement.spacedBy(2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        for (index in 0..2) {
            val distance = kotlin.math.abs(phase - index)
            val alpha = (1f - distance.coerceAtMost(1f)) * 0.65f + 0.25f
            Box(
                modifier = Modifier
                    .size(3.dp)
                    .clip(CircleShape)
                    .background(color.copy(alpha = alpha)),
            )
        }
    }
}

@Composable
private fun StreamingReplyText(text: String, color: Color, caretColor: Color) {
    val transition = rememberInfiniteTransition(label = "streamCaret")
    val caretAlpha by transition.animateFloat(
        initialValue = 1f,
        targetValue = 0.12f,
        animationSpec = infiniteRepeatable(tween(520, easing = LinearEasing), RepeatMode.Reverse),
        label = "streamCaretAlpha",
    )
    Text(
        text = buildAnnotatedString {
            append(text)
            withStyle(SpanStyle(color = caretColor.copy(alpha = caretAlpha))) { append(" ▍") }
        },
        style = MaterialTheme.typography.bodySmall.copy(fontSize = 13.5.sp, lineHeight = 20.sp),
        color = color,
    )
}

@Composable
private fun PulsingStatusDot(color: Color, active: Boolean, size: Dp = 7.dp) {
    if (active) {
        val transition = rememberInfiniteTransition(label = "statusDot")
        val alpha by transition.animateFloat(
            initialValue = 0.35f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(tween(650, easing = LinearEasing), RepeatMode.Reverse),
            label = "statusDotAlpha",
        )
        val scale by transition.animateFloat(
            initialValue = 0.85f,
            targetValue = 1.15f,
            animationSpec = infiniteRepeatable(tween(650, easing = LinearEasing), RepeatMode.Reverse),
            label = "statusDotScale",
        )
        Box(
            modifier = Modifier
                .size(size)
                .graphicsLayer {
                    scaleX = scale
                    scaleY = scale
                    this.alpha = alpha
                }
                .clip(CircleShape)
                .background(color),
        )
    } else {
        Box(
            modifier = Modifier
                .size(size)
                .clip(CircleShape)
                .background(color),
        )
    }
}

@Composable
internal fun CodingToolGroupRow(item: CodingTimelineItem.Tools) {
    val s = LocalStitchPalette.current
    val working = item.rows.any { it.status == CodingToolStatus.RUNNING }
    val troubled = item.rows.any {
        it.status == CodingToolStatus.ERROR || it.status == CodingToolStatus.DENIED ||
            it.status == CodingToolStatus.BLOCKED || it.status == CodingToolStatus.INTERRUPTED
    }
    var open by remember(item.key) { mutableStateOf(working || troubled) }
    val current = item.rows.lastOrNull { it.status == CodingToolStatus.RUNNING } ?: item.rows.lastOrNull()
    val files = item.rows.mapNotNull { it.path }.distinct()
    val added = item.rows.sumOf { it.linesAdded }
    val removed = item.rows.sumOf { it.linesRemoved }
    val dotColor = when {
        working -> s.primary
        troubled -> s.error
        else -> s.success
    }
    val stateLabel = when {
        working -> if (item.rows.count { it.status == CodingToolStatus.RUNNING } > 1) "${item.rows.count { it.status == CodingToolStatus.RUNNING }} working" else "Working"
        troubled -> "Needs attention"
        else -> "Complete"
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .animateContentSize()
            .clip(RoundedCornerShape(16.dp))
            .background(s.surfaceContainerLowest)
            .border(1.dp, s.outlineVariant, RoundedCornerShape(16.dp)),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable { open = !open }
                .padding(horizontal = 12.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            PulsingStatusDot(color = dotColor, active = working)
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(
                    text = codingToolActivityHint(current?.toolKey.orEmpty(), working),
                    style = MaterialTheme.typography.labelMedium,
                    color = s.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                val hint = current?.reason.orEmpty()
                if (hint.isNotBlank()) {
                    Text(
                        text = hint,
                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                        color = s.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (files.isNotEmpty()) {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("${files.size}f", style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp), color = s.onSurfaceVariant)
                    if (added > 0) Text("+$added", style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp), color = s.success)
                    if (removed > 0) Text("−$removed", style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp), color = s.error)
                }
            }
            Text(
                text = "${item.rows.size}",
                style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp),
                color = s.onSurfaceVariant,
            )
            if (stateLabel.isNotBlank()) {
                Text(stateLabel, style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp), color = dotColor)
            }
            Icon(
                imageVector = if (open) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                contentDescription = null,
                tint = s.onSurfaceVariant,
                modifier = Modifier.size(15.dp),
            )
        }
        AnimatedVisibility(
            visible = open,
            enter = expandVertically() + fadeIn(),
            exit = shrinkVertically() + fadeOut(),
        ) {
            Column(
                modifier = Modifier.padding(start = 10.dp, end = 10.dp, bottom = 10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                item.rows.forEach { row -> CodingToolRowCard(row) }
            }
        }
    }
}

@Composable
private fun CodingToolRowCard(row: CodingToolRow) {
    val s = LocalStitchPalette.current
    val hasBody = row.output.isNotBlank() || row.diff.isNotEmpty()
    var open by remember(row.key) { mutableStateOf(hasBody && row.status != CodingToolStatus.RUNNING) }
    val statusColor = when (row.status) {
        CodingToolStatus.RUNNING -> s.primary
        CodingToolStatus.OK -> s.success
        CodingToolStatus.ERROR, CodingToolStatus.DENIED -> s.error
        CodingToolStatus.BLOCKED, CodingToolStatus.INTERRUPTED -> s.warning
    }
    val statusLabel = when (row.status) {
        CodingToolStatus.RUNNING -> "working"
        CodingToolStatus.OK -> "✓ ok"
        CodingToolStatus.ERROR -> "✕ error"
        CodingToolStatus.DENIED -> "✕ denied"
        CodingToolStatus.BLOCKED -> "✕ blocked"
        CodingToolStatus.INTERRUPTED -> "interrupted"
    }
    val duration = row.durationMs?.let { ms -> if (ms < 1000) "${ms}ms" else String.format("%.1fs", ms / 1000.0) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .animateContentSize()
            .clip(RoundedCornerShape(12.dp))
            .background(s.surfaceContainerLow)
            .border(1.dp, if (row.status == CodingToolStatus.RUNNING) s.outlineVariant else statusColor.copy(alpha = 0.32f), RoundedCornerShape(12.dp)),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(enabled = hasBody) { open = !open }
                .padding(horizontal = 9.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(7.dp),
        ) {
            Icon(
                imageVector = toolKindIcon(row.kind),
                contentDescription = null,
                tint = statusColor,
                modifier = Modifier.size(14.dp),
            )
            Text(
                text = row.summary,
                style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.5.sp),
                color = s.onSurface,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            if (row.path != null && (row.linesAdded > 0 || row.linesRemoved > 0)) {
                Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                    if (row.linesAdded > 0) Text("+${row.linesAdded}", style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp), color = s.success)
                    if (row.linesRemoved > 0) Text("−${row.linesRemoved}", style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp), color = s.error)
                }
            }
            if (row.exitCode != null) {
                Text(
                    text = "exit ${row.exitCode}",
                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.5.sp),
                    color = if (row.exitCode == 0) s.onSurfaceVariant else s.error,
                )
            }
            if (duration != null) {
                Text(duration, style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.5.sp), color = s.onSurfaceVariant)
            }
            Text(statusLabel, style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp), color = statusColor)
            if (hasBody) {
                Icon(
                    imageVector = if (open) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                    contentDescription = null,
                    tint = s.onSurfaceVariant,
                    modifier = Modifier.size(14.dp),
                )
            }
        }
        AnimatedVisibility(
            visible = open && hasBody,
            enter = expandVertically() + fadeIn(),
            exit = shrinkVertically() + fadeOut(),
        ) {
            Column(
                modifier = Modifier.padding(start = 9.dp, end = 9.dp, bottom = 9.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                if (row.diff.isNotEmpty()) {
                    DiffBlock(row.diff)
                } else {
                    OutputBlock(row.output, row.patch)
                }
                if (row.path != null) {
                    Text(
                        text = row.path,
                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace, fontSize = 10.sp),
                        color = s.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

private fun toolKindIcon(kind: String) = when (kind) {
    "shell" -> Icons.Default.Terminal
    "read" -> Icons.Default.Description
    "edit" -> Icons.Default.Edit
    "list" -> Icons.Default.FolderOpen
    "search" -> Icons.Default.Search
    "web", "browser" -> Icons.Default.Language
    else -> Icons.Default.Build
}

@Composable
private fun OutputBlock(text: String, patch: Boolean) {
    val s = LocalStitchPalette.current
    val lines = text.split('\n')
    var expanded by remember(text) { mutableStateOf(false) }
    val shown = if (expanded || lines.size <= 8) lines else lines.take(6)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .background(s.surfaceContainer)
            .padding(8.dp),
        verticalArrangement = Arrangement.spacedBy(1.dp),
    ) {
        shown.forEach { line ->
            val color = when {
                !patch -> s.onSurfaceVariant
                line.startsWith("+") && !line.startsWith("+++") -> s.success
                line.startsWith("-") && !line.startsWith("---") -> s.error
                line.startsWith("@@") || line.startsWith("diff --git") -> s.primary
                else -> s.onSurfaceVariant
            }
            Text(
                text = line.ifEmpty { " " },
                style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace, fontSize = 10.5.sp, lineHeight = 14.sp),
                color = color,
            )
        }
        if (lines.size > 8) {
            Text(
                text = if (expanded) "Show less" else "Show ${lines.size - 6} more lines…",
                style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                color = s.primary,
                modifier = Modifier
                    .clickable { expanded = !expanded }
                    .padding(top = 3.dp),
            )
        }
    }
}

@Composable
private fun DiffBlock(diff: List<CodingDiffLine>) {
    val s = LocalStitchPalette.current
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .background(s.surfaceContainer)
            .padding(8.dp),
        verticalArrangement = Arrangement.spacedBy(1.dp),
    ) {
        diff.take(200).forEach { line ->
            val gap = line.kind == "context" && Regex("^… \\d+ (unchanged|more diff)").containsMatchIn(line.text)
            val color = when {
                gap -> s.outline
                line.kind == "add" -> s.success
                line.kind == "remove" -> s.error
                else -> s.onSurfaceVariant
            }
            val mark = when (line.kind) {
                "add" -> "+"
                "remove" -> "-"
                else -> ""
            }
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    text = (line.newLine ?: line.oldLine)?.toString().orEmpty().padStart(4),
                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace, fontSize = 10.sp),
                    color = s.outline,
                )
                Text(
                    text = "$mark${line.text}",
                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace, fontSize = 10.5.sp, lineHeight = 14.sp),
                    color = color,
                )
            }
        }
    }
}

@Composable
internal fun CodingMetaRow(item: CodingTimelineItem.Meta) {
    val s = LocalStitchPalette.current
    val tint = when (item.tone) {
        CodingTone.OK -> s.success
        CodingTone.WARN -> s.warning
        CodingTone.BAD -> s.error
        CodingTone.NOTE -> s.onSurfaceVariant
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 2.dp, vertical = 1.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Box(
            modifier = Modifier
                .padding(top = 5.dp)
                .size(6.dp)
                .clip(CircleShape)
                .background(tint),
        )
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(item.label, style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp, fontWeight = FontWeight.SemiBold), color = s.onSurface)
                if (item.repeats > 1) {
                    Text(
                        text = "×${item.repeats}",
                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.5.sp),
                        color = s.onSurfaceVariant,
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(s.surfaceContainerLow)
                            .padding(horizontal = 5.dp, vertical = 1.dp),
                    )
                }
                if (!item.detail.isNullOrBlank()) {
                    Text(item.detail, style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp), color = s.onSurfaceVariant)
                }
            }
            if (item.body.isNotBlank()) {
                Text(
                    text = item.body,
                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, lineHeight = 16.sp),
                    color = s.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
internal fun CodingEvidenceRow(item: CodingTimelineItem.Evidence) {
    val s = LocalStitchPalette.current
    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(9.dp))
            .background(if (item.passed) s.successContainer.copy(alpha = 0.22f) else s.errorContainer.copy(alpha = 0.30f))
            .border(1.dp, (if (item.passed) s.success else s.error).copy(alpha = 0.35f), RoundedCornerShape(9.dp))
            .padding(horizontal = 8.dp, vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = if (item.passed) "✓ PASS" else "✕ FAIL",
            style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp, fontWeight = FontWeight.Bold),
            color = if (item.passed) s.success else s.error,
        )
        Text(
            text = item.text,
            style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
            color = s.onSurface,
        )
    }
}

@Composable
internal fun CodingPolicyRow(item: CodingTimelineItem.Policy) {
    val s = LocalStitchPalette.current
    val accent = if (item.blocked) s.warning else s.error
    var showDetail by remember(item.key) { mutableStateOf(false) }
    val detail = item.detail.orEmpty()
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(if (item.blocked) s.warningContainer.copy(alpha = 0.20f) else s.errorContainer.copy(alpha = 0.22f))
            .border(1.dp, accent.copy(alpha = 0.4f), RoundedCornerShape(12.dp))
            .padding(horizontal = 10.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(
                text = if (item.blocked) "blocked" else "denied",
                style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp, fontWeight = FontWeight.Bold),
                color = accent,
                modifier = Modifier
                    .clip(CircleShape)
                    .background(accent.copy(alpha = 0.14f))
                    .padding(horizontal = 6.dp, vertical = 1.dp),
            )
            Text(item.title, style = MaterialTheme.typography.labelMedium, color = s.onSurface)
            if (item.repeats > 1) {
                Text("×${item.repeats}", style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.5.sp), color = s.onSurfaceVariant)
            }
        }
        if (item.operation.isNotBlank()) {
            Text(
                text = item.operation,
                style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace, fontSize = 10.5.sp),
                color = s.onSurfaceVariant,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (!item.tool.isNullOrBlank()) {
            Text(item.tool, style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp), color = s.onSurfaceVariant)
        }
        if (detail.isNotBlank()) {
            Text(
                text = if (showDetail) detail else shortText(detail, 150),
                style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.5.sp, lineHeight = 15.sp),
                color = s.onSurfaceVariant,
            )
            if (detail.length > 150) {
                Text(
                    text = if (showDetail) "Show less" else "Technical details",
                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                    color = s.primary,
                    modifier = Modifier.clickable { showDetail = !showDetail },
                )
            }
        }
    }
}

@Composable
internal fun CodingIntakeRow(item: CodingTimelineItem.Intake) {
    val s = LocalStitchPalette.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 2.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(5.dp)
                .clip(CircleShape)
                .background(s.outline),
        )
        Text(
            text = item.title + if (item.digest.isBlank()) "" else " · ${item.digest}",
            style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
            color = s.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
