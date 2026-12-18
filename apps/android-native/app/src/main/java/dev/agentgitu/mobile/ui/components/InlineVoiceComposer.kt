package dev.agentgitu.mobile.ui.components

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.CallEnd
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.GraphicEq
import androidx.compose.material.icons.filled.Hearing
import androidx.compose.material.icons.filled.Key
import androidx.compose.material.icons.filled.Keyboard
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.MicOff
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.agentgitu.mobile.ui.theme.LocalStitchPalette
import dev.agentgitu.mobile.voice.VoiceCallUiState
import kotlin.math.PI
import kotlin.math.sin

/**
 * In-place animated voice composer that morphs out of the chat input bar without
 * opening a separate fullscreen stage. Keeps the active transcript visible above
 * while visualizing audio amplitude, phase glow, live captions, and call controls.
 */
@Composable
fun AnimatedInlineVoiceComposer(
    voiceState: VoiceCallUiState,
    onToggleMute: () -> Unit,
    onToggleSpeaker: () -> Unit,
    onSwitchToTyping: () -> Unit,
    onEndCall: () -> Unit,
    onRetry: () -> Unit,
    onOpenByokSetup: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val s = LocalStitchPalette.current
    val accentTarget = voicePhaseAccentColor(
        phase = voiceState.phase,
        primary = s.primary,
        success = s.success,
        tertiary = s.tertiary,
        error = s.error,
    )
    val accent by animateColorAsState(
        targetValue = accentTarget,
        animationSpec = tween(320),
        label = "inlineVoiceAccent",
    )
    val smoothLevel by animateFloatAsState(
        targetValue = if (voiceState.muted && voiceState.phase == "listening") 0.04f else voiceState.audioLevel.coerceIn(0f, 1f),
        animationSpec = spring(stiffness = Spring.StiffnessMediumLow),
        label = "inlineVoiceLevel",
    )

    val infinite = rememberInfiniteTransition(label = "inlineVoiceAurora")
    val sweep by infinite.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 3600, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "auroraSweep",
    )
    val wavePhase by infinite.animateFloat(
        initialValue = 0f,
        targetValue = (2f * PI).toFloat(),
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1900, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "wavePhase",
    )
    val pulse by infinite.animateFloat(
        initialValue = 0.96f,
        targetValue = 1.07f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1200, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "avatarPulse",
    )

    val isWorking = voiceState.phase == "preparing" ||
        voiceState.phase == "connecting" ||
        voiceState.phase == "thinking" ||
        voiceState.phase == "reconnecting"

    val borderBrush = Brush.linearGradient(
        colors = listOf(
            accent.copy(alpha = 0.85f),
            s.tertiary.copy(alpha = 0.55f + 0.25f * smoothLevel),
            s.primary.copy(alpha = 0.70f),
            accent.copy(alpha = 0.85f),
        ),
        start = Offset(x = -200f + sweep * 700f, y = 0f),
        end = Offset(x = 260f + sweep * 700f, y = 260f),
    )

    val cardShape = RoundedCornerShape(26.dp)
    val glowElevation = (8f + smoothLevel * 10f).dp

    Surface(
        shape = cardShape,
        color = s.surfaceContainerLowest.copy(alpha = 0.96f),
        border = BorderStroke(1.6.dp, borderBrush),
        shadowElevation = glowElevation,
        modifier = modifier
            .fillMaxWidth()
            .shadow(glowElevation, cardShape, ambientColor = accent, spotColor = accent),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(
                    Brush.verticalGradient(
                        colors = listOf(
                            accent.copy(alpha = 0.11f + smoothLevel * 0.08f),
                            s.surfaceContainerLowest.copy(alpha = 0.98f),
                        ),
                    ),
                ),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                // Top row: glowing pulsing avatar + status + timer + switch to keyboard button
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Box(
                        modifier = Modifier.size(44.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        val haloScale = pulse + smoothLevel * 0.16f
                        Box(
                            modifier = Modifier
                                .size(42.dp)
                                .scale(haloScale)
                                .clip(CircleShape)
                                .background(accent.copy(alpha = 0.18f + smoothLevel * 0.22f)),
                        )
                        StitchCharacterAvatar(
                            label = voiceState.title,
                            accentHex = voiceState.avatarColor,
                            shapeName = voiceState.avatarShape,
                            size = 36.dp,
                            floating = voiceState.phase == "speaking",
                            working = isWorking || voiceState.phase == "speaking",
                        )
                    }

                    Column(modifier = Modifier.weight(1f)) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(7.dp)
                                    .clip(CircleShape)
                                    .background(accent),
                            )
                            Text(
                                text = voiceState.title,
                                style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                                color = s.onSurface,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f, fill = false),
                            )
                        }
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Text(
                                text = voicePhaseLabel(voiceState),
                                style = MaterialTheme.typography.labelSmall,
                                color = accent,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = "•",
                                style = MaterialTheme.typography.labelSmall,
                                color = s.onSurfaceVariant,
                            )
                            Text(
                                text = formatVoiceCallTimer(voiceState.elapsedSeconds),
                                style = MaterialTheme.typography.labelSmall,
                                color = s.onSurfaceVariant,
                            )
                        }
                    }

                    // Switch to typing button (keeps voice call active in background)
                    Surface(
                        shape = CircleShape,
                        color = s.surfaceContainerLow,
                        border = BorderStroke(1.dp, s.outlineVariant),
                        modifier = Modifier.stitchPressBounce(pressedScale = 0.94f) { onSwitchToTyping() },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Default.Keyboard,
                                contentDescription = "Type while calling",
                                tint = s.onSurfaceVariant,
                                modifier = Modifier.size(14.dp),
                            )
                            Text(
                                text = "Type",
                                style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                                color = s.onSurfaceVariant,
                            )
                        }
                    }
                }

                // Fluid 3-wave audio-reactive visualizer + live caption or error recovery
                if (voiceState.error != null) {
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = s.error.copy(alpha = 0.10f),
                        border = BorderStroke(1.dp, s.error.copy(alpha = 0.35f)),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Icon(
                                    imageVector = Icons.Default.ErrorOutline,
                                    contentDescription = null,
                                    tint = s.error,
                                    modifier = Modifier.size(16.dp),
                                )
                                Text(
                                    text = voiceState.error,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = s.onSurface,
                                    maxLines = 3,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f),
                                )
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (voiceState.canOpenByokSetup) {
                                    Surface(
                                        shape = CircleShape,
                                        color = s.primary,
                                        modifier = Modifier.clickable { onOpenByokSetup() },
                                    ) {
                                        Row(
                                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                                        ) {
                                            Icon(Icons.Default.Key, contentDescription = null, tint = s.onPrimary, modifier = Modifier.size(13.dp))
                                            Text("Setup LiveKit", style = MaterialTheme.typography.labelMedium, color = s.onPrimary)
                                        }
                                    }
                                }
                                Surface(
                                    shape = CircleShape,
                                    color = s.surfaceContainerLow,
                                    border = BorderStroke(1.dp, s.outlineVariant),
                                    modifier = Modifier.clickable { onRetry() },
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                                    ) {
                                        Icon(Icons.Default.Refresh, contentDescription = null, tint = s.onSurface, modifier = Modifier.size(13.dp))
                                        Text("Retry", style = MaterialTheme.typography.labelMedium, color = s.onSurface)
                                    }
                                }
                            }
                        }
                    }
                } else {
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        FluidVoiceWaveCanvas(
                            phase = voiceState.phase,
                            audioLevel = smoothLevel,
                            waveShift = wavePhase,
                            primaryColor = accent,
                            secondaryColor = s.tertiary,
                            muted = voiceState.muted,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(34.dp),
                        )

                        AnimatedContent(
                            targetState = voiceState.caption.trim(),
                            transitionSpec = { fadeIn(tween(180)) togetherWith fadeOut(tween(140)) },
                            label = "inlineVoiceCaption",
                        ) { captionText ->
                            val placeholder = when {
                                voiceState.muted -> "Microphone muted — tap Mic to speak"
                                voiceState.phase == "preparing" || voiceState.phase == "connecting" ->
                                    "Starting live voice stream right in this chat…"
                                voiceState.phase == "thinking" -> "Thinking about your request…"
                                voiceState.phase == "speaking" -> "Responding out loud…"
                                else -> "Speak naturally — conversation stays in this chat"
                            }
                            Text(
                                text = captionText.ifBlank { placeholder },
                                style = MaterialTheme.typography.bodySmall.copy(
                                    fontWeight = if (captionText.isNotBlank()) FontWeight.Medium else FontWeight.Normal,
                                ),
                                color = if (captionText.isNotBlank()) s.onSurface else s.onSurfaceVariant,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }

                // Bottom tactile controls row: Mute, Speaker, Phase pill, End Call
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        StitchCircleIconButton(
                            icon = if (voiceState.muted) Icons.Default.MicOff else Icons.Default.Mic,
                            contentDescription = if (voiceState.muted) "Unmute microphone" else "Mute microphone",
                            danger = voiceState.muted,
                            outlined = !voiceState.muted,
                            size = 40.dp,
                            onClick = onToggleMute,
                        )
                        StitchCircleIconButton(
                            icon = if (voiceState.speakerOn) Icons.AutoMirrored.Filled.VolumeUp else Icons.Default.Hearing,
                            contentDescription = if (voiceState.speakerOn) "Speakerphone on" else "Earpiece mode",
                            primary = voiceState.speakerOn,
                            outlined = !voiceState.speakerOn,
                            size = 40.dp,
                            onClick = onToggleSpeaker,
                        )
                        Surface(
                            shape = CircleShape,
                            color = s.surfaceContainerLow.copy(alpha = 0.85f),
                            border = BorderStroke(1.dp, s.outlineVariant),
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp),
                            ) {
                                Icon(
                                    imageVector = Icons.Default.GraphicEq,
                                    contentDescription = null,
                                    tint = accent,
                                    modifier = Modifier.size(13.dp),
                                )
                                Text(
                                    text = if (voiceState.speakerOn) "Speaker" else "Earpiece",
                                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                                    color = s.onSurfaceVariant,
                                )
                            }
                        }
                    }

                    Surface(
                        shape = CircleShape,
                        color = s.error,
                        shadowElevation = 4.dp,
                        modifier = Modifier.stitchPressBounce(pressedScale = 0.94f) { onEndCall() },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 9.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Default.CallEnd,
                                contentDescription = "End call",
                                tint = s.onError,
                                modifier = Modifier.size(16.dp),
                            )
                            Text(
                                text = "End",
                                style = MaterialTheme.typography.labelMedium,
                                color = s.onError,
                            )
                        }
                    }
                }
            }
        }
    }
}

/**
 * Compact glowing status ribbon shown right above the text composer while the user
 * chose "Type" mid-call. Tapping anywhere expands back into the animated inline composer.
 */
@Composable
fun InlineVoiceActiveRibbon(
    voiceState: VoiceCallUiState,
    onExpand: () -> Unit,
    onToggleMute: () -> Unit,
    onEndCall: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val s = LocalStitchPalette.current
    val accent = voicePhaseAccentColor(
        phase = voiceState.phase,
        primary = s.primary,
        success = s.success,
        tertiary = s.tertiary,
        error = s.error,
    )
    val infinite = rememberInfiniteTransition(label = "ribbonPulse")
    val dotAlpha by infinite.animateFloat(
        initialValue = 0.45f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(750, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "ribbonDotAlpha",
    )

    Surface(
        shape = CircleShape,
        color = s.surfaceContainerLowest.copy(alpha = 0.95f),
        border = BorderStroke(1.2.dp, accent.copy(alpha = 0.65f)),
        shadowElevation = 4.dp,
        modifier = modifier
            .fillMaxWidth()
            .clickable { onExpand() },
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 10.dp, end = 6.dp, top = 5.dp, bottom = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(8.dp)
                    .alpha(dotAlpha)
                    .clip(CircleShape)
                    .background(accent),
            )
            Icon(
                imageVector = Icons.Default.GraphicEq,
                contentDescription = null,
                tint = accent,
                modifier = Modifier.size(15.dp),
            )
            Text(
                text = "${voiceState.title} • ${voicePhaseLabel(voiceState)}",
                style = MaterialTheme.typography.labelMedium,
                color = s.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Text(
                text = formatVoiceCallTimer(voiceState.elapsedSeconds),
                style = MaterialTheme.typography.labelSmall,
                color = accent,
            )
            StitchCircleIconButton(
                icon = if (voiceState.muted) Icons.Default.MicOff else Icons.Default.Mic,
                contentDescription = if (voiceState.muted) "Unmute" else "Mute",
                danger = voiceState.muted,
                outlined = !voiceState.muted,
                size = 28.dp,
                onClick = onToggleMute,
            )
            StitchCircleIconButton(
                icon = Icons.Default.CallEnd,
                contentDescription = "End call",
                danger = true,
                size = 28.dp,
                onClick = onEndCall,
            )
        }
    }
}

@Composable
private fun FluidVoiceWaveCanvas(
    phase: String,
    audioLevel: Float,
    waveShift: Float,
    primaryColor: Color,
    secondaryColor: Color,
    muted: Boolean,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        if (w <= 0f || h <= 0f) return@Canvas
        val midY = h / 2f
        val baseAmp = when {
            muted -> 2.2f
            phase == "speaking" -> (0.28f + audioLevel * 0.72f) * (h * 0.42f)
            phase == "listening" -> (0.18f + audioLevel * 0.82f) * (h * 0.38f)
            phase == "thinking" || phase == "preparing" || phase == "connecting" || phase == "reconnecting" -> h * 0.22f
            else -> h * 0.14f
        }

        val layers = listOf(
            Triple(1.0f, 1.0f, primaryColor.copy(alpha = 0.90f)),
            Triple(0.72f, 1.55f, secondaryColor.copy(alpha = 0.60f)),
            Triple(0.45f, 2.15f, primaryColor.copy(alpha = 0.35f)),
        )

        layers.forEachIndexed { idx, (ampScale, freqMul, strokeColor) ->
            val path = Path()
            val steps = 48
            val phaseOffset = waveShift * (1f + idx * 0.45f) + idx * 1.1f
            for (i in 0..steps) {
                val t = i / steps.toFloat()
                val x = t * w
                // Soft Hann window taper so edges feather into 0 cleanly
                val envelope = sin(t * PI).toFloat()
                val y = midY + sin(t * 2f * PI.toFloat() * (1.8f * freqMul) + phaseOffset) *
                    baseAmp * ampScale * envelope
                if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
            drawPath(
                path = path,
                color = strokeColor,
                style = Stroke(width = if (idx == 0) 3.2f else 2.0f, cap = StrokeCap.Round),
            )
        }
    }
}

fun voicePhaseAccentColor(
    phase: String,
    primary: Color,
    success: Color,
    tertiary: Color,
    error: Color,
): Color = when (phase) {
    "listening" -> success
    "speaking" -> primary
    "thinking", "preparing", "connecting", "reconnecting" -> tertiary
    "error" -> error
    else -> primary
}

fun voicePhaseLabel(state: VoiceCallUiState): String {
    if (state.statusText.isNotBlank()) return state.statusText
    return when (state.phase) {
        "preparing" -> "Preparing voice worker…"
        "connecting" -> "Connecting…"
        "listening" -> if (state.muted) "Muted" else "Listening"
        "thinking" -> "Thinking…"
        "speaking" -> "Speaking"
        "reconnecting" -> "Reconnecting…"
        "error" -> "Call error"
        else -> "Ready"
    }
}

fun formatVoiceCallTimer(seconds: Int): String {
    val safe = seconds.coerceAtLeast(0)
    val m = safe / 60
    val s = safe % 60
    return "%02d:%02d".format(m, s)
}
